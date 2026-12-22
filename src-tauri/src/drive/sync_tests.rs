use std::cell::RefCell;
use std::rc::Rc;

use super::*;
use crate::drive::lock::{Key, LockFile, Locked};
use crate::model::MarginNote;
use crate::project::{
    create_node, create_project, delete_node, open_project, read_scene, read_snapshot, write_scene,
};

/// A Drive in memory that any number of devices can share.
#[derive(Clone, Default)]
struct Shelf(Rc<RefCell<Inside>>);

#[derive(Default)]
struct Inside {
    files: Vec<(String, String, Vec<u8>)>,
    trash: Vec<String>,
    made: usize,
    /// The connection drops after this many files were sent.
    drop_after: Option<usize>,
    /// Every device here encrypts with this key.
    key: Option<Key>,
    /// Another device writes this just before the next file is replaced.
    sneak: Option<(String, Vec<u8>)>,
}

impl Shelf {
    fn get(&self, path: &str) -> Option<Vec<u8>> {
        let inside = self.0.borrow();
        let found = inside.files.iter().find(|file| file.1 == path);
        found.map(|file| file.2.clone())
    }
    fn encrypted() -> Self {
        let shelf = Self::default();
        let (_, key, _) = LockFile::new("copper lantern quiet river").unwrap();
        shelf.0.borrow_mut().key = Some(key);
        shelf
    }
    fn paths(&self) -> Vec<String> {
        let inside = self.0.borrow();
        inside.files.iter().map(|file| file.1.clone()).collect()
    }
}

impl Remote for Shelf {
    async fn list(&mut self) -> AppResult<Listing> {
        let mut listing = Listing::default();
        for (id, path, bytes) in &self.0.borrow().files {
            let file = RemoteFile {
                id: id.clone(),
                sha: sha(bytes),
            };
            if listing.files.contains_key(path) {
                listing.doubles.push((path.clone(), file));
            } else {
                listing.files.insert(path.clone(), file);
            }
        }
        Ok(listing)
    }
    async fn download(&self, file: &RemoteFile) -> AppResult<Vec<u8>> {
        let inside = self.0.borrow();
        let found = inside.files.iter().find(|item| item.0 == file.id);
        Ok(found.unwrap().2.clone())
    }
    async fn make_folders(&mut self, _: &[String]) -> AppResult<()> {
        Ok(())
    }
    async fn create(&self, path: &str, bytes: Vec<u8>) -> AppResult<()> {
        let mut inside = self.0.borrow_mut();
        if inside.drop_after == Some(0) {
            return Err(AppError::new("offline"));
        }
        inside.drop_after = inside.drop_after.map(|left| left - 1);
        inside.made += 1;
        let id = format!("f{}", inside.made);
        inside.files.push((id, path.into(), bytes));
        Ok(())
    }
    async fn replace(&self, old: &RemoteFile, name: &str, bytes: Vec<u8>) -> AppResult<bool> {
        let mut inside = self.0.borrow_mut();
        if let Some((path, text)) = inside.sneak.take() {
            inside.files.iter_mut().find(|f| f.1 == path).unwrap().2 = text;
        }
        let found = inside.files.iter_mut().find(|item| item.0 == old.id);
        let file = found.unwrap();
        if sha(&file.2) != old.sha {
            return Ok(false);
        }
        file.1 = name.into();
        file.2 = bytes;
        Ok(true)
    }
    async fn trash(&self, old: &RemoteFile) -> AppResult<bool> {
        let mut inside = self.0.borrow_mut();
        let at = inside
            .files
            .iter()
            .position(|item| item.0 == old.id)
            .unwrap();
        let gone = inside.files.remove(at);
        inside.trash.push(gone.1);
        Ok(true)
    }
}

struct Device {
    _dir: tempfile::TempDir,
    root: PathBuf,
    state: SyncState,
    shelf: Shelf,
}

