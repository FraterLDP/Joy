//! The writer's own Google Drive. Besides the check for updates, this is the only place where
//! the classic edition reaches the internet, and only after the writer connects an account.
//!
//! Joy asks for `drive.file`, which shows it the files it made, the files the writer chose for
//! the Library on Google's own page, and nothing else in the Drive.

use std::collections::BTreeMap;
use std::time::Duration;

use reqwest::{Client, Method, RequestBuilder, Response, StatusCode, Url};
use serde::Deserialize;
use serde_json::{Value, json};

use super::lock::{LOCK, LockFile};
use super::sync::{Listing, Remote, RemoteFile};
use crate::error::{AppError, AppResult};

pub const SIGN_IN: &str = "https://accounts.google.com/o/oauth2/v2/auth";
pub const TOKEN: &str = "https://oauth2.googleapis.com/token";
pub const REVOKE: &str = "https://oauth2.googleapis.com/revoke";
pub const API: &str = "https://www.googleapis.com";
pub const SCOPE: &str = "https://www.googleapis.com/auth/drive.file";

const GOOGLE_DOC: &str = "application/vnd.google-apps.document";
const WORD: &str = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
/// What Google's page offers to choose. The Library can read these.
pub const READABLE: &str = "application/vnd.google-apps.document,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/pdf,text/plain,text/markdown,text/x-markdown";
const LARGEST: u64 = 50 * 1024 * 1024;

const FOLDER: &str = "application/vnd.google-apps.folder";
const FIELDS: &str = "id,name,parents,mimeType,sha256Checksum,appProperties";
pub const ALREADY: &str = "This book is already encrypted in Google Drive by another device. Turn sync off and on again here, then type its passphrase.";
const TOO_LONG: &str = "This Google Doc is too large for Google to convert. In Google Docs, download it as a Word file, then use Add files.";
/// Above this, Drive wants the file and its name sent apart.
const SMALL: usize = 4 * 1024 * 1024;

#[derive(Clone)]
pub struct Drive {
    client: Client,
    api: String,
    token: String,
    folder: String,
    /// Folder path to its id. The project itself is "".
    folders: BTreeMap<String, String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Item {
    id: String,
    name: String,
    #[serde(default)]
    parents: Vec<String>,
    mime_type: String,
    #[serde(default)]
    sha256_checksum: String,
    #[serde(default)]
    app_properties: BTreeMap<String, String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Page {
    #[serde(default)]
    files: Vec<Item>,
    next_page_token: Option<String>,
}

#[derive(Debug, serde::Serialize)]
pub struct Project {
    /// Its folder in Drive.
    pub folder: String,
    pub name: String,
    /// Its files are encrypted, and it opens with a passphrase.
    pub locked: bool,
}

impl From<Item> for Project {
    fn from(item: Item) -> Self {
        Self {
            locked: item.app_properties.contains_key("joyLock"),
            folder: item.id,
            name: item.name,
        }
    }
}

/// A file the writer chose, as it is in Drive now.
#[derive(Debug, Clone, Deserialize, serde::Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Chosen {
    pub id: String,
    pub name: String,
    pub mime_type: String,
    #[serde(rename(deserialize = "modifiedTime"))]
    pub changed: String,
    #[serde(default, skip_serializing)]
    size: String,
    #[serde(default, skip_serializing)]
    trashed: bool,
}

/// An id goes into an address, so nothing else may pass for one.
pub fn is_file_id(id: &str) -> bool {
    (1..=256).contains(&id.len())
        && id
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || byte == b'-' || byte == b'_')
}

pub fn client() -> AppResult<Client> {
    Client::builder()
        .connect_timeout(Duration::from_secs(20))
        .timeout(Duration::from_secs(180))
        .build()
        .map_err(offline)
}

pub fn offline(error: reqwest::Error) -> AppError {
    AppError::new(
        if error.is_timeout() || error.is_connect() || error.is_request() {
            "Joy could not reach Google Drive. Your work is saved on this device, and will sync later."
            .to_string()
        } else {
            format!(
                "Google Drive gave an answer Joy could not read. {}",
                error.without_url()
            )
        },
    )
}

fn quoted(value: &str) -> String {
    format!("'{}'", value.replace('\\', "\\\\").replace('\'', "\\'"))
}

