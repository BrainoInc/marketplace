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

// Oldest first, so what is opened during a sync lands on the last page instead
// of shifting the pages already read. `issues` never holds pull requests.
const ISSUES: &str = "query Issues($owner: String!, $name: String!, $after: String) { repository(owner: $owner, name: $name) { hasDiscussionsEnabled issues(first: 20, after: $after, orderBy: {field: CREATED_AT, direction: ASC}) { nodes { id number title body url state stateReason createdAt updatedAt author { login } assignees(first: 10) { nodes { login } } labels(first: 20) { nodes { name } } comments(first: 20) { totalCount nodes { body createdAt author { login } } } } pageInfo { hasNextPage endCursor } } } }";

const DISCUSSIONS: &str = "query Discussions($owner: String!, $name: String!, $after: String) { repository(owner: $owner, name: $name) { discussions(first: 20, after: $after, orderBy: {field: CREATED_AT, direction: ASC}) { nodes { id number title body url createdAt updatedAt category { name } author { login } answer { body createdAt author { login } } comments(first: 20) { totalCount nodes { body createdAt author { login } } } } pageInfo { hasNextPage endCursor } } } }";

// The folder's files at the default branch, with the last commit that touched
// the folder: Git keeps no date on a file, so that commit dates them all.
const FILES: &str = "query Files($owner: String!, $name: String!, $expression: String!, $path: String!) { repository(owner: $owner, name: $name) { id url defaultBranchRef { name target { ... on Commit { history(first: 1, path: $path) { nodes { committedDate } } } } } object(expression: $expression) { ... on Tree { entries { name path object { ... on Blob { text isTruncated } } } } } } }";

/// Letters, digits and the listed punctuation: what may go in a name GitHub is asked about.
fn plain(name: &str, punctuation: &str) -> bool {
    !name.is_empty()
        && name.len() <= 100
        && name != "."
        && name != ".."
        && name
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || punctuation.contains(c))
}

struct Source {
    token: String,
    owner: String,
    name: String,
    folder: Option<String>,
}

impl Source {
    fn configured() -> Result<Self, String> {
        let repository = host::configuration("repository").unwrap_or_default();
        let (owner, name) = repository
            .trim()
            .split_once('/')
            .filter(|(owner, name)| plain(owner, "-_") && plain(name, "-_."))
            .ok_or("Set the repository as owner/name, for example octocat/hello-world.")?;
        let folder = host::configuration("adr_path").unwrap_or_default();
        let folder = folder.trim().trim_matches('/');
        if !folder.is_empty() && !folder.split('/').all(|part| plain(part, "-_. ")) {
            return Err(
                "Set the folder of decision records as a path inside the repository, for example docs/adr."
                    .into(),
            );
        }
        Ok(Self {
            owner: owner.into(),
            name: name.into(),
            folder: Some(folder.to_string()).filter(|folder| !folder.is_empty()),
            token: host::secret("token")?,
        })
    }

    fn slug(&self) -> String {
        format!("{}/{}", self.owner, self.name)
    }

    /// Asks GitHub one question about the repository and returns what it said of it.
    fn ask(&self, query: &str, mut variables: Value) -> Result<Value, String> {
        variables["owner"] = json!(self.owner);
        variables["name"] = json!(self.name);
        let response = host::request(&host::HttpRequest {
            method: "POST".into(),
            url: "https://api.github.com/graphql".into(),
            headers: alloc::vec![
                ("Authorization".into(), format!("Bearer {}", self.token)),
                ("Content-Type".into(), "application/json".into()),
                ("User-Agent".into(), "braino-github-source".into()),
            ],
            body: json!({"query": query, "variables": variables})
                .to_string()
                .into_bytes(),
        })?;
        if !(200..300).contains(&response.status) {
            return Err(format!("GitHub returned HTTP {}.", response.status));
        }
        let reply: Value =
            serde_json::from_slice(&response.body).map_err(|_| "Invalid GitHub response.")?;
        let repository = &reply["data"]["repository"];
        if let Some(errors) = reply["errors"].as_array() {
            let missing = repository.is_null() && errors.iter().any(|e| e["type"] == "NOT_FOUND");
            return Err(if missing {
                "GitHub could not find the repository, or the token cannot read it."
            } else {
                "GitHub rejected the request."
            }
            .into());
        }
        if !repository.is_object() {
            return Err("Invalid GitHub response.".into());
        }
        Ok(repository.clone())
    }

    /// What follows the discussions: the decision records, when a folder of them is set.
    fn after_discussions(&self) -> Option<String> {
        self.folder.as_ref().map(|_| "files".into())
    }
}

