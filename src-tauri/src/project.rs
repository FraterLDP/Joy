use std::collections::HashSet;
use std::fs;
use std::path::{Path, PathBuf};

use base64::{Engine, engine::general_purpose::STANDARD};
use chrono::Utc;
use uuid::Uuid;

use crate::error::{AppError, AppResult};
use crate::frontmatter::{self, compose};
use crate::model::*;
use crate::paths::inside;

#[derive(Clone)]
pub(crate) struct Stored {
    pub(crate) front: FrontMatter,
    pub(crate) body: String,
}

/// The first book of a new project. Matches the binder, which names the next one "Book 2".
pub const FIRST_BOOK_TITLE: &str = "Book 1";

pub fn create_project(parent: &Path, name: &str) -> AppResult<OpenedProject> {
    let name = clean_name(name)?;
    if !parent.is_dir() {
        return Err(AppError::new("Choose a folder to put the project in."));
    }
    let root = parent.join(&name);
    if root.exists() {
        let empty = fs::read_dir(&root)?.next().is_none();
        if !empty {
            return Err(AppError::new(
                "A folder with that name is already there and is not empty.",
            ));
        }
    }
    fs::create_dir_all(&root)?;
    for extra in ["canon", "maps", "timelines", "assets", "library", ".joy"] {
        fs::create_dir_all(root.join(extra))?;
    }

    let now = stamp();
    let project_id = Uuid::new_v4().to_string();
    let series_id = Uuid::new_v4().to_string();
    let book_id = Uuid::new_v4().to_string();
    let chapter_id = Uuid::new_v4().to_string();
    let scene_id = Uuid::new_v4().to_string();

    let manifest = Manifest {
        format_version: FORMAT_VERSION,
        id: project_id,
        name: name.clone(),
        created: now.clone(),
        updated: now.clone(),
        features: Features::default(),
        session_goal_words: 500,
        ai: ProjectAi::default(),
        dictionary: Vec::new(),
        spelling: String::new(),
        form: String::new(),
    };
    write_manifest(&root, &manifest)?;

    let docs = vec![
        blank(&series_id, "series", &name, None, 0, &now),
        // The series carries the project name; the first book gets its own so the
        // binder does not list the same name twice.
        blank(
            &book_id,
            "book",
            FIRST_BOOK_TITLE,
            Some(series_id.clone()),
            0,
            &now,
        ),
        blank(
            &chapter_id,
            "chapter",
            "Chapter 1",
            Some(book_id.clone()),
            0,
            &now,
        ),
        blank(&scene_id, "scene", "Scene 1", Some(chapter_id), 0, &now),
    ];
    for doc in &docs {
        let rel = canonical_rel(&docs, &doc.front.id)?;
        write_stored(&root, &rel, doc)?;
    }
    write_ui(
        &root,
        &UiState {
            last_scene_id: Some(scene_id),
        },
    )?;
    opened(&root)
}

pub fn open_project(root: &Path) -> AppResult<OpenedProject> {
    ensure_project(root)?;
    fs::create_dir_all(root.join(".joy"))?;
    let notices = crate::copies::settle(root)?;
    Ok(OpenedProject {
        notices,
        ..opened(root)?
    })
}

pub fn update_project(root: &Path, update: ProjectUpdate) -> AppResult<Manifest> {
    ensure_project(root)?;
    let mut manifest = read_manifest(root)?;
    if let Some(name) = update.name {
        manifest.name = clean_name(&name)?;
    }
    if let Some(features) = update.features {
        manifest.features = features;
    }
    if let Some(goal) = update.session_goal_words {
        manifest.session_goal_words = goal.clamp(1, 100_000);
    }
    if let Some(ai) = update.ai {
        manifest.ai = ai;
    }
    if let Some(dictionary) = update.dictionary {
        let mut seen = HashSet::new();
        let mut clean = Vec::new();
        for raw in dictionary {
            let trimmed = raw.trim();
            if trimmed.is_empty() {
                continue;
            }
            let key = trimmed.replace('’', "'").to_lowercase();
            if seen.insert(key) {
                clean.push(trimmed.to_string());
            }
        }
        manifest.dictionary = clean;
    }
    if let Some(spelling) = update.spelling {
        manifest.spelling = match spelling.as_str() {
            "american" | "british" => spelling,
            _ => String::new(),
        };
    }
    if let Some(form) = update.form {
        manifest.form = match form.as_str() {
            "memoir" | "nonfiction" | "stories" | "script" => form,
            _ => String::new(),
        };
    }
    manifest.updated = stamp();
    write_manifest(root, &manifest)?;
    if let Some(scene_id) = update.last_scene_id {
        let value = if scene_id.is_empty() {
            None
        } else {
            Some(scene_id)
        };
        write_ui(
            root,
            &UiState {
                last_scene_id: value,
            },
        )?;
    }
    Ok(manifest)
}

pub fn scan_index(root: &Path) -> AppResult<IndexDump> {
    ensure_project(root)?;
    let docs = scan_docs(root)?;
    let mut documents = Vec::new();
    let mut notes = Vec::new();
    let mut snapshots = Vec::new();
    for doc in &docs {
        let rel = canonical_rel(&docs, &doc.front.id).unwrap_or_default();
        if is_tree_kind(&doc.front.kind) || doc.front.kind == "canon" {
            documents.push(IndexDocument {
                id: doc.front.id.clone(),
                kind: doc.front.kind.clone(),
                title: doc.front.title.clone(),
                parent_id: doc.front.parent.clone(),
                path: rel.clone(),
                order_index: doc.front.order,
                word_count: doc.front.words,
                updated_at: doc.front.updated.clone(),
                body: indexed_body(doc),
            });
        }
        if doc.front.kind == "scene" {
            for note in read_notes(root, &docs, &doc.front.id)? {
                notes.push(IndexNote {
                    id: note.id,
                    scene_id: doc.front.id.clone(),
                    quote: note.quote,
                    body: note.body,
                    created_at: note.created,
                });
            }
        }
        if doc.front.kind == "snapshot" {
            let scene_id = doc.front.scene.clone().unwrap_or_default();
            snapshots.push(IndexSnapshot {
                id: doc.front.id.clone(),
                scene_id,
                label: doc.front.label.clone().unwrap_or_else(|| "Snapshot".into()),
                path: rel,
                word_count: doc.front.words,
                created_at: doc.front.created.clone(),
            });
        }
    }
    for doc in crate::library::list_library(root)? {
        documents.push(IndexDocument {
            id: doc.id.clone(),
            kind: "library".into(),
            title: doc.title.clone(),
            parent_id: None,
            path: format!("library/{}.md", doc.slug),
            order_index: 0,
            word_count: 0,
            updated_at: doc.updated.clone(),
            body: crate::library::index_body(&doc),
        });
    }
    documents.sort_by(|a, b| a.order_index.cmp(&b.order_index));
    Ok(IndexDump {
        documents,
        notes,
        snapshots,
    })
}

pub fn read_scene(root: &Path, id: &str) -> AppResult<SceneContent> {
    let docs = scan_docs(root)?;
    let doc = find(&docs, id)?;
    if doc.front.kind != "scene" {
        return Err(AppError::new("That item is not a scene."));
    }
    let rel = canonical_rel(&docs, id)?;
    let yjs_path = sidecar(root, &rel, id, "yjs");
    let yjs_base64 = if yjs_path.is_file() {
        Some(STANDARD.encode(fs::read(yjs_path)?))
    } else {
        None
    };
    Ok(SceneContent {
        id: id.to_string(),
        body: doc.body.clone(),
        yjs_base64,
        notes: read_notes(root, &docs, id)?,
        snapshots: snapshot_metas(&docs, id),
        synopsis: clean_optional(doc.front.synopsis.as_deref()),
        status: clean_optional(doc.front.status.as_deref()),
        labels: clean_labels(&doc.front.labels),
    })
}

pub fn list_scene_meta(root: &Path) -> AppResult<Vec<SceneMetaCard>> {
    let docs = scan_docs(root)?;
    Ok(docs
        .iter()
        .filter(|doc| doc.front.kind == "scene")
        .map(|doc| SceneMetaCard {
            id: doc.front.id.clone(),
            synopsis: clean_optional(doc.front.synopsis.as_deref()),
            status: clean_optional(doc.front.status.as_deref()),
            labels: clean_labels(&doc.front.labels),
        })
        .collect())
}

pub fn write_scene_meta(
    root: &Path,
    id: &str,
    synopsis: &str,
    status: &str,
    labels: &[String],
) -> AppResult<SceneContent> {
    let mut docs = scan_docs(root)?;
    let rel = canonical_rel(&docs, id)?;
    let doc = find_mut(&mut docs, id)?;
    if doc.front.kind != "scene" {
        return Err(AppError::new("That item is not a scene."));
    }
    doc.front.synopsis = optional_text(synopsis);
    doc.front.status = optional_text(status);
    doc.front.labels = clean_labels(labels);
    doc.front.updated = stamp();
    write_stored(root, &rel, doc)?;
    read_scene(root, id)
}