impl Device {
    fn with_book(shelf: &Shelf) -> (Self, String) {
        let dir = tempfile::tempdir().unwrap();
        let project = create_project(dir.path(), "Lantern").unwrap();
        let scene = project.nodes.iter().find(|n| n.kind == "scene").unwrap();
        let id = scene.id.clone();
        let device = Self {
            root: PathBuf::from(&project.path),
            _dir: dir,
            state: SyncState::default(),
            shelf: shelf.clone(),
        };
        (device, id)
    }
    fn empty(shelf: &Shelf) -> Self {
        let dir = tempfile::tempdir().unwrap();
        Self {
            root: dir.path().join("Lantern"),
            _dir: dir,
            state: SyncState::default(),
            shelf: shelf.clone(),
        }
    }
    fn try_sync(&mut self) -> AppResult<Report> {
        fs::create_dir_all(&self.root).unwrap();
        let mut shelf = self.shelf.clone();
        let key = shelf.0.borrow().key.clone();
        tauri::async_runtime::block_on(async {
            match key {
                None => sync(&self.root, &mut self.state, &mut shelf).await,
                Some(key) => {
                    let mut locked = Locked::new(shelf, key, "test".into());
                    sync(&self.root, &mut self.state, &mut locked).await
                }
            }
        })
    }
    fn sync(&mut self) -> Report {
        self.try_sync().unwrap()
    }
    fn write(&self, scene: &str, text: &str) {
        let words = text.split_whitespace().count() as u32;
        write_scene(&self.root, scene, text, words, None, &[]).unwrap();
    }
    fn read(&self, scene: &str) -> String {
        read_scene(&self.root, scene).unwrap().body
    }
    fn versions(&self, scene: &str) -> Vec<String> {
        let scene = read_scene(&self.root, scene).unwrap();
        let texts = scene.snapshots.iter();
        texts
            .map(|version| read_snapshot(&self.root, &version.id).unwrap().1)
            .collect()
    }
    fn path_of(&self, ending: &str) -> String {
        let files = scan(&self.root, &mut SyncState::default()).unwrap();
        files
            .into_keys()
            .find(|path| path.ends_with(ending))
            .unwrap()
    }
}

fn pair() -> (Shelf, Device, Device, String) {
    pair_on(Shelf::default())
}

fn pair_on(shelf: Shelf) -> (Shelf, Device, Device, String) {
    let (mut desk, scene) = Device::with_book(&shelf);
    desk.write(&scene, "Mara crossed the square.");
    desk.sync();
    let mut phone = Device::empty(&shelf);
    phone.sync();
    (shelf, desk, phone, scene)
}

#[test]
fn a_book_reaches_the_phone_whole_and_then_rests() {
    let (shelf, mut desk, mut phone, scene) = pair();
    assert_eq!(phone.read(&scene), "Mara crossed the square.");
    assert_eq!(open_project(&phone.root).unwrap().manifest.name, "Lantern");
    assert_eq!(desk.sync(), Report::default());
    assert_eq!(phone.sync(), Report::default());
    // The first file is what tells a whole book from a broken copy.
    assert_eq!(shelf.paths()[0], MANIFEST);
    assert!(shelf.paths().iter().all(|path| !stays_here(path)));
}

#[test]
fn writing_goes_both_ways() {
    let (_, mut desk, mut phone, scene) = pair();
    phone.write(&scene, "Mara ran.");
    let sent = phone.sync();
    assert!(sent.sent > 0 && !sent.changed);
    assert!(desk.sync().changed);
    assert_eq!(desk.read(&scene), "Mara ran.");
    desk.write(&scene, "Mara stopped.");
    desk.sync();
    phone.sync();
    assert_eq!(phone.read(&scene), "Mara stopped.");
    assert!(phone.versions(&scene).is_empty());
}

#[test]
fn the_same_scene_written_on_two_devices_keeps_both_texts_on_both() {
    let (_, mut desk, mut phone, scene) = pair();
    desk.write(&scene, "From the desk.");
    phone.write(&scene, "From the phone.");
    phone.sync();
    let report = desk.sync();
    assert_eq!(report.notices.len(), 1);
    assert!(report.changed && report.again);
    desk.sync();
    phone.sync();
    for device in [&desk, &phone] {
        assert_eq!(device.read(&scene), "From the desk.");
        assert_eq!(device.versions(&scene), ["From the phone."]);
        assert!(open_project(&device.root).unwrap().notices.is_empty());
    }
    assert_eq!(desk.sync(), Report::default());
    assert_eq!(phone.sync(), Report::default());
}