fn text<'a>(value: &'a Value, field: &str) -> Result<&'a str, String> {
    value[field]
        .as_str()
        .filter(|text| !text.is_empty())
        .ok_or_else(|| format!("Missing GitHub field: {field}"))
}

/// `**Status:** Open`, when GitHub names one.
fn fact(facts: &mut Vec<String>, label: &str, value: &str) {
    if !value.trim().is_empty() {
        facts.push(format!("**{label}:** {value}"));
    }
}

/// Whoever wrote it. GitHub shows a deleted account as ghost.
fn login(actor: &Value) -> &str {
    actor["login"].as_str().unwrap_or("ghost")
}

fn names(list: &Value, field: &str) -> String {
    let names = list["nodes"].as_array().into_iter().flatten();
    names
        .filter_map(|node| node[field].as_str())
        .collect::<Vec<_>>()
        .join(", ")
}

/// `Closed (not planned)` from GitHub's `CLOSED` and `NOT_PLANNED`.
fn status(issue: &Value) -> String {
    let mut status = issue["state"]
        .as_str()
        .unwrap_or_default()
        .to_ascii_lowercase();
    if let Some(first) = status.get_mut(..1) {
        first.make_ascii_uppercase();
    }
    if let Some(reason) = issue["stateReason"].as_str() {
        let reason = reason.to_ascii_lowercase().replace('_', " ");
        status.push_str(&format!(" ({reason})"));
    }
    status
}

/// One thing somebody said, under their name and when they said it.
fn remark(markdown: &mut String, remark: &Value) {
    let written = remark["createdAt"].as_str().unwrap_or_default();
    let body = remark["body"].as_str().unwrap_or_default().trim();
    markdown.push_str(&format!(
        "\n\n**{}** ({written}):\n\n{body}",
        login(&remark["author"])
    ));
}

/// The facts on one line, the body under them, then the answer and the first comments.
fn content(thread: &Value, facts: &[String]) -> String {
    let said = |value: &Value| {
        value["body"]
            .as_str()
            .is_some_and(|body| !body.trim().is_empty())
    };
    let mut markdown = facts.join(" · ");
    if said(thread) {
        markdown.push_str("\n\n");
        markdown.push_str(thread["body"].as_str().unwrap_or_default().trim());
    }
    if said(&thread["answer"]) {
        markdown.push_str("\n\n## Answer");
        remark(&mut markdown, &thread["answer"]);
    }
    let comments = thread["comments"]["nodes"].as_array();
    let fetched = comments.map_or(0, Vec::len) as u64;
    let mut comments = comments
        .into_iter()
        .flatten()
        .filter(|comment| said(comment))
        .peekable();
    if comments.peek().is_some() {
        markdown.push_str("\n\n## Comments");
    }
    for comment in comments {
        remark(&mut markdown, comment);
    }
    let total = thread["comments"]["totalCount"].as_u64().unwrap_or(fetched);
    if total > fetched {
        markdown.push_str(&format!("\n\n_The first {fetched} of {total} comments._"));
    }
    markdown
}

/// One issue or discussion as a document, titled `prefix` then its number.
fn document(
    thread: &Value,
    prefix: &str,
    facts: &[String],
    metadata: Value,
) -> Result<Value, String> {
    let number = thread["number"]
        .as_u64()
        .ok_or("Missing GitHub field: number")?;
    Ok(json!({
        "externalId": text(thread, "id")?,
        "title": format!("{prefix}#{number} {}", text(thread, "title")?),
        "content": content(thread, facts),
        "url": text(thread, "url")?,
        "updatedAt": text(thread, "updatedAt")?,
        "createdAt": text(thread, "createdAt")?,
        "metadata": metadata,
    }))
}

type Page = (Vec<Value>, Option<String>);

/// The documents of one page of a phase, and the cursor of its next page if it has one.
fn page(
    list: &Value,
    phase: &str,
    document: impl Fn(&Value) -> Result<Value, String>,
) -> Result<Page, String> {
    let nodes = list["nodes"].as_array().ok_or("Invalid GitHub response.")?;
    let documents = nodes.iter().map(document).collect::<Result<_, _>>()?;
    let page = &list["pageInfo"];
    let more = page["hasNextPage"]
        .as_bool()
        .ok_or("Missing GitHub pagination state.")?;
    let next = if more {
        Some(format!("{phase}:{}", text(page, "endCursor")?))
    } else {
        None
    };
    Ok((documents, next))
}

