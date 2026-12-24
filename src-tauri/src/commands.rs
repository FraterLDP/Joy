use std::path::Path;

use base64::{Engine, engine::general_purpose::STANDARD};
use tauri::{AppHandle, Manager};

use crate::backup;
use crate::collections;
use crate::compile;
use crate::continuity;
use crate::history;
use crate::library;
use crate::model::*;
use crate::plot;
use crate::project;
use crate::review;
use crate::revision;
use crate::slate;
use crate::suggestions;
use crate::world;

fn recent_file(app: &AppHandle) -> Result<std::path::PathBuf, String> {
    let dir = app
        .path()
        .app_config_dir()
        .map_err(|_| "Joy could not find a place to remember recent projects.".to_string())?;
    Ok(dir.join("recent-projects.json"))
}

fn remember(app: &AppHandle, opened: &OpenedProject) {
    if let Ok(file) = recent_file(app) {
        let _ = project::remember_recent(&file, &opened.path, &opened.manifest.name);
    }
}

#[tauri::command]
pub fn recent_projects(app: AppHandle) -> Result<Vec<RecentProject>, String> {
    let recent = project::load_recent(&recent_file(&app)?);
    #[cfg(mobile)]
    return Ok(project::projects_on_phone(
        recent.unwrap_or_default(),
        Path::new(&phone_folder(app)?),
    ));
    #[cfg(not(mobile))]
    recent.map_err(|error| error.to_string())
}

/// Where the phone app keeps projects. On an iPhone this is the folder the Files app shows.
#[tauri::command]
pub fn phone_folder(app: AppHandle) -> Result<String, String> {
    let folder = if cfg!(target_os = "ios") {
        app.path().document_dir()
    } else {
        app.path().app_data_dir().map(|dir| dir.join("projects"))
    }
    .map_err(|error| error.to_string())?;
    std::fs::create_dir_all(&folder).map_err(|error| error.to_string())?;
    Ok(folder.to_string_lossy().into_owned())
}

#[tauri::command]
pub fn create_project(
    app: AppHandle,
    parent_dir: String,
    name: String,
) -> Result<OpenedProject, String> {
    let opened = project::create_project(Path::new(&parent_dir), &name)
        .map_err(|error| error.to_string())?;
    remember(&app, &opened);
    Ok(opened)
}

#[tauri::command]
pub fn open_project(app: AppHandle, path: String) -> Result<OpenedProject, String> {
    let opened = project::open_project(Path::new(&path)).map_err(|error| error.to_string())?;
    remember(&app, &opened);
    Ok(opened)
}

#[tauri::command]
pub fn update_project(path: String, update: ProjectUpdate) -> Result<Manifest, String> {
    project::update_project(Path::new(&path), update).map_err(|error| error.to_string())
}

#[tauri::command]
pub fn scan_index(path: String) -> Result<IndexDump, String> {
    project::scan_index(Path::new(&path)).map_err(|error| error.to_string())
}

#[tauri::command]
pub fn read_scene(path: String, id: String) -> Result<SceneContent, String> {
    project::read_scene(Path::new(&path), &id).map_err(|error| error.to_string())
}

#[tauri::command]
pub fn list_scene_meta(path: String) -> Result<Vec<crate::model::SceneMetaCard>, String> {
    project::list_scene_meta(Path::new(&path)).map_err(|error| error.to_string())
}

#[tauri::command]
pub fn write_scene_meta(
    path: String,
    id: String,
    synopsis: String,
    status: String,
    labels: Vec<String>,
) -> Result<SceneContent, String> {
    project::write_scene_meta(Path::new(&path), &id, &synopsis, &status, &labels)
        .map_err(|error| error.to_string())
}

#[tauri::command]
pub fn read_chapter_body(path: String, id: String) -> Result<String, String> {
    project::read_chapter_body(Path::new(&path), &id).map_err(|error| error.to_string())
}

