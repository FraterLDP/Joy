//! Signing in to Google. The browser does it, and Joy never sees the password.

use std::path::PathBuf;
use std::time::{Duration, Instant};

use base64::{Engine, engine::general_purpose::URL_SAFE_NO_PAD};
use reqwest::{Client, Url};
use serde::Deserialize;
use sha2::{Digest, Sha256};
use tauri::{AppHandle, Manager};
use tauri_plugin_opener::OpenerExt;
use tokio::io::{AsyncBufReadExt, AsyncReadExt, AsyncWriteExt, BufReader};
use tokio::net::TcpListener;
use tokio::time::timeout;

use super::google::{self, SCOPE};
use crate::error::{AppError, AppResult};

/// Made in the Google Cloud console and set when Joy is built. Google calls the second one a
/// secret, and also says that an installed app cannot keep it one. It opens nothing by itself.
const CLIENT_ID: Option<&str> = option_env!("JOY_GOOGLE_CLIENT_ID");
const CLIENT_SECRET: Option<&str> = option_env!("JOY_GOOGLE_CLIENT_SECRET");

const SIGNED_OUT: &str = "Google signed Joy out. Connect Google Drive again in Settings.";

/// False in a build made without a Google client. It then shows nothing about Drive.
pub fn available() -> bool {
    CLIENT_ID.is_some_and(|id| !id.is_empty())
}

#[derive(Default)]
pub struct Access {
    token: Option<(String, Instant)>,
}

#[derive(Deserialize)]
struct Grant {
    access_token: String,
    expires_in: u64,
    refresh_token: Option<String>,
    #[serde(default)]
    scope: String,
}

impl Grant {
    fn access(&self) -> Access {
        let good_for = Duration::from_secs(self.expires_in.saturating_sub(120));
        Access {
            token: Some((self.access_token.clone(), Instant::now() + good_for)),
        }
    }
}

fn unguessable() -> String {
    let bytes = [
        *uuid::Uuid::new_v4().as_bytes(),
        *uuid::Uuid::new_v4().as_bytes(),
        *uuid::Uuid::new_v4().as_bytes(),
    ];
    URL_SAFE_NO_PAD.encode(bytes.concat())
}

async fn ask_for_token(client: &Client, form: &[(&str, &str)]) -> AppResult<Grant> {
    let mut form = form.to_vec();
    form.push(("client_id", CLIENT_ID.unwrap_or_default()));
    form.push(("client_secret", CLIENT_SECRET.unwrap_or_default()));
    let response = client
        .post(google::TOKEN)
        .form(&form)
        .send()
        .await
        .map_err(google::offline)?;
    if response.status().is_client_error() {
        return Err(AppError::new(SIGNED_OUT));
    }
    if !response.status().is_success() {
        return Err(AppError::new("Google is not answering. Try again later."));
    }
    response.json().await.map_err(google::offline)
}

pub async fn sign_in(app: &AppHandle, client: &Client) -> AppResult<Access> {
    let listener = TcpListener::bind(("127.0.0.1", 0)).await?;
    let back = format!("http://127.0.0.1:{}", listener.local_addr()?.port());
    let state = unguessable();
    let verifier = unguessable();
    let challenge = URL_SAFE_NO_PAD.encode(Sha256::digest(verifier.as_bytes()));
    let url = Url::parse_with_params(
        google::SIGN_IN,
        [
            ("client_id", CLIENT_ID.unwrap_or_default()),
            ("redirect_uri", &back),
            ("response_type", "code"),
            ("scope", SCOPE),
            ("state", &state),
            ("code_challenge", &challenge),
            ("code_challenge_method", "S256"),
            // Without both of these Google signs Joy out after an hour.
            ("access_type", "offline"),
            ("prompt", "consent"),
        ],
    )
    .map_err(|_| AppError::new("Joy could not start the sign-in."))?;
    app.opener()
        .open_url(url.as_str(), None::<&str>)
        .map_err(|_| AppError::new("Joy could not open the browser to sign in."))?;
    let code = wait_for_code(listener, &state).await?;
    let grant = ask_for_token(
        client,
        &[
            ("grant_type", "authorization_code"),
            ("code", &code),
            ("code_verifier", &verifier),
            ("redirect_uri", &back),
        ],
    )
    .await?;
    if !grant.scope.split_whitespace().any(|scope| scope == SCOPE) {
        return Err(AppError::new(
            "Google did not give Joy a place for your book. Connect again, and tick the box for Google Drive.",
        ));
    }
    let refresh = grant
        .refresh_token
        .as_deref()
        .ok_or_else(|| AppError::new("Google did not finish the sign-in. Try again."))?;
    keep(app, ACCOUNT, refresh)?;
    Ok(grant.access())
}

async fn wait_for_code(listener: TcpListener, state: &str) -> AppResult<String> {
    let waiting = async {
        loop {
            let (mut socket, _) = listener.accept().await?;
            let mut line = String::new();
            let mut reader = BufReader::new((&mut socket).take(8192));
            let _ = timeout(Duration::from_secs(5), reader.read_line(&mut line)).await;
            let answer = read_answer(&line, state);
            let (status, text) = match &answer {
                Some(Ok(_)) => (
                    "200 OK",
                    "Joy is connected. You can close this page and go back to Joy.",
                ),
                Some(Err(_)) => (
                    "200 OK",
                    "Joy was not connected. You can close this page and go back to Joy.",
                ),
                None => ("404 Not Found", "This is not a Joy sign-in."),
            };
            let page = format!(
                "HTTP/1.1 {status}\r\nContent-Type: text/plain; charset=utf-8\r\nCache-Control: no-store\r\nConnection: close\r\nContent-Length: {}\r\n\r\n{text}",
                text.len()
            );
            let _ = timeout(Duration::from_secs(5), socket.write_all(page.as_bytes())).await;
            if let Some(answer) = answer {
                return answer;
            }
        }
    };
    timeout(Duration::from_secs(300), waiting)
        .await
        .map_err(|_| AppError::new("The Google sign-in was not finished. Try again."))?
}