async fn problem(response: Response) -> AppError {
    let status = response.status();
    let body: Value = response.json().await.unwrap_or_default();
    let reason = body["error"]["errors"][0]["reason"].as_str().unwrap_or("");
    let message = body["error"]["message"].as_str().unwrap_or("");
    AppError::new(match (status.as_u16(), reason) {
        (401, _) => "Google signed Joy out. Connect Google Drive again in Settings.".into(),
        (404, _) => "Joy could not find this book in Google Drive. If you connected another account, turn sync off and on again to send the book there.".into(),
        (_, "exportSizeLimitExceeded") => TOO_LONG.into(),
        (_, "storageQuotaExceeded") => {
            "Your Google Drive is full. Your work is saved on this device.".into()
        }
        _ => format!(
            "Google Drive refused a request ({}). {message}",
            status.as_u16()
        ),
    })
}

/// Asks again when Google is busy or the connection drops, which is common on a phone.
async fn send(request: RequestBuilder) -> AppResult<Response> {
    let mut wait = Duration::from_millis(600);
    for attempt in 1.. {
        let Some(copy) = request.try_clone() else {
            return Err(AppError::new("That file could not be sent."));
        };
        let last = attempt == 4;
        match copy.send().await {
            Ok(response) => {
                let status = response.status();
                let busy = status == StatusCode::TOO_MANY_REQUESTS || status.is_server_error();
                if !busy || last {
                    return Ok(response);
                }
            }
            Err(error) if last => return Err(offline(error)),
            Err(_) => {}
        }
        tokio::time::sleep(wait).await;
        wait *= 2;
    }
    unreachable!()
}

async fn good(request: RequestBuilder) -> AppResult<Response> {
    let response = send(request).await?;
    if response.status().is_success() {
        Ok(response)
    } else {
        Err(problem(response).await)
    }
}

impl Drive {
    pub fn new(client: Client, api: &str, token: String, folder: String) -> Self {
        Self {
            client,
            api: api.into(),
            token,
            folders: BTreeMap::from([(String::new(), folder.clone())]),
            folder,
        }
    }

    /// The same Drive, in another folder.
    pub fn at(&self, folder: &str) -> Self {
        let token = self.token.clone();
        Self::new(self.client.clone(), &self.api, token, folder.into())
    }

    fn ask(&self, method: Method, path: &str, query: &[(&str, &str)]) -> AppResult<RequestBuilder> {
        let url = Url::parse_with_params(&format!("{}{path}", self.api), query)
            .map_err(|_| AppError::new("That Google Drive address is not valid."))?;
        Ok(self.client.request(method, url).bearer_auth(&self.token))
    }

    async fn find(&self, query: &str) -> AppResult<Vec<Item>> {
        let fields = format!("nextPageToken,files({FIELDS})");
        let mut found = Vec::new();
        let mut page = String::new();
        loop {
            let mut ask = vec![
                ("q", query),
                ("fields", fields.as_str()),
                ("pageSize", "1000"),
                ("orderBy", "createdTime"),
            ];
            if !page.is_empty() {
                ask.push(("pageToken", page.as_str()));
            }
            let answer: Page = good(self.ask(Method::GET, "/drive/v3/files", &ask)?)
                .await?
                .json()
                .await
                .map_err(offline)?;
            found.extend(answer.files);
            match answer.next_page_token {
                Some(next) => page = next,
                None => return Ok(found),
            }
        }
    }

    async fn make_folder(
        &self,
        name: &str,
        parent: Option<&str>,
        tags: Value,
    ) -> AppResult<String> {
        let mut about = json!({ "name": name, "mimeType": FOLDER, "appProperties": tags });
        if let Some(parent) = parent {
            about["parents"] = json!([parent]);
        }
        let made: Value = good(
            self.ask(Method::POST, "/drive/v3/files", &[("fields", "id")])?
                .json(&about),
        )
        .await?
        .json()
        .await
        .map_err(offline)?;
        made["id"]
            .as_str()
            .map(String::from)
            .ok_or_else(|| AppError::new("Google Drive did not make the folder."))
    }

