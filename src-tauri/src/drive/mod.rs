//! Google Drive sync, for a writer who turns it on.

mod account;
mod google;
mod sync;

use std::fs;
use std::path::{Path, PathBuf};

use serde::Serialize;
use tauri::{AppHandle, Manager, State};
use tokio::sync::Mutex;

use account::Access;
use google::{Drive, Project};
use sync::{Report, SyncState};

use crate::error::{AppError, AppResult};
use crate::project::read_manifest;
use crate::store::{read_json_or_default, write_json};

/// One request to Drive at a time, so two syncs never work on one book.
#[derive(Default)]
pub struct DriveAccess(Mutex<Access>);

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Status {
    available: bool,
    connected: bool,
    /// This project is kept in Drive.
    on: bool,
    synced: String,
}

/// Kept with the app and not in the project, because a copy of the project must not carry it.
fn state_path(app: &AppHandle, project: &str) -> AppResult<PathBuf> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|_| AppError::new("Joy could not find its settings folder."))?;
    let key = &sync::sha(project.as_bytes())[..32];
    Ok(dir.join("drive").join(format!("{key}.json")))
}

fn text(error: AppError) -> String {
    error.to_string()
}

async fn drive(app: &AppHandle, access: &mut Access, folder: String) -> AppResult<Drive> {
    let client = google::client()?;
    let token = account::token(app, &client, access).await?;
    Ok(Drive::new(client, google::API, token, folder))
}

#[tauri::command]
pub fn drive_status(app: AppHandle, path: Option<String>) -> Result<Status, String> {
    let state: SyncState = match &path {
        Some(path) => read_json_or_default(&state_path(&app, path).map_err(text)?).map_err(text)?,
        None => SyncState::default(),
    };
    let available = account::available();
    Ok(Status {
        available,
        connected: available && account::connected(&app),
        on: !state.folder.is_empty(),
        synced: state.synced,
    })
}

/// Opens the browser to sign in, and gives back the address of the account.
#[tauri::command]
pub async fn drive_connect(
    app: AppHandle,
    access: State<'_, DriveAccess>,
) -> Result<String, String> {
    if !account::available() {
        return Err("This build of Joy was made without Google Drive.".into());
    }
    let client = google::client().map_err(text)?;
    let fresh = account::sign_in(&app, &client).await.map_err(text)?;
    let mut access = access.0.lock().await;
    *access = fresh;
    let drive = drive(&app, &mut access, String::new())
        .await
        .map_err(text)?;
    drive.account().await.map_err(text)
}

#[tauri::command]
pub async fn drive_disconnect(
    app: AppHandle,
    access: State<'_, DriveAccess>,
) -> Result<(), String> {
    let mut access = access.0.lock().await;
    let client = google::client().map_err(text)?;
    account::sign_out(&app, &client, &mut access)
        .await
        .map_err(text)
}

/// Starts keeping this project in Drive. The first `drive_sync` sends it.
#[tauri::command]
pub async fn drive_turn_on(
    app: AppHandle,
    access: State<'_, DriveAccess>,
    path: String,
) -> Result<(), String> {
    let mut access = access.0.lock().await;
    let run = async {
        let manifest = read_manifest(Path::new(&path))?;
        let drive = drive(&app, &mut access, String::new()).await?;
        let folder = drive.project_folder(&manifest.id, &manifest.name).await?;
        let mut state = SyncState::default();
        state.folder = folder;
        write_json(&state_path(&app, &path)?, &state)
    };
    run.await.map_err(text)
}

/// Stops syncing. Both copies stay where they are.
#[tauri::command]
pub async fn drive_turn_off(
    app: AppHandle,
    access: State<'_, DriveAccess>,
    path: String,
) -> Result<(), String> {
    let _one_at_a_time = access.0.lock().await;
    let file = state_path(&app, &path).map_err(text)?;
    match fs::remove_file(file) {
        Err(error) if error.kind() != std::io::ErrorKind::NotFound => Err(error.to_string()),
        _ => Ok(()),
    }
}

#[tauri::command]
pub async fn drive_sync(
    app: AppHandle,
    access: State<'_, DriveAccess>,
    path: String,
) -> Result<Report, String> {
    let mut access = access.0.lock().await;
    run_sync(&app, &mut access, &path).await.map_err(text)
}

async fn run_sync(app: &AppHandle, access: &mut Access, path: &str) -> AppResult<Report> {
    let file = state_path(app, path)?;
    let mut state: SyncState = read_json_or_default(&file)?;
    if state.folder.is_empty() {
        return Err(AppError::new("This project is not kept in Google Drive."));
    }
    let mut drive = drive(app, access, state.folder.clone()).await?;
    let report = sync::sync_fully(Path::new(path), &mut state, &mut drive).await;
    write_json(&file, &state)?;
    report
}

#[tauri::command]
pub async fn drive_projects(
    app: AppHandle,
    access: State<'_, DriveAccess>,
) -> Result<Vec<Project>, String> {
    let mut access = access.0.lock().await;
    let drive = drive(&app, &mut access, String::new())
        .await
        .map_err(text)?;
    drive.projects().await.map_err(text)
}

/// Copies a project from Drive into a folder on this device, and gives back where it is.
#[tauri::command]
pub async fn drive_open(
    app: AppHandle,
    access: State<'_, DriveAccess>,
    folder: String,
    name: String,
    parent_dir: String,
) -> Result<String, String> {
    let mut access = access.0.lock().await;
    open(&app, &mut access, folder, &name, Path::new(&parent_dir))
        .await
        .map_err(text)
}

async fn open(
    app: &AppHandle,
    access: &mut Access,
    folder: String,
    name: &str,
    parent: &Path,
) -> AppResult<String> {
    let name = folder_name(name);
    let mut root = parent.join(&name);
    for number in 2.. {
        let path = root.to_string_lossy().into_owned();
        let old: SyncState = read_json_or_default(&state_path(app, &path)?)?;
        let empty = !root.exists() || fs::read_dir(&root)?.next().is_none();
        // The same book, already here or cut off half way, is brought up to date.
        if empty || old.folder == folder {
            break;
        }
        root = parent.join(format!("{name} {number}"));
    }
    let path = root.to_string_lossy().into_owned();
    let file = state_path(app, &path)?;
    let mut state: SyncState = if root.exists() {
        read_json_or_default(&file)?
    } else {
        // The folder was deleted here. Remembering its files would delete them in Drive too.
        SyncState::default()
    };
    state.folder = folder;
    fs::create_dir_all(&root)?;
    write_json(&file, &state)?;
    let mut drive = drive(app, access, state.folder.clone()).await?;
    let report = sync::sync_fully(&root, &mut state, &mut drive).await;
    write_json(&file, &state)?;
    report?;
    if !root.join("joy.project.json").is_file() {
        return Err(AppError::new(
            "That book has not finished uploading from the other device. Sync it there, then try again.",
        ));
    }
    Ok(path)
}

/// A name from Drive that every system takes as a folder.
fn folder_name(name: &str) -> String {
    let clean: String = name
        .chars()
        .map(|c| {
            if c.is_control() || "<>:\"/\\|?*".contains(c) {
                ' '
            } else {
                c
            }
        })
        .collect();
    let clean = clean.trim().trim_matches('.').trim();
    if clean.is_empty() {
        "Joy project".into()
    } else {
        clean.chars().take(80).collect()
    }
}
