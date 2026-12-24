use std::collections::BTreeMap;
use std::sync::{Arc, Mutex};

use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpListener;

use super::*;
use crate::drive::lock::Locked;
use crate::drive::sync::{SyncState, sha, sync_fully};
use crate::drive::{book_name, moved, sync_and_move};

#[derive(Default)]
struct Shelf {
    items: BTreeMap<String, (Value, Vec<u8>)>,
    asked: Vec<String>,
    /// Answers "busy" this many times first.
    busy: usize,
    large: Option<(String, Value)>,
    made: usize,
}

/// Enough of the Drive API, over a real connection, to check what Joy sends.
async fn serve(shelf: Arc<Mutex<Shelf>>) -> String {
    let listener = TcpListener::bind(("127.0.0.1", 0)).await.unwrap();
    let home = format!("http://{}", listener.local_addr().unwrap());
    let base = home.clone();
    tauri::async_runtime::spawn(async move {
        loop {
            let (mut socket, _) = listener.accept().await.unwrap();
            let (shelf, base) = (shelf.clone(), base.clone());
            tauri::async_runtime::spawn(async move {
                let mut got = Vec::new();
                let (head, body) = loop {
                    let mut part = vec![0; 65536];
                    let size = socket.read(&mut part).await.unwrap();
                    if size == 0 {
                        return;
                    }
                    got.extend(&part[..size]);
                    let Some(end) = got.windows(4).position(|four| four == b"\r\n\r\n") else {
                        continue;
                    };
                    let head = String::from_utf8_lossy(&got[..end]).into_owned();
                    let length: usize = head
                        .lines()
                        .find_map(|line| {
                            let line = line.to_lowercase();
                            line.strip_prefix("content-length: ")?.parse().ok()
                        })
                        .unwrap_or(0);
                    if got.len() >= end + 4 + length {
                        break (head, got[end + 4..].to_vec());
                    }
                };
                let (status, place, answer) =
                    answer(&mut shelf.lock().unwrap(), &base, &head, body);
                let head = format!(
                    "HTTP/1.1 {status} x\r\n{place}Connection: close\r\nContent-Length: {}\r\n\r\n",
                    answer.len()
                );
                socket.write_all(head.as_bytes()).await.unwrap();
                socket.write_all(&answer).await.unwrap();
            });
        }
    });
    home
}

