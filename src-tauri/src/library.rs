use std::collections::HashSet;
use std::fs;
use std::path::{Path, PathBuf};

use chrono::Utc;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use uuid::Uuid;

use crate::error::{AppError, AppResult};
use crate::paths::inside;
use crate::project::{ensure_project, write_bytes_atomic};

fn default_true() -> bool {
    true
}

fn stamp() -> String {
    Utc::now().format("%Y-%m-%dT%H:%M:%SZ").to_string()
}

/// The file in Google Drive that a document came from.
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct DriveLink {
    pub id: String,
    /// When the file in Drive had last changed, as far as this document knows.
    pub changed: String,
    /// Tells whether the text was changed here since it came from Drive.
    #[serde(default)]
    sum: String,
}

fn sum(body: &str) -> String {
    let hash = Sha256::digest(body.trim().replace("\r\n", "\n").as_bytes());
    hash[..16]
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect()
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct LibraryDoc {
    pub id: String,
    pub slug: String,
    pub title: String,
    #[serde(default)]
    pub tags: Vec<String>,
    #[serde(default)]
    pub source_file_name: Option<String>,
    pub added: String,
    pub updated: String,
    #[serde(default = "default_true")]
    pub use_in_chat: bool,
    #[serde(default)]
    pub body: String,
    #[serde(default)]
    pub drive: Option<DriveLink>,
    /// The text was changed here since it came from Drive.
    #[serde(default)]
    pub edited: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct LibraryDocInput {
    pub title: String,
    #[serde(default)]
    pub tags: Vec<String>,
    #[serde(default)]
    pub source_file_name: Option<String>,
    #[serde(default = "default_true")]
    pub use_in_chat: bool,
    #[serde(default)]
    pub body: String,
    #[serde(default)]
    pub drive: Option<DriveLink>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct LibraryDocUpdate {
    #[serde(default)]
    pub title: Option<String>,
    #[serde(default)]
    pub tags: Option<Vec<String>>,
    #[serde(default)]
    pub use_in_chat: Option<bool>,
    #[serde(default)]
    pub body: Option<String>,
    /// With a body, the text now comes from Drive. Without one, this version of the file in Drive
    /// was seen and not taken.
    #[serde(default)]
    pub drive: Option<DriveLink>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
struct LibraryFrontMatter {
    id: String,
    title: String,
    #[serde(default)]
    tags: Vec<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    source_file_name: Option<String>,
    added: String,
    updated: String,
    #[serde(default = "default_true")]
    use_in_chat: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    drive: Option<DriveLink>,
}

pub fn index_body(doc: &LibraryDoc) -> String {
    if doc.tags.is_empty() {
        doc.body.clone()
    } else if doc.body.is_empty() {
        format!("Tags: {}", doc.tags.join(", "))
    } else {
        format!("{}\n\nTags: {}", doc.body, doc.tags.join(", "))
    }
}

pub fn list_library(root: &Path) -> AppResult<Vec<LibraryDoc>> {
    ensure_project(root)?;
    let dir = root.join("library");
    if !dir.is_dir() {
        return Ok(Vec::new());
    }
    let root_canon = root.canonicalize()?;
    let mut docs = Vec::new();
    for entry in fs::read_dir(&dir)? {
        let entry = entry?;
        let path = entry.path();
        if path.extension().and_then(|ext| ext.to_str()) != Some("md") {
            continue;
        }
        let meta = fs::symlink_metadata(&path)?;
        if meta.file_type().is_symlink() {
            let Ok(target) = fs::canonicalize(&path) else {
                continue;
            };
            if !target.starts_with(&root_canon) || !target.is_file() {
                continue;
            }
        } else if !meta.is_file() {
            continue;
        }
        if let Some(doc) = read_file_doc(&path) {
            docs.push(doc);
        }
    }
    docs.sort_by(|a, b| b.added.cmp(&a.added).then_with(|| a.title.cmp(&b.title)));
    Ok(docs)
}

pub fn read_library_doc(root: &Path, id: &str) -> AppResult<LibraryDoc> {
    let (_, doc) = find_library_file(root, id)?;
    Ok(doc)
}

pub fn create_library_doc(root: &Path, input: &LibraryDocInput) -> AppResult<LibraryDoc> {
    ensure_project(root)?;
    let title = input.title.trim();
    if title.is_empty() {
        return Err(AppError::new("Give the document a title."));
    }
    let dir = root.join("library");
    fs::create_dir_all(&dir)?;
    let taken = existing_slugs(&dir)?;
    let slug = slugify_title(title, &taken);
    safe_slug(&slug)?;
    let now = stamp();
    let doc = LibraryDoc {
        id: Uuid::new_v4().to_string(),
        slug: slug.clone(),
        title: title.to_string(),
        tags: normalize_tags(&input.tags),
        source_file_name: input
            .source_file_name
            .as_deref()
            .map(str::trim)
            .filter(|name| !name.is_empty())
            .map(ToOwned::to_owned),
        added: now.clone(),
        updated: now,
        use_in_chat: input.use_in_chat,
        body: input.body.clone(),
        drive: input.drive.clone().map(|link| DriveLink {
            sum: sum(&input.body),
            ..link
        }),
        edited: false,
    };
    let path = inside(root, &format!("library/{slug}.md"))?;
    write_library_file(&path, &doc)?;
    Ok(doc)
}

pub fn update_library_doc(
    root: &Path,
    id: &str,
    update: &LibraryDocUpdate,
) -> AppResult<LibraryDoc> {
    let (path, mut doc) = find_library_file(root, id)?;
    if let Some(title) = &update.title {
        let trimmed = title.trim();
        if trimmed.is_empty() {
            return Err(AppError::new("Give the document a title."));
        }
        doc.title = trimmed.to_string();
    }
    if let Some(tags) = &update.tags {
        doc.tags = normalize_tags(tags);
    }
    if let Some(use_in_chat) = update.use_in_chat {
        doc.use_in_chat = use_in_chat;
    }
    if let Some(body) = &update.body {
        doc.body = body.clone();
    }
    if let Some(link) = &update.drive {
        let known = match (&update.body, &doc.drive) {
            (None, Some(old)) => old.sum.clone(),
            _ => sum(&doc.body),
        };
        doc.drive = Some(DriveLink {
            sum: known,
            ..link.clone()
        });
    }
    doc.edited = was_edited(&doc);
    doc.updated = stamp();
    write_library_file(&path, &doc)?;
    Ok(doc)
}

fn was_edited(doc: &LibraryDoc) -> bool {
    doc.drive
        .as_ref()
        .is_some_and(|link| link.sum != sum(&doc.body))
}

pub fn delete_library_doc(root: &Path, id: &str) -> AppResult<()> {
    let (path, doc) = find_library_file(root, id)?;
    crate::trash::stash(
        root,
        &doc.id,
        "library",
        &doc.title,
        None,
        "Library",
        0,
        &format!("library/{}.md", doc.slug),
    )?;
    if path.exists() {
        fs::remove_file(path)?;
    }
    Ok(())
}

fn find_library_file(root: &Path, id: &str) -> AppResult<(PathBuf, LibraryDoc)> {
    ensure_project(root)?;
    let dir = root.join("library");
    if !dir.is_dir() {
        return Err(AppError::new(
            "That library document is not in the project.",
        ));
    }
    let root_canon = root.canonicalize()?;
    for entry in fs::read_dir(&dir)? {
        let entry = entry?;
        let path = entry.path();
        if path.extension().and_then(|ext| ext.to_str()) != Some("md") {
            continue;
        }
        let meta = fs::symlink_metadata(&path)?;
        if meta.file_type().is_symlink() {
            let Ok(target) = fs::canonicalize(&path) else {
                continue;
            };
            if !target.starts_with(&root_canon) || !target.is_file() {
                continue;
            }
        } else if !meta.is_file() {
            continue;
        }
        if let Some(doc) = read_file_doc(&path) {
            if doc.id == id {
                return Ok((path, doc));
            }
        }
    }
    Err(AppError::new(
        "That library document is not in the project.",
    ))
}

fn existing_slugs(dir: &Path) -> AppResult<HashSet<String>> {
    let mut slugs = HashSet::new();
    if !dir.is_dir() {
        return Ok(slugs);
    }
    for entry in fs::read_dir(dir)? {
        let entry = entry?;
        let path = entry.path();
        if path.extension().and_then(|ext| ext.to_str()) == Some("md") {
            if let Some(stem) = path.file_stem().and_then(|stem| stem.to_str()) {
                slugs.insert(stem.to_ascii_lowercase());
            }
        }
    }
    Ok(slugs)
}

fn normalize_tags(tags: &[String]) -> Vec<String> {
    let mut seen = HashSet::new();
    let mut out = Vec::new();
    for raw in tags {
        let trimmed = raw.trim();
        if trimmed.is_empty() {
            continue;
        }
        let key = trimmed.to_lowercase();
        if seen.insert(key) {
            out.push(trimmed.to_string());
        }
    }
    out
}

fn slugify_title(title: &str, taken: &HashSet<String>) -> String {
    let mut base = String::new();
    let mut last_dash = false;
    for ch in title.chars() {
        if ch.is_ascii_alphanumeric() {
            base.push(ch.to_ascii_lowercase());
            last_dash = false;
        } else if !last_dash && !base.is_empty() {
            base.push('-');
            last_dash = true;
        }
        if base.len() >= 64 {
            break;
        }
    }
    let base = base.trim_matches('-');
    let base = if base.is_empty() { "note" } else { base };
    if !taken.contains(base) {
        return base.to_string();
    }
    let mut suffix = 2u32;
    loop {
        let candidate = format!("{base}-{suffix}");
        if !taken.contains(&candidate) {
            return candidate;
        }
        suffix += 1;
    }
}

fn safe_slug(slug: &str) -> AppResult<()> {
    if slug.is_empty()
        || slug.len() > 80
        || !slug
            .chars()
            .all(|ch| ch.is_ascii_lowercase() || ch.is_ascii_digit() || ch == '-')
        || slug.starts_with('-')
        || slug.ends_with('-')
    {
        return Err(AppError::new("That title cannot name a library file."));
    }
    Ok(())
}

fn write_library_file(path: &Path, doc: &LibraryDoc) -> AppResult<()> {
    let front = LibraryFrontMatter {
        id: doc.id.clone(),
        title: doc.title.clone(),
        tags: doc.tags.clone(),
        source_file_name: doc.source_file_name.clone(),
        added: doc.added.clone(),
        updated: doc.updated.clone(),
        use_in_chat: doc.use_in_chat,
        drive: doc.drive.clone(),
    };
    let yaml = serde_yaml::to_string(&front)?;
    let body = doc.body.trim_end();
    let text = if body.is_empty() {
        format!("---\n{yaml}---\n")
    } else {
        format!("---\n{yaml}---\n{body}\n")
    };
    write_bytes_atomic(path, text.as_bytes())
}

fn read_file_doc(path: &Path) -> Option<LibraryDoc> {
    let slug = path.file_stem()?.to_str()?.to_string();
    let text = fs::read_to_string(path).ok()?;
    if let Some((yaml, raw_body)) = split_frontmatter(&text) {
        if let Ok(front) = serde_yaml::from_str::<LibraryFrontMatter>(yaml) {
            let body = raw_body.strip_suffix('\n').unwrap_or(raw_body);
            let body = body.strip_suffix('\r').unwrap_or(body).to_string();
            let mut doc = LibraryDoc {
                id: if front.id.is_empty() {
                    slug.clone()
                } else {
                    front.id
                },
                slug,
                title: if front.title.trim().is_empty() {
                    "Untitled note".into()
                } else {
                    front.title
                },
                tags: front.tags,
                source_file_name: front.source_file_name,
                added: front.added,
                updated: front.updated,
                use_in_chat: front.use_in_chat,
                body,
                drive: front.drive,
                edited: false,
            };
            doc.edited = was_edited(&doc);
            return Some(doc);
        }
    }
    let now = stamp();
    Some(LibraryDoc {
        id: slug.clone(),
        slug: slug.clone(),
        title: slug,
        tags: Vec::new(),
        source_file_name: None,
        added: now.clone(),
        updated: now,
        use_in_chat: true,
        body: text.trim_end().to_string(),
        drive: None,
        edited: false,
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
    use crate::project::{create_project, open_project, read_book, scan_index};

    #[test]
    fn round_trips_library_documents_and_keeps_them_out_of_manuscript() {
        let dir = tempfile::tempdir().unwrap();
        let project = create_project(dir.path(), "Harbor").unwrap();
        let root = PathBuf::from(&project.path);

        let created = create_library_doc(
            &root,
            &LibraryDocInput {
                title: "Magic System Guide".into(),
                tags: vec!["magic".into(), "rules".into(), "Magic".into()],
                source_file_name: Some("magic-guide.md".into()),
                use_in_chat: true,
                body: "# Tide Magic\n\nLanterns bind the tide.".into(),
                drive: None,
            },
        )
        .unwrap();
        assert_eq!(created.slug, "magic-system-guide");
        assert_eq!(created.tags, vec!["magic", "rules"]);
        assert!(created.use_in_chat);
        assert!(root.join("library/magic-system-guide.md").is_file());

        let duplicate = create_library_doc(
            &root,
            &LibraryDocInput {
                title: "Magic System Guide".into(),
                tags: vec![],
                source_file_name: None,
                use_in_chat: false,
                body: "Second copy.".into(),
                drive: None,
            },
        )
        .unwrap();
        assert_eq!(duplicate.slug, "magic-system-guide-2");
        assert!(!duplicate.use_in_chat);

        let listed = list_library(&root).unwrap();
        assert_eq!(listed.len(), 2);

        let updated = update_library_doc(
            &root,
            &created.id,
            &LibraryDocUpdate {
                title: Some("Harbor Magic Guide".into()),
                tags: Some(vec!["harbor".into(), "tide".into()]),
                use_in_chat: Some(false),
                body: Some("Updated notes.".into()),
                drive: None,
            },
        )
        .unwrap();
        assert_eq!(updated.title, "Harbor Magic Guide");
        assert_eq!(updated.tags, vec!["harbor", "tide"]);
        assert!(!updated.use_in_chat);
        assert_eq!(
            read_library_doc(&root, &created.id).unwrap().body,
            "Updated notes."
        );

        let reopened = open_project(&root).unwrap();
        assert_eq!(reopened.nodes.len(), 4);
        assert!(!reopened.nodes.iter().any(|n| n.kind == "library"));
        let book = reopened.nodes.iter().find(|n| n.kind == "book").unwrap();
        let exported = read_book(&root, &book.id).unwrap();
        assert_eq!(exported.chapters.len(), 1);

        let dump = scan_index(&root).unwrap();
        let indexed = dump
            .documents
            .iter()
            .find(|doc| doc.id == created.id)
            .unwrap();
        assert_eq!(indexed.kind, "library");
        assert_eq!(indexed.word_count, 0);
        assert!(indexed.body.contains("Updated notes."));

        delete_library_doc(&root, &created.id).unwrap();
        assert!(read_library_doc(&root, &created.id).is_err());
        assert_eq!(list_library(&root).unwrap().len(), 1);
    }

    #[test]
    fn a_document_from_drive_knows_when_it_was_changed_here() {
        let dir = tempfile::tempdir().unwrap();
        let project = create_project(dir.path(), "Harbor").unwrap();
        let root = PathBuf::from(&project.path);
        let link = |changed: &str| {
            Some(DriveLink {
                id: "1aB".into(),
                changed: changed.into(),
                ..DriveLink::default()
            })
        };
        let made = create_library_doc(
            &root,
            &LibraryDocInput {
                title: "Tides".into(),
                tags: vec![],
                source_file_name: Some("Tides.docx".into()),
                use_in_chat: true,
                body: "High at noon.\n".into(),
                drive: link("monday"),
            },
        )
        .unwrap();
        let change = |update: serde_json::Value| {
            let update = serde_json::from_value(update).unwrap();
            update_library_doc(&root, &made.id, &update).unwrap();
            read_library_doc(&root, &made.id).unwrap()
        };
        assert!(!read_library_doc(&root, &made.id).unwrap().edited);
        assert!(!change(serde_json::json!({ "title": "The tides" })).edited);
        assert!(change(serde_json::json!({ "body": "High at one." })).edited);
        // Drive's newer version was seen and left there, so the text here is still the writer's.
        let kept = change(serde_json::json!({ "drive": { "id": "1aB", "changed": "tuesday" } }));
        assert!(kept.edited);
        assert_eq!(kept.drive.unwrap().changed, "tuesday");
        let taken = change(serde_json::json!({
            "body": "High at two.",
            "drive": { "id": "1aB", "changed": "wednesday" }
        }));
        assert!(!taken.edited);
        assert_eq!(taken.body, "High at two.");
    }
}
