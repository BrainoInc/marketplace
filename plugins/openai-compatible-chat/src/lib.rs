// One chat plugin for the services that implement the OpenAI chat completions API.
#![no_std]

extern crate alloc;

use alloc::{
    alloc::{alloc, handle_alloc_error, realloc, Layout},
    format,
    string::{String, ToString},
    vec::Vec,
};
use serde::{Deserialize, Serialize};

#[global_allocator]
static ALLOCATOR: dlmalloc::GlobalDlmalloc = dlmalloc::GlobalDlmalloc;

#[panic_handler]
fn panic(_: &core::panic::PanicInfo<'_>) -> ! {
    loop {}
}

#[unsafe(no_mangle)]
unsafe extern "C" fn memcmp(
    left: *const core::ffi::c_void,
    right: *const core::ffi::c_void,
    length: usize,
) -> i32 {
    let left = left.cast::<u8>();
    let right = right.cast::<u8>();
    for index in 0..length {
        let difference = i32::from(*left.add(index)) - i32::from(*right.add(index));
        if difference != 0 {
            return difference;
        }
    }
    0
}

#[unsafe(export_name = "cabi_realloc")]
unsafe extern "C" fn component_realloc(
    old_ptr: *mut u8,
    old_len: usize,
    align: usize,
    new_len: usize,
) -> *mut u8 {
    let layout = Layout::from_size_align_unchecked(old_len, align);
    let pointer = if old_len == 0 {
        alloc(Layout::from_size_align_unchecked(new_len, align))
    } else {
        realloc(old_ptr, layout, new_len)
    };
    if pointer.is_null() {
        handle_alloc_error(Layout::from_size_align_unchecked(new_len, align));
    }
    pointer
}

wit_bindgen::generate!({ world: "plugin", path: "../../node_modules/@braino/plugin-runtime/wit" });

use exports::braino::plugin::handler::Guest;

struct Provider {
    key: &'static str,
    name: &'static str,
    url: &'static str,
}

// A plugin reaches only the hosts its manifest lists, so the providers are a
// fixed table: every host here is in manifest.json, and nowhere else.
const PROVIDERS: [Provider; 8] = [
    Provider {
        key: "groq",
        name: "Groq",
        url: "https://api.groq.com/openai/v1/chat/completions",
    },
    Provider {
        key: "mistral",
        name: "Mistral",
        url: "https://api.mistral.ai/v1/chat/completions",
    },
    Provider {
        key: "together",
        name: "Together",
        url: "https://api.together.ai/v1/chat/completions",
    },
    Provider {
        key: "openrouter",
        name: "OpenRouter",
        url: "https://openrouter.ai/api/v1/chat/completions",
    },
    Provider {
        key: "fireworks",
        name: "Fireworks",
        url: "https://api.fireworks.ai/inference/v1/chat/completions",
    },
    Provider {
        key: "deepseek",
        name: "DeepSeek",
        url: "https://api.deepseek.com/chat/completions",
    },
    Provider {
        key: "cerebras",
        name: "Cerebras",
        url: "https://api.cerebras.ai/v1/chat/completions",
    },
    Provider {
        key: "xai",
        name: "xAI",
        url: "https://api.x.ai/v1/chat/completions",
    },
];

#[derive(Deserialize, Serialize)]
struct ChatMessage {
    role: String,
    content: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ChatInput {
    messages: Vec<ChatMessage>,
    response_schema: Option<serde_json::Value>,
}

#[derive(Serialize)]
struct ResponseFormat {
    #[serde(rename = "type")]
    kind: &'static str,
}

#[derive(Serialize)]
struct ProviderRequest<'a> {
    model: &'a str,
    messages: &'a [ChatMessage],
    #[serde(skip_serializing_if = "Option::is_none")]
    response_format: Option<ResponseFormat>,
}

#[derive(Deserialize)]
struct ProviderMessage {
    content: Option<String>,
}

#[derive(Deserialize)]
struct ProviderChoice {
    message: ProviderMessage,
}

#[derive(Deserialize)]
struct ProviderResponse {
    model: Option<String>,
    choices: Vec<ProviderChoice>,
}

