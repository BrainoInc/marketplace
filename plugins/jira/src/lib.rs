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

// What makes an issue a record of a decision: where it stands, who holds it,
// and the discussion under it. Jira returns only issue IDs unless asked.
const FIELDS: [&str; 12] = [
    "summary",
    "description",
    "status",
    "issuetype",
    "project",
    "assignee",
    "reporter",
    "priority",
    "labels",
    "comment",
    "created",
    "updated",
];

/// The `acme` of `acme.atlassian.net`, however the site was typed or pasted.
/// Only a single DNS label passes, so the request can go nowhere else.
fn site() -> Result<String, String> {
    let typed = host::configuration("site")
        .unwrap_or_default()
        .trim()
        .to_ascii_lowercase();
    let address = typed
        .strip_prefix("https://")
        .or_else(|| typed.strip_prefix("http://"))
        .unwrap_or(&typed);
    let hostname = address.split('/').next().unwrap_or_default();
    let name = hostname.strip_suffix(".atlassian.net").unwrap_or(hostname);
    let label = !name.is_empty()
        && name.len() <= 63
        && !name.starts_with('-')
        && !name.ends_with('-')
        && name.bytes().all(|c| c.is_ascii_alphanumeric() || c == b'-');
    if !label {
        return Err("Invalid Jira site: enter a name like acme.atlassian.net.".into());
    }
    Ok(name.to_string())
}

/// One project's issues, or every issue the account can see. Jira refuses a
/// search with no restriction, so the unfiltered one names a clause that holds
/// for every issue. The key is checked before it is quoted into the query.
fn jql() -> Result<String, String> {
    let Some(key) = host::configuration("project")
        .map(|key| key.trim().to_ascii_uppercase())
        .filter(|key| !key.is_empty())
    else {
        return Ok("project is not EMPTY ORDER BY created ASC".into());
    };
    if !key.as_bytes()[0].is_ascii_alphabetic()
        || !key.bytes().all(|c| c.is_ascii_alphanumeric() || c == b'_')
    {
        return Err("Invalid Jira project key.".into());
    }
    Ok(format!("project = \"{key}\" ORDER BY created ASC"))
}

fn base64(bytes: &[u8]) -> String {
    const ALPHABET: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut encoded = String::new();
    for chunk in bytes.chunks(3) {
        let group = u32::from(chunk[0]) << 16
            | u32::from(*chunk.get(1).unwrap_or(&0)) << 8
            | u32::from(*chunk.get(2).unwrap_or(&0));
        for index in 0..4 {
            encoded.push(if index <= chunk.len() {
                ALPHABET[(group >> (18 - 6 * index) & 63) as usize] as char
            } else {
                '='
            });
        }
    }
    encoded
}

/// Jira writes `2026-01-05T09:00:00.000+0000`; ISO 8601 wants `+00:00`.
fn iso(written: &str) -> String {
    let bytes = written.as_bytes();
    let length = bytes.len();
    if length > 5
        && written.contains('T')
        && matches!(bytes[length - 5], b'+' | b'-')
        && bytes[length - 4..].iter().all(u8::is_ascii_digit)
    {
        format!("{}:{}", &written[..length - 2], &written[length - 2..])
    } else {
        written.to_string()
    }
}

/// The calendar day of a date node, which holds milliseconds since 1970.
fn date(timestamp: &str) -> String {
    let Ok(milliseconds) = timestamp.parse::<i64>() else {
        return timestamp.to_string();
    };
    let days = milliseconds.div_euclid(86_400_000) + 719_468;
    let era = days.div_euclid(146_097);
    let day_of_era = days.rem_euclid(146_097);
    let year_of_era =
        (day_of_era - day_of_era / 1_460 + day_of_era / 36_524 - day_of_era / 146_096) / 365;
    let day_of_year = day_of_era - (365 * year_of_era + year_of_era / 4 - year_of_era / 100);
    let shifted_month = (5 * day_of_year + 2) / 153;
    let day = day_of_year - (153 * shifted_month + 2) / 5 + 1;
    let month = if shifted_month < 10 { shifted_month + 3 } else { shifted_month - 9 };
    let year = year_of_era + era * 400 + i64::from(month <= 2);
    format!("{year:04}-{month:02}-{day:02}")
}

// Atlassian Document Format: a tree of nodes, each with a `type`, and either
// `content` (its children) or, for a leaf, `text` or `attrs`. These are the
// leaves that sit inside a line of text; every other node is a block.
const INLINE: [&str; 10] = [
    "text",
    "hardBreak",
    "mention",
    "emoji",
    "inlineCard",
    "status",
    "date",
    "mediaInline",
    "placeholder",
    "inlineExtension",
];

const LISTS: [&str; 4] = ["bulletList", "orderedList", "taskList", "decisionList"];

fn kind(node: &Value) -> &str {
    node["type"].as_str().unwrap_or_default()
}

