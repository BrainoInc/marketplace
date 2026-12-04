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

// A meeting's sentences run long and a reply may hold 8 MB, so pages stay small.
const PAGE: u64 = 5;

// One page of meetings, newest first, each with its summary and what was said.
const TRANSCRIPTS: &str = "query Transcripts($limit: Int, $skip: Int) { transcripts(limit: $limit, skip: $skip) { id title dateString date duration transcript_url organizer_email participants is_live summary { overview shorthand_bullet action_items keywords } sentences { speaker_name text } } }";

// The summary parts kept, in reading order: heading, Fireflies field, and what
// joins the items when Fireflies sends a list.
const SUMMARY: [(&str, &str, &str); 4] = [
    ("Overview", "overview", "\n"),
    ("Notes", "shorthand_bullet", "\n"),
    ("Action items", "action_items", "\n"),
    ("Keywords", "keywords", ", "),
];

fn text<'a>(value: &'a Value, field: &str) -> Result<&'a str, String> {
    value[field]
        .as_str()
        .filter(|text| !text.is_empty())
        .ok_or_else(|| format!("Missing Fireflies field: {field}"))
}

/// A string, or a list of strings joined into one; empty when Fireflies has neither.
fn words(value: &Value, separator: &str) -> String {
    match value {
        Value::String(text) => text.trim().to_string(),
        Value::Array(items) => items
            .iter()
            .filter_map(|item| item.as_str().map(str::trim).filter(|item| !item.is_empty()))
            .collect::<Vec<_>>()
            .join(separator),
        _ => String::new(),
    }
}

/// Milliseconds since 1970 as an ISO 8601 UTC instant.
fn iso(milliseconds: u64) -> String {
    let (days, rest) = (milliseconds / 86_400_000, milliseconds % 86_400_000);
    // Days to a calendar date, counting in 400-year eras that start on 1 March
    // so the leap day falls last (Howard Hinnant's civil_from_days).
    let shifted = days + 719_468;
    let day_of_era = shifted % 146_097;
    let year_of_era =
        (day_of_era - day_of_era / 1_460 + day_of_era / 36_524 - day_of_era / 146_096) / 365;
    let day_of_year = day_of_era - (365 * year_of_era + year_of_era / 4 - year_of_era / 100);
    let months_from_march = (5 * day_of_year + 2) / 153;
    let day = day_of_year - (153 * months_from_march + 2) / 5 + 1;
    let month = if months_from_march < 10 { months_from_march + 3 } else { months_from_march - 9 };
    let year = year_of_era + shifted / 146_097 * 400 + u64::from(month <= 2);
    format!(
        "{year:04}-{month:02}-{day:02}T{:02}:{:02}:{:02}.{:03}Z",
        rest / 3_600_000,
        rest / 60_000 % 60,
        rest / 1_000 % 60,
        rest % 1_000,
    )
}

/// When the meeting was held: Fireflies' ISO 8601 string, or its milliseconds
/// since 1970 written as one.
fn held(transcript: &Value) -> Result<String, String> {
    if let Ok(date) = text(transcript, "dateString") {
        return Ok(date.to_string());
    }
    transcript["date"]
        .as_f64()
        .filter(|milliseconds| milliseconds.is_finite() && *milliseconds >= 0.0)
        .map(|milliseconds| iso(milliseconds as u64))
        .ok_or_else(|| "Missing Fireflies field: date".to_string())
}

/// `**Ada:** …` paragraphs, one per turn: consecutive sentences by the same
/// speaker read as one.
fn spoken(sentences: &Value) -> String {
    let mut turns: Vec<String> = Vec::new();
    let mut last = None;
    for sentence in sentences.as_array().into_iter().flatten() {
        let said = words(&sentence["text"], " ");
        if said.is_empty() {
            continue;
        }
        let speaker = sentence["speaker_name"]
            .as_str()
            .map(str::trim)
            .filter(|name| !name.is_empty())
            .unwrap_or("Unknown speaker");
        match turns.last_mut() {
            Some(turn) if last == Some(speaker) => {
                turn.push(' ');
                turn.push_str(&said);
            }
            _ => turns.push(format!("**{speaker}:** {said}")),
        }
        last = Some(speaker);
    }
    turns.join("\n\n")
}

/// The meeting as markdown: its facts, the summary Fireflies wrote, then the
/// transcript. `None` when Fireflies has neither a summary nor a transcript.
fn content(transcript: &Value, date: &str) -> Option<String> {
    let mut sections = Vec::new();
    for (heading, field, separator) in SUMMARY {
        let body = words(&transcript["summary"][field], separator);
        if !body.is_empty() {
            sections.push(format!("## {heading}\n\n{body}"));
        }
    }
    let turns = spoken(&transcript["sentences"]);
    if !turns.is_empty() {
        sections.push(format!("## Transcript\n\n{turns}"));
    }
    if sections.is_empty() {
        return None;
    }
    let mut facts = alloc::vec![format!("**Date:** {date}")];
    if let Some(minutes) = transcript["duration"].as_f64().filter(|minutes| *minutes > 0.0) {
        facts.push(format!("**Duration:** {} min", ((minutes + 0.5) as u64).max(1)));
    }
    for (label, field) in [("Organizer", "organizer_email"), ("Participants", "participants")] {
        let value = words(&transcript[field], ", ");
        if !value.is_empty() {
            facts.push(format!("**{label}:** {value}"));
        }
    }
    sections.insert(0, facts.join(" · "));
    Some(sections.join("\n\n"))
}