pub fn read_chapter_body(root: &Path, id: &str) -> AppResult<String> {
    let docs = scan_docs(root)?;
    let doc = find(&docs, id)?;
    if doc.front.kind != "chapter" {
        return Err(AppError::new("That item is not a chapter."));
    }
    Ok(doc.body.clone())
}

pub fn write_chapter_body(root: &Path, id: &str, body: &str) -> AppResult<String> {
    let mut docs = scan_docs(root)?;
    let rel = canonical_rel(&docs, id)?;
    let doc = find_mut(&mut docs, id)?;
    if doc.front.kind != "chapter" {
        return Err(AppError::new("That item is not a chapter."));
    }
    doc.body = body.trim().to_string();
    doc.front.updated = stamp();
    let stored = doc.body.clone();
    write_stored(root, &rel, doc)?;
    Ok(stored)
}

fn optional_text(value: &str) -> Option<String> {
    let trimmed = value.trim();
    if trimmed.is_empty() {
        None
    } else {
        Some(trimmed.to_string())
    }
}

fn clean_optional(value: Option<&str>) -> String {
    value.unwrap_or("").trim().to_string()
}

fn clean_labels(labels: &[String]) -> Vec<String> {
    let mut seen = std::collections::HashSet::new();
    let mut cleaned = Vec::new();
    for label in labels {
        let trimmed = label.trim();
        if trimmed.is_empty() {
            continue;
        }
        let key = trimmed.to_lowercase();
        if seen.insert(key) {
            cleaned.push(trimmed.to_string());
        }
    }
    cleaned
}

fn indexed_body(doc: &Stored) -> String {
    if doc.front.kind != "scene" {
        return doc.body.clone();
    }
    let mut extra = Vec::new();
    if let Some(synopsis) = doc
        .front
        .synopsis
        .as_ref()
        .map(|item| item.trim())
        .filter(|item| !item.is_empty())
    {
        extra.push(synopsis.to_string());
    }
    if let Some(status) = doc
        .front
        .status
        .as_ref()
        .map(|item| item.trim())
        .filter(|item| !item.is_empty())
    {
        extra.push(status.to_string());
    }
    for label in clean_labels(&doc.front.labels) {
        extra.push(label);
    }
    if extra.is_empty() {
        doc.body.clone()
    } else if doc.body.is_empty() {
        extra.join("\n")
    } else {
        format!("{}\n\n{}", doc.body, extra.join("\n"))
    }
}

pub fn write_scene(
    root: &Path,
    id: &str,
    body: &str,
    words: u32,
    yjs_base64: Option<&str>,
    notes: &[MarginNote],
) -> AppResult<()> {
    let mut docs = scan_docs(root)?;
    let rel = canonical_rel(&docs, id)?;
    let doc = find_mut(&mut docs, id)?;
    if doc.front.kind != "scene" {
        return Err(AppError::new("That item is not a scene."));
    }
    doc.body = body.to_string();
    doc.front.words = words;
    doc.front.updated = stamp();
    let front = doc.front.clone();
    let stored_body = doc.body.clone();
    write_at(root, &rel, &front, &stored_body)?;
    if let Some(encoded) = yjs_base64 {
        let bytes = STANDARD
            .decode(encoded.trim())
            .map_err(|_| AppError::new("The editor state could not be saved."))?;
        let path = sidecar(root, &rel, id, "yjs");
        write_bytes_atomic(&path, &bytes)?;
    }
    write_notes_file(root, &rel, id, notes)?;
    touch_manifest(root)?;
    Ok(())
}

/// Saves the editor's text. `known` holds the bodies the editor believes are on disk. When the
/// file holds something else, it was changed outside Joy, so that text is kept as a version first.
pub fn save_scene(
    root: &Path,
    id: &str,
    body: &str,
    words: u32,
    yjs_base64: Option<&str>,
    notes: &[MarginNote],
    known: Option<&[String]>,
) -> AppResult<Option<SnapshotMeta>> {
    let mut kept = None;
    if let Some(known) = known {
        let on_disk = find(&scan_docs(root)?, id)?.body.clone();
        let expected =
            same_text(&on_disk, body) || known.iter().any(|item| same_text(&on_disk, item));
        if !expected && !on_disk.trim().is_empty() {
            kept = Some(snapshot_text(root, id, &on_disk, "Changed outside Joy")?);
        }
    }
    write_scene(root, id, body, words, yjs_base64, notes)?;
    Ok(kept)
}

/// Line endings and blank space at either end are not a change to the prose.
fn same_text(left: &str, right: &str) -> bool {
    left.replace("\r\n", "\n").trim() == right.replace("\r\n", "\n").trim()
}

/// Replaces a scene's text from outside the editor, such as an accepted revision.
/// Takes a snapshot first so the writer can go back, and drops the editor state so
/// the editor rebuilds itself from the new text.
pub fn replace_scene_text(
    root: &Path,
    id: &str,
    body: &str,
    words: u32,
    notes: &[MarginNote],
    label: &str,
) -> AppResult<SceneContent> {
    take_snapshot(root, id, label)?;
    write_scene(root, id, body, words, None, notes)?;
    let rel = canonical_rel(&scan_docs(root)?, id)?;
    let yjs = sidecar(root, &rel, id, "yjs");
    if yjs.exists() {
        fs::remove_file(yjs)?;
    }
    read_scene(root, id)
}

pub fn create_node(
    root: &Path,
    parent_id: Option<String>,
    kind: &str,
    title: &str,
) -> AppResult<NodeMeta> {
    if !is_tree_kind(kind) || kind == "snapshot" {
        return Err(AppError::new("That kind of item cannot be created."));
    }
    let title = clean_name(title)?;
    let mut docs = scan_docs(root)?;
    validate_parent(&docs, kind, parent_id.as_deref())?;
    let order = docs
        .iter()
        .filter(|doc| doc.front.kind == kind && doc.front.parent == parent_id)
        .map(|doc| doc.front.order)
        .max()
        .unwrap_or(-1)
        + 1;
    let now = stamp();
    let id = Uuid::new_v4().to_string();
    docs.push(blank(&id, kind, &title, parent_id, order, &now));
    let rel = canonical_rel(&docs, &id)?;
    let doc = docs.last().expect("node just pushed");
    write_stored(root, &rel, doc)?;
    touch_manifest(root)?;
    Ok(to_meta(doc, &rel))
}

pub fn rename_node(root: &Path, id: &str, title: &str) -> AppResult<NodeMeta> {
    let title = clean_name(title)?;
    let mut docs = scan_docs(root)?;
    let rel = canonical_rel(&docs, id)?;
    let doc = find_mut(&mut docs, id)?;
    if !is_tree_kind(&doc.front.kind) {
        return Err(AppError::new("That item cannot be renamed."));
    }
    doc.front.title = title;
    doc.front.updated = stamp();
    let meta = to_meta(doc, &rel);
    write_stored(root, &rel, doc)?;
    Ok(meta)
}

pub fn move_node(
    root: &Path,
    id: &str,
    new_parent: Option<String>,
    ordered_ids: &[String],
) -> AppResult<Vec<NodeMeta>> {
    let mut docs = scan_docs(root)?;
    let kind = find(&docs, id)?.front.kind.clone();
    if !is_tree_kind(&kind) {
        return Err(AppError::new("That item cannot be moved."));
    }
    if kind == "series" && new_parent.is_some() {
        return Err(AppError::new("A series stays at the top of the project."));
    }
    validate_parent(&docs, &kind, new_parent.as_deref())?;
    if ordered_ids.iter().any(|item| find(&docs, item).is_err()) {
        return Err(AppError::new(
            "The new order names an item that is not in the project.",
        ));
    }
    let old_parent = find(&docs, id)?.front.parent.clone();
    let old_rel = canonical_rel(&docs, id)?;

    {
        let doc = find_mut(&mut docs, id)?;
        doc.front.parent = new_parent.clone();
        doc.front.updated = stamp();
    }
    for (index, item) in ordered_ids.iter().enumerate() {
        let doc = find_mut(&mut docs, item)?;
        if doc.front.kind != kind {
            return Err(AppError::new("Reorder only items of the same kind."));
        }
        if item != id && doc.front.parent != new_parent {
            return Err(AppError::new("Those items do not share a parent."));
        }
        doc.front.order = index as i64;
    }
    if old_parent != new_parent {
        let mut left: Vec<String> = docs
            .iter()
            .filter(|doc| {
                doc.front.kind == kind && doc.front.parent == old_parent && doc.front.id != id
            })
            .map(|doc| doc.front.id.clone())
            .collect();
        left.sort_by_key(|item| find(&docs, item).map(|doc| doc.front.order).unwrap_or(0));
        for (index, item) in left.into_iter().enumerate() {
            find_mut(&mut docs, &item)?.front.order = index as i64;
        }
    }

    let new_rel = canonical_rel(&docs, id)?;
    if kind == "scene" {
        move_scene_files(root, &old_rel, &new_rel, id)?;
    } else if old_rel != new_rel {
        move_container(root, &old_rel, &new_rel)?;
    }

    let mut dirty: HashSet<String> = ordered_ids.iter().cloned().collect();
    dirty.insert(id.to_string());
    if old_parent != new_parent {
        for doc in &docs {
            if doc.front.kind == kind && doc.front.parent == old_parent {
                dirty.insert(doc.front.id.clone());
            }
        }
    }
    for item in dirty {
        let rel = canonical_rel(&docs, &item)?;
        let doc = find(&docs, &item)?.clone();
        write_stored(root, &rel, &doc)?;
    }
    Ok(tree_nodes(&docs))
}