/// A node's children: runs of inline nodes become one line of text, and the
/// lines and blocks are joined by `separator`. Nodes this plugin does not know
/// (panels, layouts, extensions) are read through to the text they hold.
fn children(node: &Value, separator: &str) -> String {
    let mut blocks = Vec::new();
    let mut line = String::new();
    for child in node["content"].as_array().into_iter().flatten() {
        let text = adf(child);
        if INLINE.contains(&kind(child)) {
            line.push_str(&text);
            continue;
        }
        if !line.trim().is_empty() {
            blocks.push(line.trim().to_string());
        }
        line.clear();
        if !text.trim().is_empty() {
            blocks.push(text);
        }
    }
    if !line.trim().is_empty() {
        blocks.push(line.trim().to_string());
    }
    blocks.join(separator)
}

/// A text node, keeping the two marks that change what it says: code, and
/// where a link leads.
fn marked(node: &Value) -> String {
    let mut text = node["text"].as_str().unwrap_or_default().to_string();
    for mark in node["marks"].as_array().into_iter().flatten() {
        let href = mark["attrs"]["href"].as_str().unwrap_or_default();
        match kind(mark) {
            "code" => text = format!("`{text}`"),
            "link"
                if (href.starts_with("https://") || href.starts_with("http://"))
                    && !href.contains(|c: char| c.is_whitespace() || "()<>".contains(c))
                    && href != text
                    && !text.trim().is_empty() =>
            {
                text = format!("[{text}]({href})")
            }
            _ => {}
        }
    }
    text
}

fn list(node: &Value) -> String {
    let mut number = node["attrs"]["order"].as_u64().unwrap_or(1);
    let mut lines = Vec::new();
    for item in node["content"].as_array().into_iter().flatten() {
        // A task list nests another directly, with no item around it.
        let (marker, body) = if LISTS.contains(&kind(item)) {
            ("  ".to_string(), adf(item))
        } else {
            let marker = match kind(node) {
                "orderedList" => format!("{number}. "),
                "taskList" if item["attrs"]["state"] == "DONE" => "- [x] ".to_string(),
                "taskList" => "- [ ] ".to_string(),
                _ => "- ".to_string(),
            };
            number += 1;
            (marker, children(item, "\n"))
        };
        if body.trim().is_empty() {
            continue;
        }
        let indent = " ".repeat(marker.len());
        lines.push(format!("{marker}{}", body.replace('\n', &format!("\n{indent}"))));
    }
    lines.join("\n")
}

fn table(node: &Value) -> String {
    let mut lines: Vec<String> = Vec::new();
    for row in node["content"].as_array().into_iter().flatten() {
        let cells = row["content"]
            .as_array()
            .into_iter()
            .flatten()
            .map(|cell| children(cell, " ").replace('\n', " ").replace('|', "\\|"))
            .collect::<Vec<_>>();
        if cells.is_empty() {
            continue;
        }
        lines.push(format!("| {} |", cells.join(" | ")));
        if lines.len() == 1 {
            lines.push(format!("|{}", " --- |".repeat(cells.len())));
        }
    }
    lines.join("\n")
}

/// One node as markdown. Media and extensions hold no text and come out empty.
fn adf(node: &Value) -> String {
    let attribute = |name: &str| node["attrs"][name].as_str().unwrap_or_default();
    match kind(node) {
        "text" => marked(node),
        "hardBreak" => "\n".into(),
        "mention" if attribute("text").is_empty() => format!("@{}", attribute("id")),
        "mention" | "status" => attribute("text").into(),
        "emoji" if attribute("text").is_empty() => attribute("shortName").into(),
        "emoji" => attribute("text").into(),
        "inlineCard" | "blockCard" | "embedCard" => attribute("url").into(),
        "date" => date(attribute("timestamp")),
        "rule" => "---".into(),
        "heading" => {
            let title = children(node, " ").replace('\n', " ");
            let level = node["attrs"]["level"].as_u64().unwrap_or(1).clamp(1, 6);
            if title.is_empty() {
                title
            } else {
                format!("{} {title}", "#".repeat(level as usize))
            }
        }
        "codeBlock" => {
            let code = node["content"]
                .as_array()
                .into_iter()
                .flatten()
                .filter_map(|text| text["text"].as_str())
                .collect::<String>();
            let language = attribute("language");
            let named = language.bytes().all(|c| c.is_ascii_graphic() && c != b'`');
            format!("```{}\n{code}\n```", if named { language } else { "" })
        }
        "blockquote" => format!("> {}", children(node, "\n\n").replace('\n', "\n> ")),
        "expand" | "nestedExpand" if !attribute("title").trim().is_empty() => {
            format!("**{}**\n\n{}", attribute("title").trim(), children(node, "\n\n"))
        }
        "table" => table(node),
        list_kind if LISTS.contains(&list_kind) => list(node),
        _ => children(node, "\n\n"),
    }
}

/// A description or comment body: a document on Jira Cloud's v3 API, and
/// plain text wherever Jira still sends a string.
fn rich(value: &Value) -> String {
    match value.as_str() {
        Some(text) => text.trim().to_string(),
        None => adf(value).trim().to_string(),
    }
}

