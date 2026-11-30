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

const INVALID_SITE: &str = "Set the Atlassian site to a name like acme.atlassian.net.";

/// `acme`, `acme.atlassian.net` and `https://acme.atlassian.net/wiki/...` all
/// name the site `acme`. Only that one DNS label is kept, so every request
/// goes to a direct subdomain of atlassian.net and nowhere else.
fn site(configured: &str) -> Result<String, String> {
    let lower = configured.trim().to_ascii_lowercase();
    let host = lower
        .strip_prefix("https://")
        .or_else(|| lower.strip_prefix("http://"))
        .unwrap_or(&lower);
    let host = host.split('/').next().unwrap_or_default();
    let name = host.strip_suffix(".atlassian.net").unwrap_or(host);
    let label = !name.is_empty()
        && name.len() <= 63
        && !name.starts_with('-')
        && !name.ends_with('-')
        && name
            .bytes()
            .all(|byte| byte.is_ascii_lowercase() || byte.is_ascii_digit() || byte == b'-');
    if label {
        Ok(name.to_string())
    } else {
        Err(INVALID_SITE.into())
    }
}

fn base64(bytes: &[u8]) -> String {
    const ALPHABET: &[u8; 64] =
        b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut encoded = String::new();
    for chunk in bytes.chunks(3) {
        let group = chunk
            .iter()
            .enumerate()
            .fold(0u32, |group, (index, byte)| group | u32::from(*byte) << (16 - 8 * index));
        for position in 0..4 {
            if position <= chunk.len() {
                encoded.push(char::from(ALPHABET[(group >> (18 - 6 * position) & 63) as usize]));
            } else {
                encoded.push('=');
            }
        }
    }
    encoded
}

/// Percent-encodes everything but the unreserved characters of a URL.
fn encode(value: &str) -> String {
    let mut encoded = String::new();
    for byte in value.bytes() {
        if byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'.' | b'_' | b'~') {
            encoded.push(char::from(byte));
        } else {
            encoded.push_str(&format!("%{byte:02X}"));
        }
    }
    encoded
}

fn decode(value: &str) -> Option<String> {
    let bytes = value.as_bytes();
    let mut decoded = Vec::new();
    let mut index = 0;
    while index < bytes.len() {
        if bytes[index] == b'%' {
            let hex = value.get(index + 1..index + 3)?;
            if !hex.bytes().all(|byte| byte.is_ascii_hexdigit()) {
                return None;
            }
            decoded.push(u8::from_str_radix(hex, 16).ok()?);
            index += 3;
        } else {
            decoded.push(bytes[index]);
            index += 1;
        }
    }
    String::from_utf8(decoded).ok()
}

/// Confluence names the next page as a link. Only its cursor is kept: the
/// next request is rebuilt against the validated site, never read from here.
fn next_cursor(link: &str) -> Result<String, String> {
    let query = link.split_once('?').map(|(_, query)| query).unwrap_or_default();
    let query = query.split('#').next().unwrap_or_default();
    query
        .split('&')
        .find_map(|pair| pair.strip_prefix("cursor="))
        .and_then(decode)
        .filter(|cursor| !cursor.is_empty())
        .ok_or_else(|| "Missing Confluence pagination cursor.".into())
}

fn entity(rest: &str) -> Option<(char, &str)> {
    let end = rest.bytes().take(12).position(|byte| byte == b';')?;
    let name = &rest[1..end];
    let character = if let Some(number) = name.strip_prefix('#') {
        let code = match number.strip_prefix(['x', 'X']) {
            Some(hex) => u32::from_str_radix(hex, 16),
            None => number.parse(),
        };
        char::from_u32(code.ok()?).filter(|character| !character.is_control())?
    } else {
        match name {
            "amp" => '&',
            "lt" => '<',
            "gt" => '>',
            "quot" => '"',
            "apos" => '\'',
            "nbsp" => '\u{a0}',
            "ndash" => '–',
            "mdash" => '—',
            "hellip" => '…',
            "lsquo" => '‘',
            "rsquo" => '’',
            "ldquo" => '“',
            "rdquo" => '”',
            "laquo" => '«',
            "raquo" => '»',
            "bull" => '•',
            "middot" => '·',
            "larr" => '←',
            "rarr" => '→',
            "copy" => '©',
            "reg" => '®',
            "trade" => '™',
            "deg" => '°',
            "times" => '×',
            "euro" => '€',
            "pound" => '£',
            _ => return None,
        }
    };
    Some((character, &rest[end + 1..]))
}