#[tauri::command]
pub fn write_chapter_body(path: String, id: String, body: String) -> Result<String, String> {
    project::write_chapter_body(Path::new(&path), &id, &body).map_err(|error| error.to_string())
}

#[tauri::command]
pub fn write_scene(
    path: String,
    id: String,
    body: String,
    words: u32,
    yjs_base64: Option<String>,
    notes: Vec<MarginNote>,
    known: Option<Vec<String>>,
) -> Result<Option<SnapshotMeta>, String> {
    project::save_scene(
        Path::new(&path),
        &id,
        &body,
        words,
        yjs_base64.as_deref(),
        &notes,
        known.as_deref(),
    )
    .map_err(|error| error.to_string())
}

#[tauri::command]
pub fn replace_scene_text(
    path: String,
    id: String,
    body: String,
    words: u32,
    notes: Vec<MarginNote>,
    label: String,
) -> Result<SceneContent, String> {
    project::replace_scene_text(Path::new(&path), &id, &body, words, &notes, &label)
        .map_err(|error| error.to_string())
}

#[tauri::command]
pub fn create_node(
    path: String,
    parent_id: Option<String>,
    kind: String,
    title: String,
) -> Result<NodeMeta, String> {
    project::create_node(Path::new(&path), parent_id, &kind, &title)
        .map_err(|error| error.to_string())
}

#[tauri::command]
pub fn rename_node(path: String, id: String, title: String) -> Result<NodeMeta, String> {
    project::rename_node(Path::new(&path), &id, &title).map_err(|error| error.to_string())
}

#[tauri::command]
pub fn move_node(
    path: String,
    id: String,
    parent_id: Option<String>,
    ordered_ids: Vec<String>,
) -> Result<Vec<NodeMeta>, String> {
    project::move_node(Path::new(&path), &id, parent_id, &ordered_ids)
        .map_err(|error| error.to_string())
}

#[tauri::command]
pub fn delete_node(path: String, id: String) -> Result<Vec<NodeMeta>, String> {
    project::delete_node(Path::new(&path), &id).map_err(|error| error.to_string())
}

#[tauri::command]
pub fn list_trash(path: String) -> Result<Vec<crate::trash::TrashItem>, String> {
    project::list_trash(Path::new(&path)).map_err(|error| error.to_string())
}

#[tauri::command]
pub fn restore_trash(path: String, trash_id: String) -> Result<Vec<NodeMeta>, String> {
    project::restore_trash(Path::new(&path), &trash_id).map_err(|error| error.to_string())
}

#[tauri::command]
pub fn restore_all_trash(path: String) -> Result<Vec<NodeMeta>, String> {
    project::restore_all_trash(Path::new(&path)).map_err(|error| error.to_string())
}

#[tauri::command]
pub fn snapshot_chapter(
    path: String,
    chapter_id: String,
    label: String,
) -> Result<Vec<SnapshotMeta>, String> {
    project::snapshot_chapter(Path::new(&path), &chapter_id, &label)
        .map_err(|error| error.to_string())
}

#[tauri::command]
pub fn snapshot_project(path: String, label: String) -> Result<Vec<SnapshotMeta>, String> {
    project::snapshot_project(Path::new(&path), &label).map_err(|error| error.to_string())
}

#[tauri::command]
pub fn delete_snapshot(path: String, snapshot_id: String) -> Result<(), String> {
    project::delete_snapshot(Path::new(&path), &snapshot_id).map_err(|error| error.to_string())
}

#[tauri::command]
pub fn take_snapshot(
    path: String,
    scene_id: String,
    label: String,
) -> Result<SnapshotMeta, String> {
    project::take_snapshot(Path::new(&path), &scene_id, &label).map_err(|error| error.to_string())
}

#[tauri::command]
pub fn snapshot_text(
    path: String,
    scene_id: String,
    body: String,
    label: String,
) -> Result<SnapshotMeta, String> {
    project::snapshot_text(Path::new(&path), &scene_id, &body, &label)
        .map_err(|error| error.to_string())
}

