//! Blank Slate: free-writing sessions and the idea bank.
//!
//! Sessions are Markdown with YAML front matter under `slate/sessions/<id>.md`.
//! The idea bank is `slate/ideas.json`. Neither is part of a series, so they never
//! show in the binder, the manuscript index, word counts or exports.

use std::fs;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

use crate::error::{AppError, AppResult};
use crate::paths::inside;
use crate::project::{ensure_project, write_bytes_atomic};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct SlateStar {
    pub id: String,
    pub quote: String,
    #[serde(default)]
    pub created: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct SlateSprint {
    pub started: String,
    pub minutes: u32,
    #[serde(default)]
    pub words: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct SlateSession {
    pub id: String,
    pub title: String,
    pub created: String,
    pub updated: String,
    #[serde(default)]
    pub words: i64,
    #[serde(default)]
    pub stars: Vec<SlateStar>,
    #[serde(default)]
    pub sprints: Vec<SlateSprint>,
    #[serde(default)]
    pub body: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
struct SessionFrontMatter {
    id: String,
    title: String,
    created: String,
    updated: String,
    #[serde(default)]
    words: i64,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    stars: Vec<SlateStar>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    sprints: Vec<SlateSprint>,
}

fn safe_id(id: &str) -> AppResult<()> {
    if id.is_empty()
        || id.len() > 80
        || !id
            .chars()
            .all(|ch| ch.is_ascii_alphanumeric() || ch == '-' || ch == '_')
    {
        return Err(AppError::new("That session id is not valid."));
    }
    Ok(())
}

fn session_path(root: &Path, id: &str) -> AppResult<PathBuf> {
    safe_id(id)?;
    inside(root, &format!("slate/sessions/{id}.md"))
}

pub fn list_slate_sessions(root: &Path) -> AppResult<Vec<SlateSession>> {
    ensure_project(root)?;
    let dir = root.join("slate/sessions");
    if !dir.is_dir() {
        return Ok(Vec::new());
    }
    let mut sessions = Vec::new();
    for entry in fs::read_dir(&dir)? {
        let entry = entry?;
        let path = entry.path();
        if path.extension().and_then(|ext| ext.to_str()) != Some("md") {
            continue;
        }
        // Only plain files written here. A link could point outside the project.
        let meta = fs::symlink_metadata(&path)?;
        if !meta.is_file() {
            continue;
        }
        if let Some(session) = read_session_file(&path) {
            sessions.push(session);
        }
    }
    sessions.sort_by(|a, b| {
        b.created
            .cmp(&a.created)
            .then_with(|| a.title.cmp(&b.title))
    });
    Ok(sessions)
}

pub fn write_slate_session(root: &Path, session: &SlateSession) -> AppResult<()> {
    ensure_project(root)?;
    let path = session_path(root, &session.id)?;
    let front = SessionFrontMatter {
        id: session.id.clone(),
        title: session.title.clone(),
        created: session.created.clone(),
        updated: session.updated.clone(),
        words: session.words,
        stars: session.stars.clone(),
        sprints: session.sprints.clone(),
    };
    let yaml = serde_yaml::to_string(&front)?;
    let body = session.body.trim_end();
    let text = if body.is_empty() {
        format!("---\n{yaml}---\n")
    } else {
        format!("---\n{yaml}---\n{body}\n")
    };
    write_bytes_atomic(&path, text.as_bytes())
}

pub fn delete_slate_session(root: &Path, id: &str) -> AppResult<()> {
    ensure_project(root)?;
    let path = session_path(root, id)?;
    if path.is_file() {
        fs::remove_file(path)?;
    }
    Ok(())
}

pub fn load_idea_bank(root: &Path) -> AppResult<serde_json::Value> {
    ensure_project(root)?;
    let path = root.join("slate/ideas.json");
    if !path.is_file() {
        return Ok(serde_json::json!({ "ideas": [] }));
    }
    let text = fs::read_to_string(path)?;
    let value: serde_json::Value = serde_json::from_str(&text)?;
    if !value
        .get("ideas")
        .map(|ideas| ideas.is_array())
        .unwrap_or(false)
    {
        return Err(AppError::new("The idea bank file is not readable."));
    }
    Ok(value)
}

pub fn write_idea_bank(root: &Path, bank: &serde_json::Value) -> AppResult<()> {
    ensure_project(root)?;
    if !bank
        .get("ideas")
        .map(|ideas| ideas.is_array())
        .unwrap_or(false)
    {
        return Err(AppError::new("The idea bank needs a list of ideas."));
    }
    let path = inside(root, "slate/ideas.json")?;
    write_bytes_atomic(&path, serde_json::to_string_pretty(bank)?.as_bytes())
}

fn read_session_file(path: &Path) -> Option<SlateSession> {
    let stem = path.file_stem()?.to_str()?.to_string();
    let text = fs::read_to_string(path).ok()?;
    if let Some((yaml, raw_body)) = split_frontmatter(&text) {
        if let Ok(front) = serde_yaml::from_str::<SessionFrontMatter>(yaml) {
            let body = raw_body.strip_suffix('\n').unwrap_or(raw_body);
            let body = body.strip_suffix('\r').unwrap_or(body).to_string();
            return Some(SlateSession {
                id: if front.id.is_empty() { stem } else { front.id },
                title: front.title,
                created: front.created,
                updated: front.updated,
                words: front.words,
                stars: front.stars,
                sprints: front.sprints,
                body,
            });
        }
    }
    // A file dropped in by hand still shows, so nothing written here is lost.
    let modified = fs::metadata(path)
        .and_then(|meta| meta.modified())
        .ok()
        .map(|time| {
            chrono::DateTime::<chrono::Utc>::from(time)
                .format("%Y-%m-%dT%H:%M:%SZ")
                .to_string()
        })
        .unwrap_or_default();
    Some(SlateSession {
        id: stem.clone(),
        title: stem,
        created: modified.clone(),
        updated: modified,
        words: 0,
        stars: Vec::new(),
        sprints: Vec::new(),
        body: text.trim_end().to_string(),
    })
}

fn split_frontmatter(text: &str) -> Option<(&str, &str)> {
    let text = text.strip_prefix('\u{feff}').unwrap_or(text);
    let rest = text
        .strip_prefix("---\n")
        .or_else(|| text.strip_prefix("---\r\n"))?;
    let mut offset = 0;
    for line in rest.split_inclusive('\n') {
        if line.trim_end_matches(['\n', '\r']) == "---" {
            return Some((&rest[..offset], &rest[offset + line.len()..]));
        }
        offset += line.len();
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::project::{create_project, read_book};

    fn session(id: &str, body: &str) -> SlateSession {
        SlateSession {
            id: id.into(),
            title: "Sun, Dec 6, 2026, 2:15 PM".into(),
            created: "2026-12-06T21:15:00Z".into(),
            updated: "2026-12-06T21:20:00Z".into(),
            words: 9,
            stars: vec![SlateStar {
                id: "star-1".into(),
                quote: "The river kept\nits own counsel.".into(),
                created: "2026-12-06T21:18:00Z".into(),
            }],
            sprints: vec![SlateSprint {
                started: "2026-12-06T21:15:00Z".into(),
                minutes: 10,
                words: 9,
            }],
            body: body.into(),
        }
    }

    #[test]
    fn round_trips_sessions_outside_the_manuscript() {
        let dir = tempfile::tempdir().unwrap();
        let project = create_project(dir.path(), "Harbor").unwrap();
        let root = PathBuf::from(&project.path);

        let body = "A rider at dusk.\n\n--- new idea ---\n\nThe river kept\nits own counsel.";
        write_slate_session(&root, &session("s-1", body)).unwrap();
        assert!(root.join("slate/sessions/s-1.md").is_file());

        let listed = list_slate_sessions(&root).unwrap();
        assert_eq!(listed.len(), 1);
        assert_eq!(listed[0], session("s-1", body));

        // The first book is untouched: sessions are not chapters.
        let book_id = project
            .nodes
            .iter()
            .find(|node| node.kind == "book")
            .unwrap()
            .id
            .clone();
        let book = read_book(&root, &book_id).unwrap();
        assert!(book.chapters.iter().all(|chapter| {
            chapter
                .scenes
                .iter()
                .all(|scene| !scene.body.contains("rider"))
        }));

        delete_slate_session(&root, "s-1").unwrap();
        assert!(list_slate_sessions(&root).unwrap().is_empty());
    }

    #[test]
    fn rejects_ids_that_leave_the_folder() {
        let dir = tempfile::tempdir().unwrap();
        let project = create_project(dir.path(), "Harbor").unwrap();
        let root = PathBuf::from(&project.path);
        assert!(write_slate_session(&root, &session("../escape", "x")).is_err());
        assert!(write_slate_session(&root, &session("", "x")).is_err());
        assert!(delete_slate_session(&root, "a/b").is_err());
    }

    #[test]
    fn keeps_the_idea_bank_as_json() {
        let dir = tempfile::tempdir().unwrap();
        let project = create_project(dir.path(), "Harbor").unwrap();
        let root = PathBuf::from(&project.path);
        assert_eq!(
            load_idea_bank(&root).unwrap(),
            serde_json::json!({ "ideas": [] })
        );
        let bank = serde_json::json!({ "ideas": [{ "id": "i-1", "kind": "scene", "title": "Dusk", "body": "A rider at dusk." }] });
        write_idea_bank(&root, &bank).unwrap();
        assert_eq!(load_idea_bank(&root).unwrap(), bank);
        assert!(write_idea_bank(&root, &serde_json::json!({ "nope": 1 })).is_err());
    }

    #[test]
    fn reads_a_hand_written_session_without_front_matter() {
        let dir = tempfile::tempdir().unwrap();
        let project = create_project(dir.path(), "Harbor").unwrap();
        let root = PathBuf::from(&project.path);
        fs::create_dir_all(root.join("slate/sessions")).unwrap();
        fs::write(root.join("slate/sessions/loose.md"), "Just words.\n").unwrap();
        let listed = list_slate_sessions(&root).unwrap();
        assert_eq!(listed.len(), 1);
        assert_eq!(listed[0].id, "loose");
        assert_eq!(listed[0].body, "Just words.");
    }
}