struct Tag<'a> {
    name: String,
    closing: bool,
    empty: bool,
    attributes: &'a str,
}

/// Reads the tag `rest` starts with, or nothing when its `<` is only text.
/// A tag is at most 4 KB, so text that merely looks like tags stays cheap.
fn tag(rest: &str) -> Option<(Tag<'_>, &str)> {
    let name = rest.strip_prefix("</").or_else(|| rest.strip_prefix('<'))?;
    if !name.starts_with(|first: char| first.is_ascii_alphabetic()) {
        return None;
    }
    let mut quote = None;
    let mut end = None;
    for (index, byte) in rest.bytes().enumerate().skip(1).take(4096) {
        match quote {
            Some(open) if byte == open => quote = None,
            Some(_) => {}
            None if byte == b'"' || byte == b'\'' => quote = Some(byte),
            None if byte == b'<' => break,
            None if byte == b'>' => {
                end = Some(index);
                break;
            }
            None => {}
        }
    }
    let end = end?;
    let inner = &rest[1..end];
    let (closing, inner) = match inner.strip_prefix('/') {
        Some(inner) => (true, inner),
        None => (false, inner),
    };
    let (empty, inner) = match inner.strip_suffix('/') {
        Some(inner) => (true, inner),
        None => (false, inner),
    };
    let name_end = inner.find(char::is_whitespace).unwrap_or(inner.len());
    let name = inner[..name_end].to_ascii_lowercase();
    let attributes = &inner[name_end..];
    Some((Tag { name, closing, empty, attributes }, &rest[end + 1..]))
}

fn attribute(attributes: &str, name: &str) -> Option<String> {
    let mut rest = attributes;
    loop {
        let at = rest.find(name)?;
        let named = rest[..at].ends_with(char::is_whitespace);
        rest = &rest[at + name.len()..];
        if let Some(value) = rest.strip_prefix("=\"").filter(|_| named) {
            let mut value = value.split('"').next().unwrap_or_default();
            let mut decoded = String::new();
            while let Some(first) = value.chars().next() {
                let (character, after) = Some(value)
                    .filter(|_| first == '&')
                    .and_then(entity)
                    .unwrap_or((first, &value[first.len_utf8()..]));
                decoded.push(character);
                value = after;
            }
            return Some(decoded);
        }
    }
}

#[derive(Clone, Copy, PartialEq, PartialOrd)]
enum Gap {
    Nothing,
    Space,
    Line,
    Paragraph,
}

/// Reads Confluence's storage format (XHTML with `ac:` and `ri:` elements) as
/// light markdown: headings, paragraphs, list items and table cells each on
/// their own line, code fenced, every other tag dropped.
struct Reader {
    text: String,
    /// What separates the text so far from the next visible character.
    gap: Gap,
    /// A heading or list marker waiting for the text it introduces.
    marker: String,
    /// Each open list: whether it is numbered, and the items seen so far.
    lists: Vec<(bool, u32)>,
    cells: usize,
    /// The element whose contents are being left out, until it closes.
    skipped: Option<String>,
    code: bool,
    /// An open page link: where its text starts and the title it points to.
    link: Option<(usize, String)>,
}

impl Reader {
    fn gap(&mut self, gap: Gap) {
        if self.marker.is_empty() && gap > self.gap {
            self.gap = gap;
        }
    }

    /// A paragraph break, or a line break inside a table cell so that the
    /// cells of one row stay together.
    fn block(&mut self) {
        self.gap(if self.cells > 0 { Gap::Line } else { Gap::Paragraph });
    }

    fn begin(&mut self) {
        let gap = core::mem::replace(&mut self.gap, Gap::Nothing);
        if !self.text.is_empty() {
            self.text.push_str(match gap {
                Gap::Nothing => "",
                Gap::Space => " ",
                Gap::Line => "\n",
                Gap::Paragraph => "\n\n",
            });
        }
        self.text.push_str(&self.marker);
        self.marker.clear();
    }

    fn push(&mut self, character: char) {
        if character.is_whitespace() {
            self.gap(Gap::Space);
        } else {
            self.begin();
            self.text.push(character);
        }
    }

    fn words(&mut self, words: &str) {
        for character in words.chars() {
            self.push(character);
        }
    }

    fn fence(&mut self, code: &str) {
        self.block();
        self.begin();
        self.text.push_str("```\n");
        self.text.push_str(code.trim_matches('\n'));
        self.text.push_str("\n```");
        self.block();
    }

