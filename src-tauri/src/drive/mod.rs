//! Google Drive sync, for a writer who turns it on.

mod account;
mod google;
mod lock;
mod sync;

use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};

use base64::{Engine, engine::general_purpose::STANDARD};
use serde::Serialize;
use tauri::{AppHandle, Manager, State};
use tokio::sync::Mutex;

use account::Access;
use google::{Drive, Project};
use lock::{Key, LOCK, LockFile, Locked};
use sync::{Leaving, Remote, Report, SyncState};
use zeroize::Zeroizing;

use crate::error::{AppError, AppResult};
use crate::model::Manifest;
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
    /// Google keeps this project as files it cannot read.
    encrypted: bool,
    /// This device needs the passphrase before it can sync.
    locked: bool,
    /// The folder it moves out of is still in Drive.
    moving: bool,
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
        encrypted: !state.lock.is_empty(),
        locked: !state.lock.is_empty() && key_for(&app, &state.lock).is_err(),
        moving: state.leaving.is_some(),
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

#[derive(Serialize)]
pub struct Picked {
    account: String,
    files: Vec<String>,
}

/// Opens Google's page for choosing files, and gives back the ones chosen. It also connects the
/// account when none was. None when the writer closed the page.
#[tauri::command]
pub async fn drive_pick(
    app: AppHandle,
    access: State<'_, DriveAccess>,
) -> Result<Option<Picked>, String> {
    if !account::available() {
        return Err("This build of Joy was made without Google Drive.".into());
    }
    let run = async {
        let client = google::client()?;
        let before = if account::connected(&app) {
            let mut access = access.0.lock().await;
            match drive(&app, &mut access, String::new()).await {
                Ok(drive) => Some(drive.account().await?),
                Err(error) if account::signed_out(&error) => None,
                Err(error) => return Err(error),
            }
        } else {
            None
        };
        // The lock is free while the writer looks through their files, so sync goes on.
        let Some(choice) = account::choose(&app, &client, before.as_deref()).await? else {
            return Ok(None);
        };
        let account = Drive::new(client, google::API, choice.token(), String::new())
            .account()
            .await?;
        // Taking the other account would stop this one's books from syncing.
        if let Some(before) = before.filter(|before| *before != account) {
            return Err(AppError::new(format!(
                "Those files are in the Google account {account}, and Joy is connected to {before}. Choose files from {before}, or disconnect it in Settings first."
            )));
        }
        let mut access = access.0.lock().await;
        let (fresh, files) = choice.accept(&app)?;
        *access = fresh;
        Ok(Some(Picked { account, files }))
    };
    run.await.map_err(text)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Paper {
    file_name: String,
    changed: String,
    base64: String,
}

/// Reads one chosen file. None when it is not in Drive any more.
#[tauri::command]
pub async fn drive_read(
    app: AppHandle,
    access: State<'_, DriveAccess>,
    id: String,
) -> Result<Option<Paper>, String> {
    let drive = {
        let mut access = access.0.lock().await;
        drive(&app, &mut access, String::new())
            .await
            .map_err(text)?
    };
    let Some(file) = drive.chosen(&id).await.map_err(text)? else {
        return Ok(None);
    };
    let (file_name, bytes) = drive.read_chosen(&file).await.map_err(text)?;
    Ok(Some(Paper {
        file_name,
        changed: file.changed,
        base64: STANDARD.encode(bytes),
    }))
}

/// When each chosen file last changed. A file that is gone is left out.
#[tauri::command]
pub async fn drive_changes(
    app: AppHandle,
    access: State<'_, DriveAccess>,
    ids: Vec<String>,
) -> Result<BTreeMap<String, String>, String> {
    let drive = {
        let mut access = access.0.lock().await;
        drive(&app, &mut access, String::new())
            .await
            .map_err(text)?
    };
    let mut changes = BTreeMap::new();
    for group in ids.chunks(8) {
        let mut asking = tokio::task::JoinSet::new();
        for id in group {
            let (drive, id) = (drive.clone(), id.clone());
            asking.spawn(async move { drive.chosen(&id).await });
        }
        while let Some(answer) = asking.join_next().await {
            let answer = answer.map_err(|error| error.to_string())?;
            if let Some(file) = answer.map_err(text)? {
                changes.insert(file.id, file.changed);
            }
        }
    }
    Ok(changes)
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

/// Where the key to an encrypted book is kept on this device.
fn key_name(lock: &str) -> String {
    format!("book-key-{lock}")
}

fn key_for(app: &AppHandle, lock: &str) -> AppResult<Key> {
    match account::kept(app, &key_name(lock))? {
        Some(text) => Key::from_text(&text),
        None => Err(AppError::new(
            "Type the passphrase for this book in Settings, so Joy can sync it here.",
        )),
    }
}

/// Starts keeping this project in Drive. The first `drive_sync` sends it. True means the copy in
/// Drive is encrypted and `drive_unlock` must open it first.
#[tauri::command]
pub async fn drive_turn_on(
    app: AppHandle,
    access: State<'_, DriveAccess>,
    path: String,
) -> Result<bool, String> {
    let mut access = access.0.lock().await;
    let run = async {
        let manifest = read_manifest(Path::new(&path))?;
        let drive = drive(&app, &mut access, String::new()).await?;
        let folder = match drive.folders_of(&manifest.id).await?.into_iter().next() {
            Some(found) if found.locked => return Ok(true),
            Some(found) => found.folder,
            None => drive.make_project(&manifest.id, &manifest.name).await?,
        };
        let mut state = SyncState::default();
        state.folder = folder;
        write_json(&state_path(&app, &path)?, &state)?;
        Ok(false)
    };
    run.await.map_err(text)
}

/// Opens an encrypted book on this device with its passphrase or recovery code, and keeps its
/// key in the device's password store.
#[tauri::command]
pub async fn drive_unlock(
    app: AppHandle,
    access: State<'_, DriveAccess>,
    path: String,
    secret: String,
) -> Result<(), String> {
    let secret = Zeroizing::new(secret);
    let mut access = access.0.lock().await;
    let run = async {
        let file = state_path(&app, &path)?;
        let mut state: SyncState = read_json_or_default(&file)?;
        let drive = drive(&app, &mut access, String::new()).await?;
        if state.folder.is_empty() {
            let id = read_manifest(Path::new(&path))?.id;
            let mut found = drive.folders_of(&id).await?.into_iter();
            let locked = found.next().filter(|found| found.locked);
            state.folder = locked
                .ok_or_else(|| AppError::new("This book is not encrypted in Google Drive."))?
                .folder;
            // Left by a move that another device, or this one, did not finish.
            state.leaving = found.find(|other| !other.locked).map(|other| Leaving {
                folder: other.folder,
                ..Leaving::default()
            });
        }
        state.lock = unlock(&app, &drive, &state.folder, &secret).await?;
        write_json(&file, &state)
    };
    run.await.map_err(text)
}

/// Gives back which lock it was.
async fn unlock(app: &AppHandle, drive: &Drive, folder: &str, secret: &str) -> AppResult<String> {
    let (_, lock) = drive.read_lock(folder).await?;
    let key = lock.open(secret)?;
    account::keep(app, &key_name(&lock.id), &key.to_text())?;
    Ok(lock.id)
}

/// Moves the book to a new folder that only the passphrase opens. The first `drive_sync` sends
/// it there, and then the readable copy goes to Drive's trash. Gives back the recovery code.
#[tauri::command]
pub async fn drive_encrypt(
    app: AppHandle,
    access: State<'_, DriveAccess>,
    path: String,
    passphrase: String,
) -> Result<String, String> {
    let passphrase = Zeroizing::new(passphrase);
    let mut access = access.0.lock().await;
    let run = async {
        let (lock, key, code) = LockFile::new(&passphrase)?;
        let id = read_manifest(Path::new(&path))?.id;
        let mut state = ready_to_move(&app, &mut access, &path).await?;
        let drive = drive(&app, &mut access, String::new()).await?;
        let found = drive.folders_of(&id).await?.into_iter().next();
        if found.as_ref().is_some_and(|found| found.locked) {
            return Err(AppError::new(google::ALREADY));
        }
        if state.folder.is_empty() {
            state.folder = found.map(|found| found.folder).unwrap_or_default();
        }
        account::keep(&app, &key_name(&lock.id), &key.to_text())?;
        let folder = drive.make_locked(&id, &lock).await?;
        write_json(&state_path(&app, &path)?, &moved(state, folder, lock.id))?;
        Ok(code)
    };
    run.await.map_err(text)
}

/// Moves the book back to a folder with readable files.
#[tauri::command]
pub async fn drive_decrypt(
    app: AppHandle,
    access: State<'_, DriveAccess>,
    path: String,
) -> Result<(), String> {
    let mut access = access.0.lock().await;
    let run = async {
        let manifest = read_manifest(Path::new(&path))?;
        let state = ready_to_move(&app, &mut access, &path).await?;
        if state.lock.is_empty() {
            return Ok(());
        }
        let drive = drive(&app, &mut access, String::new()).await?;
        let folder = drive.make_project(&manifest.id, &manifest.name).await?;
        let next = moved(state, folder, String::new());
        write_json(&state_path(&app, &path)?, &next)
    };
    run.await.map_err(text)
}

/// Brings in what other devices sent, and finishes a move that was cut off.
async fn ready_to_move(app: &AppHandle, access: &mut Access, path: &str) -> AppResult<SyncState> {
    let file = state_path(app, path)?;
    let state: SyncState = read_json_or_default(&file)?;
    if state.folder.is_empty() {
        return Ok(state);
    }
    run_sync(app, access, path).await?;
    let state: SyncState = read_json_or_default(&file)?;
    if state.leaving.is_some() {
        return Err(AppError::new(
            "Joy is still moving this book in Google Drive. Press Sync now, then try again.",
        ));
    }
    Ok(state)
}

fn moved(old: SyncState, folder: String, lock: String) -> SyncState {
    let mut state = SyncState::default();
    state.folder = folder;
    state.lock = lock;
    state.leaving = (!old.folder.is_empty()).then_some(Leaving {
        folder: old.folder,
        lock: old.lock,
        files: old.files,
    });
    state
}

/// Puts the same key behind a new passphrase, and gives back the new recovery code.
#[tauri::command]
pub async fn drive_passphrase(
    app: AppHandle,
    access: State<'_, DriveAccess>,
    path: String,
    passphrase: String,
) -> Result<String, String> {
    let passphrase = Zeroizing::new(passphrase);
    let mut access = access.0.lock().await;
    let run = async {
        let state: SyncState = read_json_or_default(&state_path(&app, &path)?)?;
        let key = key_for(&app, &state.lock)?;
        let (next, code) = LockFile::around(&key, state.lock, &passphrase)?;
        let drive = drive(&app, &mut access, state.folder.clone()).await?;
        let (old, _) = drive.read_lock(&state.folder).await?;
        if !drive.replace(&old, LOCK, next.bytes()?).await? {
            return Err(AppError::new(
                "Another device changed the passphrase just now. Try again.",
            ));
        }
        Ok(code)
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
    let drive = drive(app, access, state.folder.clone()).await?;
    sync_here(app, &drive, Path::new(path), &mut state, &file).await
}

/// Syncs with the keys this device has, and saves how far it came even when it stops early.
async fn sync_here(
    app: &AppHandle,
    drive: &Drive,
    root: &Path,
    state: &mut SyncState,
    file: &Path,
) -> AppResult<Report> {
    let key = |lock: &str| match lock {
        "" => Ok(None),
        lock => key_for(app, lock).map(Some),
    };
    let new = key(&state.lock)?;
    let old_lock = state.leaving.as_ref().map(|old| old.lock.clone());
    let old_lock = old_lock.unwrap_or_default();
    let old = key(&old_lock)?;
    let report = sync_and_move(drive, new.as_ref(), old.as_ref(), root, state).await;
    write_json(file, state)?;
    if !old_lock.is_empty() && state.leaving.is_none() {
        // Of no more use, so it is no trouble if the password store refuses.
        let _ = account::forget(app, &key_name(&old_lock));
    }
    report
}

/// Syncs, and when the book is whole in a new folder, finishes the move to it.
async fn sync_and_move(
    drive: &Drive,
    key: Option<&Key>,
    old_key: Option<&Key>,
    root: &Path,
    state: &mut SyncState,
) -> AppResult<Report> {
    let mut report = sync_with(drive, key, root, state).await?;
    if report.again {
        return Ok(report);
    }
    if let Some(old) = state.leaving.clone() {
        leave(drive, &old, old_key, root, state, &mut report).await?;
        state.leaving = None;
        // What came out of the old folder belongs in the new one.
        let more = sync_with(drive, key, root, state).await?;
        report.sent += more.sent;
        report.received += more.received;
        report.changed |= more.changed;
        report.again = more.again;
        report.notices.extend(more.notices);
    }
    Ok(report)
}

async fn sync_with(
    drive: &Drive,
    key: Option<&Key>,
    root: &Path,
    state: &mut SyncState,
) -> AppResult<Report> {
    let mut drive = drive.at(&state.folder);
    match key {
        None => sync::sync_fully(root, state, &mut drive).await,
        Some(key) => {
            let mut locked = Locked::new(drive, key.clone(), state.lock.clone());
            sync::sync_fully(root, state, &mut locked).await
        }
    }
}

/// The book is whole in its new folder, so the old one goes to Drive's trash.
async fn leave(
    drive: &Drive,
    old: &Leaving,
    key: Option<&Key>,
    root: &Path,
    state: &SyncState,
    report: &mut Report,
) -> AppResult<()> {
    let mut there = drive.at(&old.folder);
    match key {
        None => sync::take_the_rest(root, state, &old.files, &mut there, report).await?,
        Some(key) => {
            let mut there = Locked::new(there, key.clone(), old.lock.clone());
            sync::take_the_rest(root, state, &old.files, &mut there, report).await?;
        }
    }
    drive.trash_folder(&old.folder).await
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
    secret: Option<String>,
) -> Result<String, String> {
    let secret = secret.map(Zeroizing::new);
    let mut access = access.0.lock().await;
    let run = async {
        let (lock, name) = match &secret {
            None => (String::new(), name),
            Some(secret) => {
                let drive = drive(&app, &mut access, folder.clone()).await?;
                let lock = unlock(&app, &drive, &folder, secret).await?;
                let key = key_for(&app, &lock)?;
                (
                    lock.clone(),
                    book_name(Locked::new(drive, key, lock)).await?,
                )
            }
        };
        open(
            &app,
            &mut access,
            folder,
            lock,
            &name,
            Path::new(&parent_dir),
        )
        .await
    };
    run.await.map_err(text)
}

/// The title of an encrypted book is inside it.
async fn book_name(mut book: Locked<Drive>) -> AppResult<String> {
    let listing = book.list().await?;
    let Some(manifest) = listing.files.get("joy.project.json") else {
        return Err(AppError::new(UNFINISHED));
    };
    let manifest: Manifest = serde_json::from_slice(&book.download(manifest).await?)?;
    Ok(manifest.name)
}

const UNFINISHED: &str =
    "That book has not finished uploading from the other device. Sync it there, then try again.";

async fn open(
    app: &AppHandle,
    access: &mut Access,
    folder: String,
    lock: String,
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
    state.lock = lock;
    fs::create_dir_all(&root)?;
    write_json(&file, &state)?;
    let drive = drive(app, access, state.folder.clone()).await?;
    sync_here(app, &drive, &root, &mut state, &file).await?;
    if !root.join("joy.project.json").is_file() {
        return Err(AppError::new(UNFINISHED));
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
