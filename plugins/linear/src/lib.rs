#![no_std]

extern crate alloc;

use alloc::{
    alloc::{alloc, handle_alloc_error, realloc, Layout},
    format,
    string::{String, ToString},
    vec::Vec,
};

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

use braino::plugin::host;
use exports::braino::plugin::handler::Guest;

use serde::Deserialize;
use serde_json::{json, Value};

#[derive(Deserialize)]
struct Input {
    cursor: Option<String>,
}

// One page of issues with what makes each a record of a decision: where it
// stands, who holds it, and the discussion under it.
const ISSUES: &str = "query Issues($after: String, $filter: IssueFilter) { issues(first: 25, after: $after, filter: $filter) { nodes { id identifier title description url createdAt updatedAt priorityLabel state { name } team { name } project { name } assignee { name } labels(first: 20) { nodes { name } } comments(first: 25) { nodes { body createdAt user { name } } } } pageInfo { hasNextPage endCursor } } }";

fn text<'a>(value: &'a Value, field: &str) -> Result<&'a str, String> {
    value[field]
        .as_str()
        .filter(|text| !text.is_empty())
        .ok_or_else(|| format!("Missing Linear field: {field}"))
}

/// `**Status:** In Progress`, when Linear names one.
fn fact(facts: &mut Vec<String>, label: &str, value: &Value) {
    if let Some(name) = value.as_str().filter(|name| !name.trim().is_empty()) {
        facts.push(format!("**{label}:** {name}"));
    }
}

fn content(issue: &Value) -> String {
    let mut facts = Vec::new();
    fact(&mut facts, "Status", &issue["state"]["name"]);
    fact(&mut facts, "Team", &issue["team"]["name"]);
    fact(&mut facts, "Project", &issue["project"]["name"]);
    fact(&mut facts, "Assignee", &issue["assignee"]["name"]);
    fact(&mut facts, "Priority", &issue["priorityLabel"]);
    let labels = issue["labels"]["nodes"]
        .as_array()
        .map(|labels| {
            labels
                .iter()
                .filter_map(|label| label["name"].as_str())
                .collect::<Vec<_>>()
                .join(", ")
        })
        .unwrap_or_default();
    fact(&mut facts, "Labels", &json!(labels));
    let mut markdown = facts.join(" · ");
    if let Some(description) = issue["description"].as_str().filter(|d| !d.trim().is_empty()) {
        markdown.push_str("\n\n");
        markdown.push_str(description.trim());
    }
    let comments = issue["comments"]["nodes"].as_array();
    for (index, comment) in comments.into_iter().flatten().enumerate() {
        let Some(body) = comment["body"].as_str().filter(|b| !b.trim().is_empty()) else {
            continue;
        };
        if index == 0 {
            markdown.push_str("\n\n## Comments");
        }
        let author = comment["user"]["name"].as_str().unwrap_or("Linear");
        let written = comment["createdAt"].as_str().unwrap_or_default();
        markdown.push_str(&format!("\n\n**{author}** ({written}):\n\n{}", body.trim()));
    }
    markdown
}

fn pull(input: Input) -> Result<String, String> {
    let key = host::secret("api_key")?;
    let filter = match host::configuration("team")
        .map(|team| team.trim().to_string())
        .filter(|team| !team.is_empty())
    {
        Some(team) => json!({"team": {"key": {"eqIgnoreCase": team}}}),
        None => json!({}),
    };
    let query = json!({"query": ISSUES, "variables": {"after": input.cursor, "filter": filter}});
    let response = host::request(&host::HttpRequest {
        method: "POST".into(),
        url: "https://api.linear.app/graphql".into(),
        headers: alloc::vec![
            ("Authorization".into(), key),
            ("Content-Type".into(), "application/json".into()),
        ],
        body: query.to_string().into_bytes(),
    })?;
    if !(200..300).contains(&response.status) {
        return Err(format!("Linear returned HTTP {}.", response.status));
    }
    let reply: Value =
        serde_json::from_slice(&response.body).map_err(|_| "Invalid Linear response.")?;
    if reply["errors"].is_array() {
        return Err("Linear rejected the request.".into());
    }
    let issues = &reply["data"]["issues"];
    let mut documents = Vec::new();
    for issue in issues["nodes"].as_array().ok_or("Invalid Linear issues.")? {
        let identifier = text(issue, "identifier")?;
        let title = format!("{identifier} {}", text(issue, "title")?);
        let body = content(issue);
        documents.push(json!({
            "externalId": text(issue, "id")?,
            "content": if body.trim().is_empty() { &title } else { &body },
            "title": title,
            "url": text(issue, "url")?,
            "updatedAt": text(issue, "updatedAt")?,
            "createdAt": text(issue, "createdAt")?,
            "metadata": {"identifier": identifier, "state": issue["state"]["name"], "team": issue["team"]["name"]},
        }));
    }
    let page = &issues["pageInfo"];
    let next = if page["hasNextPage"]
        .as_bool()
        .ok_or("Missing Linear pagination state.")?
    {
        Some(text(page, "endCursor")?)
    } else {
        None
    };
    Ok(json!({"documents": documents, "nextCursor": next}).to_string())
}

struct Linear;
impl Guest for Linear {
    fn invoke(capability: String, input_json: String) -> Result<String, String> {
        if capability != "source.pull" {
            return Err("Unsupported capability.".into());
        }
        pull(serde_json::from_str(&input_json).map_err(|_| "Invalid source.pull input.")?)
    }
}
export!(Linear);