    fn target(&mut self, title: Option<String>) {
        if let (Some(link), Some(title)) = (&mut self.link, title) {
            link.1 = title;
        }
    }

    fn open(&mut self, name: &str, attributes: &str) {
        match name {
            "p" | "div" | "blockquote" | "pre" | "hr" | "ac:rich-text-body"
            | "ac:layout-section" | "ac:layout-cell" => self.block(),
            "table" | "tr" => self.gap(Gap::Paragraph),
            "br" => self.gap(Gap::Line),
            "h1" | "h2" | "h3" | "h4" | "h5" | "h6" => {
                self.block();
                self.marker = format!("{} ", "#".repeat(usize::from(name.as_bytes()[1] - b'0')));
            }
            "ul" | "ol" | "ac:task-list" => {
                if self.lists.is_empty() {
                    self.block();
                }
                self.lists.push((name == "ol", 0));
            }
            "li" | "ac:task" => {
                let depth = self.lists.len().max(1);
                let (numbered, item) = match self.lists.last_mut() {
                    Some(list) => {
                        list.1 += 1;
                        *list
                    }
                    None => (false, 1),
                };
                if item > 1 || depth > 1 {
                    self.gap = Gap::Line;
                } else {
                    self.block();
                }
                let indent = "  ".repeat(depth - 1);
                self.marker = if numbered {
                    format!("{indent}{item}. ")
                } else {
                    format!("{indent}- ")
                };
            }
            "td" | "th" => {
                self.cells += 1;
                self.gap(Gap::Line);
            }
            "time" => {
                if let Some(date) = attribute(attributes, "datetime") {
                    self.words(&date);
                }
            }
            "ac:link" => self.link = Some((self.text.len(), String::new())),
            "ri:page" | "ri:blog-post" => self.target(attribute(attributes, "ri:content-title")),
            "ri:attachment" => self.target(attribute(attributes, "ri:filename")),
            "ac:plain-text-body" => self.code = true,
            // A macro's settings are not prose, except the title it shows.
            "ac:parameter" if attribute(attributes, "ac:name").as_deref() != Some("title") => {
                self.skipped = Some(name.into());
            }
            "ac:task-id" | "ac:task-status" => self.skipped = Some(name.into()),
            _ => {}
        }
    }

    fn close(&mut self, name: &str) {
        match name {
            "p" | "div" | "blockquote" | "pre" | "hr" | "ac:rich-text-body"
            | "ac:layout-section" | "ac:layout-cell" => self.block(),
            "table" | "tr" => self.gap(Gap::Paragraph),
            "h1" | "h2" | "h3" | "h4" | "h5" | "h6" => {
                self.marker.clear();
                self.block();
            }
            "ul" | "ol" | "ac:task-list" => {
                self.lists.pop();
                if self.lists.is_empty() {
                    self.block();
                }
            }
            "li" | "ac:task" => {
                self.marker.clear();
                self.gap(Gap::Line);
            }
            "td" | "th" => {
                self.cells = self.cells.saturating_sub(1);
                self.gap(Gap::Line);
            }
            // A link with no text of its own reads as the page it points to.
            "ac:link" => {
                if let Some((start, title)) = self.link.take() {
                    if self.text.len() == start {
                        self.words(&title);
                    }
                }
            }
            "ac:plain-text-body" => self.code = false,
            "ac:parameter" => self.gap(Gap::Space),
            _ => {}
        }
    }

    fn element(&mut self, tag: &Tag<'_>) {
        if let Some(skipped) = &self.skipped {
            if tag.closing && tag.name == *skipped {
                self.skipped = None;
            }
            return;
        }
        if !tag.closing {
            self.open(&tag.name, tag.attributes);
        }
        if tag.closing || tag.empty {
            if self.skipped.as_deref() == Some(tag.name.as_str()) {
                self.skipped = None;
            } else {
                self.close(&tag.name);
            }
        }
    }
}