#[tauri::command]
pub fn read_snapshot(path: String, snapshot_id: String) -> Result<SnapshotFile, String> {
    let (meta, body) = project::read_snapshot(Path::new(&path), &snapshot_id)
        .map_err(|error| error.to_string())?;
    Ok(SnapshotFile { meta, body })
}

#[tauri::command]
pub fn restore_snapshot(
    path: String,
    scene_id: String,
    snapshot_id: String,
) -> Result<SceneContent, String> {
    project::restore_snapshot(Path::new(&path), &scene_id, &snapshot_id)
        .map_err(|error| error.to_string())
}

#[tauri::command]
pub fn read_book(path: String, book_id: String) -> Result<BookExport, String> {
    project::read_book(Path::new(&path), &book_id).map_err(|error| error.to_string())
}

#[tauri::command(async)]
pub fn backup_project(path: String, dest_path: String) -> Result<(), String> {
    backup::backup_project(Path::new(&path), Path::new(&dest_path))
        .map_err(|error| error.to_string())
}

#[tauri::command]
pub fn read_auto_backup(path: String) -> Result<backup::AutoBackupSettings, String> {
    backup::read_auto_backup(Path::new(&path)).map_err(|error| error.to_string())
}

#[tauri::command]
pub fn write_auto_backup(
    path: String,
    settings: backup::AutoBackupSettings,
) -> Result<backup::AutoBackupSettings, String> {
    backup::write_auto_backup(Path::new(&path), &settings).map_err(|error| error.to_string())
}

#[tauri::command(async)]
pub fn list_backups(path: String) -> Result<Vec<backup::BackupFile>, String> {
    backup::list_backups(Path::new(&path)).map_err(|error| error.to_string())
}

#[tauri::command(async)]
pub fn scrivener_files(root: String) -> Result<Vec<String>, String> {
    crate::scrivener::list(Path::new(&root)).map_err(|error| error.to_string())
}

#[tauri::command(async)]
pub fn scrivener_file(root: String, path: String) -> Result<String, String> {
    crate::scrivener::read(Path::new(&root), &path).map_err(|error| error.to_string())
}

#[tauri::command(async)]
pub fn restore_backup(zip_path: String, parent_dir: String) -> Result<String, String> {
    backup::restore_backup(Path::new(&zip_path), Path::new(&parent_dir))
        .map(|path| path.to_string_lossy().to_string())
        .map_err(|error| error.to_string())
}

#[tauri::command(async)]
pub fn run_auto_backup(path: String, moment: String) -> Result<Option<String>, String> {
    backup::run_auto_backup(Path::new(&path), &moment).map_err(|error| error.to_string())
}

#[tauri::command]
pub fn write_export_file(dest_path: String, bytes_base64: String) -> Result<(), String> {
    let bytes = STANDARD
        .decode(bytes_base64.trim())
        .map_err(|_| "The export could not be written.".to_string())?;
    backup::write_export_file(Path::new(&dest_path), &bytes).map_err(|error| error.to_string())
}

#[tauri::command]
pub fn load_world(path: String) -> Result<world::WorldBundle, String> {
    world::load_world(Path::new(&path)).map_err(|error| error.to_string())
}

#[tauri::command]
pub fn write_entry(
    path: String,
    entry: world::CanonEntry,
    yjs_base64: Option<String>,
) -> Result<(), String> {
    world::write_entry(Path::new(&path), &entry, yjs_base64.as_deref())
        .map_err(|error| error.to_string())
}

#[tauri::command]
pub fn delete_entry(path: String, id: String) -> Result<(), String> {
    world::delete_entry(Path::new(&path), &id).map_err(|error| error.to_string())
}

#[tauri::command]
pub fn write_templates(path: String, templates: Vec<world::CustomTemplate>) -> Result<(), String> {
    world::write_templates(Path::new(&path), &templates).map_err(|error| error.to_string())
}

