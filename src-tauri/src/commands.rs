use std::path::Path;

use base64::{Engine, engine::general_purpose::STANDARD};
use tauri::{AppHandle, Manager};

use crate::backup;
use crate::continuity;
use crate::model::*;
use crate::plot;
use crate::project;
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
    project::load_recent(&recent_file(&app)?).map_err(|error| error.to_string())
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

#[derive(serde::Deserialize)]
#[serde(rename_all="camelCase")]
pub struct SceneWriteGuard{yjs_base64:Option<String>, notes:Vec<MarginNote>,body:String,archive:bool}
#[tauri::command]
pub fn write_scene(
    path: String,
    id: String,
    body: String,
    words: u32,
    yjs_base64: Option<String>,
    notes: Vec<MarginNote>,guard:Option<SceneWriteGuard>,
) -> Result<(), String> {
    static WRITER:std::sync::Mutex<()>=std::sync::Mutex::new(());
    let _lock=WRITER.lock().map_err(|_|"The scene writer is busy.".to_string())?;
    if let Some(guard)=guard{
        let root=Path::new(&path);
        let current=project::read_scene(root,&id).map_err(|e|e.to_string())?;
        if current.yjs_base64!=guard.yjs_base64 || current.notes!=guard.notes || current.body!=guard.body {
            return Err("The scene changed while saving. Save again to merge both edits.".into())
        }
        if guard.archive{project::archive_scene(root,&id).map_err(|e|e.to_string())?;}
    }
    project::write_scene(
        Path::new(&path),
        &id,
        &body,
        words,
        yjs_base64.as_deref(),
        &notes,
    )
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
pub fn snapshot_chapter(
    path: String,
    chapter_id: String,
    label: String,
) -> Result<Vec<SnapshotMeta>, String> {
    project::snapshot_chapter(Path::new(&path), &chapter_id, &label).map_err(|error| error.to_string())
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

#[tauri::command]
pub fn backup_project(path: String, dest_path: String) -> Result<(), String> {
    backup::backup_project(Path::new(&path), Path::new(&dest_path))
        .map_err(|error| error.to_string())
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
pub fn load_suggestions(path: String) -> Result<suggestions::SuggestionFile, String> {
    suggestions::load_suggestions(Path::new(&path)).map_err(|error| error.to_string())
}

#[tauri::command]
pub fn write_suggestions(path: String, file: suggestions::SuggestionFile) -> Result<(), String> {
    suggestions::write_suggestions(Path::new(&path), &file).map_err(|error| error.to_string())
}

#[tauri::command]
pub fn keychain_set(account: String, secret: String) -> Result<(), String> {
    crate::keychain::set_secret(&account, &secret)
}

#[tauri::command]
pub fn keychain_get(account: String) -> Result<Option<String>, String> {
    crate::keychain::get_secret(&account)
}

#[derive(serde::Serialize)]
pub struct ConnectorStart {
    pub token: String,
    pub note: String,
}

#[tauri::command]
pub fn start_mcp(app: AppHandle, project: String, write: bool) -> Result<ConnectorStart, String> {
    #[cfg(not(feature = "pioneer"))]
    {
        let _ = (app, project, write);
        return Err("This build has no AI.".into());
    }
    #[cfg(feature = "pioneer")]
    {
        let server = app
            .path()
            .resolve("pioneer/mcp/server.mjs", tauri::path::BaseDirectory::Resource)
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
        let token = uuid::Uuid::new_v4().to_string();
        crate::keychain::set_secret("mcp", &token)?;
        let mut command = std::process::Command::new("node");
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            command.creation_flags(0x08000000); // CREATE_NO_WINDOW
        }
        command
            .arg(server)
            .env("JOY_MCP_TOKEN", &token)
            .env("JOY_PROJECT", &project)
            .env("JOY_MCP_PORT", "47321")
            .env("JOY_MCP_WRITE", if write { "1" } else { "0" })
            .spawn()
            .map_err(|error| format!("The connector needs Node.js on PATH. {error}"))?;
        Ok(ConnectorStart {
            token,
            note: "Listening on 127.0.0.1:47321. The token is in the keychain, not the project.".into(),
        })
    }
}

#[tauri::command]
pub fn mobile_local_root(app:AppHandle)->Result<String,String>{
    #[cfg(target_os="ios")]
    let root=app.path().document_dir();
    #[cfg(not(target_os="ios"))]
    let root=app.path().app_data_dir().map(|dir|dir.join("projects"));
    let root=root.map_err(|e|e.to_string())?;
    std::fs::create_dir_all(&root).map_err(|e|e.to_string())?;
    Ok(root.to_string_lossy().into_owned())
}
#[tauri::command]
pub fn sync_markdown(path:String,id:String,body:String,expected:String)->Result<(),String>{
 project::sync_markdown(Path::new(&path),&id,&body,&expected).map_err(|e|e.to_string())
}