fn plain(storage: &str) -> String {
    let mut reader = Reader {
        text: String::new(),
        gap: Gap::Nothing,
        marker: String::new(),
        lists: Vec::new(),
        cells: 0,
        skipped: None,
        code: false,
        link: None,
    };
    let mut rest = storage;
    while let Some(first) = rest.chars().next() {
        if let Some(after) = rest.strip_prefix("<![CDATA[") {
            let (data, after) = after.split_once("]]>").unwrap_or((after, ""));
            rest = after;
            if reader.skipped.is_some() {
            } else if reader.code {
                reader.fence(data);
            } else {
                reader.words(data);
            }
            continue;
        }
        if let Some(after) = rest.strip_prefix("<!--") {
            rest = after.split_once("-->").map(|(_, after)| after).unwrap_or("");
            continue;
        }
        if let Some((tag, after)) = tag(rest) {
            rest = after;
            reader.element(&tag);
            continue;
        }
        if let Some((character, after)) = Some(rest).filter(|_| first == '&').and_then(entity) {
            rest = after;
            if reader.skipped.is_none() {
                reader.push(character);
            }
            continue;
        }
        let start = first.len_utf8();
        let end = rest[start..].find(['<', '&']).map_or(rest.len(), |at| at + start);
        if reader.skipped.is_none() {
            reader.words(&rest[..end]);
        }
        rest = &rest[end..];
    }
    reader.text
}

fn text<'a>(value: &'a Value, field: &str) -> Result<&'a str, String> {
    value[field]
        .as_str()
        .filter(|text| !text.is_empty())
        .ok_or_else(|| format!("Missing Confluence field: {field}"))
}

fn pull(input: Input) -> Result<String, String> {
    let site = site(&host::configuration("site").unwrap_or_default())?;
    let mut cql = String::from("type=page");
    if let Some(space) = host::configuration("space")
        .map(|space| space.trim().to_string())
        .filter(|space| !space.is_empty())
    {
        let key = space.len() <= 255
            && space.bytes().all(|byte| byte.is_ascii_alphanumeric() || byte == b'_');
        if !key {
            return Err("Invalid Confluence space key.".into());
        }
        cql.push_str(&format!(" AND space=\"{space}\""));
    }
    let email = host::secret("email")?;
    let token = host::secret("api_token")?;
    let login = format!("{}:{}", email.trim(), token.trim());

    // One search returns each page with its body, dates, space and web link.
    let mut url = format!(
        "https://{site}.atlassian.net/wiki/rest/api/content/search?cql={}&expand={}&limit=25",
        encode(&cql),
        encode("body.storage,version,space,history"),
    );
    if let Some(cursor) = &input.cursor {
        url.push_str("&cursor=");
        url.push_str(&encode(cursor));
    }
    let response = host::request(&host::HttpRequest {
        method: "GET".into(),
        url,
        headers: alloc::vec![
            ("Authorization".into(), format!("Basic {}", base64(login.as_bytes()))),
            ("Accept".into(), "application/json".into()),
        ],
        body: Vec::new(),
    })?;
    if !(200..300).contains(&response.status) {
        return Err(format!("Confluence returned HTTP {}.", response.status));
    }
    let reply: Value =
        serde_json::from_slice(&response.body).map_err(|_| "Invalid Confluence response.")?;
    let mut documents = Vec::new();
    for page in reply["results"].as_array().ok_or("Invalid Confluence results.")? {
        if page["type"] != "page" || page["status"] != "current" {
            continue;
        }
        let title = text(page, "title")?;
        let link = text(&page["_links"], "webui")?;
        if !link.starts_with('/') {
            return Err("Invalid Confluence page link.".into());
        }
        let body = plain(
            page["body"]["storage"]["value"]
                .as_str()
                .ok_or("Missing Confluence field: body")?,
        );
        let mut document = json!({
            "externalId": text(page, "id")?,
            "title": title,
            "content": if body.is_empty() { title } else { &body },
            "url": format!("https://{site}.atlassian.net/wiki{link}"),
            "updatedAt": text(&page["version"], "when")?,
            "metadata": {
                "space": page["space"]["key"],
                "spaceName": page["space"]["name"],
                "version": page["version"]["number"],
            },
        });
        if let Ok(created) = text(&page["history"], "createdDate") {
            document["createdAt"] = json!(created);
        }
        documents.push(document);
    }
    let next = match reply["_links"]["next"].as_str().filter(|link| !link.is_empty()) {
        Some(link) => Some(next_cursor(link)?),
        None => None,
    };
    Ok(json!({"documents": documents, "nextCursor": next}).to_string())
}

struct Confluence;
impl Guest for Confluence {
    fn invoke(capability: String, input_json: String) -> Result<String, String> {
        if capability != "source.pull" {
            return Err("Unsupported capability.".into());
        }
        pull(serde_json::from_str(&input_json).map_err(|_| "Invalid source.pull input.")?)
    }
}
export!(Confluence);