/// Fireflies' action items as who owes what: a `**Name**` line names who owes
/// the items under it, and a trailing timestamp like "(12:40)" is dropped.
fn action_items(value: &Value) -> Vec<(Option<String>, String)> {
    let mut owner = None;
    let mut items = Vec::new();
    for line in words(value, "\n").lines() {
        let line = line.trim();
        if line.len() > 4 && line.starts_with("**") && line.ends_with("**") {
            let name = line[2..line.len() - 2].trim();
            owner = (!name.is_empty()).then(|| name.to_string());
            continue;
        }
        let mut what = line.trim_start_matches(['-', '•', '*']).trim();
        if let Some(open) = what.rfind('(') {
            let stamp = &what[open + 1..];
            if stamp.ends_with(')')
                && stamp[..stamp.len() - 1].chars().all(|c| c.is_ascii_digit() || c == ':')
            {
                what = what[..open].trim_end();
            }
        }
        if !what.is_empty() {
            items.push((owner.clone(), what.to_string()));
        }
    }
    items
}

fn pull(input: Input) -> Result<String, String> {
    let key = host::secret("api_key")?;
    // The cursor is how many meetings earlier calls have already read.
    let skip = match input.cursor {
        Some(cursor) => cursor.parse::<u64>().map_err(|_| "Invalid Fireflies cursor.")?,
        None => 0,
    };
    let query = json!({"query": TRANSCRIPTS, "variables": {"limit": PAGE, "skip": skip}});
    let response = host::request(&host::HttpRequest {
        method: "POST".into(),
        url: "https://api.fireflies.ai/graphql".into(),
        headers: alloc::vec![
            ("Authorization".into(), format!("Bearer {key}")),
            ("Content-Type".into(), "application/json".into()),
        ],
        body: query.to_string().into_bytes(),
    })?;
    if !(200..300).contains(&response.status) {
        return Err(format!("Fireflies returned HTTP {}.", response.status));
    }
    let reply: Value =
        serde_json::from_slice(&response.body).map_err(|_| "Invalid Fireflies response.")?;
    if reply["errors"].is_array() {
        return Err("Fireflies rejected the request.".into());
    }
    let transcripts = reply["data"]["transcripts"]
        .as_array()
        .ok_or("Invalid Fireflies transcripts.")?;
    let mut documents = Vec::new();
    for transcript in transcripts {
        // A meeting still under way has only captions so far; a later sync
        // imports it whole.
        if transcript["is_live"] == true {
            continue;
        }
        let title = words(&transcript["title"], " ");
        let title = if title.is_empty() { "Untitled meeting" } else { &title };
        let date = held(transcript)?;
        let body = content(transcript, &date);
        let id = text(transcript, "id")?;
        let url = text(transcript, "transcript_url")?;
        documents.push(json!({
            "externalId": id,
            "title": title,
            "content": body.as_deref().unwrap_or(title),
            "url": url,
            "updatedAt": date,
            "createdAt": date,
            "metadata": {
                "organizer": transcript["organizer_email"],
                "participants": transcript["participants"],
                "durationMinutes": transcript["duration"],
            },
            // A collection that keeps typed records stores this as a Meeting.
            "record": {
                "type": "meeting",
                "fields": {
                    "organizer": transcript["organizer_email"],
                    "participants": transcript["participants"],
                    "duration_minutes": transcript["duration"],
                },
            },
        }));
        // Each action item is a record of its own, derived from its meeting.
        for (number, (owner, what)) in action_items(&transcript["summary"]["action_items"])
            .into_iter()
            .enumerate()
        {
            let number = number + 1;
            documents.push(json!({
                "externalId": format!("{id}#action-{number}"),
                "title": what,
                "content": match &owner {
                    Some(owner) => format!("{owner}: {what}"),
                    None => what.clone(),
                },
                "url": format!("{url}#action-{number}"),
                "updatedAt": date,
                "createdAt": date,
                "record": {
                    "type": "action_item",
                    "fields": { "assignee": owner },
                    "links": [{ "relation": "derived_from", "to": id }],
                },
            }));
        }
    }
    // A full page may have more behind it; a short one is the end.
    let next = (transcripts.len() as u64 >= PAGE).then(|| (skip + PAGE).to_string());
    Ok(json!({"documents": documents, "nextCursor": next}).to_string())
}

struct Fireflies;
impl Guest for Fireflies {
    fn invoke(capability: String, input_json: String) -> Result<String, String> {
        if capability != "source.pull" {
            return Err("Unsupported capability.".into());
        }
        pull(serde_json::from_str(&input_json).map_err(|_| "Invalid source.pull input.")?)
    }
}
export!(Fireflies);