/// The comments Jira sent with the issue (it sends a limited number): a page
/// of them under `comments`, or the bare list its documented example shows.
fn comments(fields: &Value) -> &[Value] {
    let comment = &fields["comment"];
    comment["comments"]
        .as_array()
        .or(comment.as_array())
        .map(Vec::as_slice)
        .unwrap_or_default()
}

fn text<'a>(value: &'a Value, field: &str) -> Result<&'a str, String> {
    value[field]
        .as_str()
        .filter(|text| !text.trim().is_empty())
        .ok_or_else(|| format!("Missing Jira field: {field}"))
}

/// `**Status:** In Progress`, when Jira names one.
fn fact(facts: &mut Vec<String>, label: &str, value: &Value) {
    if let Some(name) = value.as_str().filter(|name| !name.trim().is_empty()) {
        facts.push(format!("**{label}:** {name}"));
    }
}

fn content(fields: &Value) -> String {
    let mut facts = Vec::new();
    fact(&mut facts, "Status", &fields["status"]["name"]);
    fact(&mut facts, "Type", &fields["issuetype"]["name"]);
    fact(&mut facts, "Project", &fields["project"]["name"]);
    fact(&mut facts, "Assignee", &fields["assignee"]["displayName"]);
    fact(&mut facts, "Reporter", &fields["reporter"]["displayName"]);
    fact(&mut facts, "Priority", &fields["priority"]["name"]);
    let labels = fields["labels"]
        .as_array()
        .map(|labels| {
            labels
                .iter()
                .filter_map(Value::as_str)
                .collect::<Vec<_>>()
                .join(", ")
        })
        .unwrap_or_default();
    fact(&mut facts, "Labels", &json!(labels));
    let mut markdown = facts.join(" · ");
    let description = rich(&fields["description"]);
    if !description.is_empty() {
        markdown.push_str("\n\n");
        markdown.push_str(&description);
    }
    let mut heading = "\n\n## Comments";
    for comment in comments(fields) {
        let body = rich(&comment["body"]);
        if body.is_empty() {
            continue;
        }
        let author = comment["author"]["displayName"].as_str().unwrap_or("Jira");
        let written = iso(comment["created"].as_str().unwrap_or_default());
        markdown.push_str(&format!("{heading}\n\n**{author}** ({written}):\n\n{body}"));
        heading = "";
    }
    markdown.trim().to_string()
}

fn pull(input: Input) -> Result<String, String> {
    let site = site()?;
    let mut search = json!({"jql": jql()?, "fields": FIELDS, "maxResults": 25});
    if let Some(cursor) = input.cursor {
        search["nextPageToken"] = json!(cursor);
    }
    let email = host::secret("email")?;
    let token = host::secret("api_token")?;
    let credentials = base64(format!("{}:{}", email.trim(), token.trim()).as_bytes());
    let response = host::request(&host::HttpRequest {
        method: "POST".into(),
        url: format!("https://{site}.atlassian.net/rest/api/3/search/jql"),
        headers: alloc::vec![
            ("Authorization".into(), format!("Basic {credentials}")),
            ("Accept".into(), "application/json".into()),
            ("Content-Type".into(), "application/json".into()),
        ],
        body: search.to_string().into_bytes(),
    })?;
    if !(200..300).contains(&response.status) {
        return Err(format!("Jira returned HTTP {}.", response.status));
    }
    let reply: Value =
        serde_json::from_slice(&response.body).map_err(|_| "Invalid Jira response.")?;
    let mut documents = Vec::new();
    for issue in reply["issues"].as_array().ok_or("Invalid Jira issues.")? {
        let key = text(issue, "key")?;
        if !key.bytes().all(|c| c.is_ascii_alphanumeric() || c == b'-' || c == b'_') {
            return Err("Invalid Jira issue key.".into());
        }
        let fields = &issue["fields"];
        let title = format!("{key} {}", text(fields, "summary")?.trim());
        let body = content(fields);
        documents.push(json!({
            "externalId": text(issue, "id")?,
            "content": if body.is_empty() { &title } else { &body },
            "title": title,
            "url": format!("https://{site}.atlassian.net/browse/{key}"),
            "updatedAt": iso(text(fields, "updated")?),
            "createdAt": iso(text(fields, "created")?),
            "metadata": {
                "key": key,
                "status": fields["status"]["name"],
                "type": fields["issuetype"]["name"],
                "project": fields["project"]["key"],
            },
        }));
    }
    // The last page carries no token.
    let next = match reply["nextPageToken"].as_str().filter(|token| !token.is_empty()) {
        Some(token) if reply["isLast"] != true => Some(token),
        None if reply["isLast"] == false => return Err("Missing Jira page token.".into()),
        _ => None,
    };
    Ok(json!({"documents": documents, "nextCursor": next}).to_string())
}

struct Jira;
impl Guest for Jira {
    fn invoke(capability: String, input_json: String) -> Result<String, String> {
        if capability != "source.pull" {
            return Err("Unsupported capability.".into());
        }
        pull(serde_json::from_str(&input_json).map_err(|_| "Invalid source.pull input.")?)
    }
}
export!(Jira);