    /// The address of the account, so the writer can see which Drive this is.
    pub async fn account(&self) -> AppResult<String> {
        let about: Value = good(self.ask(
            Method::GET,
            "/drive/v3/about",
            &[("fields", "user(emailAddress)")],
        )?)
        .await?
        .json()
        .await
        .map_err(offline)?;
        Ok(about["user"]["emailAddress"].as_str().unwrap_or("").into())
    }

    /// None when it was deleted, or when this account may not read it.
    pub async fn chosen(&self, id: &str) -> AppResult<Option<Chosen>> {
        if !is_file_id(id) {
            return Ok(None);
        }
        let query = [
            ("fields", "id,name,mimeType,modifiedTime,size,trashed"),
            ("supportsAllDrives", "true"),
        ];
        let path = format!("/drive/v3/files/{id}");
        let response = send(self.ask(Method::GET, &path, &query)?).await?;
        if response.status() == StatusCode::NOT_FOUND {
            return Ok(None);
        }
        if !response.status().is_success() {
            return Err(problem(response).await);
        }
        let file: Chosen = response.json().await.map_err(offline)?;
        Ok((!file.trashed).then_some(file))
    }

    /// The file itself, and a name whose ending says how to read it.
    pub async fn read_chosen(&self, file: &Chosen) -> AppResult<(String, Vec<u8>)> {
        let path = format!("/drive/v3/files/{}", file.id);
        if file.mime_type == GOOGLE_DOC {
            let export = format!("{path}/export");
            let word = self.ask(Method::GET, &export, &[("mimeType", WORD)])?;
            let response = send(word).await?;
            if response.status().is_success() {
                let bytes = response.bytes().await.map_err(offline)?.to_vec();
                return Ok((format!("{}.docx", file.name), bytes));
            }
            let error = problem(response).await;
            if error.to_string() != TOO_LONG {
                return Err(error);
            }
            // Pictures make a document too large for Google to convert. Its words still fit.
            let plain = self.ask(Method::GET, &export, &[("mimeType", "text/plain")])?;
            let bytes = good(plain).await?.bytes().await.map_err(offline)?.to_vec();
            return Ok((format!("{}.txt", file.name), bytes));
        }
        let ending = match file.mime_type.as_str() {
            WORD => "docx",
            "application/pdf" => "pdf",
            "text/markdown" | "text/x-markdown" => "md",
            "text/plain" => "txt",
            _ => {
                return Err(AppError::new(
                    "Joy can add Google Docs, Word, PDF, Markdown, and text files.",
                ));
            }
        };
        if file.size.parse::<u64>().unwrap_or(0) > LARGEST {
            return Err(AppError::new("This file is larger than 50 MB."));
        }
        let query = [("alt", "media"), ("supportsAllDrives", "true")];
        let response = good(self.ask(Method::GET, &path, &query)?).await?;
        let bytes = response.bytes().await.map_err(offline)?.to_vec();
        let name = if file.name.to_lowercase().ends_with(&format!(".{ending}")) {
            file.name.clone()
        } else {
            format!("{}.{ending}", file.name)
        };
        Ok((name, bytes))
    }

    /// Every Joy project in this Drive, oldest first. While a book moves it has two folders, and
    /// the encrypted one is the one to open.
    pub async fn projects(&self) -> AppResult<Vec<Project>> {
        let mut found = self
            .find("appProperties has { key='joyKind' and value='project' } and trashed=false")
            .await?;
        found.sort_by_key(|item| !item.app_properties.contains_key("joyLock"));
        let mut seen = std::collections::BTreeSet::new();
        Ok(found
            .into_iter()
            .filter(|item| {
                let id = item.app_properties.get("joyProject").cloned();
                seen.insert(id.unwrap_or_else(|| item.id.clone()))
            })
            .map(Project::from)
            .collect())
    }

    /// The folders this project has, the encrypted one first, then the oldest.
    pub async fn folders_of(&self, id: &str) -> AppResult<Vec<Project>> {
        let query = format!(
            "appProperties has {{ key='joyProject' and value={} }} and trashed=false",
            quoted(id)
        );
        let found = self.find(&query).await?;
        let mut found: Vec<Project> = found.into_iter().map(Project::from).collect();
        found.sort_by_key(|project| !project.locked);
        Ok(found)
    }

    /// Makes a folder for the project, inside one called Joy. That one is made the first time.
    pub async fn make_project(&self, id: &str, name: &str) -> AppResult<String> {
        let home = self.home().await?;
        let tags = json!({ "joyKind": "project", "joyProject": id });
        self.make_folder(name, Some(&home), tags).await
    }