#[test]
fn notes_from_both_devices_are_joined() {
    let (_, mut desk, mut phone, scene) = pair();
    let note = |id: &str| {
        vec![MarginNote {
            id: id.into(),
            quote: "Mara".into(),
            body: format!("From {id}"),
            created: "2026-12-22T00:00:00Z".into(),
        }]
    };
    let text = "Mara crossed the square.";
    write_scene(&desk.root, &scene, text, 4, None, &note("desk")).unwrap();
    write_scene(&phone.root, &scene, text, 4, None, &note("phone")).unwrap();
    phone.sync();
    assert!(desk.sync().notices.is_empty());
    phone.sync();
    for device in [&desk, &phone] {
        let mut ids: Vec<String> = read_scene(&device.root, &scene)
            .unwrap()
            .notes
            .into_iter()
            .map(|note| note.id)
            .collect();
        ids.sort();
        assert_eq!(ids, ["desk", "phone"]);
    }
}

#[test]
fn a_scene_in_the_trash_is_in_the_trash_everywhere() {
    let (_, mut desk, mut phone, scene) = pair();
    delete_node(&desk.root, &scene).unwrap();
    desk.sync();
    phone.sync();
    let opened = open_project(&phone.root).unwrap();
    assert!(opened.nodes.iter().all(|node| node.id != scene));
    let trash = crate::project::list_trash(&phone.root).unwrap();
    assert_eq!(trash.len(), 1);
    crate::project::restore_trash(&phone.root, &trash[0].id).unwrap();
    phone.sync();
    desk.sync();
    assert_eq!(desk.read(&scene), "Mara crossed the square.");
}

#[test]
fn words_written_in_a_scene_that_was_deleted_elsewhere_are_kept() {
    let (_, mut desk, mut phone, scene) = pair();
    delete_node(&desk.root, &scene).unwrap();
    desk.sync();
    phone.write(&scene, "New words on the train.");
    phone.sync();
    desk.sync();
    assert_eq!(phone.read(&scene), "New words on the train.");
    assert_eq!(desk.read(&scene), "New words on the train.");
}

#[test]
fn new_scenes_made_apart_are_both_in_the_book() {
    let (_, mut desk, mut phone, _) = pair();
    for (device, title) in [(&desk, "On the desk"), (&phone, "On the phone")] {
        let nodes = open_project(&device.root).unwrap().nodes;
        let chapter = nodes.iter().find(|node| node.kind == "chapter").unwrap();
        create_node(&device.root, Some(chapter.id.clone()), "scene", title).unwrap();
    }
    phone.sync();
    desk.sync();
    phone.sync();
    for device in [&desk, &phone] {
        let nodes = open_project(&device.root).unwrap().nodes;
        assert_eq!(nodes.iter().filter(|node| node.kind == "scene").count(), 3);
    }
}

#[test]
fn an_emptied_drive_never_deletes_the_book() {
    let (shelf, mut desk, _, scene) = pair();
    shelf.0.borrow_mut().files.clear();
    let error = desk.try_sync().unwrap_err().to_string();
    assert!(error.contains("missing"), "{error}");
    assert_eq!(desk.read(&scene), "Mara crossed the square.");
    // Turning sync off and on forgets the old state, and sends the book again.
    desk.state = SyncState::default();
    desk.sync();
    assert!(shelf.get(MANIFEST).is_some());
}

#[test]
fn a_dropped_connection_is_picked_up_where_it_stopped() {
    let shelf = Shelf::default();
    let (mut desk, scene) = Device::with_book(&shelf);
    desk.write(&scene, "Mara crossed the square.");
    shelf.0.borrow_mut().drop_after = Some(2);
    assert!(desk.try_sync().is_err());
    assert!(desk.state.synced.is_empty());
    shelf.0.borrow_mut().drop_after = None;
    desk.sync();
    assert!(!desk.state.synced.is_empty());
    let mut paths = shelf.paths();
    let all = paths.len();
    paths.sort();
    paths.dedup();
    assert_eq!(paths.len(), all);
    let mut phone = Device::empty(&shelf);
    phone.sync();
    assert_eq!(phone.read(&scene), "Mara crossed the square.");
}

#[test]
fn a_change_that_lands_during_the_sync_is_not_written_over() {
    let (shelf, mut desk, _, scene) = pair();
    desk.write(&scene, "From the desk.");
    let path = desk.path_of(&format!("scenes/{scene}.md"));
    let sneaked = String::from_utf8(shelf.get(&path).unwrap())
        .unwrap()
        .replace("Mara crossed the square.", "From the phone.");
    shelf.0.borrow_mut().sneak = Some((path, sneaked.into_bytes()));
    assert!(desk.sync().again);
    desk.sync();
    assert_eq!(desk.read(&scene), "From the desk.");
    assert_eq!(desk.versions(&scene), ["From the phone."]);
}