pub fn delete_node(root: &Path, id: &str) -> AppResult<Vec<NodeMeta>> {
    let docs = scan_docs(root)?;
    let doc = find(&docs, id)?;
    if !is_tree_kind(&doc.front.kind) {
        return Err(AppError::new("That item cannot be deleted."));
    }
    let rel = canonical_rel(&docs, id)?;
    let kind = doc.front.kind.clone();
    let parent = doc.front.parent.clone();
    let parent_title = parent
        .as_ref()
        .and_then(|parent_id| find(&docs, parent_id).ok())
        .map(|parent_doc| parent_doc.front.title.clone())
        .unwrap_or_default();
    let title = doc.front.title.clone();
    let order = doc.front.order;
    crate::trash::stash(
        root,
        id,
        &kind,
        &title,
        parent.clone(),
        &parent_title,
        order,
        &rel,
    )?;
    if kind == "scene" {
        let path = inside(root, &rel)?;
        if path.exists() {
            fs::remove_file(path)?;
        }
        for name in [format!("{id}.yjs"), format!("{id}.notes.json")] {
            let extra = path_parent(&rel).join(name);
            let extra = root.join(extra);
            if extra.exists() {
                fs::remove_file(extra)?;
            }
        }
        let snaps = root.join(path_parent(&rel)).join("snapshots").join(id);
        if snaps.exists() {
            fs::remove_dir_all(snaps)?;
        }
    } else {
        let dir = root.join(path_parent(&rel));
        if dir.exists() {
            fs::remove_dir_all(dir)?;
        }
    }

    let mut docs = scan_docs(root)?;
    let mut left: Vec<String> = docs
        .iter()
        .filter(|item| item.front.kind == kind && item.front.parent == parent)
        .map(|item| item.front.id.clone())
        .collect();
    left.sort_by_key(|item| find(&docs, item).map(|doc| doc.front.order).unwrap_or(0));
    for (index, item) in left.iter().enumerate() {
        find_mut(&mut docs, item)?.front.order = index as i64;
        let rel = canonical_rel(&docs, item)?;
        let stored = find(&docs, item)?.clone();
        write_stored(root, &rel, &stored)?;
    }
    Ok(tree_nodes(&docs))
}

pub fn list_trash(root: &Path) -> AppResult<Vec<crate::trash::TrashItem>> {
    crate::trash::list(root)
}

pub fn restore_trash(root: &Path, trash_id: &str) -> AppResult<Vec<NodeMeta>> {
    let item = crate::trash::read_item(root, trash_id)?;
    if matches!(item.kind.as_str(), "canon" | "map" | "library") {
        return restore_desk_item(root, &item);
    }
    let docs = scan_docs(root)?;
    if find(&docs, &item.node_id).is_ok() {
        return Err(AppError::new("That item is already in the project."));
    }
    let parent_ok = item
        .parent_id
        .as_ref()
        .is_some_and(|parent| find(&docs, parent).is_ok());
    if !parent_ok && fallback_parent(&docs, &item.kind).is_none() {
        return Err(AppError::new(
            "Restore its parent first. Nothing of the right kind is left to hold it.",
        ));
    }
    crate::trash::copy_back(root, &item)?;
    if let Err(error) = settle_restored(root, &item) {
        let _ = remove_copied(root, &item);
        return Err(error);
    }
    crate::trash::forget(root, &item.id)?;
    Ok(tree_nodes(&scan_docs(root)?))
}

pub fn restore_all_trash(root: &Path) -> AppResult<Vec<NodeMeta>> {
    loop {
        let items = crate::trash::list(root)?;
        if items.is_empty() {
            break;
        }
        let docs = scan_docs(root)?;
        let next = items.iter().find(|item| match &item.parent_id {
            None => true,
            Some(parent) => {
                find(&docs, parent).is_ok() || !items.iter().any(|other| other.node_id == *parent)
            }
        });
        let Some(next) = next else {
            return Err(AppError::new("Some trashed items could not be restored."));
        };
        restore_trash(root, &next.id)?;
    }
    Ok(tree_nodes(&scan_docs(root)?))
}

fn restore_desk_item(root: &Path, item: &crate::trash::TrashItem) -> AppResult<Vec<NodeMeta>> {
    let rel = crate::trash::safe_rel(&item.relative_path)?;
    if root.join(&rel).exists() {
        return Err(AppError::new("That item is already in the project."));
    }
    crate::trash::copy_back(root, item)?;
    if !root.join(&rel).exists() {
        return Err(AppError::new("The trashed files could not be read back."));
    }
    crate::trash::forget(root, &item.id)?;
    Ok(tree_nodes(&scan_docs(root)?))
}

fn fallback_parent(docs: &[Stored], kind: &str) -> Option<String> {
    let want = match kind {
        "scene" => "chapter",
        "chapter" => "book",
        "book" => "series",
        _ => return None,
    };
    docs.iter()
        .find(|doc| doc.front.kind == want)
        .map(|doc| doc.front.id.clone())
}

fn settle_restored(root: &Path, item: &crate::trash::TrashItem) -> AppResult<()> {
    let mut docs = scan_docs(root)?;
    if find(&docs, &item.node_id).is_err() {
        return Err(AppError::new("The trashed files could not be read back."));
    }
    let current_parent = find(&docs, &item.node_id)?.front.parent.clone();
    let parent_ok = current_parent
        .as_ref()
        .is_some_and(|parent| find(&docs, parent).is_ok());
    let parent = if parent_ok {
        current_parent
    } else {
        let fallback = fallback_parent(&docs, &item.kind).ok_or_else(|| {
            AppError::new("Restore its parent first. Nothing of the right kind is left to hold it.")
        })?;
        let node = find_mut(&mut docs, &item.node_id)?;
        node.front.parent = Some(fallback.clone());
        let new_rel = canonical_rel(&docs, &item.node_id)?;
        if item.kind == "scene" {
            move_scene_files(root, &item.relative_path, &new_rel, &item.node_id)?;
        } else {
            move_container(root, &item.relative_path, &new_rel)?;
        }
        let stored = find(&docs, &item.node_id)?.clone();
        write_stored(root, &new_rel, &stored)?;
        docs = scan_docs(root)?;
        Some(fallback)
    };
    let mut siblings: Vec<String> = docs
        .iter()
        .filter(|doc| {
            doc.front.kind == item.kind
                && doc.front.parent == parent
                && doc.front.id != item.node_id
        })
        .map(|doc| doc.front.id.clone())
        .collect();
    siblings.sort_by_key(|id| find(&docs, id).map(|doc| doc.front.order).unwrap_or(0));
    let at = usize::try_from(item.order.max(0))
        .unwrap_or(siblings.len())
        .min(siblings.len());
    siblings.insert(at, item.node_id.clone());
    for (index, id) in siblings.iter().enumerate() {
        find_mut(&mut docs, id)?.front.order = index as i64;
        let rel = canonical_rel(&docs, id)?;
        let stored = find(&docs, id)?.clone();
        write_stored(root, &rel, &stored)?;
    }
    Ok(())
}

fn remove_copied(root: &Path, item: &crate::trash::TrashItem) -> AppResult<()> {
    let rel = safe_project_rel(&item.relative_path)?;
    if item.kind == "scene" {
        let path = root.join(&rel);
        if path.exists() {
            fs::remove_file(path)?;
        }
        if let Some(parent) = rel.parent() {
            for name in [
                format!("{}.yjs", item.node_id),
                format!("{}.notes.json", item.node_id),
            ] {
                let extra = root.join(parent).join(name);
                if extra.exists() {
                    fs::remove_file(extra)?;
                }
            }
            let snaps = root.join(parent).join("snapshots").join(&item.node_id);
            if snaps.exists() {
                fs::remove_dir_all(snaps)?;
            }
        }
    } else if let Some(dir) = rel.parent() {
        let path = root.join(dir);
        if path.exists() {
            fs::remove_dir_all(path)?;
        }
    }
    Ok(())
}

