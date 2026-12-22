use std::collections::BTreeMap;
use std::fs;
use std::path::Path;

use serde::{Deserialize, Serialize};

use crate::error::{AppError, AppResult};
use crate::project::ensure_project;

const FIELD_LIMIT: usize = 8_000;
/// A book proposal or a film treatment runs to thousands of words.
const LONG_LIMIT: usize = 60_000;

fn yes() -> bool {
    true
}

fn letter() -> String {
    "letter".into()
}

fn hash_mark() -> String {
    "#".into()
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Default)]
#[serde(rename_all = "camelCase")]
pub struct BookCompile {
    #[serde(default)]
    pub preset: String,
    #[serde(default)]
    pub pen_name: String,
    #[serde(default)]
    pub dedication: String,
    #[serde(default)]
    pub copyright: String,
    #[serde(default)]
    pub acknowledgments: String,
    #[serde(default)]
    pub about: String,
    #[serde(default)]
    pub also_by: String,
    /// What the writer sends out to sell the book. Never printed in it.
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub blurb: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub synopsis: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub query: String,
    #[serde(default)]
    pub trim: String,
    #[serde(default)]
    pub bleed: bool,
    #[serde(default)]
    pub custom_width: f64,
    #[serde(default)]
    pub custom_height: f64,
    #[serde(default)]
    pub interior: String,
    /// How the pages look. `readDesign` in src/data/bookDesign.ts checks every part of it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub design: Option<serde_json::Map<String, serde_json::Value>>,
    #[serde(default)]
    pub body_font: String,
    #[serde(default)]
    pub heading_font: String,
    #[serde(default = "yes")]
    pub scene_breaks: bool,
    #[serde(default = "yes")]
    pub chapter_headings: bool,
    #[serde(default = "yes")]
    pub front_matter: bool,
    /// Chapter synopses are planning notes. They are printed only when asked for.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub synopses: bool,
    /// Put margin notes in a Word file as comments.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub note_comments: bool,
    /// Scripts only: how to reach the writer, and whether acts are named on the page.
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub contact: String,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub acts: bool,
    #[serde(default = "letter")]
    pub page: String,
    #[serde(default = "hash_mark")]
    pub scene_break_mark: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Default)]
#[serde(rename_all = "camelCase")]
pub struct CompileFile {
    #[serde(default)]
    pub books: BTreeMap<String, BookCompile>,
}

pub fn load_compile(root: &Path) -> AppResult<CompileFile> {
    ensure_project(root)?;
    let path = root.join(".joy").join("compile.json");
    Ok(normalize(crate::store::read_json_or_default(&path)?))
}

pub fn write_compile(root: &Path, file: &CompileFile) -> AppResult<CompileFile> {
    ensure_project(root)?;
    let file = normalize(file.clone());
    let path = root.join(".joy").join("compile.json");
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)?;
    }
    let text = serde_json::to_string_pretty(&file)?;
    if text.len() > 512 * 1024 {
        return Err(AppError::new("The compile pages are too large to store."));
    }
    crate::store::write_atomic(&path, text.as_bytes())?;
    Ok(file)
}

/// Keep in step with BOOK_TYPEFACES in src/data/bookFonts.ts.
fn book_font(value: &str) -> String {
    match value {
        "literata" | "courier-prime" | "eb-garamond" | "libre-baskerville" | "crimson-pro"
        | "source-serif-4" | "alegreya" | "source-sans-3" | "dejavu" => value.to_string(),
        _ => String::new(),
    }
}

fn clip(value: &str) -> String {
    value.chars().take(FIELD_LIMIT).collect()
}