fn answer(shelf: &mut Shelf, base: &str, head: &str, body: Vec<u8>) -> (u16, String, Vec<u8>) {
    let line = head.lines().next().unwrap();
    let mut words = line.split(' ');
    let method = words.next().unwrap();
    let url = Url::parse(&format!("{base}{}", words.next().unwrap())).unwrap();
    let query: BTreeMap<String, String> = url.query_pairs().into_owned().collect();
    assert!(head.to_lowercase().contains("authorization: bearer secret"));
    shelf.asked.push(format!("{method} {}", url.path()));
    if shelf.busy > 0 {
        shelf.busy -= 1;
        return (503, String::new(), b"{}".to_vec());
    }
    let ok = |value: Value| (200, String::new(), value.to_string().into_bytes());
    let id = url.path().rsplit('/').next().unwrap().to_string();
    shelf.made += 1;
    let next = format!("id{:03}", shelf.made);
    let mut store = |id: String, about: Value, bytes: Option<Vec<u8>>| {
        let item = shelf.items.entry(id.clone()).or_insert((json!({}), vec![]));
        for (key, value) in about.as_object().unwrap() {
            item.0[key] = value.clone();
        }
        item.0["id"] = json!(id);
        if let Some(bytes) = bytes {
            item.0["sha256Checksum"] = json!(sha(&bytes));
            item.1 = bytes;
        }
        ok(json!({ "id": id }))
    };
    match (method, url.path().starts_with("/upload"), id.as_str()) {
        ("PUT", ..) => {
            let (id, about) = shelf.large.take().unwrap();
            let item = shelf.items.entry(id.clone()).or_insert((about, vec![]));
            item.0["id"] = json!(id);
            item.0["sha256Checksum"] = json!(sha(&body));
            item.1 = body;
            ok(json!({ "id": id }))
        }
        (_, true, last) => {
            let id = if last == "files" {
                next
            } else {
                last.to_string()
            };
            if query["uploadType"] == "resumable" {
                let about = serde_json::from_slice(&body).unwrap();
                shelf.large = Some((id, about));
                return (200, format!("Location: {base}/large\r\n"), vec![]);
            }
            let edge = head
                .split("boundary=")
                .nth(1)
                .unwrap()
                .lines()
                .next()
                .unwrap();
            let find = |from: usize, what: &str| {
                let what = what.as_bytes();
                from + body[from..]
                    .windows(what.len())
                    .position(|w| w == what)
                    .unwrap()
            };
            let one = find(0, "\r\n\r\n") + 4;
            let one_end = find(one, &format!("\r\n--{edge}"));
            let two = find(one_end + 4, "\r\n\r\n") + 4;
            let two_end = find(two, &format!("\r\n--{edge}--"));
            let about: Value = serde_json::from_slice(&body[one..one_end]).unwrap();
            store(id, about, Some(body[two..two_end].to_vec()))
        }
        ("POST", ..) => store(next, serde_json::from_slice(&body).unwrap(), None),
        ("PATCH", ..) => store(id, serde_json::from_slice(&body).unwrap(), None),
        ("GET", _, "about") => ok(json!({ "user": { "emailAddress": "mara@example.com" } })),
        ("GET", _, "files") => {
            let q = &query["q"];
            let mut found: Vec<Value> = Vec::new();
            for (about, _) in shelf.items.values() {
                let parent = about["parents"][0].as_str().unwrap_or("-");
                let tag = |key: &str| {
                    about["appProperties"][key]
                        .as_str()
                        .unwrap_or("-")
                        .to_string()
                };
                let fits = if q.contains("in parents") {
                    q.contains(&format!("'{parent}' in parents"))
                } else if q.contains("joyKind") {
                    q.contains(&format!("value='{}'", tag("joyKind")))
                } else {
                    q.contains(&format!("value='{}'", tag("joyProject")))
                };
                if fits && about["trashed"] != json!(true) {
                    let mut about = about.clone();
                    if about["mimeType"].is_null() {
                        about["mimeType"] = json!("application/octet-stream");
                    }
                    found.push(about);
                }
            }
            // Two to a page, so reading further pages is checked too.
            let from: usize = query.get("pageToken").map_or(0, |t| t.parse().unwrap());
            let more = from + 2 < found.len();
            let page: Vec<Value> = found.into_iter().skip(from).take(2).collect();
            let mut out = json!({ "files": page });
            if more {
                out["nextPageToken"] = json!((from + 2).to_string());
            }
            ok(out)
        }
        ("GET", _, "export") => {
            let id = url.path().rsplit('/').nth(1).unwrap();
            let (about, bytes) = &shelf.items[id];
            if about["huge"] == json!(true) && query["mimeType"] != "text/plain" {
                let error =
                    json!({ "error": { "errors": [{ "reason": "exportSizeLimitExceeded" }] } });
                return (403, String::new(), error.to_string().into_bytes());
            }
            (200, String::new(), bytes.clone())
        }
        ("GET", ..) => match shelf.items.get(&id) {
            None => (404, String::new(), b"{}".to_vec()),
            Some(item) if query.get("alt").is_some() => (200, String::new(), item.1.clone()),
            Some(item) => ok(item.0.clone()),
        },
        _ => panic!("{line}"),
    }
}

fn run<T>(work: impl Future<Output = T>) -> T {
    tauri::async_runtime::block_on(work)
}