fn safe_project_rel(rel: &str) -> AppResult<PathBuf> {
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

pub fn take_snapshot(root: &Path, scene_id: &str, label: &str) -> AppResult<SnapshotMeta> {
    let docs = scan_docs(root)?;
    let scene = find(&docs, scene_id)?.clone();
    store_snapshot(root, docs, scene_id, &scene.body, scene.front.words, label)
}

/// Keeps text that is not the scene's current body as one of its versions.
pub fn snapshot_text(
    root: &Path,
    scene_id: &str,
    body: &str,
    label: &str,
) -> AppResult<SnapshotMeta> {
    let words = body.split_whitespace().count() as u32;
    store_snapshot(root, scan_docs(root)?, scene_id, body, words, label)
}

fn store_snapshot(
    root: &Path,
    mut docs: Vec<Stored>,
    scene_id: &str,
    body: &str,
    words: u32,
    label: &str,
) -> AppResult<SnapshotMeta> {
    let scene = find(&docs, scene_id)?;
    if scene.front.kind != "scene" {
        return Err(AppError::new("Snapshots belong to a scene."));
    }
    let label = {
        let trimmed = label.trim();
        if trimmed.is_empty() {
            "Snapshot".to_string()
        } else {
            clean_name(trimmed)?
        }
    };
    let now = stamp();
    let id = Uuid::new_v4().to_string();
    docs.push(Stored {
        front: FrontMatter {
            id: id.clone(),
            kind: "snapshot".into(),
            title: label.clone(),
            parent: Some(scene_id.to_string()),
            order: 0,
            created: now.clone(),
            updated: now.clone(),
            words,
            scene: Some(scene_id.to_string()),
            label: Some(label.clone()),
            group: None,
            synopsis: None,
            status: None,
            labels: Vec::new(),
        },
        body: body.to_string(),
    });
    let rel = canonical_rel(&docs, &id)?;
    let snap = docs.last().expect("snapshot just pushed").clone();
    write_stored(root, &rel, &snap)?;
    Ok(SnapshotMeta {
        id,
        scene_id: scene_id.to_string(),
        label,
        word_count: words,
        created: now,
        group: None,
    })
}

pub fn snapshot_chapter(
    root: &Path,
    chapter_id: &str,
    label: &str,
) -> AppResult<Vec<SnapshotMeta>> {
    let docs = scan_docs(root)?;
    let chapter = find(&docs, chapter_id)?;
    if chapter.front.kind != "chapter" {
        return Err(AppError::new("Choose a chapter to snapshot."));
    }
    let mut scenes: Vec<String> = docs
        .iter()
        .filter(|doc| doc.front.kind == "scene" && doc.front.parent.as_deref() == Some(chapter_id))
        .map(|doc| doc.front.id.clone())
        .collect();
    scenes.sort();
    snapshot_scenes(root, &scenes, label)
}

pub fn snapshot_project(root: &Path, label: &str) -> AppResult<Vec<SnapshotMeta>> {
    let docs = scan_docs(root)?;
    let mut scenes: Vec<String> = docs
        .iter()
        .filter(|doc| doc.front.kind == "scene")
        .map(|doc| doc.front.id.clone())
        .collect();
    scenes.sort();
    snapshot_scenes(root, &scenes, label)
}

fn snapshot_scenes(root: &Path, scene_ids: &[String], label: &str) -> AppResult<Vec<SnapshotMeta>> {
    let group = Uuid::new_v4().to_string();
    let mut made = Vec::new();
    for scene_id in scene_ids {
        let mut meta = take_snapshot(root, scene_id, label)?;
        let mut docs = scan_docs(root)?;
        let rel = canonical_rel(&docs, &meta.id)?;
        let doc = find_mut(&mut docs, &meta.id)?;
        doc.front.group = Some(group.clone());
        let stored = doc.clone();
        write_stored(root, &rel, &stored)?;
        meta.group = Some(group.clone());
        made.push(meta);
    }
    Ok(made)
}

pub fn delete_snapshot(root: &Path, snapshot_id: &str) -> AppResult<()> {
    let docs = scan_docs(root)?;
    let doc = find(&docs, snapshot_id)?;
    if doc.front.kind != "snapshot" {
        return Err(AppError::new("That file is not a snapshot."));
    }
    let rel = canonical_rel(&docs, snapshot_id)?;
    let path = inside(root, &rel)?;
    if path.is_file() {
        fs::remove_file(path)?;
    }
    Ok(())
}

pub fn read_snapshot(root: &Path, snapshot_id: &str) -> AppResult<(SnapshotMeta, String)> {
    let docs = scan_docs(root)?;
    let doc = find(&docs, snapshot_id)?;
    if doc.front.kind != "snapshot" {
        return Err(AppError::new("That file is not a snapshot."));
    }
    let meta = SnapshotMeta {
        id: doc.front.id.clone(),
        scene_id: doc.front.scene.clone().unwrap_or_default(),
        label: doc.front.label.clone().unwrap_or_else(|| "Snapshot".into()),
        word_count: doc.front.words,
        created: doc.front.created.clone(),
        group: doc.front.group.clone(),
    };
    Ok((meta, doc.body.clone()))
}

pub fn restore_snapshot(root: &Path, scene_id: &str, snapshot_id: &str) -> AppResult<SceneContent> {
    let (_, body) = read_snapshot(root, snapshot_id)?;
    let docs = scan_docs(root)?;
    let snap = find(&docs, snapshot_id)?;
    if snap.front.scene.as_deref() != Some(scene_id) {
        return Err(AppError::new("That snapshot belongs to another scene."));
    }
    take_snapshot(root, scene_id, "Before restore")?;
    let words = snap.front.words;
    let notes = read_notes(root, &docs, scene_id)?;
    write_scene(root, scene_id, &body, words, None, &notes)?;
    let rel = canonical_rel(&scan_docs(root)?, scene_id)?;
    let yjs = sidecar(root, &rel, scene_id, "yjs");
    if yjs.exists() {
        fs::remove_file(yjs)?;
    }
    read_scene(root, scene_id)
}

pub fn read_book(root: &Path, book_id: &str) -> AppResult<BookExport> {
    let docs = scan_docs(root)?;
    let book = find(&docs, book_id)?;
    if book.front.kind != "book" {
        return Err(AppError::new("Choose a book to export."));
    }
    let mut chapters: Vec<&Stored> = docs
        .iter()
        .filter(|doc| doc.front.kind == "chapter" && doc.front.parent.as_deref() == Some(book_id))
        .collect();
    chapters.sort_by_key(|doc| doc.front.order);
    let mut exported = Vec::new();
    for chapter in chapters {
        let mut scenes: Vec<&Stored> = docs
            .iter()
            .filter(|doc| {
                doc.front.kind == "scene"
                    && doc.front.parent.as_deref() == Some(chapter.front.id.as_str())
            })
            .collect();
        scenes.sort_by_key(|doc| doc.front.order);
        exported.push(ChapterExport {
            title: chapter.front.title.clone(),
            synopsis: chapter.body.clone(),
            scenes: scenes
                .into_iter()
                .map(|scene| {
                    Ok(SceneExport {
                        title: scene.front.title.clone(),
                        body: scene.body.clone(),
                        notes: read_notes(root, &docs, &scene.front.id)?,
                    })
                })
                .collect::<AppResult<Vec<_>>>()?,
        });
    }
    Ok(BookExport {
        title: book.front.title.clone(),
        chapters: exported,
    })
}

pub fn load_recent(file: &Path) -> AppResult<Vec<RecentProject>> {
    if !file.exists() {
        return Ok(Vec::new());
    }
    let text = fs::read_to_string(file)?;
    let parsed: Vec<RecentProject> = serde_json::from_str(&text).unwrap_or_default();
    Ok(parsed)
}

/// Every project a phone holds, the ones opened lately first. A phone cannot browse to a folder,
/// so a project missing from its list could not be opened again.
#[cfg_attr(not(mobile), allow(dead_code))]
pub fn projects_on_phone(recent: Vec<RecentProject>, folder: &Path) -> Vec<RecentProject> {
    // An iPhone can move the app's files when it updates Joy, so an old path may lead nowhere.
    let mut projects: Vec<RecentProject> = recent
        .into_iter()
        .filter(|item| Path::new(&item.path).join("joy.project.json").is_file())
        .collect();
    let mut others: Vec<RecentProject> = fs::read_dir(folder)
        .into_iter()
        .flatten()
        .flatten()
        .filter_map(|entry| {
            let root = entry.path();
            if projects.iter().any(|item| Path::new(&item.path) == root)
                || !root.join("joy.project.json").is_file()
            {
                return None;
            }
            // One that cannot be read is still listed, so opening it can say what is wrong.
            let (name, opened) = match read_manifest(&root) {
                Ok(manifest) => (manifest.name, manifest.updated),
                Err(_) => (
                    entry.file_name().to_string_lossy().into_owned(),
                    String::new(),
                ),
            };
            Some(RecentProject {
                path: root.to_string_lossy().into_owned(),
                name,
                opened,
            })
        })
        .collect();
    others.sort_by(|a, b| b.opened.cmp(&a.opened).then_with(|| a.path.cmp(&b.path)));
    projects.extend(others);
    projects
}

pub fn remember_recent(file: &Path, path: &str, name: &str) -> AppResult<Vec<RecentProject>> {
    let mut projects = load_recent(file)?;
    projects.retain(|item| item.path != path);
    projects.insert(
        0,
        RecentProject {
            path: path.to_string(),
            name: name.to_string(),
            opened: stamp(),
        },
    );
    projects.truncate(8);
    if let Some(parent) = file.parent() {
        fs::create_dir_all(parent)?;
    }
    crate::store::write_json(file, &projects)?;
    Ok(projects)
}

fn opened(root: &Path) -> AppResult<OpenedProject> {
    let manifest = read_manifest(root)?;
    let docs = scan_docs(root)?;
    let ui = read_ui(root)?;
    Ok(OpenedProject {
        path: root.to_string_lossy().to_string(),
        manifest,
        nodes: tree_nodes(&docs),
        last_scene_id: ui.last_scene_id,
        notices: Vec::new(),
    })
}

fn tree_nodes(docs: &[Stored]) -> Vec<NodeMeta> {
    let mut nodes = Vec::new();
    for doc in docs {
        if !is_tree_kind(&doc.front.kind) {
            continue;
        }
        let Ok(rel) = canonical_rel(docs, &doc.front.id) else {
            continue;
        };
        nodes.push(to_meta(doc, &rel));
    }
    nodes.sort_by(|a, b| a.order.cmp(&b.order).then(a.title.cmp(&b.title)));
    nodes
}

fn to_meta(doc: &Stored, rel: &str) -> NodeMeta {
    NodeMeta {
        id: doc.front.id.clone(),
        kind: doc.front.kind.clone(),
        title: doc.front.title.clone(),
        parent_id: doc.front.parent.clone(),
        order: doc.front.order,
        word_count: doc.front.words,
        path: rel.to_string(),
    }
}

fn snapshot_metas(docs: &[Stored], scene_id: &str) -> Vec<SnapshotMeta> {
    let mut metas: Vec<SnapshotMeta> = docs
        .iter()
        .filter(|doc| doc.front.kind == "snapshot" && doc.front.scene.as_deref() == Some(scene_id))
        .map(|doc| SnapshotMeta {
            id: doc.front.id.clone(),
            scene_id: scene_id.to_string(),
            label: doc.front.label.clone().unwrap_or_else(|| "Snapshot".into()),
            word_count: doc.front.words,
            created: doc.front.created.clone(),
            group: doc.front.group.clone(),
        })
        .collect();
    metas.sort_by(|a, b| b.created.cmp(&a.created));
    metas
}

fn blank(
    id: &str,
    kind: &str,
    title: &str,
    parent: Option<String>,
    order: i64,
    now: &str,
) -> Stored {
    Stored {
        front: FrontMatter {
            id: id.to_string(),
            kind: kind.to_string(),
            title: title.to_string(),
            parent,
            order,
            created: now.to_string(),
            updated: now.to_string(),
            words: 0,
            scene: None,
            label: None,
            group: None,
            synopsis: None,
            status: None,
            labels: Vec::new(),
        },
        body: String::new(),
    }
}

fn validate_parent(docs: &[Stored], kind: &str, parent_id: Option<&str>) -> AppResult<()> {
    match parent_kind(kind) {
        None => {
            if parent_id.is_some() {
                return Err(AppError::new("A series has no parent."));
            }
            Ok(())
        }
        Some(expected) => {
            let Some(parent_id) = parent_id else {
                return Err(AppError::new("Choose where this item belongs."));
            };
            let parent = find(docs, parent_id)?;
            if parent.front.kind != expected {
                return Err(AppError::new("That item cannot live there."));
            }
            Ok(())
        }
    }
}

fn canonical_rel(docs: &[Stored], id: &str) -> AppResult<String> {
    let doc = find(docs, id)?;
    match doc.front.kind.as_str() {
        "series" => Ok(format!("series/{id}/series.md")),
        "book" => {
            let series = required_parent(doc)?;
            Ok(format!("series/{series}/books/{id}/book.md"))
        }
        "chapter" => {
            let book_id = required_parent(doc)?;
            let book = find(docs, book_id)?;
            let series = required_parent(book)?;
            Ok(format!(
                "series/{series}/books/{book_id}/chapters/{id}/chapter.md"
            ))
        }
        "scene" => {
            let chapter_id = required_parent(doc)?;
            let chapter = find(docs, chapter_id)?;
            let book_id = required_parent(chapter)?;
            let book = find(docs, book_id)?;
            let series = required_parent(book)?;
            Ok(format!(
                "series/{series}/books/{book_id}/chapters/{chapter_id}/scenes/{id}.md"
            ))
        }
        "snapshot" => {
            let scene_id = doc
                .front
                .scene
                .clone()
                .ok_or_else(|| AppError::new("A snapshot has to name its scene."))?;
            let scene_rel = canonical_rel(docs, &scene_id)?;
            Ok(format!(
                "{}/snapshots/{scene_id}/{id}.md",
                path_parent(&scene_rel).to_string_lossy()
            ))
        }
        _ => Err(AppError::new("Unknown document kind.")),
    }
}

fn required_parent(doc: &Stored) -> AppResult<&str> {
    doc.front
        .parent
        .as_deref()
        .ok_or_else(|| AppError::new(format!("\"{}\" has no parent.", doc.front.title)))
}

fn find<'a>(docs: &'a [Stored], id: &str) -> AppResult<&'a Stored> {
    docs.iter()
        .find(|doc| doc.front.id == id)
        .ok_or_else(|| AppError::new("That item is not in the project."))
}

