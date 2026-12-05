use crate::sync::{MirrorAction, ProjectLocation, ignored, mirror_action, stamp};
use std::{
    collections::{BTreeMap, BTreeSet},
    fs, io,
    path::{Path, PathBuf},
    sync::Mutex,
    time::UNIX_EPOCH,
};
use tauri::{AppHandle, Manager};
use tauri_plugin_android_fs::{AndroidFsExt, Entry, FsUri};

static LOCK: Mutex<()> = Mutex::new(());
type Sig = (u64, u128);
type Result<T> = std::result::Result<T, Box<dyn std::error::Error>>;
fn root(app: &AppHandle) -> Result<PathBuf> {
    Ok(app.path().app_data_dir()?.join("trees"))
}
#[tauri::command]
pub async fn pick_tree(app: AppHandle) -> std::result::Result<Option<ProjectLocation>, String> {
    tauri::async_runtime::spawn_blocking(move || pick(&app).map_err(|e| e.to_string()))
        .await
        .map_err(|e| e.to_string())?
}
fn pick(app: &AppHandle) -> Result<Option<ProjectLocation>> {
    let api = app.android_fs();
    let Some(uri) = api.picker().pick_dir(None, false)? else {
        return Ok(None);
    };
    api.picker().persist_uri_permission(&uri)?;
    if !api
        .read_dir(&uri)?
        .iter()
        .any(|e| e.is_file() && e.name() == "joy.project.json")
    {
        return Err("Choose the folder containing joy.project.json".into());
    }
    let tree = uri.to_json_string()?;
    let base = root(app)?;
    fs::create_dir_all(&base)?;
    let _guard = LOCK.lock().map_err(|_| "Storage busy")?;
    let mut home = None;
    for item in fs::read_dir(&base)? {
        let dir = item?.path();
        if fs::read_to_string(dir.join("tree.json")).ok().as_ref() == Some(&tree) {
            home = Some(dir);
            break;
        }
    }
    let dir = home.unwrap_or_else(|| base.join(uuid::Uuid::new_v4().to_string()));
    let working = dir.join("project");
    fs::create_dir_all(&working)?;
    fs::write(dir.join("tree.json"), &tree)?;
    Ok(Some(ProjectLocation::AndroidTree {
        tree,
        path: working.to_string_lossy().into_owned(),
    }))
}
fn valid(name: &str) -> bool {
    !name.is_empty() && name != "." && name != ".." && !name.contains(['/', '\\', '\0'])
}
fn skip(rel: &Path, name: &str) -> bool {
    ignored(name) || name.ends_with(".partial") || rel == Path::new(".joy/conflicts")
}
fn local_files(dir: &Path, rel: &Path, out: &mut BTreeMap<PathBuf, Sig>) -> Result<()> {
    for item in fs::read_dir(dir.join(rel))? {
        let item = item?;
        let name = item
            .file_name()
            .into_string()
            .map_err(|_| "Invalid filename")?;
        if !valid(&name) {
            return Err("Invalid filename".into());
        }
        let path = rel.join(&name);
        if skip(&path, &name) {
            continue;
        }
        let ty = item.file_type()?;
        if ty.is_dir() {
            local_files(dir, &path, out)?
        } else if ty.is_file() {
            let m = item.metadata()?;
            out.insert(
                path,
                (
                    m.len(),
                    m.modified()?.duration_since(UNIX_EPOCH)?.as_millis(),
                ),
            );
        } else {
            return Err("Linked files cannot be mirrored".into());
        }
    }
    Ok(())
}
fn sig(entry: &Entry) -> Result<Sig> {
    if let Entry::File {
        len, last_modified, ..
    } = entry
    {
        Ok((
            *len,
            last_modified
                .duration_since(UNIX_EPOCH)
                .unwrap_or_default()
                .as_millis(),
        ))
    } else {
        Err("Expected a file".into())
    }
}
fn remote_files(
    app: &AppHandle,
    dir: &FsUri,
    rel: &Path,
    out: &mut BTreeMap<PathBuf, (FsUri, Sig)>,
) -> Result<()> {
    for item in app.android_fs().read_dir(dir)? {
        let name = item.name();
        if !valid(name) {
            return Err("Invalid provider filename".into());
        }
        let path = rel.join(name);
        if skip(&path, name) {
            continue;
        }
        if item.is_dir() {
            remote_files(app, item.uri(), &path, out)?
        } else {
            out.insert(path, (item.uri().clone(), sig(&item)?));
        }
    }
    Ok(())
}
fn archived(root: &Path, rel: &Path, kind: &str, bytes: &[u8]) -> Result<()> {
    let path = root
        .join(".joy/conflicts")
        .join(stamp())
        .join(kind)
        .join(rel);
    fs::create_dir_all(path.parent().unwrap())?;
    fs::write(path, bytes)?;
    Ok(())
}
fn publish(
    app: &AppHandle,
    tree: &FsUri,
    rel: &Path,
    old: Option<&FsUri>,
    bytes: &[u8],
) -> Result<FsUri> {
    let api = app.android_fs();
    let parent = rel.parent().unwrap();
    let dir = if parent.as_os_str().is_empty() {
        tree.clone()
    } else {
        api.create_dir_all(tree, parent)?
    };
    let stage = api.create_new_file(&dir, format!(".joy-tmp-{}", stamp()), None)?;
    api.write(&stage, bytes)?;
    if api.read(&stage)? != bytes {
        return Err("Provider did not finish the staged write".into());
    }
    // Retain the displaced provider document as well as a verified archive in the tree.
    let mut displaced = None;
    if let Some(old) = old {
        let previous = api.read(old)?;
        let archive = Path::new(".joy/conflicts")
            .join(stamp())
            .join("previous")
            .join(rel);
        let archive_dir = api.create_dir_all(tree, archive.parent().unwrap())?;
        let backup = api.create_new_file(&archive_dir, archive.file_name().unwrap(), None)?;
        api.write(&backup, &previous)?;
        if api.read(&backup)? != previous || api.read(old)? != previous {
            return Err("File changed during mirror".into());
        }
        displaced = Some(api.rename(old, format!(".joy-tmp-{}", stamp()))?);
    }
    let name = rel.file_name().unwrap().to_str().unwrap();
    match api.rename(&stage, name) {
        Ok(uri) if api.get_name(&uri)? == name => {
            if let Some(temp) = displaced {
                api.remove_file(&temp)?
            }
            Ok(uri)
        }
        result => {
            if let Some(temp) = displaced {
                let _ = api.rename(&temp, name);
            }
            Err(format!("Provider could not publish the staged file: {result:?}").into())
        }
    }
}
#[tauri::command]
pub async fn mirror_tree(app: AppHandle, path: String) -> std::result::Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        mirror(&app, Path::new(&path)).map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}
fn mirror(app: &AppHandle, dir: &Path) -> Result<()> {
    let _guard = LOCK.lock().map_err(|_| "Storage busy")?;
    let dir = dir.canonicalize()?;
    let base = root(app)?.canonicalize()?;
    if dir.parent().and_then(Path::parent) != Some(base.as_path())
        || dir.file_name() != Some("project".as_ref())
    {
        return Err("Unknown working copy".into());
    }
    let home = dir.parent().unwrap();
    let tree = FsUri::from_json_str(fs::read_to_string(home.join("tree.json"))?)?;
    let state = home.join("mirror.json");
    let mut baseline: BTreeMap<PathBuf, (Sig, Sig)> = match fs::read(&state) {
        Ok(b) => serde_json::from_slice(&b)?,
        Err(e) if e.kind() == io::ErrorKind::NotFound => BTreeMap::new(),
        Err(e) => return Err(e.into()),
    };
    let mut local = BTreeMap::new();
    let mut remote = BTreeMap::new();
    local_files(&dir, Path::new(""), &mut local)?;
    remote_files(app, &tree, Path::new(""), &mut remote)?;
    // A missing path by itself is never a deletion. Only act on Joy's explicit
    // archival receipt, and retain a verified copy in the selected tree first.
    let archive_root = dir.join(".joy/conflicts");
    if archive_root.exists() {
        for batch in fs::read_dir(&archive_root)? {
            let batch = batch?.path();
            let retired = batch.join("retired");
            if !retired.is_dir() {
                continue;
            }
            let mut receipts = BTreeMap::new();
            local_files(&retired, Path::new(""), &mut receipts)?;
            for rel in receipts.keys() {
                if local.contains_key(rel) {
                    continue;
                }
                if let Some((uri, _)) = remote.get(rel) {
                    let bytes = app.android_fs().read(uri)?;
                    let archive = Path::new(".joy/conflicts")
                        .join(stamp())
                        .join("previous")
                        .join(rel);
                    publish(app, &tree, &archive, None, &bytes)?;
                    if app.android_fs().read(uri)? != bytes {
                        return Err("Shared file changed during archive; retry.".into());
                    }
                    app.android_fs().remove_file(uri)?;
                    remote.remove(rel);
                }
                let done = batch.join("archived").join(rel);
                fs::create_dir_all(done.parent().unwrap())?;
                fs::rename(retired.join(rel), done)?;
                baseline.remove(rel);
            }
        }
    }
    let keys: BTreeSet<_> = local.keys().chain(remote.keys()).cloned().collect();
    for rel in keys {
        let left = local.get(&rel).copied();
        let right = remote.get(&rel);
        let mut rs = right.map(|(_, s)| *s);
        let action = mirror_action(left, rs, baseline.get(&rel).copied());
        if action == MirrorAction::Skip {
            continue;
        }
        let target = dir.join(&rel);
        let api = app.android_fs();
        match action {
            MirrorAction::Pull => {
                let bytes = api.read(&right.unwrap().0)?;
                if target.exists() {
                    archived(&dir, &rel, "previous", &fs::read(&target)?)?
                }
                crate::project::write_bytes_atomic(&target, &bytes).map_err(|e| e.to_string())?;
            }
            MirrorAction::Push | MirrorAction::Compare => {
                let bytes = fs::read(&target)?;
                let matches = if let Some((uri, _)) = right {
                    let previous = api.read(uri)?;
                    if previous != bytes && action == MirrorAction::Compare {
                        archived(&dir, &rel, "pending", &previous)?
                    }
                    previous == bytes
                } else {
                    false
                };
                if !matches {
                    let uri = publish(app, &tree, &rel, right.map(|(u, _)| u), &bytes)?;
                    rs = Some(sig(&api.get_metadata(&uri)?)?)
                }
            }
            MirrorAction::Skip => {}
        }
        let m = fs::metadata(target)?;
        baseline.insert(
            rel,
            (
                (
                    m.len(),
                    m.modified()?.duration_since(UNIX_EPOCH)?.as_millis(),
                ),
                rs.unwrap(),
            ),
        );
    }
    let temp = home.join("mirror.partial");
    fs::write(&temp, serde_json::to_vec(&baseline)?)?;
    fs::rename(temp, state)?;
    Ok(())
}