#[tauri::command]
pub fn write_map(path: String, map: world::StoryMap) -> Result<(), String> {
    world::write_map(Path::new(&path), &map).map_err(|error| error.to_string())
}

#[tauri::command]
pub fn delete_map(path: String, id: String) -> Result<(), String> {
    world::delete_map(Path::new(&path), &id).map_err(|error| error.to_string())
}

#[tauri::command]
pub fn write_map_image(
    path: String,
    id: String,
    file_name: String,
    bytes_base64: String,
) -> Result<String, String> {
    world::write_map_image(Path::new(&path), &id, &file_name, &bytes_base64)
        .map_err(|error| error.to_string())
}

#[tauri::command]
pub fn read_map_image(path: String, id: String) -> Result<Option<world::MapImage>, String> {
    world::read_map_image(Path::new(&path), &id).map_err(|error| error.to_string())
}

#[tauri::command]
pub fn write_calendar(path: String, calendar: world::StoryCalendar) -> Result<(), String> {
    world::write_calendar(Path::new(&path), &calendar).map_err(|error| error.to_string())
}

#[tauri::command]
pub fn delete_calendar(path: String, id: String) -> Result<(), String> {
    world::delete_calendar(Path::new(&path), &id).map_err(|error| error.to_string())
}

#[tauri::command]
pub fn write_timeline(path: String, timeline: world::Timeline) -> Result<(), String> {
    world::write_timeline(Path::new(&path), &timeline).map_err(|error| error.to_string())
}

#[tauri::command]
pub fn delete_timeline(path: String, id: String) -> Result<(), String> {
    world::delete_timeline(Path::new(&path), &id).map_err(|error| error.to_string())
}

#[tauri::command]
pub fn write_graph(path: String, graph: world::StoryGraph) -> Result<(), String> {
    world::write_graph(Path::new(&path), &graph).map_err(|error| error.to_string())
}

#[tauri::command]
pub fn delete_graph(path: String, id: String) -> Result<(), String> {
    world::delete_graph(Path::new(&path), &id).map_err(|error| error.to_string())
}

#[tauri::command]
pub fn list_prose(path: String) -> Result<Vec<world::ProseDoc>, String> {
    world::list_prose(Path::new(&path)).map_err(|error| error.to_string())
}

#[tauri::command]
pub fn load_board(path: String) -> Result<plot::PlotBoard, String> {
    plot::load_board(Path::new(&path)).map_err(|error| error.to_string())
}

#[tauri::command]
pub fn write_board(path: String, board: plot::PlotBoard) -> Result<(), String> {
    plot::write_board(Path::new(&path), &board).map_err(|error| error.to_string())
}

#[tauri::command]
pub fn load_plot_templates(path: String) -> Result<Vec<plot::BeatTemplate>, String> {
    plot::load_plot_templates(Path::new(&path)).map_err(|error| error.to_string())
}

#[tauri::command]
pub fn write_plot_templates(
    path: String,
    templates: Vec<plot::BeatTemplate>,
) -> Result<(), String> {
    plot::write_plot_templates(Path::new(&path), &templates).map_err(|error| error.to_string())
}

#[tauri::command]
pub fn load_continuity(path: String) -> Result<continuity::ContinuityState, String> {
    continuity::load_continuity(Path::new(&path)).map_err(|error| error.to_string())
}

#[tauri::command]
pub fn write_continuity(path: String, state: continuity::ContinuityState) -> Result<(), String> {
    continuity::write_continuity(Path::new(&path), &state).map_err(|error| error.to_string())
}

#[tauri::command]
pub fn load_review(path: String, kind: String) -> Result<serde_json::Value, String> {
    review::load_review(Path::new(&path), &kind).map_err(|error| error.to_string())
}

#[tauri::command]
pub fn write_review(path: String, kind: String, file: serde_json::Value) -> Result<(), String> {
    review::write_review(Path::new(&path), &kind, &file).map_err(|error| error.to_string())
}

