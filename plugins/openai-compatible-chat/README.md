# OpenAI-compatible Chat

Lets a Braino workspace chat with a model hosted by a service that speaks the OpenAI chat completions format.

## Providers

`groq`, `mistral`, `together`, `openrouter`, `fireworks`, `deepseek`, `cerebras` and `xai`.

The list is fixed: a plugin can only reach the hosts it declares, so Azure OpenAI, self-hosted endpoints and other providers are not available through it.

## Settings

| Setting | Required | What to enter |
| --- | --- | --- |
| Provider | Yes | One of the names above. |
| Model | Yes | The model name exactly as the provider spells it. |
| API key | Yes | A key from your account with that provider. |

## Access

The plugin sends the chat messages, and the context Braino includes with them, to the provider you chose. It requests no collection access.

## Limits

- When Braino needs a structured answer, the plugin asks for JSON and describes the expected shape in the prompt. The reply is valid JSON, but how closely it follows the shape depends on the model.
- No streaming, tool calls or images.
- One provider and one key per installation.