fn find_mut<'a>(docs: &'a mut [Stored], id: &str) -> AppResult<&'a mut Stored> {
    docs.iter_mut()
        .find(|doc| doc.front.id == id)
        .ok_or_else(|| AppError::new("That item is not in the project."))
}

fn scan_docs(root: &Path) -> AppResult<Vec<Stored>> {
    Ok(scan_files(root)?
        .kept
        .into_iter()
        .map(|(_, doc)| doc)
        .collect())
}

/// Every Joy page in the folder. A sync program can leave a second copy of a page; the copy is
/// listed apart, so one stray file never locks a writer out of the book.
#[derive(Default)]
pub(crate) struct Scan {
    pub(crate) kept: Vec<(PathBuf, Stored)>,
    pub(crate) copies: Vec<(PathBuf, Stored)>,
    pub(crate) unreadable: Vec<PathBuf>,
}

pub(crate) fn scan_files(root: &Path) -> AppResult<Scan> {
    let mut found = Vec::new();
    let mut seen = HashSet::new();
    let mut scan = Scan::default();
    walk_markdown(root, root, &mut seen, &mut found, &mut scan.unreadable)?;
    found.sort_by(|(a_path, a), (b_path, b)| {
        at_home(b_path, b)
            .cmp(&at_home(a_path, a))
            .then_with(|| b.front.updated.cmp(&a.front.updated))
            .then_with(|| a_path.cmp(b_path))
    });
    let mut ids = HashSet::new();
    for (path, doc) in found {
        if ids.insert(doc.front.id.clone()) {
            scan.kept.push((path, doc));
        } else {
            scan.copies.push((path, doc));
        }
    }
    Ok(scan)
}

/// Joy names a page after its id, or puts a book or chapter in a folder named after it.
/// A sync program's copy has something added to the name.
fn at_home(path: &Path, doc: &Stored) -> bool {
    let id = doc.front.id.as_str();
    let stem = path.file_stem().and_then(|name| name.to_str());
    let folder = path
        .parent()
        .and_then(|dir| dir.file_name())
        .and_then(|name| name.to_str());
    stem == Some(id) || (stem == Some(doc.front.kind.as_str()) && folder == Some(id))
}