#[tauri::command]
pub fn load_history(path: String) -> Result<history::WritingHistory, String> {
    history::load_history(Path::new(&path)).map_err(|error| error.to_string())
}

#[tauri::command]
pub fn write_history(
    path: String,
    history: history::WritingHistory,
) -> Result<history::WritingHistory, String> {
    history::write_history(Path::new(&path), &history).map_err(|error| error.to_string())
}

#[tauri::command]
pub fn load_compile(path: String) -> Result<compile::CompileFile, String> {
    compile::load_compile(Path::new(&path)).map_err(|error| error.to_string())
}

#[tauri::command]
pub fn write_compile(
    path: String,
    file: compile::CompileFile,
) -> Result<compile::CompileFile, String> {
    compile::write_compile(Path::new(&path), &file).map_err(|error| error.to_string())
}

#[tauri::command]
pub fn load_revision(path: String) -> Result<revision::RevisionFile, String> {
    revision::load_revision(Path::new(&path)).map_err(|error| error.to_string())
}

#[tauri::command]
pub fn write_revision(
    path: String,
    file: revision::RevisionFile,
) -> Result<revision::RevisionFile, String> {
    revision::write_revision(Path::new(&path), &file).map_err(|error| error.to_string())
}

#[tauri::command]
pub fn load_collections(path: String) -> Result<collections::CollectionFile, String> {
    collections::load_collections(Path::new(&path)).map_err(|error| error.to_string())
}

#[tauri::command]
pub fn write_collections(
    path: String,
    file: collections::CollectionFile,
) -> Result<collections::CollectionFile, String> {
    collections::write_collections(Path::new(&path), &file).map_err(|error| error.to_string())
}

#[tauri::command]
pub fn read_asset(path: String, name: String) -> Result<Option<String>, String> {
    continuity::read_asset(Path::new(&path), &name).map_err(|error| error.to_string())
}