#[derive(Serialize)]
struct ChatOutput {
    content: String,
    model: String,
}

fn setting(name: &str) -> Option<String> {
    braino::plugin::host::configuration(name)
        .map(|value| value.trim().to_string())
        .filter(|value| !value.is_empty())
}

struct OpenAiCompatibleChatPlugin;

impl Guest for OpenAiCompatibleChatPlugin {
    fn invoke(capability: String, input_json: String) -> Result<String, String> {
        if capability != "chat.complete" {
            return Err("unsupported capability".to_string());
        }
        let mut input: ChatInput =
            serde_json::from_str(&input_json).map_err(|_| "chat input is invalid".to_string())?;
        if input.messages.is_empty()
            || input.messages.iter().any(|message| {
                !matches!(
                    message.role.as_str(),
                    "system" | "user" | "assistant" | "tool"
                ) || message.content.trim().is_empty()
            })
        {
            return Err("chat messages are invalid".to_string());
        }
        // Braino's text-only tool messages do not carry provider tool-call IDs.
        for message in &mut input.messages {
            if message.role == "tool" {
                message.role = "user".to_string();
                message.content = format!("Tool result:\n{}", message.content);
            }
        }
        let provider = setting("provider")
            .map(|value| value.to_ascii_lowercase())
            .and_then(|key| PROVIDERS.iter().find(|provider| provider.key == key))
            .ok_or_else(|| {
                "chat provider must be groq, mistral, together, openrouter, fireworks, deepseek, cerebras or xai"
                    .to_string()
            })?;
        let model = setting("model").ok_or_else(|| "chat model is not set".to_string())?;
        let api_key = braino::plugin::host::secret("api_key")?;
        // JSON mode is the one structured output every provider here accepts:
        // DeepSeek has no `json_schema` format, and Groq and Cerebras take it
        // for a few models only. So the schema travels as an instruction, in the
        // leading system message because some models take only one.
        let response_format = match &input.response_schema {
            Some(schema) => {
                let schema = serde_json::to_string(schema)
                    .map_err(|_| "chat request could not be encoded".to_string())?;
                let instruction = format!(
                    "Reply with one json object only, with no code fences and no other text. \
                     It must match this JSON Schema:\n{schema}"
                );
                match input.messages.first_mut() {
                    Some(first) if first.role == "system" => {
                        first.content = format!("{}\n\n{instruction}", first.content);
                    }
                    _ => input.messages.insert(
                        0,
                        ChatMessage {
                            role: "system".to_string(),
                            content: instruction,
                        },
                    ),
                }
                Some(ResponseFormat {
                    kind: "json_object",
                })
            }
            None => None,
        };
        let body = serde_json::to_vec(&ProviderRequest {
            model: &model,
            messages: &input.messages,
            response_format,
        })
        .map_err(|_| "chat request could not be encoded".to_string())?;
        let response = braino::plugin::host::request(&braino::plugin::host::HttpRequest {
            method: "POST".to_string(),
            url: provider.url.to_string(),
            headers: alloc::vec![
                ("content-type".to_string(), "application/json".to_string()),
                ("authorization".to_string(), format!("Bearer {api_key}")),
            ],
            body,
        })?;
        let name = provider.name;
        if !(200..300).contains(&response.status) {
            return Err(format!("{name} chat request failed ({})", response.status));
        }
        let result: ProviderResponse = serde_json::from_slice(&response.body)
            .map_err(|_| format!("{name} chat response is invalid"))?;
        let content = result
            .choices
            .into_iter()
            .next()
            .and_then(|choice| choice.message.content)
            .filter(|content| !content.trim().is_empty())
            .ok_or_else(|| format!("{name} returned an empty chat response"))?;
        // The provider's own name for the model that answered, when it gives one.
        let answered = result
            .model
            .filter(|value| !value.trim().is_empty())
            .unwrap_or(model);
        serde_json::to_string(&ChatOutput {
            content,
            model: format!("{}:{answered}", provider.key),
        })
        .map_err(|_| "chat response could not be encoded".to_string())
    }
}

export!(OpenAiCompatibleChatPlugin);
