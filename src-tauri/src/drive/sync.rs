//! Keeps a project folder and its copy in the writer's own Google Drive the same.
//!
//! Joy remembers what both sides held after the last sync. A file that changed on one side is
//! copied to the other. When both sides changed it, the file here stays, and the other text is
//! kept: a scene's goes into its Versions, anything else into `.joy/copies`.

use std::collections::{BTreeMap, BTreeSet};
use std::fs;
use std::path::{Path, PathBuf};

use futures_util::{StreamExt, stream};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sha2::{Digest, Sha256};

use crate::copies::{free_name, set_aside};
use crate::error::{AppError, AppResult};
use crate::frontmatter::split_document;
use crate::history::WritingHistory;
use crate::project::snapshot_text;
use crate::store::write_atomic;

const MANIFEST: &str = "joy.project.json";
const AT_ONCE: usize = 6;

#[derive(Debug, Clone, PartialEq)]
pub struct RemoteFile {
    pub id: String,
    pub sha: String,
}

#[derive(Default)]
pub struct Listing {
    pub files: BTreeMap<String, RemoteFile>,
    /// Drive allows two files with one name, as when two devices make one at the same moment.
    /// The older is in `files`, and the others are here.
    pub doubles: Vec<(String, RemoteFile)>,
}

/// The project's folder in Drive. Paths use `/` and start inside the project.
pub trait Remote {
    async fn list(&mut self) -> AppResult<Listing>;
    async fn download(&self, file: &RemoteFile) -> AppResult<Vec<u8>>;
    /// Makes the folders these paths need, so files can then be sent side by side.
    async fn make_folders(&mut self, paths: &[String]) -> AppResult<()>;
    async fn create(&self, path: &str, bytes: Vec<u8>) -> AppResult<()>;
    /// Replaces the file at this path, unless it no longer holds what was listed. Says whether
    /// it did.
    async fn replace(&self, old: &RemoteFile, path: &str, bytes: Vec<u8>) -> AppResult<bool>;
    /// Moves the file to Drive's own trash, unless it no longer holds what was listed.
    async fn trash(&self, old: &RemoteFile) -> AppResult<bool>;
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
pub struct SyncState {
    /// The project's folder in Drive.
    pub folder: String,
    /// When the last whole sync ended, in RFC 3339. Empty until the first one has.
    #[serde(default)]
    pub synced: String,
    /// The lock on the copy in Drive. Empty when Google keeps the book as plain files.
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub lock: String,
    /// The folder the book is moving out of. It goes to the trash after the first whole sync.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub leaving: Option<Leaving>,
    /// What both sides held after the last sync: path to SHA-256.
    #[serde(default)]
    pub files: BTreeMap<String, String>,
    /// Saves reading a file again when its size and time are the same.
    #[serde(default)]
    seen: BTreeMap<String, Seen>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
pub struct Leaving {
    pub folder: String,
    pub lock: String,
    /// What it held when the move began. Anything else in it came from another device since.
    pub files: BTreeMap<String, String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
struct Seen {
    size: u64,
    time: u128,
    sha: String,
}

#[derive(Debug, Default, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Report {
    pub sent: usize,
    pub received: usize,
    /// Something in the project folder changed, so the screen should be read again.
    pub changed: bool,
    /// There is more to copy, such as a file that changed meanwhile. Another sync takes it.
    pub again: bool,
    pub notices: Vec<String>,
}

pub fn sha(bytes: &[u8]) -> String {
    Sha256::digest(bytes)
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect()
}

/// What belongs to this device and not to the book.
fn stays_here(path: &str) -> bool {
    path.ends_with(".partial")
        || path.ends_with(".unreadable")
        || path.starts_with(".joy/open/")
        || path.starts_with(".joy/copies/")
        || path.starts_with(".joy/index")
        || matches!(path, ".joy/ui.json" | ".joy/backup.json")
        || matches!(
            path.rsplit('/').next(),
            Some(".DS_Store" | "Thumbs.db" | "desktop.ini")
        )
}

/// A name in Drive can be anything. Only one that is plainly a file in the project is used.
fn usable(path: &str) -> bool {
    !stays_here(path)
        && path.split('/').all(|part| {
            !part.is_empty()
                && part != "."
                && part != ".."
                && !part.contains(['\\', ':', '\0'])
                && !part.chars().any(char::is_control)
        })
}

fn scan(root: &Path, state: &mut SyncState) -> AppResult<BTreeMap<String, String>> {
    fn walk(root: &Path, dir: &Path, found: &mut Vec<(String, PathBuf)>) -> AppResult<()> {
        for entry in fs::read_dir(dir)? {
            let path = entry?.path();
            let kind = fs::symlink_metadata(&path)?;
            if kind.is_dir() {
                walk(root, &path, found)?;
            } else if kind.is_file() {
                let Some(name) = path.strip_prefix(root).ok().and_then(Path::to_str) else {
                    continue;
                };
                let name = name.replace('\\', "/");
                if usable(&name) {
                    found.push((name, path));
                }
            }
        }
        Ok(())
    }
    let mut found = Vec::new();
    walk(root, root, &mut found)?;
    let mut files = BTreeMap::new();
    let mut seen = BTreeMap::new();
    for (name, path) in found {
        let meta = fs::metadata(&path)?;
        let time = meta
            .modified()
            .ok()
            .and_then(|time| time.duration_since(std::time::UNIX_EPOCH).ok())
            .map_or(0, |time| time.as_nanos());
        let sha = match state.seen.get(&name) {
            Some(old) if old.size == meta.len() && old.time == time && time != 0 => old.sha.clone(),
            _ => sha(&fs::read(&path)?),
        };
        seen.insert(
            name.clone(),
            Seen {
                size: meta.len(),
                time,
                sha: sha.clone(),
            },
        );
        files.insert(name, sha);
    }
    state.seen = seen;
    Ok(files)
}

fn local(root: &Path, path: &str) -> PathBuf {
    path.split('/')
        .fold(root.to_path_buf(), |dir, part| dir.join(part))
}

/// What the file holds now. The writer may have saved since the scan.
fn sha_now(root: &Path, path: &str) -> AppResult<Option<String>> {
    match fs::read(local(root, path)) {
        Ok(bytes) => Ok(Some(sha(&bytes))),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(error) => Err(error.into()),
    }
}

#[derive(Default)]
struct Plan {
    settle: Vec<String>,
    receive: Vec<String>,
    send: Vec<String>,
    remove_here: Vec<String>,
    remove_there: Vec<String>,
}

fn plan(
    base: &mut BTreeMap<String, String>,
    here: &BTreeMap<String, String>,
    there: &BTreeMap<String, RemoteFile>,
) -> Plan {
    let mut plan = Plan::default();
    let paths: BTreeSet<String> = base
        .keys()
        .chain(here.keys())
        .chain(there.keys())
        .filter(|path| usable(path))
        .cloned()
        .collect();
    for path in paths {
        let before = base.get(&path);
        let mine = here.get(&path);
        let theirs = there.get(&path).map(|file| &file.sha);
        if mine == theirs {
            match mine {
                Some(sha) => base.insert(path, sha.clone()),
                None => base.remove(&path),
            };
            continue;
        }
        match (mine, theirs) {
            // Removed on one side, and untouched on the other since.
            (Some(_), None) if mine == before => plan.remove_here.push(path),
            (None, Some(_)) if theirs == before => plan.remove_there.push(path),
            // A file that is only on one side is new, or was edited after the other removed it.
            (Some(_), None) => plan.send.push(path),
            (None, Some(_)) => plan.receive.push(path),
            (Some(_), Some(_)) if theirs == before => plan.send.push(path),
            (Some(_), Some(_)) if mine == before => plan.receive.push(path),
            _ => plan.settle.push(path),
        }
    }
    plan
}

/// Syncs until there is nothing left to copy. A writer who types all the while is left for later.
pub async fn sync_fully<R: Remote>(
    root: &Path,
    state: &mut SyncState,
    remote: &mut R,
) -> AppResult<Report> {
    let mut whole = Report::default();
    for _ in 0..3 {
        let round = sync(root, state, remote).await?;
        whole.sent += round.sent;
        whole.received += round.received;
        whole.changed |= round.changed;
        whole.again = round.again;
        whole.notices.extend(round.notices);
        if !round.again {
            break;
        }
    }
    Ok(whole)
}

/// Runs one sync. `state` is brought up to date even when it stops early, so save it either way.
async fn sync<R: Remote>(root: &Path, state: &mut SyncState, remote: &mut R) -> AppResult<Report> {
    let Listing {
        files: there,
        doubles,
    } = remote.list().await?;
    if !there.contains_key(MANIFEST) && !state.files.is_empty() {
        // Never read an emptied or half-made folder as "the writer deleted the book".
        return Err(AppError::new(
            "This book's copy in Google Drive is missing. It may have been deleted, or moved when another device turned encryption on or off. Nothing on this device was changed. Turn sync off and on again to carry on.",
        ));
    }
    let here = scan(root, state)?;
    if !here.contains_key(MANIFEST) && !state.files.is_empty() {
        return Err(AppError::new("That folder is not a Joy project."));
    }
    let mut report = Report::default();
    let mut plan = plan(&mut state.files, &here, &there);

    for path in std::mem::take(&mut plan.settle) {
        let bytes = remote.download(&there[&path]).await?;
        settle(root, &path, &bytes, &mut report)?;
        plan.send.push(path);
    }

    // The manifest first: a book whose download stops early can then still be opened.
    plan.receive.sort_by_key(|path| path != MANIFEST);
    {
        let remote = &*remote;
        let there = &there;
        let mut coming = stream::iter(plan.receive)
            .map(|path| async move {
                let bytes = remote.download(&there[&path]).await;
                (path, bytes)
            })
            .buffered(AT_ONCE);
        while let Some((path, bytes)) = coming.next().await {
            let bytes = bytes?;
            if sha_now(root, &path)?.as_ref() != here.get(&path) {
                report.again = true;
                continue;
            }
            write_atomic(&local(root, &path), &bytes)?;
            state.files.insert(path, sha(&bytes));
            report.received += 1;
            report.changed = true;
        }
    }

    plan.send.sort_by_key(|path| path != MANIFEST);
    remote.make_folders(&plan.send).await?;
    // Alone, so that a book cut off on its first day is still known as one.
    let first = usize::from(plan.send.first().is_some_and(|path| path == MANIFEST));
    let rest = plan.send.split_off(first);
    for group in [plan.send, rest] {
        let remote = &*remote;
        let there = &there;
        let mut going = stream::iter(group)
            .map(|path| async move {
                let sent = async {
                    let bytes = fs::read(local(root, &path))?;
                    let sum = sha(&bytes);
                    let done = match there.get(&path) {
                        Some(old) => remote.replace(old, &path, bytes).await?,
                        None => remote.create(&path, bytes).await.map(|()| true)?,
                    };
                    Ok::<_, AppError>(done.then_some(sum))
                }
                .await;
                (path, sent)
            })
            .buffer_unordered(AT_ONCE);
        while let Some((path, sent)) = going.next().await {
            match sent? {
                Some(sum) => {
                    state.files.insert(path, sum);
                    report.sent += 1;
                }
                None => report.again = true,
            }
        }
    }

    let kept: BTreeSet<&str> = there.values().map(|file| file.sha.as_str()).collect();
    for path in plan.remove_here {
        let now = sha_now(root, &path)?;
        if now.as_ref() != here.get(&path) {
            report.again = true;
            continue;
        }
        let file = local(root, &path);
        // A page that only moved is still in the book, and Joy's own records are not writing.
        let moved = now.is_some_and(|sha| kept.contains(sha.as_str()));
        if moved || path.starts_with(".joy/") {
            fs::remove_file(&file)?;
        } else {
            set_aside(root, &file)?;
        }
        state.files.remove(&path);
        report.changed = true;
    }
    for path in plan.remove_there {
        if remote.trash(&there[&path]).await? {
            state.files.remove(&path);
        } else {
            report.again = true;
        }
    }
    for (path, double) in doubles.into_iter().filter(|(path, _)| usable(path)) {
        let known = state.files.get(&path);
        if known != Some(&double.sha) && there[&path].sha != double.sha {
            let bytes = remote.download(&double).await?;
            if local(root, &path).is_file() {
                settle(root, &path, &bytes, &mut report)?;
            } else {
                keep_copy(root, path.rsplit('/').next().unwrap_or(&path), &bytes)?;
            }
            report.again = true;
        }
        remote.trash(&double).await?;
    }
    if !report.again {
        state.synced = chrono::Utc::now().to_rfc3339();
    }
    Ok(report)
}

/// Takes what another device put in the old folder during a move, so it can go to the trash.
pub async fn take_the_rest<R: Remote>(
    root: &Path,
    state: &SyncState,
    left: &BTreeMap<String, String>,
    remote: &mut R,
    report: &mut Report,
) -> AppResult<()> {
    let Listing { files, doubles } = remote.list().await?;
    for (path, file) in files.into_iter().chain(doubles) {
        let known = |files: &BTreeMap<String, String>| files.get(&path) == Some(&file.sha);
        if !usable(&path) || known(left) || known(&state.files) {
            continue;
        }
        let bytes = remote.download(&file).await?;
        if local(root, &path).is_file() {
            settle(root, &path, &bytes, report)?;
        } else {
            keep_copy(root, path.rsplit('/').next().unwrap_or(&path), &bytes)?;
        }
    }
    Ok(())
}

/// Both sides changed this file. Afterwards the one here holds what both should have.
fn settle(root: &Path, path: &str, theirs: &[u8], report: &mut Report) -> AppResult<()> {
    let file = local(root, path);
    let mine = fs::read(&file)?;
    let name = path.rsplit('/').next().unwrap_or(path);

    if path.ends_with(".yjs") {
        // The editor's own record of a page. The page decides, and Joy makes this again from it.
        return Ok(());
    }
    if path.ends_with(".md") {
        let text = |bytes: &[u8]| {
            std::str::from_utf8(bytes)
                .ok()
                .and_then(|text| split_document(text).ok())
        };
        if let (Some((front, body)), Some((_, other))) = (text(&mine), text(theirs)) {
            if body.trim() == other.trim() {
                return Ok(());
            }
            if front.kind == "scene" {
                if !other.trim().is_empty() {
                    report.changed = true;
                    // The version is a new file, and the other devices should have it too.
                    report.again = true;
                    if snapshot_text(root, &front.id, &other, "From another device").is_err() {
                        // Its chapter may not have arrived yet. The words are still kept.
                        keep_copy(root, name, theirs)?;
                    }
                    report.notices.push(format!(
                        "“{}” was changed on two devices. This page has the text from here. The other text is in Versions as “From another device”.",
                        front.title
                    ));
                }
                return Ok(());
            }
            keep_copy(root, name, theirs)?;
            report.notices.push(format!(
                "“{}” was changed on two devices. Joy kept the one from here, and put the other in .joy/copies inside the project folder.",
                front.title
            ));
            return Ok(());
        }
    }
    if path.ends_with(".notes.json") {
        if let Some(joined) = join_notes(&mine, theirs) {
            if joined != mine {
                write_atomic(&file, &joined)?;
                report.changed = true;
            }
            return Ok(());
        }
    }
    if path == crate::record::RECORD {
        write_atomic(&file, &crate::record::join_records(&mine, theirs))?;
        report.changed = true;
        return Ok(());
    }
    if path == ".joy/history.json" {
        if let Some(joined) = join_history(&mine, theirs) {
            write_atomic(&file, &joined)?;
            report.changed = true;
            return Ok(());
        }
    }
    if same_but_for_the_time(&mine, theirs) {
        return Ok(());
    }
    keep_copy(root, name, theirs)?;
    report.notices.push(format!(
        "{} was changed on two devices. Joy kept the one from here, and put the other in .joy/copies inside the project folder.",
        plain_name(path)
    ));
    Ok(())
}

fn plain_name(path: &str) -> String {
    match path {
        MANIFEST => "The project's settings".into(),
        ".joy/suggestions.json" => "The list of suggestions".into(),
        ".joy/revision.json" => "The revision list".into(),
        ".joy/collections.json" => "The list of collections".into(),
        ".joy/compile.json" => "The book's export settings".into(),
        _ if path.contains("plot") || path.contains("board") => "The plot board".into(),
        _ => format!("The file {path}"),
    }
}

fn keep_copy(root: &Path, name: &str, bytes: &[u8]) -> AppResult<()> {
    write_atomic(&free_name(root, name)?, bytes)
}

fn same_but_for_the_time(mine: &[u8], theirs: &[u8]) -> bool {
    let read = |bytes: &[u8]| {
        let mut value: Value = serde_json::from_slice(bytes).ok()?;
        value.as_object_mut()?.remove("updated");
        Some(value)
    };
    read(mine).is_some_and(|mine| Some(mine) == read(theirs))
}

/// Every note from both sides. One that both have keeps the text from here.
fn join_notes(mine: &[u8], theirs: &[u8]) -> Option<Vec<u8>> {
    let mut file: Value = serde_json::from_slice(mine).ok()?;
    let other: Value = serde_json::from_slice(theirs).ok()?;
    let (list, added) = if file.is_array() {
        (file.as_array_mut()?, other.as_array()?)
    } else {
        (
            file.get_mut("notes")?.as_array_mut()?,
            other.get("notes")?.as_array()?,
        )
    };
    let known: BTreeSet<String> = list
        .iter()
        .filter_map(|note| Some(note.get("id")?.as_str()?.to_string()))
        .collect();
    let before = list.len();
    for note in added {
        if !known.contains(note.get("id")?.as_str()?) {
            list.push(note.clone());
        }
    }
    if list.len() == before {
        return Some(mine.to_vec());
    }
    serde_json::to_vec_pretty(&file).ok()
}

/// A day counted on both sides keeps the higher count. Adding them would count words twice.
fn join_history(mine: &[u8], theirs: &[u8]) -> Option<Vec<u8>> {
    let mut mine: WritingHistory = serde_json::from_slice(mine).ok()?;
    let theirs: WritingHistory = serde_json::from_slice(theirs).ok()?;
    for (day, words) in theirs.days {
        let kept = mine.days.entry(day).or_insert(words);
        *kept = (*kept).max(words);
    }
    for (book, goal) in theirs.books {
        mine.books.entry(book).or_insert(goal);
    }
    serde_json::to_vec_pretty(&mine).ok()
}

#[cfg(test)]
#[path = "sync_tests.rs"]
mod tests;