fn walk_markdown(
    root: &Path,
    dir: &Path,
    seen: &mut HashSet<PathBuf>,
    found: &mut Vec<(PathBuf, Stored)>,
    unreadable: &mut Vec<PathBuf>,
) -> AppResult<()> {
    let canon = dir.canonicalize()?;
    let root_canon = root.canonicalize()?;
    if !canon.starts_with(&root_canon) || !seen.insert(canon) {
        return Ok(());
    }
    for entry in fs::read_dir(dir)? {
        let entry = entry?;
        let path = entry.path();
        let meta = fs::symlink_metadata(&path)?;
        if meta.file_type().is_symlink() {
            let Ok(target) = fs::canonicalize(&path) else {
                continue;
            };
            if !target.starts_with(&root_canon) {
                continue;
            }
            if target.is_dir() {
                walk_markdown(root, &path, seen, found, unreadable)?;
            } else if target.is_file() {
                try_read_markdown(&path, found, unreadable);
            }
            continue;
        }
        if meta.is_dir() {
            if matches!(
                path.file_name().and_then(|name| name.to_str()),
                Some(".joy" | "library")
            ) {
                continue;
            }
            walk_markdown(root, &path, seen, found, unreadable)?;
        } else if meta.is_file() && path.extension().and_then(|ext| ext.to_str()) == Some("md") {
            try_read_markdown(&path, found, unreadable);
        }
    }
    Ok(())
}

fn try_read_markdown(
    path: &Path,
    found: &mut Vec<(PathBuf, Stored)>,
    unreadable: &mut Vec<PathBuf>,
) {
    // Everything under series/ is a page of a book, so one that will not open is worth saying.
    let page = path.components().any(|part| part.as_os_str() == "series");
    let read = fs::read_to_string(path)
        .ok()
        .and_then(|text| frontmatter::split_document(&text).ok())
        .filter(|(front, _)| !front.id.is_empty() && !front.kind.is_empty());
    match read {
        Some((front, body)) => found.push((path.to_path_buf(), Stored { front, body })),
        None if page => unreadable.push(path.to_path_buf()),
        None => {}
    }
}

fn write_stored(root: &Path, rel: &str, doc: &Stored) -> AppResult<()> {
    write_at(root, rel, &doc.front, &doc.body)
}

fn write_at(root: &Path, rel: &str, front: &FrontMatter, body: &str) -> AppResult<()> {
    let path = inside(root, rel)?;
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)?;
    }
    let text = compose(front, body)?;
    write_bytes_atomic(&path, text.as_bytes())
}

pub(crate) fn write_bytes_atomic(path: &Path, bytes: &[u8]) -> AppResult<()> {
    crate::store::write_atomic(path, bytes)
}

fn move_container(root: &Path, old_rel: &str, new_rel: &str) -> AppResult<()> {
    let from = root.join(path_parent(old_rel));
    let to = root.join(path_parent(new_rel));
    if from == to {
        return Ok(());
    }
    if let Some(parent) = to.parent() {
        fs::create_dir_all(parent)?;
    }
    if from.exists() {
        fs::rename(from, to)?;
    }
    Ok(())
}

fn move_scene_files(root: &Path, old_rel: &str, new_rel: &str, scene_id: &str) -> AppResult<()> {
    if old_rel == new_rel {
        return Ok(());
    }
    let from = inside(root, old_rel)?;
    let to = inside(root, new_rel)?;
    if let Some(parent) = to.parent() {
        fs::create_dir_all(parent)?;
    }
    if from.exists() {
        fs::rename(&from, &to)?;
    }
    let old_dir = root.join(path_parent(old_rel));
    let new_dir = root.join(path_parent(new_rel));
    fs::create_dir_all(&new_dir)?;
    for name in [format!("{scene_id}.yjs"), format!("{scene_id}.notes.json")] {
        let source = old_dir.join(&name);
        if source.exists() {
            fs::rename(source, new_dir.join(name))?;
        }
    }
    let snaps = old_dir.join("snapshots").join(scene_id);
    if snaps.exists() {
        let dest_parent = new_dir.join("snapshots");
        fs::create_dir_all(&dest_parent)?;
        fs::rename(snaps, dest_parent.join(scene_id))?;
    }
    Ok(())
}

fn sidecar(root: &Path, scene_rel: &str, scene_id: &str, ext: &str) -> PathBuf {
    root.join(path_parent(scene_rel))
        .join(format!("{scene_id}.{ext}"))
}

fn path_parent(rel: &str) -> PathBuf {
    Path::new(rel)
        .parent()
        .unwrap_or_else(|| Path::new(""))
        .to_path_buf()
}

fn read_notes(root: &Path, docs: &[Stored], scene_id: &str) -> AppResult<Vec<MarginNote>> {
    let rel = canonical_rel(docs, scene_id)?;
    let path = sidecar(root, &rel, scene_id, "notes.json");
    if !path.is_file() {
        return Ok(Vec::new());
    }
    let text = fs::read_to_string(path)?;
    let parsed: NotesFile = serde_json::from_str(&text).unwrap_or(NotesFile { notes: Vec::new() });
    Ok(parsed.notes)
}

fn write_notes_file(
    root: &Path,
    scene_rel: &str,
    scene_id: &str,
    notes: &[MarginNote],
) -> AppResult<()> {
    let path = sidecar(root, scene_rel, scene_id, "notes.json");
    if notes.is_empty() {
        if path.exists() {
            fs::remove_file(path)?;
        }
        return Ok(());
    }
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)?;
    }
    let file = NotesFile {
        notes: notes.to_vec(),
    };
    write_bytes_atomic(&path, serde_json::to_string_pretty(&file)?.as_bytes())
}

pub(crate) fn read_manifest(root: &Path) -> AppResult<Manifest> {
    let text = fs::read_to_string(root.join("joy.project.json"))?;
    let manifest: Manifest = serde_json::from_str(&text)?;
    if manifest.format_version != FORMAT_VERSION {
        return Err(AppError::new(
            "This project uses a Joy file format this version does not read.",
        ));
    }
    Ok(manifest)
}

fn write_manifest(root: &Path, manifest: &Manifest) -> AppResult<()> {
    crate::store::write_json(&root.join("joy.project.json"), manifest)
}

fn touch_manifest(root: &Path) -> AppResult<()> {
    let mut manifest = read_manifest(root)?;
    manifest.updated = stamp();
    write_manifest(root, &manifest)
}

fn read_ui(root: &Path) -> AppResult<UiState> {
    let path = root.join(".joy/ui.json");
    if !path.is_file() {
        return Ok(UiState::default());
    }
    let text = fs::read_to_string(path)?;
    Ok(serde_json::from_str(&text).unwrap_or_default())
}

fn write_ui(root: &Path, ui: &UiState) -> AppResult<()> {
    crate::store::write_json(&root.join(".joy/ui.json"), ui)
}

pub(crate) fn ensure_project(root: &Path) -> AppResult<()> {
    if !root.join("joy.project.json").is_file() {
        return Err(AppError::new("That folder is not a Joy project."));
    }
    Ok(())
}

pub fn clean_name(name: &str) -> AppResult<String> {
    let trimmed = name.trim();
    if trimmed.is_empty() {
        return Err(AppError::new("Give it a name."));
    }
    if trimmed.len() > 120 {
        return Err(AppError::new("That name is too long."));
    }
    if trimmed.contains(['/', '\\', '\0']) || trimmed == "." || trimmed == ".." {
        return Err(AppError::new("That name cannot be used as a folder."));
    }
    Ok(trimmed.to_string())
}