    /// The same for an encrypted project. No device sees the folder before its lock is in it.
    pub async fn make_locked(&self, id: &str, lock: &LockFile) -> AppResult<String> {
        let home = self.home().await?;
        // The title would tell what the book is.
        let name = format!("Encrypted project {}", lock.id[..4].to_uppercase());
        let folder = self.make_folder(&name, Some(&home), json!({})).await?;
        let about = json!({ "name": LOCK, "parents": [folder] });
        self.put(Method::POST, "/upload/drive/v3/files", about, lock.bytes()?)
            .await?;
        let tags = json!({ "joyKind": "project", "joyProject": id, "joyLock": "1" });
        self.change(&folder, json!({ "appProperties": tags }))
            .await?;
        // Two devices may have done this at the same moment. Both keep the older folder.
        let first = self.folders_of(id).await?.into_iter().next();
        if first.is_some_and(|first| first.locked && first.folder != folder) {
            self.trash_folder(&folder).await?;
            return Err(AppError::new(ALREADY));
        }
        Ok(folder)
    }

    async fn home(&self) -> AppResult<String> {
        let home = self
            .find("appProperties has { key='joyKind' and value='home' } and trashed=false")
            .await?;
        match home.into_iter().next() {
            Some(home) => Ok(home.id),
            None => {
                self.make_folder("Joy", None, json!({ "joyKind": "home" }))
                    .await
            }
        }
    }

    pub async fn read_lock(&self, folder: &str) -> AppResult<(RemoteFile, LockFile)> {
        let query = format!("{} in parents and trashed=false", quoted(folder));
        let found = self.find(&query).await?;
        let file = found
            .into_iter()
            .find(|item| item.name == LOCK)
            .map(|item| RemoteFile {
                id: item.id,
                sha: item.sha256_checksum,
            })
            .ok_or_else(|| {
                AppError::new(
                    "The lock on this book is missing from Google Drive. Look for joy.lock.json in Drive's trash and put it back.",
                )
            })?;
        let lock = LockFile::read(&self.download(&file).await?)?;
        Ok((file, lock))
    }

    pub async fn trash_folder(&self, folder: &str) -> AppResult<()> {
        let path = format!("/drive/v3/files/{folder}");
        let ask = self.ask(Method::PATCH, &path, &[("fields", "id")])?;
        let response = send(ask.json(&json!({ "trashed": true }))).await?;
        // Gone already is as good.
        if response.status().is_success() || response.status() == StatusCode::NOT_FOUND {
            return Ok(());
        }
        Err(problem(response).await)
    }

    async fn change(&self, id: &str, about: Value) -> AppResult<()> {
        let path = format!("/drive/v3/files/{id}");
        let ask = self.ask(Method::PATCH, &path, &[("fields", "id")])?;
        good(ask.json(&about)).await?;
        Ok(())
    }

    async fn unchanged(&self, file: &RemoteFile) -> AppResult<bool> {
        let path = format!("/drive/v3/files/{}", file.id);
        let query = [("fields", "sha256Checksum,trashed")];
        let response = send(self.ask(Method::GET, &path, &query)?).await?;
        if response.status() == StatusCode::NOT_FOUND {
            return Ok(false);
        }
        if !response.status().is_success() {
            return Err(problem(response).await);
        }
        let now: Value = response.json().await.map_err(offline)?;
        Ok(now["trashed"] != json!(true) && now["sha256Checksum"].as_str() == Some(&file.sha))
    }

    async fn put(&self, method: Method, path: &str, about: Value, bytes: Vec<u8>) -> AppResult<()> {
        if bytes.len() > SMALL {
            let start = self
                .ask(
                    method,
                    path,
                    &[("uploadType", "resumable"), ("fields", "id")],
                )?
                .json(&about);
            let place = good(start)
                .await?
                .headers()
                .get("location")
                .and_then(|value| value.to_str().ok())
                .map(String::from)
                .ok_or_else(|| AppError::new("Google Drive did not take a large file."))?;
            good(self.client.put(place).bearer_auth(&self.token).body(bytes)).await?;
            return Ok(());
        }
        let edge = uuid::Uuid::new_v4().simple().to_string();
        let mut body = format!(
            "--{edge}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n{about}\r\n--{edge}\r\nContent-Type: application/octet-stream\r\n\r\n"
        )
        .into_bytes();
        body.extend(bytes);
        body.extend(format!("\r\n--{edge}--\r\n").into_bytes());
        good(
            self.ask(
                method,
                path,
                &[("uploadType", "multipart"), ("fields", "id")],
            )?
            .header(
                "Content-Type",
                format!("multipart/related; boundary={edge}"),
            )
            .body(body),
        )
        .await?;
        Ok(())
    }
}