fn issues(source: &Source, after: Option<&str>) -> Result<Page, String> {
    let repository = source.ask(ISSUES, json!({"after": after}))?;
    let (documents, next) = page(&repository["issues"], "issues", |issue| {
        let mut facts = Vec::new();
        fact(&mut facts, "Status", &status(issue));
        fact(&mut facts, "Author", login(&issue["author"]));
        fact(
            &mut facts,
            "Assignees",
            &names(&issue["assignees"], "login"),
        );
        fact(&mut facts, "Labels", &names(&issue["labels"], "name"));
        let number = &issue["number"];
        let metadata = json!({"kind": "issue", "repository": source.slug(), "number": number, "state": issue["state"]});
        document(issue, "", &facts, metadata)
    })?;
    // Discussions are asked for only where the repository has them switched on.
    let next = next.or_else(|| {
        if repository["hasDiscussionsEnabled"] == true {
            Some("discussions".into())
        } else {
            source.after_discussions()
        }
    });
    Ok((documents, next))
}

fn discussions(source: &Source, after: Option<&str>) -> Result<Page, String> {
    let repository = source.ask(DISCUSSIONS, json!({"after": after}))?;
    let (documents, next) = page(&repository["discussions"], "discussions", |discussion| {
        let category = &discussion["category"]["name"];
        let mut facts = Vec::new();
        fact(
            &mut facts,
            "Category",
            category.as_str().unwrap_or_default(),
        );
        fact(&mut facts, "Author", login(&discussion["author"]));
        let number = &discussion["number"];
        let metadata = json!({"kind": "discussion", "repository": source.slug(), "number": number, "category": category});
        document(discussion, "Discussion ", &facts, metadata)
    })?;
    Ok((documents, next.or_else(|| source.after_discussions())))
}

/// A path as it stands in a GitHub address.
fn escaped(path: &str) -> String {
    let mut escaped = String::new();
    for byte in path.bytes() {
        if byte.is_ascii_alphanumeric() || b"-_.~/".contains(&byte) {
            escaped.push(char::from(byte));
        } else {
            escaped.push_str(&format!("%{byte:02X}"));
        }
    }
    escaped
}

/// One document for each markdown file directly inside the folder of decision records.
fn files(source: &Source) -> Result<Page, String> {
    let Some(folder) = &source.folder else {
        return Ok((Vec::new(), None));
    };
    let variables = json!({"expression": format!("HEAD:{folder}"), "path": folder});
    let repository = source.ask(FILES, variables)?;
    let entries = repository["object"]["entries"]
        .as_array()
        .ok_or("GitHub has no folder of decision records at the configured path.")?;
    let branch = &repository["defaultBranchRef"];
    let changed = text(&branch["target"]["history"]["nodes"][0], "committedDate")?;
    let home = format!(
        "{}/blob/{}",
        text(&repository, "url")?,
        escaped(text(branch, "name")?)
    );
    let id = text(&repository, "id")?;
    let mut documents = Vec::new();
    for entry in entries {
        // Only a file has text: folders, binaries and empty files are passed over.
        let (Some(name), Some(path), Some(markdown)) = (
            entry["name"].as_str(),
            entry["path"].as_str(),
            entry["object"]["text"]
                .as_str()
                .filter(|text| !text.trim().is_empty()),
        ) else {
            continue;
        };
        if !name.to_ascii_lowercase().ends_with(".md") {
            continue;
        }
        let heading = markdown.lines().find_map(|line| line.strip_prefix("# "));
        documents.push(json!({
            "externalId": format!("{id}:{path}"),
            "title": heading.map(str::trim).filter(|heading| !heading.is_empty()).unwrap_or(name),
            "content": markdown,
            "url": format!("{home}/{}", escaped(path)),
            "updatedAt": changed,
            "metadata": {"kind": "file", "repository": source.slug(), "path": path, "truncated": entry["object"]["isTruncated"]},
        }));
    }
    Ok((documents, None))
}

/// A sync walks the issues, then the discussions, then the decision records; the
/// cursor names the phase and, after a colon, GitHub's own cursor within it.
fn pull(input: Input) -> Result<String, String> {
    let source = Source::configured()?;
    let cursor = input.cursor.as_deref().unwrap_or("issues");
    let (phase, after) = cursor.split_once(':').unwrap_or((cursor, ""));
    let after = Some(after).filter(|after| !after.is_empty());
    let (documents, next) = match (phase, after) {
        ("issues", after) => issues(&source, after)?,
        ("discussions", after) => discussions(&source, after)?,
        ("files", None) => files(&source)?,
        _ => return Err("Invalid cursor.".into()),
    };
    Ok(json!({"documents": documents, "nextCursor": next}).to_string())
}

struct GitHub;
impl Guest for GitHub {
    fn invoke(capability: String, input_json: String) -> Result<String, String> {
        if capability != "source.pull" {
            return Err("Unsupported capability.".into());
        }
        pull(serde_json::from_str(&input_json).map_err(|_| "Invalid source.pull input.")?)
    }
}
export!(GitHub);