#[test]
fn a_real_project_goes_up_and_comes_down_the_same() {
    run(async {
        let shelf = Arc::new(Mutex::new(Shelf {
            busy: 2,
            ..Shelf::default()
        }));
        let api = serve(shelf.clone()).await;
        let new =
            |folder: &str| Drive::new(client().unwrap(), &api, "secret".into(), folder.into());
        assert_eq!(new("").account().await.unwrap(), "mara@example.com");

        let dir = tempfile::tempdir().unwrap();
        let made = crate::project::create_project(dir.path(), "Mara's Lantern").unwrap();
        let root = std::path::PathBuf::from(&made.path);
        // A picture large enough to be sent the other way.
        let picture: Vec<u8> = (0..SMALL + 10).map(|n| (n % 251) as u8).collect();
        std::fs::create_dir_all(root.join("assets")).unwrap();
        std::fs::write(root.join("assets/map é.png"), &picture).unwrap();

        let id = &made.manifest.id;
        let folder = new("").make_project(id, "Mara's Lantern").await.unwrap();
        assert_eq!(new("").folders_of(id).await.unwrap()[0].folder, folder);
        let mut state = SyncState::default();
        let mut drive = new(&folder);
        let sent = sync_fully(&root, &mut state, &mut drive).await.unwrap();
        assert!(sent.sent >= 6, "{sent:?}");
        let rest = sync_fully(&root, &mut state, &mut drive).await.unwrap();
        assert_eq!((rest.sent, rest.received, rest.changed), (0, 0, false));

        let found = new("").projects().await.unwrap();
        assert_eq!(found.len(), 1);
        assert_eq!(found[0].name, "Mara's Lantern");
        let copy = dir.path().join("copy");
        std::fs::create_dir_all(&copy).unwrap();
        let mut theirs = SyncState::default();
        let mut drive = new(&found[0].folder);
        sync_fully(&copy, &mut theirs, &mut drive).await.unwrap();
        assert_eq!(
            std::fs::read(copy.join("assets/map é.png")).unwrap(),
            picture
        );
        let opened = crate::project::open_project(&copy).unwrap();
        assert_eq!(opened.nodes, made.nodes);

        std::fs::remove_file(copy.join("assets/map é.png")).unwrap();
        sync_fully(&copy, &mut theirs, &mut drive).await.unwrap();
        sync_fully(&root, &mut state, &mut new(&folder))
            .await
            .unwrap();
        assert!(!root.join("assets/map é.png").exists());
        assert!(root.join(".joy/copies/map é.png").exists());
        // Files are put in Drive's trash and never deleted for good.
        assert!(
            shelf
                .lock()
                .unwrap()
                .asked
                .iter()
                .all(|line| !line.starts_with("DELETE"))
        );
    });
}

#[test]
fn a_book_moves_to_an_encrypted_folder_and_back() {
    run(async {
        let shelf = Arc::new(Mutex::new(Shelf::default()));
        let api = serve(shelf.clone()).await;
        let drive = Drive::new(client().unwrap(), &api, "secret".into(), String::new());
        let dir = tempfile::tempdir().unwrap();
        let made = crate::project::create_project(dir.path(), "Lantern").unwrap();
        let root = std::path::PathBuf::from(&made.path);
        let scene = made.nodes.iter().find(|node| node.kind == "scene").unwrap();
        let write = |root: &std::path::Path, text: &str| {
            crate::project::write_scene(root, &scene.id, text, 3, None, &[]).unwrap();
        };
        write(&root, "Mara crossed the square.");
        let id = &made.manifest.id;

        let plain = drive.make_project(id, "Lantern").await.unwrap();
        let mut state = moved(SyncState::default(), plain.clone(), String::new());
        sync_and_move(&drive, None, None, &root, &mut state)
            .await
            .unwrap();
        // A second device has the book from the readable folder.
        let phone = dir.path().join("phone");
        std::fs::create_dir_all(&phone).unwrap();
        let mut theirs = moved(SyncState::default(), plain.clone(), String::new());
        sync_and_move(&drive, None, None, &phone, &mut theirs)
            .await
            .unwrap();

        let (lock, key, _) = LockFile::new("copper lantern quiet river").unwrap();
        let folder = drive.make_locked(id, &lock).await.unwrap();
        let mut state = moved(state, folder.clone(), lock.id.clone());
        // While it moves, the second device still writes in the old folder.
        write(&phone, "Written on the phone.");
        sync_and_move(&drive, None, None, &phone, &mut theirs)
            .await
            .unwrap();
        sync_and_move(&drive, Some(&key), None, &root, &mut state)
            .await
            .unwrap();
        assert!(state.leaving.is_none());
        let page = crate::project::read_scene(&root, &scene.id).unwrap();
        assert_eq!(page.body, "Mara crossed the square.");
        assert_eq!(page.snapshots.len(), 1);

        {
            let shelf = shelf.lock().unwrap();
            assert_eq!(shelf.items[&plain].0["trashed"], json!(true));
            for (about, bytes) in shelf.items.values() {
                if about["parents"][0] == json!(folder) {
                    let seen = format!("{about} {}", String::from_utf8_lossy(bytes));
                    assert!(!seen.contains("Mara crossed") && !seen.contains("Lantern"));
                }
            }
        }
        // The second device finds only the encrypted one, and opens it with the passphrase.
        let found = drive.projects().await.unwrap();
        assert_eq!((found.len(), found[0].locked), (1, true));
        assert!(!found[0].name.contains("Lantern"));
        let (file, lock) = drive.read_lock(&folder).await.unwrap();
        assert!(lock.open("a wrong passphrase").is_err());
        let their_key = lock.open("copper lantern quiet river").unwrap();
        let name = book_name(Locked::new(
            drive.at(&folder),
            their_key.clone(),
            lock.id.clone(),
        ));
        assert_eq!(name.await.unwrap(), "Lantern");
        let mut theirs = moved(SyncState::default(), folder.clone(), lock.id.clone());
        sync_and_move(&drive, Some(&their_key), None, &phone, &mut theirs)
            .await
            .unwrap();
        // A second try to encrypt it is refused, and leaves one folder.
        let (other, ..) = LockFile::new("another set of words").unwrap();
        assert!(drive.make_locked(id, &other).await.is_err());
        assert_eq!(drive.folders_of(id).await.unwrap().len(), 1);
        // A new passphrase takes the place of the old one in Drive.
        let (next, _) = LockFile::around(&key, lock.id, "another set of words").unwrap();
        assert!(
            drive
                .replace(&file, LOCK, next.bytes().unwrap())
                .await
                .unwrap()
        );
        let (_, lock) = drive.read_lock(&folder).await.unwrap();
        assert!(lock.open("copper lantern quiet river").is_err());
        assert!(lock.open("another set of words").is_ok());

        // As the command does before it moves anything.
        sync_and_move(&drive, Some(&key), None, &root, &mut state)
            .await
            .unwrap();
        let readable = drive.make_project(id, "Lantern").await.unwrap();
        let mut state = moved(state, readable.clone(), String::new());
        sync_and_move(&drive, None, Some(&key), &root, &mut state)
            .await
            .unwrap();
        let found = drive.projects().await.unwrap();
        assert_eq!((found.len(), found[0].locked), (1, false));
        assert_eq!(found[0].folder, readable);
        let copies = std::fs::read_dir(root.join(".joy/copies"));
        let copies: Vec<_> = copies
            .into_iter()
            .flatten()
            .map(|file| std::fs::read_to_string(file.unwrap().path()).unwrap())
            .collect();
        assert!(copies.is_empty(), "{copies:?}");
    });
}