#[tauri::command]
pub fn write_asset(
    path: String,
    file_name: String,
    bytes_base64: String,
) -> Result<String, String> {
    continuity::write_asset(Path::new(&path), &file_name, &bytes_base64)
        .map_err(|error| error.to_string())
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SnapshotFile {
    pub meta: SnapshotMeta,
    pub body: String,
}

#[tauri::command]
pub fn read_record(path: String) -> Result<String, String> {
    crate::record::read_record(Path::new(&path)).map_err(|error| error.to_string())
}

#[tauri::command]
pub fn add_to_record(path: String, line: String) -> Result<(), String> {
    crate::record::add_to_record(Path::new(&path), &line).map_err(|error| error.to_string())
}

#[tauri::command]
pub fn load_suggestions(path: String) -> Result<suggestions::SuggestionFile, String> {
    suggestions::load_suggestions(Path::new(&path)).map_err(|error| error.to_string())
}

#[tauri::command]
pub fn write_suggestions(path: String, file: suggestions::SuggestionFile) -> Result<(), String> {
    suggestions::write_suggestions(Path::new(&path), &file).map_err(|error| error.to_string())
}

#[tauri::command]
pub fn list_library(path: String) -> Result<Vec<library::LibraryDoc>, String> {
    library::list_library(Path::new(&path)).map_err(|error| error.to_string())
}

#[tauri::command]
pub fn read_library_doc(path: String, id: String) -> Result<library::LibraryDoc, String> {
    library::read_library_doc(Path::new(&path), &id).map_err(|error| error.to_string())
}

#[tauri::command]
pub fn create_library_doc(
    path: String,
    input: library::LibraryDocInput,
) -> Result<library::LibraryDoc, String> {
    library::create_library_doc(Path::new(&path), &input).map_err(|error| error.to_string())
}

#[tauri::command]
pub fn update_library_doc(
    path: String,
    id: String,
    update: library::LibraryDocUpdate,
) -> Result<library::LibraryDoc, String> {
    library::update_library_doc(Path::new(&path), &id, &update).map_err(|error| error.to_string())
}

#[tauri::command]
pub fn delete_library_doc(path: String, id: String) -> Result<(), String> {
    library::delete_library_doc(Path::new(&path), &id).map_err(|error| error.to_string())
}

#[tauri::command]
pub fn list_slate_sessions(path: String) -> Result<Vec<slate::SlateSession>, String> {
    slate::list_slate_sessions(Path::new(&path)).map_err(|error| error.to_string())
}

#[tauri::command]
pub fn write_slate_session(path: String, session: slate::SlateSession) -> Result<(), String> {
    slate::write_slate_session(Path::new(&path), &session).map_err(|error| error.to_string())
}

#[tauri::command]
pub fn delete_slate_session(path: String, id: String) -> Result<(), String> {
    slate::delete_slate_session(Path::new(&path), &id).map_err(|error| error.to_string())
}

#[tauri::command]
pub fn load_idea_bank(path: String) -> Result<serde_json::Value, String> {
    slate::load_idea_bank(Path::new(&path)).map_err(|error| error.to_string())
}

#[tauri::command]
pub fn write_idea_bank(path: String, bank: serde_json::Value) -> Result<(), String> {
    slate::write_idea_bank(Path::new(&path), &bank).map_err(|error| error.to_string())
}

#[tauri::command]
pub fn keychain_set(account: String, secret: String) -> Result<(), String> {
    #[cfg(feature = "pioneer")]
    if account.eq_ignore_ascii_case(crate::chatgpt::KEY_ACCOUNT) {
        return Err("That credential is managed by Joy.".into());
    }
    crate::keychain::set_secret(&account, &secret)
}

#[tauri::command]
pub fn keychain_get(account: String) -> Result<Option<String>, String> {
    #[cfg(feature = "pioneer")]
    if account.eq_ignore_ascii_case(crate::chatgpt::KEY_ACCOUNT) {
        return Err("That credential is managed by Joy.".into());
    }
    crate::keychain::get_secret(&account)
}

#[derive(serde::Serialize)]
pub struct ConnectorStart {
    pub token: String,
    pub note: String,
}

/// The connector's Node process, so a restart replaces it and closing Joy stops it.
#[derive(Default)]
pub struct Connector(std::sync::Mutex<Option<std::process::Child>>);

impl Connector {
    pub fn stop(&self) {
        if let Ok(mut slot) = self.0.lock() {
            if let Some(mut child) = slot.take() {
                let _ = child.kill();
                let _ = child.wait();
            }
        }
    }
}

#[tauri::command]
pub async fn start_mcp(
    app: AppHandle,
    project: String,
    write: bool,
) -> Result<ConnectorStart, String> {
    #[cfg(not(feature = "pioneer"))]
    {
        let _ = (app, project, write);
        return Err("This build has no AI.".into());
    }
    #[cfg(feature = "pioneer")]
    {
        // Starting waits for the port, so keep it off the UI thread.
        tauri::async_runtime::spawn_blocking(move || start_connector(&app, &project, write))
            .await
            .map_err(|error| error.to_string())?
    }
}

#[cfg(feature = "pioneer")]
const CONNECTOR_PORT: u16 = 47321;

/// The connector script bundled with Joy, as a plain path Node can open.
#[cfg(feature = "pioneer")]
fn connector_script(app: &AppHandle) -> Result<std::path::PathBuf, String> {
    let server = app
        .path()
        .resolve(
            "pioneer/mcp/server.mjs",
            tauri::path::BaseDirectory::Resource,
        )
        .map_err(|error| error.to_string())?;
    #[cfg(debug_assertions)]
    let server = if server.is_file() {
        server
    } else {
        Path::new(env!("CARGO_MANIFEST_DIR")).join("../pioneer/mcp/server.mjs")
    };
    if !server.is_file() {
        return Err("The Pioneer connector resource is missing.".into());
    }
    // On Windows the resource path is a verbatim `\\?\C:\...` path, and Node
    // exits at once when its entry script is given that way.
    Ok(dunce::simplified(&server).to_path_buf())
}

/// The file that tells the connector which project is open in Joy.
#[cfg(feature = "pioneer")]
fn current_project_file(app: &AppHandle) -> Result<std::path::PathBuf, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|error| error.to_string())?;
    Ok(dunce::simplified(&dir).join("claude-desktop.json"))
}