fn stamp() -> String {
    Utc::now().format("%Y-%m-%dT%H:%M:%SZ").to_string()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn scene_id(project: &OpenedProject) -> String {
        project
            .nodes
            .iter()
            .find(|node| node.kind == "scene")
            .unwrap()
            .id
            .clone()
    }

    #[test]
    fn replacing_scene_text_snapshots_first_and_drops_editor_state() {
        let dir = tempfile::tempdir().unwrap();
        let project = create_project(dir.path(), "Revisions").unwrap();
        let id = scene_id(&project);
        let root = PathBuf::from(&project.path);
        let note = MarginNote {
            id: "note-1".into(),
            quote: "hill".into(),
            body: "Which hill?".into(),
            created: stamp(),
        };
        write_scene(
            &root,
            &id,
            "Maeve came down the hill.",
            5,
            Some(&STANDARD.encode(b"yjs-bytes")),
            &[note.clone()],
        )
        .unwrap();
        let scene = replace_scene_text(
            &root,
            &id,
            "Maeve stumbled down the hill.",
            5,
            &[note],
            "Before Claude's revision",
        )
        .unwrap();
        assert_eq!(scene.body, "Maeve stumbled down the hill.");
        assert!(scene.yjs_base64.is_none());
        assert_eq!(scene.notes.len(), 1);
        assert_eq!(scene.snapshots.len(), 1);
        assert_eq!(scene.snapshots[0].label, "Before Claude's revision");
        let (_, before) = read_snapshot(&root, &scene.snapshots[0].id).unwrap();
        assert_eq!(before, "Maeve came down the hill.");
    }

    #[test]
    fn a_phone_lists_every_project_it_holds() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("recent-projects.json");
        let folder = dir.path().join("projects");
        fs::create_dir(&folder).unwrap();
        for number in 1..=10 {
            let made = create_project(&folder, &format!("Book {number}")).unwrap();
            remember_recent(&file, &made.path, &made.manifest.name).unwrap();
        }
        fs::create_dir(folder.join("Not a project")).unwrap();
        fs::write(folder.join("Book 1/joy.project.json"), "{").unwrap();
        remember_recent(&file, "/an/older/place/Book 3", "Book 3").unwrap();

        let listed = projects_on_phone(load_recent(&file).unwrap(), &folder);
        assert_eq!(listed[0].name, "Book 10");
        let mut names: Vec<_> = listed.iter().map(|item| item.name.clone()).collect();
        names.sort();
        let mut all: Vec<_> = (1..=10).map(|number| format!("Book {number}")).collect();
        all.sort();
        assert_eq!(names, all);
        // The list itself can be lost without losing sight of a book.
        assert_eq!(projects_on_phone(Vec::new(), &folder).len(), 10);
    }

    #[test]
    fn a_project_keeps_its_kind_and_an_older_one_has_none() {
        let dir = tempfile::tempdir().unwrap();
        let project = create_project(dir.path(), "Kinds").unwrap();
        let root = Path::new(&project.path);
        let file = root.join("joy.project.json");
        assert!(!fs::read_to_string(&file).unwrap().contains("\"form\""));
        let update = |form: &str| ProjectUpdate {
            form: Some(form.into()),
            ..ProjectUpdate::default()
        };
        assert_eq!(
            update_project(root, update("script")).unwrap().form,
            "script"
        );
        assert_eq!(open_project(root).unwrap().manifest.form, "script");
        assert_eq!(update_project(root, update("opera")).unwrap().form, "");
    }

    #[test]
    fn creates_a_blank_book_and_round_trips_a_scene() {
        let dir = tempfile::tempdir().unwrap();
        let project = create_project(dir.path(), "Lantern Glass").unwrap();
        assert!(project.path.ends_with("Lantern Glass"));
        assert_eq!(project.nodes.len(), 4);
        let title_of = |kind: &str| {
            project
                .nodes
                .iter()
                .find(|node| node.kind == kind)
                .map(|node| node.title.clone())
        };
        assert_eq!(title_of("series").as_deref(), Some("Lantern Glass"));
        assert_eq!(title_of("book").as_deref(), Some(FIRST_BOOK_TITLE));
        assert!(project.manifest.features.margin_notes);
        assert!(!project.manifest.features.ai);
        let id = scene_id(&project);
        let root = PathBuf::from(&project.path);
        write_scene(
            &root,
            &id,
            "The harbor was quiet.",
            4,
            Some(&STANDARD.encode(b"yjs-bytes")),
            &[MarginNote {
                id: "note-1".into(),
                quote: "harbor".into(),
                body: "Which harbor?".into(),
                created: stamp(),
            }],
        )
        .unwrap();
        let scene = read_scene(&root, &id).unwrap();
        assert_eq!(scene.body, "The harbor was quiet.");
        assert_eq!(scene.notes.len(), 1);
        assert!(scene.yjs_base64.is_some());
        let file = fs::read_to_string(
            root.join("series")
                .join(
                    project
                        .nodes
                        .iter()
                        .find(|n| n.kind == "series")
                        .unwrap()
                        .id
                        .clone(),
                )
                .join("books")
                .join(
                    project
                        .nodes
                        .iter()
                        .find(|n| n.kind == "book")
                        .unwrap()
                        .id
                        .clone(),
                )
                .join("chapters")
                .join(
                    project
                        .nodes
                        .iter()
                        .find(|n| n.kind == "chapter")
                        .unwrap()
                        .id
                        .clone(),
                )
                .join("scenes")
                .join(format!("{id}.md")),
        )
        .unwrap();
        assert!(file.starts_with("---\n"));
        assert!(file.contains("The harbor was quiet."));
    }

    #[test]
    fn moves_a_scene_into_another_chapter() {
        let dir = tempfile::tempdir().unwrap();
        let project = create_project(dir.path(), "Move").unwrap();
        let root = PathBuf::from(&project.path);
        let book = project.nodes.iter().find(|n| n.kind == "book").unwrap();
        let chapter = project
            .nodes
            .iter()
            .find(|n| n.kind == "chapter")
            .unwrap()
            .id
            .clone();
        let scene = scene_id(&project);
        let second = create_node(&root, Some(book.id.clone()), "chapter", "Chapter 2").unwrap();
        write_scene(&root, &scene, "A line.", 2, None, &[]).unwrap();
        let nodes = move_node(&root, &scene, Some(second.id.clone()), &[scene.clone()]).unwrap();
        let moved = nodes.iter().find(|node| node.id == scene).unwrap();
        assert_eq!(moved.parent_id.as_deref(), Some(second.id.as_str()));
        let read = read_scene(&root, &scene).unwrap();
        assert_eq!(read.body, "A line.");
        assert!(
            !root
                .join(
                    nodes
                        .iter()
                        .find(|n| n.id == chapter)
                        .unwrap()
                        .path
                        .replace("chapter.md", "")
                )
                .join("scenes")
                .join(format!("{scene}.md"))
                .exists()
        );
    }

    #[test]
    fn snapshot_restore_keeps_the_previous_text() {
        let dir = tempfile::tempdir().unwrap();
        let project = create_project(dir.path(), "Snaps").unwrap();
        let root = PathBuf::from(&project.path);
        let scene = scene_id(&project);
        write_scene(
            &root,
            &scene,
            "First.",
            1,
            Some(&STANDARD.encode(b"one")),
            &[],
        )
        .unwrap();
        let snap = take_snapshot(&root, &scene, "Dawn").unwrap();
        write_scene(
            &root,
            &scene,
            "Second.",
            1,
            Some(&STANDARD.encode(b"two")),
            &[],
        )
        .unwrap();
        let restored = restore_snapshot(&root, &scene, &snap.id).unwrap();
        assert_eq!(restored.body, "First.");
        assert!(restored.yjs_base64.is_none());
        assert!(
            restored
                .snapshots
                .iter()
                .any(|item| item.label == "Before restore")
        );
        let (meta, body) = read_snapshot(&root, &snap.id).unwrap();
        assert_eq!(meta.label, "Dawn");
        assert_eq!(body, "First.");
    }

    #[test]
    fn refuses_a_name_that_escapes_the_parent_folder() {
        let dir = tempfile::tempdir().unwrap();
        assert!(create_project(dir.path(), "../outside").is_err());
    }

    #[test]
    fn export_reads_chapters_in_order() {
        let dir = tempfile::tempdir().unwrap();
        let project = create_project(dir.path(), "Export").unwrap();
        let root = PathBuf::from(&project.path);
        let book = project
            .nodes
            .iter()
            .find(|n| n.kind == "book")
            .unwrap()
            .id
            .clone();
        let scene = scene_id(&project);
        write_scene(&root, &scene, "Opening line.", 2, None, &[]).unwrap();
        let exported = read_book(&root, &book).unwrap();
        assert_eq!(exported.chapters.len(), 1);
        assert_eq!(exported.chapters[0].scenes[0].body, "Opening line.");
    }

    #[test]
    fn reopens_a_project_without_losing_the_scene() {
        let dir = tempfile::tempdir().unwrap();
        let project = create_project(dir.path(), "Reopen").unwrap();
        let root = PathBuf::from(&project.path);
        let scene = scene_id(&project);
        write_scene(
            &root,
            &scene,
            "The lamp stayed lit.",
            4,
            Some(&STANDARD.encode(b"ok")),
            &[],
        )
        .unwrap();
        drop(project);
        let opened = open_project(&root).unwrap();
        let again = read_scene(&root, &scene_id(&opened)).unwrap();
        assert_eq!(again.body, "The lamp stayed lit.");
        assert!(again.yjs_base64.is_some());
    }

    #[test]
    fn the_spelling_choice_is_kept_and_an_unknown_one_means_either() {
        let dir = tempfile::tempdir().unwrap();
        let project = create_project(dir.path(), "Spelling").unwrap();
        let root = PathBuf::from(&project.path);
        let choose = |value: &str| {
            let update = serde_json::from_value(serde_json::json!({ "spelling": value })).unwrap();
            update_project(&root, update).unwrap();
            open_project(&root).unwrap().manifest.spelling
        };
        assert_eq!(choose("british"), "british");
        assert_eq!(choose("any"), "");
        assert_eq!(choose("klingon"), "");
    }

    #[test]
    fn a_save_keeps_text_that_was_changed_outside_joy() {
        let dir = tempfile::tempdir().unwrap();
        let project = create_project(dir.path(), "Outside").unwrap();
        let root = PathBuf::from(&project.path);
        let scene = scene_id(&project);
        let known = |text: &str| vec![text.to_string()];
        write_scene(&root, &scene, "First line.", 2, None, &[]).unwrap();

        let quiet = save_scene(
            &root,
            &scene,
            "Second line.",
            2,
            None,
            &[],
            Some(&known("First line.\r\n")),
        )
        .unwrap();
        assert!(quiet.is_none());

        // Another program writes the file while the scene is open.
        write_scene(&root, &scene, "Written in another app.", 4, None, &[]).unwrap();
        let kept = save_scene(
            &root,
            &scene,
            "Third line.",
            2,
            None,
            &[],
            Some(&known("Second line.")),
        )
        .unwrap()
        .unwrap();
        assert_eq!(kept.label, "Changed outside Joy");
        assert_eq!(kept.word_count, 4);
        assert_eq!(
            read_snapshot(&root, &kept.id).unwrap().1,
            "Written in another app."
        );
        let read = read_scene(&root, &scene).unwrap();
        assert_eq!(read.body, "Third line.");
        assert_eq!(read.snapshots.len(), 1);
    }

    #[test]
    fn a_torn_sidecar_does_not_replace_the_manuscript() {
        let dir = tempfile::tempdir().unwrap();
        let project = create_project(dir.path(), "Crash").unwrap();
        let root = PathBuf::from(&project.path);
        let scene = scene_id(&project);
        write_scene(
            &root,
            &scene,
            "The sentence that must survive.",
            6,
            Some(&STANDARD.encode(b"whole-sidecar")),
            &[],
        )
        .unwrap();
        let opened = open_project(&root).unwrap();
        let rel = opened
            .nodes
            .iter()
            .find(|node| node.id == scene)
            .unwrap()
            .path
            .clone();
        let yjs = root.join(Path::new(&rel).with_file_name(format!("{scene}.yjs")));
        fs::write(&yjs, b"torn").unwrap();
        let mut partial = yjs.clone().into_os_string();
        partial.push(".partial");
        fs::write(partial, b"not renamed").unwrap();
        let read = read_scene(&root, &scene).unwrap();
        assert_eq!(read.body, "The sentence that must survive.");
        let reopened = open_project(&root).unwrap();
        assert!(reopened.nodes.iter().any(|node| node.id == scene));
    }

    #[test]
    fn stress_a_long_manuscript() {
        let dir = tempfile::tempdir().unwrap();
        let project = create_project(dir.path(), "Stress").unwrap();
        let root = PathBuf::from(&project.path);
        let book = project
            .nodes
            .iter()
            .find(|node| node.kind == "book")
            .unwrap()
            .id
            .clone();
        let first_scene = scene_id(&project);
        let prose = "stone ".repeat(3_000);
        let started = std::time::Instant::now();
        write_scene(&root, &first_scene, &prose, 3_000, None, &[]).unwrap();
        let one_save = started.elapsed();
        for index in 2..=40 {
            let chapter = create_node(
                &root,
                Some(book.clone()),
                "chapter",
                &format!("Chapter {index}"),
            )
            .unwrap();
            let scene =
                create_node(&root, Some(chapter.id), "scene", &format!("Scene {index}")).unwrap();
            write_scene(&root, &scene.id, &prose, 3_000, None, &[]).unwrap();
        }
        for index in 0..300 {
            crate::world::write_entry(
                &root,
                &crate::world::CanonEntry {
                    id: format!("person-{index}"),
                    entry_type: "character".into(),
                    title: format!("Person {index}"),
                    aliases: Vec::new(),
                    tags: Vec::new(),
                    secret: false,
                    spoiler_level: 0,
                    fields: Vec::new(),
                    progressions: Vec::new(),
                    links: Vec::new(),
                    body: String::new(),
                    created: "2026-12-05T00:00:00Z".into(),
                    updated: "2026-12-05T00:00:00Z".into(),
                },
                None,
            )
            .unwrap();
        }
        let reopen_started = std::time::Instant::now();
        let opened = open_project(&root).unwrap();
        let reopen = reopen_started.elapsed();
        let words: u32 = opened
            .nodes
            .iter()
            .filter(|node| node.kind == "scene")
            .map(|node| node.word_count)
            .sum();
        assert_eq!(words, 120_000);
        assert_eq!(
            opened
                .nodes
                .iter()
                .filter(|node| node.kind == "chapter")
                .count(),
            40
        );
        let bundle = crate::world::load_world(&root).unwrap();
        assert_eq!(bundle.entries.len(), 300);
        eprintln!(
            "stress one save {} ms, reopen {} ms",
            one_save.as_millis(),
            reopen.as_millis()
        );
        assert!(
            one_save.as_millis() < 500,
            "one save took {} ms",
            one_save.as_millis()
        );
        assert!(
            reopen.as_millis() < 3_000,
            "reopen took {} ms",
            reopen.as_millis()
        );
    }

    #[test]
    fn a_project_snapshot_can_be_compared_and_only_deleted_on_purpose() {
        let dir = tempfile::tempdir().unwrap();
        let project = create_project(dir.path(), "History").unwrap();
        let root = PathBuf::from(&project.path);
        let book = project
            .nodes
            .iter()
            .find(|node| node.kind == "book")
            .unwrap()
            .id
            .clone();
        let chapter = project
            .nodes
            .iter()
            .find(|node| node.kind == "chapter")
            .unwrap()
            .id
            .clone();
        let first = scene_id(&project);
        write_scene(&root, &first, "First line.", 2, None, &[]).unwrap();
        let second = create_node(&root, Some(chapter.clone()), "scene", "Scene 2").unwrap();
        write_scene(&root, &second.id, "Second line.", 2, None, &[]).unwrap();
        let made = snapshot_project(&root, "Dawn").unwrap();
        assert_eq!(made.len(), 2);
        assert!(made.iter().all(|item| item.group.is_some()));
        let chapter_snaps = snapshot_chapter(&root, &book, "Wrong").unwrap_err();
        assert!(chapter_snaps.to_string().contains("chapter"));
        let saved = snapshot_chapter(&root, &chapter, "Chapter dawn").unwrap();
        assert_eq!(saved.len(), 2);
        let (meta, body) = read_snapshot(&root, &made[0].id).unwrap();
        assert_eq!(meta.label, "Dawn");
        assert!(body == "First line." || body == "Second line.");
        delete_snapshot(&root, &made[0].id).unwrap();
        assert!(read_snapshot(&root, &made[0].id).is_err());
        assert!(read_snapshot(&root, &made[1].id).is_ok());
        assert_eq!(read_scene(&root, &first).unwrap().body, "First line.");
    }

    #[test]
    fn scene_meta_stays_optional_and_is_indexed_with_the_chapter_synopsis() {
        let dir = tempfile::tempdir().unwrap();
        let project = create_project(dir.path(), "Synopsis").unwrap();
        let scene = scene_id(&project);
        let chapter = project
            .nodes
            .iter()
            .find(|node| node.kind == "chapter")
            .unwrap()
            .id
            .clone();
        let root = PathBuf::from(&project.path);
        write_scene(&root, &scene, "The harbor was quiet.", 4, None, &[]).unwrap();
        let saved = write_scene_meta(
            &root,
            &scene,
            "A light on the water.",
            "draft",
            &["night".into(), " night ".into(), "harbor".into()],
        )
        .unwrap();
        assert_eq!(saved.synopsis, "A light on the water.");
        assert_eq!(saved.status, "draft");
        assert_eq!(saved.labels, vec!["night", "harbor"]);
        let cards = list_scene_meta(&root).unwrap();
        assert_eq!(cards.len(), 1);
        assert_eq!(cards[0].synopsis, "A light on the water.");
        assert_eq!(cards[0].labels, vec!["night", "harbor"]);
        assert_eq!(saved.body, "The harbor was quiet.");
        write_chapter_body(&root, &chapter, "The town before the storm.").unwrap();
        assert_eq!(
            read_chapter_body(&root, &chapter).unwrap(),
            "The town before the storm."
        );
        let index = scan_index(&root).unwrap();
        let scene_doc = index.documents.iter().find(|doc| doc.id == scene).unwrap();
        assert!(scene_doc.body.contains("The harbor was quiet."));
        assert!(scene_doc.body.contains("A light on the water."));
        assert!(scene_doc.body.contains("draft"));
        assert!(scene_doc.body.contains("harbor"));
        let chapter_doc = index
            .documents
            .iter()
            .find(|doc| doc.id == chapter)
            .unwrap();
        assert_eq!(chapter_doc.body, "The town before the storm.");
        let cleared = write_scene_meta(&root, &scene, "  ", "", &[]).unwrap();
        assert!(cleared.synopsis.is_empty());
        let again = scan_index(&root).unwrap();
        let prose = again.documents.iter().find(|doc| doc.id == scene).unwrap();
        assert_eq!(prose.body, "The harbor was quiet.");
    }
}