#[test]
fn no_connection_is_said_in_plain_words() {
    let drive = Drive::new(
        client().unwrap(),
        "http://127.0.0.1:9",
        "secret".into(),
        String::new(),
    );
    let error = run(drive.projects()).unwrap_err().to_string();
    assert!(
        error.contains("Your work is saved on this device"),
        "{error}"
    );
}

#[test]
fn a_chosen_file_is_read_in_a_form_the_library_knows() {
    run(async {
        let shelf = Arc::new(Mutex::new(Shelf::default()));
        let put = |id: &str, name: &str, kind: &str, more: Value| {
            let mut about = json!({ "id": id, "name": name, "mimeType": kind, "modifiedTime": "2026-12-01T10:00:00.000Z" });
            for (key, value) in more.as_object().unwrap() {
                about[key] = value.clone();
            }
            shelf
                .lock()
                .unwrap()
                .items
                .insert(id.into(), (about, id.as_bytes().to_vec()));
        };
        put("doc", "Harbor notes", GOOGLE_DOC, json!({}));
        put("big", "Atlas", GOOGLE_DOC, json!({ "huge": true }));
        put(
            "pdf",
            "Tides.PDF",
            "application/pdf",
            json!({ "size": "3" }),
        );
        put(
            "huge",
            "Scans",
            "application/pdf",
            json!({ "size": "99999999999" }),
        );
        put("cat", "Cat", "image/png", json!({}));
        put("old", "Old", "text/plain", json!({ "trashed": true }));
        let api = serve(shelf.clone()).await;
        let drive = Drive::new(client().unwrap(), &api, "secret".into(), String::new());
        let read = |id: &'static str| {
            let drive = drive.clone();
            async move {
                let file = drive.chosen(id).await.unwrap().unwrap();
                drive.read_chosen(&file).await
            }
        };
        assert_eq!(
            read("doc").await.unwrap(),
            ("Harbor notes.docx".into(), b"doc".to_vec())
        );
        assert_eq!(read("big").await.unwrap().0, "Atlas.txt");
        assert_eq!(read("pdf").await.unwrap().0, "Tides.PDF");
        assert!(read("huge").await.is_err());
        assert!(read("cat").await.is_err());
        for gone in ["old", "never", "../about"] {
            assert_eq!(drive.chosen(gone).await.unwrap(), None);
        }
    });
}