fn split(path: &str) -> (&str, &str) {
    path.rsplit_once('/').unwrap_or(("", path))
}

impl Remote for Drive {
    async fn list(&mut self) -> AppResult<Listing> {
        let mut listing = Listing::default();
        // A folder's id to its path. One path can have two folders, if two devices made it at once.
        let mut names = BTreeMap::from([(self.folder.clone(), String::new())]);
        self.folders = BTreeMap::from([(String::new(), self.folder.clone())]);
        let mut next = vec![self.folder.clone()];
        while !next.is_empty() {
            let mut deeper = Vec::new();
            for group in next.chunks(30) {
                let inside: Vec<String> = group
                    .iter()
                    .map(|id| format!("{} in parents", quoted(id)))
                    .collect();
                let query = format!("({}) and trashed=false", inside.join(" or "));
                for item in self.find(&query).await? {
                    let Some(dir) = item.parents.iter().find_map(|id| names.get(id)) else {
                        continue;
                    };
                    let path = if dir.is_empty() {
                        item.name
                    } else {
                        format!("{dir}/{}", item.name)
                    };
                    if item.mime_type == FOLDER {
                        self.folders
                            .entry(path.clone())
                            .or_insert_with(|| item.id.clone());
                        names.insert(item.id.clone(), path);
                        deeper.push(item.id);
                        continue;
                    }
                    let file = RemoteFile {
                        id: item.id,
                        sha: item.sha256_checksum,
                    };
                    if listing.files.contains_key(&path) {
                        listing.doubles.push((path, file));
                    } else {
                        listing.files.insert(path, file);
                    }
                }
            }
            next = deeper;
        }
        Ok(listing)
    }

    async fn download(&self, file: &RemoteFile) -> AppResult<Vec<u8>> {
        let path = format!("/drive/v3/files/{}", file.id);
        let response = good(self.ask(Method::GET, &path, &[("alt", "media")])?).await?;
        Ok(response.bytes().await.map_err(offline)?.to_vec())
    }

    async fn make_folders(&mut self, paths: &[String]) -> AppResult<()> {
        for path in paths {
            let mut dir = String::new();
            for part in split(path).0.split('/').filter(|part| !part.is_empty()) {
                let parent = self.folders[&dir].clone();
                if !dir.is_empty() {
                    dir.push('/');
                }
                dir.push_str(part);
                if !self.folders.contains_key(&dir) {
                    let id = self.make_folder(part, Some(&parent), json!({})).await?;
                    self.folders.insert(dir.clone(), id);
                }
            }
        }
        Ok(())
    }

    async fn create(&self, path: &str, bytes: Vec<u8>) -> AppResult<()> {
        let (dir, name) = split(path);
        let about = json!({ "name": name, "parents": [self.folders[dir]] });
        self.put(Method::POST, "/upload/drive/v3/files", about, bytes)
            .await
    }

    async fn replace(&self, old: &RemoteFile, name: &str, bytes: Vec<u8>) -> AppResult<bool> {
        if !self.unchanged(old).await? {
            return Ok(false);
        }
        let path = format!("/upload/drive/v3/files/{}", old.id);
        // A sealed name changes with what is inside, and Drive changes both at once.
        let about = json!({ "name": split(name).1 });
        self.put(Method::PATCH, &path, about, bytes).await?;
        Ok(true)
    }

    async fn trash(&self, old: &RemoteFile) -> AppResult<bool> {
        if !self.unchanged(old).await? {
            return Ok(false);
        }
        self.change(&old.id, json!({ "trashed": true })).await?;
        Ok(true)
    }
}

#[cfg(test)]
#[path = "google_tests.rs"]
mod tests;