#[test]
fn two_files_with_one_name_become_one() {
    let (shelf, mut desk, _, scene) = pair();
    let path = desk.path_of(&format!("scenes/{scene}.md"));
    let other = String::from_utf8(shelf.get(&path).unwrap())
        .unwrap()
        .replace("Mara crossed the square.", "The double.");
    {
        let mut inside = shelf.0.borrow_mut();
        inside
            .files
            .push(("twin".into(), path.clone(), other.into_bytes()));
    }
    desk.sync();
    desk.sync();
    assert_eq!(
        shelf.paths().iter().filter(|item| **item == path).count(),
        1
    );
    assert_eq!(desk.read(&scene), "Mara crossed the square.");
    assert_eq!(desk.versions(&scene), ["The double."]);
}

#[test]
fn a_name_in_drive_cannot_reach_outside_the_project() {
    let (shelf, _, mut phone, _) = pair();
    let bad = [
        "../out.md",
        "a/../../out.md",
        "/etc/out.md",
        "a\\..\\out.md",
        "C:/out.md",
    ];
    for (number, path) in bad.iter().enumerate() {
        let file = (format!("bad{number}"), path.to_string(), b"no".to_vec());
        shelf.0.borrow_mut().files.push(file);
    }
    assert_eq!(phone.sync(), Report::default());
    assert!(!phone.root.parent().unwrap().join("out.md").exists());
}

#[test]
fn settings_that_differ_only_in_their_date_are_no_conflict() {
    let (_, mut desk, mut phone, _) = pair();
    for (device, day) in [(&desk, "2030-01-01"), (&phone, "2030-01-02")] {
        let file = device.root.join(MANIFEST);
        let mut value: Value = serde_json::from_slice(&fs::read(&file).unwrap()).unwrap();
        value["updated"] = day.into();
        fs::write(&file, serde_json::to_vec_pretty(&value).unwrap()).unwrap();
    }
    phone.sync();
    assert!(desk.sync().notices.is_empty());
}

#[test]
fn a_day_of_writing_on_two_devices_is_not_lost() {
    let mine = br#"{"books":{},"days":{"2026-12-21":100,"2026-12-22":40}}"#;
    let theirs = br#"{"books":{},"days":{"2026-12-20":7,"2026-12-22":90}}"#;
    let joined: WritingHistory =
        serde_json::from_slice(&join_history(mine, theirs).unwrap()).unwrap();
    let days: Vec<i64> = joined.days.into_values().collect();
    assert_eq!(days, [7, 100, 90]);
}

