use std::fs;
use std::path::{Path, PathBuf};

use chrono::Utc;
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::error::{AppError, AppResult};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct TrashItem {
    pub id: String,
    pub node_id: String,
    pub kind: String,
    pub title: String,
    pub parent_id: Option<String>,
    pub parent_title: String,
    pub order: i64,
    pub deleted_at: String,
    pub relative_path: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
struct TrashIndex {
    items: Vec<TrashItem>,
}

fn trash_root(root: &Path) -> PathBuf {
    root.join(".joy").join("trash")
}

fn index_path(root: &Path) -> PathBuf {
    trash_root(root).join("index.json")
}

fn item_dir(root: &Path, id: &str) -> PathBuf {
    trash_root(root).join(id)
}

fn read_index(root: &Path) -> AppResult<TrashIndex> {
    let path = index_path(root);
    if !path.exists() {
        return Ok(TrashIndex { items: Vec::new() });
    }
    let text = fs::read_to_string(path)?;
    match serde_json::from_str(&text) {
        Ok(index) => Ok(index),
        Err(_) => Ok(TrashIndex { items: Vec::new() }),
    }
}

fn write_index(root: &Path, index: &TrashIndex) -> AppResult<()> {
    let path = index_path(root);
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)?;
    }
    fs::write(path, serde_json::to_string_pretty(index)?)?;
    Ok(())
}

pub(crate) fn safe_rel(rel: &str) -> AppResult<PathBuf> {
    if rel.is_empty()
        || rel.starts_with('/')
        || rel.starts_with('\\')
        || rel
            .split(['/', '\\'])
            .any(|part| part == ".." || part == ".joy")
    {
        return Err(AppError::new(
            "The trash record has a path Joy will not restore.",
        ));
    }
    Ok(PathBuf::from(rel))
}

fn copy_tree(from: &Path, to: &Path) -> AppResult<()> {
    let meta = fs::symlink_metadata(from)?;
    if meta.file_type().is_symlink() {
        return Ok(());
    }
    if meta.is_dir() {
        fs::create_dir_all(to)?;
        for entry in fs::read_dir(from)? {
            let entry = entry?;
            copy_tree(&entry.path(), &to.join(entry.file_name()))?;
        }
    } else if meta.is_file() {
        if let Some(parent) = to.parent() {
            fs::create_dir_all(parent)?;
        }
        fs::copy(from, to)?;
    }
    Ok(())
}

fn copy_file(from: &Path, to: &Path) -> AppResult<()> {
    if !from.exists() {
        return Ok(());
    }
    if let Some(parent) = to.parent() {
        fs::create_dir_all(parent)?;
    }
    fs::copy(from, to)?;
    Ok(())
}

/// Copies a scene, chapter, book, canon entry, map, or library document
/// into `.joy/trash/` before the live copy is removed.
pub fn stash(
    root: &Path,
    node_id: &str,
    kind: &str,
    title: &str,
    parent_id: Option<String>,
    parent_title: &str,
    order: i64,
    relative_path: &str,
) -> AppResult<()> {
    if !matches!(
        kind,
        "scene" | "chapter" | "book" | "canon" | "map" | "library"
    ) {
        return Ok(());
    }
    let rel = safe_rel(relative_path)?;
    let id = Uuid::new_v4().to_string();
    let files = item_dir(root, &id).join("files");
    if kind == "scene" {
        let source = root.join(&rel);
        let dest = files.join(&rel);
        copy_file(&source, &dest)?;
        let parent = source.parent().unwrap_or(root);
        let dest_parent = dest.parent().unwrap_or(&files);
        for name in [format!("{node_id}.yjs"), format!("{node_id}.notes.json")] {
            copy_file(&parent.join(&name), &dest_parent.join(&name))?;
        }
        let snaps = parent.join("snapshots").join(node_id);
        if snaps.exists() {
            copy_tree(&snaps, &dest_parent.join("snapshots").join(node_id))?;
        }
    } else if kind == "canon" || kind == "library" {
        let source = root.join(&rel);
        let dest = files.join(&rel);
        copy_file(&source, &dest)?;
        if kind == "canon" {
            copy_file(&source.with_extension("yjs"), &dest.with_extension("yjs"))?;
        }
    } else if kind == "map" {
        copy_tree(&root.join(&rel), &files.join(&rel))?;
    } else if let Some(dir) = rel.parent() {
        copy_tree(&root.join(dir), &files.join(dir))?;
    }
    let item = TrashItem {
        id,
        node_id: node_id.to_string(),
        kind: kind.to_string(),
        title: title.to_string(),
        parent_id,
        parent_title: parent_title.to_string(),
        order,
        deleted_at: Utc::now().format("%Y-%m-%dT%H:%M:%SZ").to_string(),
        relative_path: relative_path.to_string(),
    };
    let mut index = read_index(root)?;
    index.items.push(item);
    write_index(root, &index)
}