/// Tells the connector which project is open. `None` shares nothing.
#[tauri::command]
pub fn claude_desktop_follow(
    app: AppHandle,
    project: Option<String>,
    sealed: bool,
) -> Result<(), String> {
    #[cfg(not(feature = "pioneer"))]
    {
        let _ = (app, project, sealed);
        Err("This build has no AI.".into())
    }
    #[cfg(feature = "pioneer")]
    {
        let file = current_project_file(&app)?;
        let shared = if sealed { None } else { project.as_deref() };
        crate::claude_desktop::write_current(&file, shared, sealed)
            .map_err(|error| error.to_string())
    }
}

#[tauri::command]
pub fn claude_desktop_status() -> Result<crate::claude_desktop::DesktopStatus, String> {
    #[cfg(not(feature = "pioneer"))]
    {
        Err("This build has no AI.".into())
    }
    #[cfg(feature = "pioneer")]
    {
        Ok(crate::claude_desktop::status(
            &crate::claude_desktop::config_paths(),
        ))
    }
}

/// Adds Joy to Claude Desktop's settings. Claude Desktop starts the connector itself.
#[tauri::command]
pub fn claude_desktop_install(app: AppHandle, write: bool) -> Result<Vec<String>, String> {
    #[cfg(not(feature = "pioneer"))]
    {
        let _ = (app, write);
        Err("This build has no AI.".into())
    }
    #[cfg(feature = "pioneer")]
    {
        let script = connector_script(&app)?;
        let current = current_project_file(&app)?;
        let entry = crate::claude_desktop::server_entry(
            &crate::claude_desktop::find_node(),
            &script,
            &current,
            write,
        );
        crate::claude_desktop::install(&crate::claude_desktop::config_paths(), &entry)
            .map_err(|error| error.to_string())
    }
}

#[tauri::command]
pub fn claude_desktop_uninstall() -> Result<(), String> {
    #[cfg(not(feature = "pioneer"))]
    {
        Err("This build has no AI.".into())
    }
    #[cfg(feature = "pioneer")]
    {
        crate::claude_desktop::uninstall(&crate::claude_desktop::config_paths())
            .map_err(|error| error.to_string())
    }
}