/// None when the request is something else, such as a browser asking for an icon.
fn read_answer(line: &str, state: &str) -> Option<AppResult<String>> {
    let target = line.strip_prefix("GET ")?.split_whitespace().next()?;
    let url = Url::parse("http://127.0.0.1").ok()?.join(target).ok()?;
    let get = |name: &str| {
        url.query_pairs()
            .find(|(key, _)| key == name)
            .map(|(_, value)| value.into_owned())
    };
    if get("state")? != state {
        return None;
    }
    Some(get("code").ok_or_else(|| AppError::new("Google Drive was not connected.")))
}

/// A token that works now, from the account that was connected before.
pub async fn token(app: &AppHandle, client: &Client, access: &mut Access) -> AppResult<String> {
    if let Some((token, until)) = &access.token {
        if *until > Instant::now() {
            return Ok(token.clone());
        }
    }
    let refresh = kept(app, ACCOUNT)?
        .ok_or_else(|| AppError::new("Connect Google Drive in Settings first."))?;
    let grant = ask_for_token(
        client,
        &[("grant_type", "refresh_token"), ("refresh_token", &refresh)],
    )
    .await?;
    *access = grant.access();
    Ok(grant.access_token)
}

pub async fn sign_out(app: &AppHandle, client: &Client, access: &mut Access) -> AppResult<()> {
    *access = Access::default();
    if let Some(refresh) = kept(app, ACCOUNT)? {
        // Joy forgets the account even when Google cannot be told.
        let _ = client
            .post(google::REVOKE)
            .form(&[("token", refresh.as_str())])
            .send()
            .await;
    }
    forget(app, ACCOUNT)
}

pub fn connected(app: &AppHandle) -> bool {
    matches!(kept(app, ACCOUNT), Ok(Some(_)))
}

const ACCOUNT: &str = "google-drive";

fn note_path(app: &AppHandle, name: &str) -> AppResult<PathBuf> {
    app.path()
        .app_config_dir()
        .map(|dir| dir.join(name))
        .map_err(|_| AppError::new("Joy could not find its settings folder."))
}

#[cfg(any(windows, target_os = "macos"))]
mod vault {
    use super::*;

    fn entry(name: &str) -> AppResult<keyring::Entry> {
        keyring::Entry::new("Joy", name).map_err(trouble)
    }
    fn trouble(error: keyring::Error) -> AppError {
        AppError::new(format!(
            "Joy could not use this computer's password store. {error}"
        ))
    }
    pub fn keep(_: &AppHandle, name: &str, secret: &str) -> AppResult<()> {
        entry(name)?.set_password(secret).map_err(trouble)
    }
    pub fn kept(_: &AppHandle, name: &str) -> AppResult<Option<String>> {
        match entry(name)?.get_password() {
            Ok(refresh) => Ok(Some(refresh)),
            Err(keyring::Error::NoEntry) => Ok(None),
            Err(error) => Err(trouble(error)),
        }
    }
    pub fn forget(_: &AppHandle, name: &str) -> AppResult<()> {
        match entry(name)?.delete_credential() {
            Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
            Err(error) => Err(trouble(error)),
        }
    }
}

/// On a phone the app's own storage is closed to other apps. On Linux only this user can read it.
#[cfg(not(any(windows, target_os = "macos")))]
mod vault {
    use super::*;

    pub fn keep(app: &AppHandle, name: &str, secret: &str) -> AppResult<()> {
        let path = note_path(app, name)?;
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent)?;
        }
        let mut options = std::fs::OpenOptions::new();
        options.write(true).create(true).truncate(true);
        #[cfg(unix)]
        std::os::unix::fs::OpenOptionsExt::mode(&mut options, 0o600);
        std::io::Write::write_all(&mut options.open(path)?, secret.as_bytes())?;
        Ok(())
    }
    pub fn kept(app: &AppHandle, name: &str) -> AppResult<Option<String>> {
        match std::fs::read_to_string(note_path(app, name)?) {
            Ok(refresh) => Ok(Some(refresh)),
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(None),
            Err(error) => Err(error.into()),
        }
    }
    pub fn forget(app: &AppHandle, name: &str) -> AppResult<()> {
        match std::fs::remove_file(note_path(app, name)?) {
            Err(error) if error.kind() != std::io::ErrorKind::NotFound => Err(error.into()),
            _ => Ok(()),
        }
    }
}
pub use vault::{forget, keep, kept};

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_the_answer_to_this_sign_in_is_taken() {
        let read = |line: &str| read_answer(line, "mine");
        assert_eq!(
            read("GET /?state=mine&code=4%2Fabc HTTP/1.1")
                .unwrap()
                .unwrap(),
            "4/abc"
        );
        assert!(read("GET /?state=other&code=x HTTP/1.1").is_none());
        assert!(read("GET /favicon.ico HTTP/1.1").is_none());
        assert!(
            read("GET /?state=mine&error=access_denied HTTP/1.1")
                .unwrap()
                .is_err()
        );
    }

    #[test]
    fn the_sign_in_code_cannot_be_guessed() {
        let one = unguessable();
        // Google takes a verifier of 43 to 128 characters.
        assert_eq!(one.len(), 64);
        assert_ne!(one, unguessable());
    }
}