#[test]
fn the_record_keeps_every_line_from_both_devices() {
    use crate::record::{add_to_record, read_record};
    let (_shelf, mut desk, mut phone, _) = pair();
    add_to_record(&desk.root, r#"{"id":"desk"}"#).unwrap();
    add_to_record(&phone.root, r#"{"id":"phone"}"#).unwrap();
    desk.sync();
    assert!(phone.sync().notices.is_empty());
    phone.sync();
    desk.sync();
    for device in [&desk, &phone] {
        let text = read_record(&device.root).unwrap();
        assert_eq!(text.lines().count(), 2);
        assert!(text.contains("desk") && text.contains("phone"));
    }
}

#[test]
fn an_encrypted_book_syncs_like_any_other_and_nothing_in_it_can_be_read() {
    let (shelf, mut desk, mut phone, scene) = pair_on(Shelf::encrypted());
    assert_eq!(phone.read(&scene), "Mara crossed the square.");
    assert_eq!(desk.sync(), Report::default());
    assert_eq!(phone.sync(), Report::default());
    desk.write(&scene, "From the desk.");
    phone.write(&scene, "From the phone.");
    desk.sync();
    assert_eq!(phone.sync().notices.len(), 1);
    phone.sync();
    desk.sync();
    assert_eq!(desk.read(&scene), "From the phone.");
    assert_eq!(desk.versions(&scene), ["From the desk."]);
    for (_, name, bytes) in &shelf.0.borrow().files {
        let seen = format!("{name} {}", String::from_utf8_lossy(bytes));
        // Long enough that random letters cannot spell one by chance.
        for word in [
            "Mara crossed",
            "From the",
            "scenes/",
            "Lantern",
            "joy.project",
            &scene,
        ] {
            assert!(!seen.contains(word), "{word} in {name}");
        }
    }
}

#[test]
fn an_encrypted_book_that_was_tampered_with_is_never_taken() {
    let bend = |change: fn(&mut Vec<(String, String, Vec<u8>)>)| {
        let (shelf, mut desk, mut phone, scene) = pair_on(Shelf::encrypted());
        desk.write(&scene, "From the desk.");
        desk.sync();
        change(&mut shelf.0.borrow_mut().files);
        let error = phone.try_sync().unwrap_err().to_string();
        assert_eq!(phone.read(&scene), "Mara crossed the square.");
        error
    };
    let bytes = bend(|files| files.iter_mut().for_each(|file| file.2[30] ^= 1));
    assert!(bytes.contains("damaged"), "{bytes}");
    let swapped = bend(|files| {
        let first = files[0].2.clone();
        files.iter_mut().for_each(|file| file.2 = first.clone());
    });
    assert!(swapped.contains("damaged"), "{swapped}");
    let name = bend(|files| files[1].1 = "joy.project.json".into());
    assert!(name.contains("did not encrypt"), "{name}");
}

/// Random writing, making, deleting and syncing on three devices. Afterwards the three hold the
/// same pages, and what each wrote since its last sync is still somewhere: on a page, in Versions,
/// or in the trash.
#[test]
fn no_text_is_lost_in_a_long_muddle() {
    muddle(Shelf::default);
}

#[test]
fn no_text_is_lost_in_a_long_muddle_of_encrypted_books() {
    muddle(Shelf::encrypted);
}

fn muddle(new_shelf: fn() -> Shelf) {
    for seed in 0..12u64 {
        let shelf = new_shelf();
        let (first, _) = Device::with_book(&shelf);
        let mut devices = vec![first];
        devices[0].sync();
        for _ in 0..2 {
            let mut device = Device::empty(&shelf);
            device.sync();
            devices.push(device);
        }
        let mut random = seed * 7919 + 1;
        let mut roll = |sides: u64| {
            random = random
                .wrapping_mul(6364136223846793005)
                .wrapping_add(1442695040888963407);
            (random >> 33) % sides
        };
        // What each device wrote and has not synced. A later save there replaces it.
        let mut fresh: Vec<BTreeMap<String, String>> = vec![BTreeMap::new(); 3];
        for step in 0..60 {
            let at = roll(3) as usize;
            let device = &mut devices[at];
            let nodes = open_project(&device.root).unwrap().nodes;
            let scenes: Vec<_> = nodes.iter().filter(|node| node.kind == "scene").collect();
            match roll(10) {
                0 => {
                    let chapter = nodes.iter().find(|node| node.kind == "chapter").unwrap();
                    create_node(&device.root, Some(chapter.id.clone()), "scene", "New").unwrap();
                }
                1 if scenes.len() > 2 => {
                    let id = scenes[roll(scenes.len() as u64) as usize].id.clone();
                    delete_node(&device.root, &id).unwrap();
                }
                2..=6 if !scenes.is_empty() => {
                    let id = scenes[roll(scenes.len() as u64) as usize].id.clone();
                    let text = format!("Text {step} of seed {seed} from device {at}.");
                    device.write(&id, &text);
                    fresh[at].insert(id, text);
                }
                _ => {
                    device.sync();
                    fresh[at].clear();
                }
            }
        }
        for _ in 0..4 {
            for device in &mut devices {
                device.sync();
                open_project(&device.root).unwrap();
            }
        }
        let listing = |device: &Device| {
            let mut files = scan(&device.root, &mut SyncState::default()).unwrap();
            files.retain(|path, _| path.ends_with(".md"));
            files
        };
        assert_eq!(listing(&devices[0]), listing(&devices[1]), "seed {seed}");
        assert_eq!(listing(&devices[1]), listing(&devices[2]), "seed {seed}");
        let mut everything = String::new();
        for device in &devices {
            read_all(&device.root, &mut everything);
        }
        for file in &shelf.0.borrow().files {
            everything.push_str(&String::from_utf8_lossy(&file.2));
        }
        for text in fresh.iter().flat_map(BTreeMap::values) {
            assert!(
                everything.contains(text.as_str()),
                "seed {seed} lost {text}"
            );
        }
    }
}

fn read_all(dir: &Path, into: &mut String) {
    for entry in fs::read_dir(dir).unwrap() {
        let path = entry.unwrap().path();
        if path.is_dir() {
            read_all(&path, into);
        } else {
            into.push_str(&String::from_utf8_lossy(&fs::read(path).unwrap()));
        }
    }
}