#[cfg(feature = "pioneer")]
fn start_connector(app: &AppHandle, project: &str, write: bool) -> Result<ConnectorStart, String> {
    use std::io::Read;
    use std::net::{SocketAddr, TcpStream};
    use std::process::{Command, Stdio};
    use std::sync::{Arc, Mutex};
    use std::time::{Duration, Instant};

    let server = connector_script(app)?;

    let connector = app.state::<Connector>();
    connector.stop();

    let address = SocketAddr::from(([127, 0, 0, 1], CONNECTOR_PORT));
    let reachable = || TcpStream::connect_timeout(&address, Duration::from_millis(200)).is_ok();
    let free_by = Instant::now() + Duration::from_secs(2);
    while reachable() {
        if Instant::now() >= free_by {
            return Err(format!(
                "Port {CONNECTOR_PORT} is already in use. Another connector may still be running. Close it and try again."
            ));
        }
        std::thread::sleep(Duration::from_millis(100));
    }

    let token = uuid::Uuid::new_v4().to_string();
    crate::keychain::set_secret("mcp", &token)?;
    let mut command = Command::new("node");
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x08000000); // CREATE_NO_WINDOW
    }
    let mut child = command
        .arg(&server)
        .env("JOY_MCP_TOKEN", &token)
        .env("JOY_PROJECT", project)
        .env("JOY_MCP_PORT", CONNECTOR_PORT.to_string())
        .env("JOY_MCP_WRITE", if write { "1" } else { "0" })
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|error| format!("The connector needs Node.js on PATH. {error}"))?;

    // Keep draining stderr so a chatty connector never blocks on a full pipe.
    let errors = Arc::new(Mutex::new(String::new()));
    if let Some(mut stderr) = child.stderr.take() {
        let errors = Arc::clone(&errors);
        std::thread::spawn(move || {
            let mut buffer = [0u8; 1024];
            while let Ok(read) = stderr.read(&mut buffer) {
                if read == 0 {
                    break;
                }
                if let Ok(mut text) = errors.lock() {
                    if text.len() < 16 * 1024 {
                        text.push_str(&String::from_utf8_lossy(&buffer[..read]));
                    }
                }
            }
        });
    }

    let ready_by = Instant::now() + Duration::from_secs(5);
    loop {
        if let Ok(Some(status)) = child.try_wait() {
            std::thread::sleep(Duration::from_millis(150));
            let detail = errors.lock().map(|text| text.clone()).unwrap_or_default();
            return Err(connector_failed(&status.to_string(), &detail));
        }
        if reachable() {
            break;
        }
        if Instant::now() >= ready_by {
            let _ = child.kill();
            let _ = child.wait();
            return Err("The connector did not start listening within 5 seconds.".into());
        }
        std::thread::sleep(Duration::from_millis(100));
    }

    if let Ok(mut slot) = connector.0.lock() {
        *slot = Some(child);
    }
    Ok(ConnectorStart {
        token,
        note: format!(
            "Listening on 127.0.0.1:{CONNECTOR_PORT}. The token is in the keychain, not the project."
        ),
    })
}

/// Turns Node's crash output into one line the writer can act on.
#[cfg(feature = "pioneer")]
fn connector_failed(status: &str, stderr: &str) -> String {
    let line = stderr
        .lines()
        .map(str::trim)
        .find(|line| line.starts_with("Error") || line.contains("Error:"))
        .or_else(|| {
            stderr
                .lines()
                .map(str::trim)
                .rev()
                .find(|line| !line.is_empty())
        });
    match line {
        Some(line) => format!("The connector stopped right away ({status}). {line}"),
        None => format!("The connector stopped right away ({status})."),
    }
}

#[cfg(all(test, feature = "pioneer"))]
mod connector_tests {
    use super::connector_failed;

    #[test]
    fn reports_the_node_error_line() {
        let stderr = "node:fs:2745\n    const out = binding.lstat(base);\n\nError: EISDIR: illegal operation on a directory, lstat 'C:'\n    at Object.realpathSync (node:fs:2745:25)\n\nNode.js v24.16.0\n";
        assert_eq!(
            connector_failed("exit code: 1", stderr),
            "The connector stopped right away (exit code: 1). Error: EISDIR: illegal operation on a directory, lstat 'C:'"
        );
    }

    #[test]
    fn falls_back_to_the_last_line() {
        assert_eq!(
            connector_failed("exit code: 1", "Set JOY_MCP_TOKEN and JOY_PROJECT.\n"),
            "The connector stopped right away (exit code: 1). Set JOY_MCP_TOKEN and JOY_PROJECT."
        );
    }

    #[test]
    fn verbatim_paths_are_simplified() {
        let path = std::path::Path::new(r"\\?\C:\Users\writer\Joy Pioneer\pioneer\mcp\server.mjs");
        let simple = dunce::simplified(path);
        if cfg!(windows) {
            assert_eq!(
                simple,
                std::path::Path::new(r"C:\Users\writer\Joy Pioneer\pioneer\mcp\server.mjs")
            );
        }
    }
}