pub fn list(root: &Path) -> AppResult<Vec<TrashItem>> {
    Ok(read_index(root)?.items)
}

pub fn read_item(root: &Path, trash_id: &str) -> AppResult<TrashItem> {
    read_index(root)?
        .items
        .into_iter()
        .find(|item| item.id == trash_id)
        .ok_or_else(|| AppError::new("That is not in the trash."))
}

pub fn copy_back(root: &Path, item: &TrashItem) -> AppResult<()> {
    let files = item_dir(root, &item.id).join("files");
    if !files.exists() {
        return Err(AppError::new("The trashed files are missing."));
    }
    for entry in fs::read_dir(&files)? {
        let entry = entry?;
        copy_tree(&entry.path(), &root.join(entry.file_name()))?;
    }
    Ok(())
}

pub fn forget(root: &Path, trash_id: &str) -> AppResult<()> {
    let mut index = read_index(root)?;
    index.items.retain(|item| item.id != trash_id);
    write_index(root, &index)?;
    let dir = item_dir(root, trash_id);
    if dir.exists() {
        fs::remove_dir_all(dir)?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use std::path::PathBuf;

    use base64::{Engine, engine::general_purpose::STANDARD};

    use crate::model::MarginNote;
    use crate::project::{
        create_project, delete_node, list_trash, read_scene, read_snapshot, restore_all_trash,
        restore_trash, take_snapshot, write_scene,
    };

    fn scene_id(nodes: &[crate::model::NodeMeta]) -> String {
        nodes
            .iter()
            .find(|node| node.kind == "scene")
            .unwrap()
            .id
            .clone()
    }

    #[test]
    fn trashing_a_scene_keeps_its_text_notes_and_snapshot() {
        let dir = tempfile::tempdir().unwrap();
        let project = create_project(dir.path(), "Trash").unwrap();
        let id = scene_id(&project.nodes);
        let root = PathBuf::from(&project.path);
        let note = MarginNote {
            id: "note-1".into(),
            quote: "harbor".into(),
            body: "Which harbor?".into(),
            created: "2026-01-01T00:00:00Z".into(),
        };
        write_scene(
            &root,
            &id,
            "The harbor was quiet.",
            4,
            Some(&STANDARD.encode(b"yjs-bytes")),
            &[note],
        )
        .unwrap();
        let snap = take_snapshot(&root, &id, "Before the cut").unwrap();
        let left = delete_node(&root, &id).unwrap();
        assert!(left.iter().all(|node| node.id != id));
        let trashed = list_trash(&root).unwrap();
        assert_eq!(trashed.len(), 1);
        assert_eq!(trashed[0].node_id, id);
        assert_eq!(trashed[0].kind, "scene");
        let back = restore_trash(&root, &trashed[0].id).unwrap();
        assert!(back.iter().any(|node| node.id == id));
        let scene = read_scene(&root, &id).unwrap();
        assert_eq!(scene.body, "The harbor was quiet.");
        assert_eq!(scene.notes.len(), 1);
        assert!(scene.yjs_base64.is_some());
        let (_, before) = read_snapshot(&root, &snap.id).unwrap();
        assert_eq!(before, "The harbor was quiet.");
        assert!(list_trash(&root).unwrap().is_empty());
    }

    #[test]
    fn restoring_a_chapter_brings_its_scene_back() {
        let dir = tempfile::tempdir().unwrap();
        let project = create_project(dir.path(), "Chapters").unwrap();
        let scene = scene_id(&project.nodes);
        let chapter = project
            .nodes
            .iter()
            .find(|node| node.kind == "chapter")
            .unwrap()
            .id
            .clone();
        let root = PathBuf::from(&project.path);
        write_scene(&root, &scene, "A whole chapter.", 3, None, &[]).unwrap();
        delete_node(&root, &chapter).unwrap();
        assert!(
            list_trash(&root)
                .unwrap()
                .iter()
                .any(|item| item.node_id == chapter)
        );
        let back = restore_all_trash(&root).unwrap();
        assert!(back.iter().any(|node| node.id == scene));
        assert_eq!(read_scene(&root, &scene).unwrap().body, "A whole chapter.");
    }
}