fn normalize(file: CompileFile) -> CompileFile {
    let mut books = BTreeMap::new();
    for (id, book) in file.books {
        let id = id.trim();
        if id.is_empty() {
            continue;
        }
        let preset = match book.preset.as_str() {
            "submission" | "ebook" | "print" => book.preset,
            _ => String::new(),
        };
        let page = if book.page == "trade" {
            "trade".to_string()
        } else {
            "letter".to_string()
        };
        let mark = {
            let trimmed = clip(book.scene_break_mark.trim());
            if trimmed.is_empty() {
                "#".to_string()
            } else {
                trimmed.chars().take(12).collect()
            }
        };
        let next = BookCompile {
            preset,
            pen_name: clip(book.pen_name.trim()),
            dedication: clip(&book.dedication),
            copyright: clip(&book.copyright),
            acknowledgments: clip(&book.acknowledgments),
            about: clip(&book.about),
            also_by: clip(&book.also_by),
            blurb: clip(&book.blurb),
            synopsis: book.synopsis.chars().take(LONG_LIMIT).collect(),
            query: clip(&book.query),
            trim: match book.trim.as_str() {
                "5x8" | "5.25x8" | "5.5x8.5" | "6x9" | "custom" => book.trim,
                _ => String::new(),
            },
            bleed: book.bleed,
            custom_width: if book.custom_width.is_finite() && book.custom_width > 0.0 {
                book.custom_width.min(20.0)
            } else {
                0.0
            },
            custom_height: if book.custom_height.is_finite() && book.custom_height > 0.0 {
                book.custom_height.min(20.0)
            } else {
                0.0
            },
            interior: match book.interior.as_str() {
                "plain" | "novel" | "compact" | "large" => book.interior,
                _ => String::new(),
            },
            design: book.design.filter(|design| design.len() <= 40),
            body_font: book_font(&book.body_font),
            heading_font: book_font(&book.heading_font),
            scene_breaks: book.scene_breaks,
            chapter_headings: book.chapter_headings,
            front_matter: book.front_matter,
            synopses: book.synopses,
            note_comments: book.note_comments,
            contact: clip(&book.contact),
            acts: book.acts,
            page,
            scene_break_mark: mark,
        };
        let blank = next.preset.is_empty()
            && next.design.is_none()
            && !next.synopses
            && !next.note_comments
            && next.contact.trim().is_empty()
            && !next.acts
            && next.pen_name.is_empty()
            && next.dedication.trim().is_empty()
            && next.copyright.trim().is_empty()
            && next.acknowledgments.trim().is_empty()
            && next.about.trim().is_empty()
            && next.also_by.trim().is_empty()
            && next.blurb.trim().is_empty()
            && next.synopsis.trim().is_empty()
            && next.query.trim().is_empty()
            && next.trim.is_empty()
            && !next.bleed
            && (next.interior.is_empty() || next.interior == "plain")
            && (next.body_font.is_empty() || next.body_font == "literata")
            && (next.heading_font.is_empty() || next.heading_font == "source-sans-3")
            && next.scene_breaks
            && next.chapter_headings
            && next.front_matter
            && next.page == "letter"
            && next.scene_break_mark == "#";
        if !blank {
            books.insert(id.to_string(), next);
        }
    }
    CompileFile { books }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::project::create_project;
    use std::path::PathBuf;

    #[test]
    fn stores_front_and_back_pages_for_a_book() {
        let dir = tempfile::tempdir().unwrap();
        let project = create_project(dir.path(), "Compile").unwrap();
        let root = PathBuf::from(&project.path);
        assert!(load_compile(&root).unwrap().books.is_empty());
        let mut file = CompileFile::default();
        file.books.insert(
            "book-1".into(),
            BookCompile {
                preset: "not-a-preset".into(),
                synopses: false,
                note_comments: true,
                contact: "ada@example.com".into(),
                acts: true,
                pen_name: " A. Writer ".into(),
                dedication: "For Ada.".into(),
                copyright: "Copyright 2026.".into(),
                acknowledgments: String::new(),
                about: "Lives by the harbor.".into(),
                also_by: String::new(),
                blurb: "A harbor. A theft.".into(),
                synopsis: String::new(),
                query: String::new(),
                trim: String::new(),
                bleed: false,
                custom_width: 0.0,
                custom_height: 0.0,
                interior: String::new(),
                design: serde_json::json!({ "bodySize": 11.5 }).as_object().cloned(),
                body_font: "alegreya".into(),
                heading_font: "Comic Sans".into(),
                scene_breaks: true,
                chapter_headings: true,
                front_matter: true,
                page: "letter".into(),
                scene_break_mark: "#".into(),
            },
        );
        write_compile(&root, &file).unwrap();
        let loaded = load_compile(&root).unwrap();
        let book = loaded.books.get("book-1").unwrap();
        assert_eq!(book.preset, "");
        assert_eq!(book.pen_name, "A. Writer");
        assert_eq!(book.dedication, "For Ada.");
        assert_eq!(book.blurb, "A harbor. A theft.");
        assert_eq!(book.body_font, "alegreya");
        assert_eq!(book.heading_font, "");
        assert_eq!(book.design.as_ref().unwrap()["bodySize"], 11.5);
        assert!(root.join(".joy").join("compile.json").is_file());
    }
}
