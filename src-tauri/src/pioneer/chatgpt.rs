use std::{
    collections::HashMap,
    fs,
    path::{Path, PathBuf},
    sync::Arc,
    time::Duration,
};

use base64::{Engine as _, engine::general_purpose::URL_SAFE_NO_PAD as BASE64};
use ring::{
    aead, digest,
    rand::{SecureRandom, SystemRandom},
    signature,
};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use tauri::{AppHandle, Manager, State};
use tauri_plugin_http::reqwest::{Client, RequestBuilder, Url};
use tokio::{
    io::{AsyncBufReadExt, AsyncReadExt, AsyncWriteExt, BufReader},
    net::TcpListener,
    sync::{Mutex, Notify},
    time::timeout,
};

const AUTH: &str = "https://auth.openai.com";
const API: &str = "https://api.openai.com/v1";
const TOKEN: &str = "https://auth.openai.com/api/accounts/oauth/token";
const DISCOVERY: &str = "https://auth.openai.com/.well-known/openid-configuration";
const JWKS: &str = "https://auth.openai.com/.well-known/jwks.json";
const DYNAMIC: &str = "dynamic_agent_client";
const SCOPES: &str =
    "openid profile email offline_access resource.invoke chatgpt.tokens.use.direct";
pub(crate) const KEY_ACCOUNT: &str = "joy-chatgpt-v1-key";

#[derive(Default)]
pub struct ChatGpt {
    store: Mutex<()>,
    signing_in: Mutex<()>,
    requests: Mutex<HashMap<String, Arc<Notify>>>,
}

#[derive(Default, Deserialize, Serialize)]
struct Accounts {
    host_id: String,
    active: Option<String>,
    records: Vec<Account>,
}

#[derive(Deserialize, Serialize)]
struct Account {
    client_id: String,
    subject: String,
    label: String,
    tokens: Option<Credentials>,
}

#[derive(Deserialize, Serialize)]
struct Credentials {
    access: String,
    refresh: String,
    id_token: Option<String>,
    pending_identity: Option<String>,
    expires: i64,
    scope: String,
}

#[derive(Deserialize)]
struct Grant {
    access_token: String,
    refresh_token: Option<String>,
    id_token: Option<String>,
    expires_in: i64,
    token_type: String,
    scope: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AccountChoice {
    client_id: String,
    label: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AccountStatus {
    active: Option<AccountChoice>,
    saved: Vec<AccountChoice>,
}

fn now() -> i64 {
    chrono::Utc::now().timestamp()
}

fn random<const N: usize>() -> Result<[u8; N], String> {
    let mut bytes = [0; N];
    SystemRandom::new()
        .fill(&mut bytes)
        .map_err(|_| "Could not start secure sign-in.")?;
    Ok(bytes)
}

fn store_path(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(app
        .path()
        .app_config_dir()
        .map_err(|_| "Cannot locate Joy settings.")?
        .join("chatgpt-accounts.bin"))
}

async fn lock_file(path: &Path) -> Result<fs::File, String> {
    let guard_path = path.with_extension("lock");
    tauri::async_runtime::spawn_blocking(move || {
        if let Some(parent) = guard_path.parent() {
            fs::create_dir_all(parent)
                .map_err(|_| "Could not create the ChatGPT settings folder.")?;
        }
        let file = fs::OpenOptions::new()
            .read(true)
            .write(true)
            .create(true)
            .truncate(false)
            .open(guard_path)
            .map_err(|_| "Could not open ChatGPT credential storage.")?;
        let deadline = std::time::Instant::now() + Duration::from_secs(30);
        loop {
            match file.try_lock() {
                Ok(()) => return Ok(file),
                Err(std::fs::TryLockError::WouldBlock) if std::time::Instant::now() < deadline => {
                    std::thread::sleep(Duration::from_millis(40))
                }
                Err(_) => {
                    return Err(
                        "Another Joy window is updating the ChatGPT account. Retry shortly.",
                    );
                }
            }
        }
    })
    .await
    .map_err(|_| "Could not lock ChatGPT credential storage.")?
    .map_err(str::to_string)
}

fn key(create: bool) -> Result<aead::LessSafeKey, String> {
    if !cfg!(target_os = "windows") {
        return Err("ChatGPT sign-in currently requires the Windows desktop app.".into());
    }
    let bytes = match crate::keychain::get_secret(KEY_ACCOUNT)? {
        Some(saved) => BASE64
            .decode(saved)
            .map_err(|_| "Invalid ChatGPT credential key.")?,
        None if create => {
            let bytes = random::<32>()?;
            crate::keychain::set_secret(KEY_ACCOUNT, &BASE64.encode(bytes))?;
            bytes.to_vec()
        }
        None => return Err("The ChatGPT credential key is missing.".into()),
    };
    let key = aead::UnboundKey::new(&aead::AES_256_GCM, &bytes)
        .map_err(|_| "Invalid ChatGPT credential key.")?;
    Ok(aead::LessSafeKey::new(key))
}

fn read_accounts(path: &Path) -> Result<Accounts, String> {
    let mut stored = match fs::read(path) {
        Ok(stored) => stored,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
            return Ok(Accounts::default());
        }
        Err(_) => return Err("Could not read ChatGPT accounts.".into()),
    };
    if stored.len() < 12 {
        return Err("Invalid ChatGPT credential storage.".into());
    }
    let (nonce, data) = stored.split_at_mut(12);
    let nonce = aead::Nonce::try_assume_unique_for_key(nonce)
        .map_err(|_| "Invalid ChatGPT credential storage.")?;
    let decoded = key(false)?
        .open_in_place(nonce, aead::Aad::from("Joy account storage v1"), data)
        .map_err(|_| "Could not unlock ChatGPT accounts.")?;
    serde_json::from_slice(decoded).map_err(|_| "Invalid ChatGPT credential storage.".into())
}

fn write_accounts(path: &Path, accounts: &Accounts) -> Result<(), String> {
    let nonce = random::<12>()?;
    let mut data =
        serde_json::to_vec(accounts).map_err(|_| "Could not encode ChatGPT accounts.")?;
    key(true)?
        .seal_in_place_append_tag(
            aead::Nonce::assume_unique_for_key(nonce),
            aead::Aad::from("Joy account storage v1"),
            &mut data,
        )
        .map_err(|_| "Could not protect ChatGPT accounts.")?;
    let mut encoded = nonce.to_vec();
    encoded.extend(data);
    crate::project::write_bytes_atomic(path, &encoded).map_err(|error| error.to_string())
}

fn status(accounts: &Accounts) -> AccountStatus {
    let choice = |record: &Account| AccountChoice {
        client_id: record.client_id.clone(),
        label: record.label.clone(),
    };
    AccountStatus {
        active: accounts
            .records
            .iter()
            .find(|record| {
                accounts.active.as_ref() == Some(&record.client_id)
                    && record
                        .tokens
                        .as_ref()
                        .is_some_and(|token| plan_granted(&token.scope))
            })
            .map(choice),
        saved: accounts.records.iter().map(choice).collect(),
    }
}

fn client() -> Result<Client, String> {
    Client::builder()
        .timeout(Duration::from_secs(120))
        .connect_timeout(Duration::from_secs(10))
        .redirect(tauri_plugin_http::reqwest::redirect::Policy::none())
        .build()
        .map_err(|_| "Could not initialize the ChatGPT connection.".into())
}

fn plan_granted(scope: &str) -> bool {
    scope
        .split_whitespace()
        .any(|item| item == "chatgpt.tokens.use.direct")
        && scope
            .split_whitespace()
            .any(|item| item == "resource.invoke")
}

fn provider_error(status: u16, body: &str) -> String {
    let value = serde_json::from_str::<Value>(body).unwrap_or(Value::Null);
    let code = value
        .pointer("/error/code")
        .or_else(|| value.get("error"))
        .and_then(Value::as_str);
    match (status, code) {
        (
            _,
            Some(
                "subscription_sharing_usage_limit_exceeded"
                | "subscription_sharing_usage_unavailable",
            ),
        )
        | (429, _) => {
            "Your ChatGPT plan usage is limited or unavailable. Check ChatGPT Settings → Usage."
                .into()
        }
        (401 | 403, _) | (_, Some("invalid_grant")) => {
            "ChatGPT access expired or was revoked. Sign in again in Joy’s AI settings.".into()
        }
        (_, Some("subscription_sharing_unsupported_capability")) => {
            "This model or feature is unavailable with your ChatGPT plan. Choose another model."
                .into()
        }
        _ => format!("ChatGPT could not complete the request (HTTP {status})."),
    }
}

async fn request(request: RequestBuilder) -> Result<String, String> {
    let response = request
        .send()
        .await
        .map_err(|_| "Could not reach ChatGPT. Check your connection.")?;
    let status = response.status();
    let text = response
        .text()
        .await
        .map_err(|_| "Could not read the ChatGPT response.")?;
    if status.is_success() {
        Ok(text)
    } else {
        Err(provider_error(status.as_u16(), &text))
    }
}

async fn exchange(client: &Client, form: &[(&str, &str)]) -> Result<Grant, String> {
    let text = request(
        client
            .post(TOKEN)
            .timeout(Duration::from_secs(20))
            .form(form),
    )
    .await?;
    serde_json::from_str(&text)
        .map_err(|_| "ChatGPT returned an invalid authorization response.".into())
}

fn credentials(grant: Grant, previous: Option<&Credentials>) -> Result<Credentials, String> {
    let scope = grant
        .scope
        .or_else(|| previous.map(|token| token.scope.clone()))
        .unwrap_or_default();
    if !plan_granted(&scope) {
        return Err(
            "ChatGPT plan access was not granted. Sign in again and allow plan usage.".into(),
        );
    }
    if !grant.token_type.eq_ignore_ascii_case("bearer")
        || grant.access_token.is_empty()
        || grant.expires_in <= 0
    {
        return Err("ChatGPT returned an invalid authorization response.".into());
    }
    let refresh = grant
        .refresh_token
        .or_else(|| previous.map(|token| token.refresh.clone()))
        .filter(|token| !token.is_empty())
        .ok_or("ChatGPT did not grant a renewable session.")?;
    Ok(Credentials {
        access: grant.access_token,
        refresh,
        expires: now().saturating_add(grant.expires_in),
        scope,
        pending_identity: None,
        id_token: grant
            .id_token
            .or_else(|| previous.and_then(|token| token.id_token.clone())),
    })
}

#[derive(Deserialize)]
struct Header {
    alg: String,
    kid: String,
}

#[derive(Deserialize)]
struct Jwk {
    kid: String,
    kty: String,
    n: Option<String>,
    e: Option<String>,
    alg: Option<String>,
    #[serde(rename = "use")]
    usage: Option<String>,
    key_ops: Option<Vec<String>>,
}

#[derive(Deserialize)]
struct Keys {
    keys: Vec<Jwk>,
}

#[derive(Deserialize)]
#[serde(untagged)]
enum Audience {
    Single(String),
    Multiple(Vec<String>),
}

#[derive(Deserialize)]
struct Identity {
    iss: String,
    sub: String,
    aud: Audience,
    azp: Option<String>,
    exp: i64,
    iat: i64,
    nonce: Option<String>,
    email: Option<String>,
    name: Option<String>,
}

fn validate_identity(identity: &Identity, client_id: &str, nonce: Option<&str>) -> bool {
    let audience = match &identity.aud {
        Audience::Single(aud) => aud == client_id,
        Audience::Multiple(aud) => {
            aud.iter().any(|value| value == client_id)
                && (aud.len() == 1 || identity.azp.as_deref() == Some(client_id))
        }
    };
    identity.iss == AUTH
        && !identity.sub.is_empty()
        && audience
        && identity
            .azp
            .as_deref()
            .is_none_or(|party| party == client_id)
        && identity.exp > now()
        && identity.iat <= now() + 60
        && nonce.is_none_or(|expected| identity.nonce.as_deref() == Some(expected))
}

async fn verified_identity(
    client: &Client,
    token: &str,
    client_id: &str,
    nonce: Option<&str>,
) -> Result<Identity, String> {
    const INVALID: &str = "Could not verify the ChatGPT account.";
    if token.len() > 65_536 {
        return Err(INVALID.into());
    }
    let (signed, signature) = token.rsplit_once('.').ok_or(INVALID)?;
    let (header, claims) = signed.split_once('.').ok_or(INVALID)?;
    let header: Header = serde_json::from_slice(&BASE64.decode(header).map_err(|_| INVALID)?)
        .map_err(|_| INVALID)?;
    if header.alg != "RS256" || header.kid.is_empty() {
        return Err(INVALID.into());
    }
    let keys: Keys =
        serde_json::from_str(&request(client.get(JWKS).timeout(Duration::from_secs(10))).await?)
            .map_err(|_| INVALID)?;
    let mut matches = keys.keys.iter().filter(|key| key.kid == header.kid);
    let key = matches.next().ok_or(INVALID)?;
    if matches.next().is_some()
        || key.kty != "RSA"
        || key.alg.as_deref().is_some_and(|alg| alg != "RS256")
        || key.usage.as_deref().is_some_and(|usage| usage != "sig")
        || key
            .key_ops
            .as_ref()
            .is_some_and(|ops| !ops.iter().any(|op| op == "verify"))
    {
        return Err(INVALID.into());
    }
    let n = BASE64
        .decode(key.n.as_ref().ok_or(INVALID)?)
        .map_err(|_| INVALID)?;
    let e = BASE64
        .decode(key.e.as_ref().ok_or(INVALID)?)
        .map_err(|_| INVALID)?;
    signature::RsaPublicKeyComponents { n: &n, e: &e }
        .verify(
            &signature::RSA_PKCS1_2048_8192_SHA256,
            signed.as_bytes(),
            &BASE64.decode(signature).map_err(|_| INVALID)?,
        )
        .map_err(|_| INVALID)?;
    let identity = serde_json::from_slice(&BASE64.decode(claims).map_err(|_| INVALID)?)
        .map_err(|_| INVALID)?;
    if !validate_identity(&identity, client_id, nonce) {
        return Err(INVALID.into());
    }
    Ok(identity)
}

#[cfg(target_os = "windows")]
fn open_browser(url: &Url) -> Result<(), String> {
    use windows_sys::Win32::UI::Shell::ShellExecuteW;
    let wide = |text: &str| text.encode_utf16().chain(Some(0)).collect::<Vec<_>>();
    let target = wide(url.as_str());
    let verb = wide("open");
    let result = unsafe {
        ShellExecuteW(
            std::ptr::null_mut(),
            verb.as_ptr(),
            target.as_ptr(),
            std::ptr::null(),
            std::ptr::null(),
            1,
        )
    };
    if result as usize <= 32 {
        Err("Could not open the browser for ChatGPT sign-in.".into())
    } else {
        Ok(())
    }
}

#[cfg(not(target_os = "windows"))]
fn open_browser(url: &Url) -> Result<(), String> {
    let opener = if cfg!(target_os = "macos") {
        "open"
    } else {
        "xdg-open"
    };
    std::process::Command::new(opener)
        .arg(url.as_str())
        .spawn()
        .map(|_| ())
        .map_err(|_| "Could not open the browser for ChatGPT sign-in.".into())
}

fn parse_callback(
    target: &str,
    expected_state: &str,
) -> Option<Result<(String, Option<String>), String>> {
    if !target.starts_with("/auth/callback?") {
        return None;
    }
    let url = Url::parse(&format!("http://127.0.0.1{target}")).ok()?;
    let mut params = HashMap::new();
    for (key, value) in url.query_pairs() {
        if params
            .insert(key.into_owned(), value.into_owned())
            .is_some()
        {
            return None;
        }
    }
    if params
        .get("state")
        .is_none_or(|state| state != expected_state)
    {
        return None;
    }
    if params.contains_key("error") {
        return Some(Err("ChatGPT sign-in was canceled or denied.".into()));
    }
    Some(
        params
            .remove("code")
            .filter(|code| !code.is_empty())
            .map(|code| (code, params.remove("client_id")))
            .ok_or_else(|| "ChatGPT did not return an authorization code.".into()),
    )
}

async fn callback(listener: TcpListener, state: &str) -> Result<(String, Option<String>), String> {
    timeout(Duration::from_secs(180), async {
        loop {
            let (mut socket, _) = listener.accept().await.map_err(|_| "Could not receive the sign-in callback.")?;
            let mut line = String::new();
            let mut read = BufReader::new((&mut socket).take(8192));
            let result = timeout(Duration::from_secs(1), read.read_line(&mut line)).await;
            let parsed = if matches!(result, Ok(Ok(_))) {
                line.strip_prefix("GET ").and_then(|line| line.split_whitespace().next())
                    .and_then(|target| parse_callback(target, state))
            } else { None };
            let (status, text) = if parsed.is_some() {
                ("200 OK", "You can close this tab and return to Joy to finish signing in.")
            } else { ("400 Bad Request", "This is not a pending Joy sign-in request.") };
            let response = format!("HTTP/1.1 {status}\r\nContent-Type: text/plain; charset=utf-8\r\nCache-Control: no-store\r\nConnection: close\r\nContent-Length: {}\r\n\r\n{text}", text.len());
            let _ = timeout(Duration::from_secs(1), socket.write_all(response.as_bytes())).await;
            if let Some(parsed) = parsed { return parsed; }
        }
    }).await.map_err(|_| "ChatGPT sign-in timed out. Start again in Joy.")?
}

#[tauri::command]
pub async fn chatgpt_status(
    app: AppHandle,
    state: State<'_, ChatGpt>,
) -> Result<AccountStatus, String> {
    let _guard = state.store.lock().await;
    Ok(status(&read_accounts(&store_path(&app)?)?))
}

#[tauri::command]
pub async fn chatgpt_sign_in(
    app: AppHandle,
    state: State<'_, ChatGpt>,
    client_id: Option<String>,
) -> Result<AccountStatus, String> {
    let _attempt = state
        .signing_in
        .try_lock()
        .map_err(|_| "ChatGPT sign-in is already in progress.")?;
    let path = store_path(&app)?;
    let (host_id, hint, subject) = {
        let _guard = state.store.lock().await;
        let _file = lock_file(&path).await?;
        let mut accounts = read_accounts(&path)?;
        if accounts.host_id.is_empty() {
            accounts.host_id = format!("urn:uuid:{}", uuid::Uuid::new_v4());
            write_accounts(&path, &accounts)?;
        }
        let saved = client_id
            .as_ref()
            .map(|id| {
                accounts
                    .records
                    .iter()
                    .find(|record| &record.client_id == id)
                    .ok_or("This ChatGPT registration is no longer available.")
            })
            .transpose()?;
        (
            accounts.host_id.clone(),
            saved
                .and_then(|record| record.tokens.as_ref())
                .and_then(|token| token.id_token.clone()),
            saved.map(|record| record.subject.clone()),
        )
    };
    let listener = TcpListener::bind(("127.0.0.1", 0))
        .await
        .map_err(|_| "Could not open the local sign-in callback.")?;
    let port = listener
        .local_addr()
        .map_err(|_| "Could not open the local sign-in callback.")?
        .port();
    let redirect = format!("http://127.0.0.1:{port}/auth/callback");
    let csrf = BASE64.encode(random::<32>()?);
    let nonce = BASE64.encode(random::<32>()?);
    let verifier = BASE64.encode(random::<48>()?);
    let challenge = BASE64.encode(digest::digest(&digest::SHA256, verifier.as_bytes()).as_ref());
    let mut url = Url::parse("https://auth.openai.com/api/accounts/authorize")
        .map_err(|_| "Invalid authorization URL.")?;
    {
        let mut query = url.query_pairs_mut();
        query.extend_pairs([
            ("client_id", client_id.as_deref().unwrap_or(DYNAMIC)),
            ("ext_agent_host_id", &host_id),
            ("response_type", "code"),
            ("redirect_uri", &redirect),
            ("scope", SCOPES),
            ("resource", API),
            ("state", &csrf),
            ("nonce", &nonce),
            ("code_challenge_method", "S256"),
            ("code_challenge", &challenge),
        ]);
        if client_id.is_none() {
            query.append_pair("agent_name_hint", "Joy Pioneer");
        }
        if let Some(hint) = hint.as_ref() {
            query.append_pair("id_token_hint", hint);
        }
    }
    open_browser(&url)?;
    let (code, callback_id) = callback(listener, &csrf).await?;
    let issued = match (client_id, callback_id) {
        (Some(expected), Some(received)) if expected != received => {
            return Err("ChatGPT returned a different registration.".into());
        }
        (Some(expected), _) => expected,
        (None, Some(received)) if received.starts_with("oaiapp_") && received.len() <= 256 => {
            received
        }
        _ => return Err("ChatGPT did not return a registration for Joy.".into()),
    };
    let client = client()?;
    let grant = exchange(
        &client,
        &[
            ("grant_type", "authorization_code"),
            ("client_id", &issued),
            ("code", &code),
            ("code_verifier", &verifier),
            ("redirect_uri", &redirect),
            ("resource", API),
        ],
    )
    .await?;
    let token = credentials(grant, None)?;
    let identity = verified_identity(
        &client,
        token
            .id_token
            .as_deref()
            .ok_or("ChatGPT did not return an ID token.")?,
        &issued,
        Some(&nonce),
    )
    .await?;
    if subject
        .as_ref()
        .is_some_and(|expected| expected != &identity.sub)
    {
        return Err("ChatGPT returned a different account. Use Add account to connect it.".into());
    }
    let _guard = state.store.lock().await;
    let _file = lock_file(&path).await?;
    let mut accounts = read_accounts(&path)?;
    accounts.records.retain(|record| record.client_id != issued);
    accounts.records.push(Account {
        label: identity
            .email
            .or(identity.name)
            .filter(|label| !label.is_empty())
            .unwrap_or_else(|| "ChatGPT account".into()),
        subject: identity.sub,
        client_id: issued.clone(),
        tokens: Some(token),
    });
    accounts.active = Some(issued);
    write_accounts(&path, &accounts)?;
    Ok(status(&accounts))
}

#[tauri::command]
pub async fn chatgpt_sign_out(app: AppHandle, state: State<'_, ChatGpt>) -> Result<bool, String> {
    let _attempt = state
        .signing_in
        .try_lock()
        .map_err(|_| "Wait for ChatGPT sign-in to finish before signing out.")?;
    let _guard = state.store.lock().await;
    let path = store_path(&app)?;
    let _file = lock_file(&path).await?;
    let mut accounts = read_accounts(&path)?;
    let mut revoked = true;
    let active = accounts.active.clone();
    if let Some(record) = accounts
        .records
        .iter_mut()
        .find(|record| active.as_ref() == Some(&record.client_id))
    {
        for request in state.requests.lock().await.values() {
            request.notify_one();
        }
        if let Some(token) = record.tokens.take() {
            revoked = revoke(&record.client_id, &token.refresh).await.is_ok();
        }
        accounts.active = None;
        write_accounts(&path, &accounts)?;
    }
    Ok(revoked)
}

async fn revoke(client_id: &str, refresh: &str) -> Result<(), String> {
    let client = client()?;
    let config: Value = serde_json::from_str(
        &request(client.get(DISCOVERY).timeout(Duration::from_secs(8))).await?,
    )
    .map_err(|_| "Could not find the ChatGPT revocation endpoint.")?;
    let endpoint = config
        .get("revocation_endpoint")
        .and_then(Value::as_str)
        .and_then(|uri| Url::parse(uri).ok())
        .filter(|uri| {
            uri.origin().ascii_serialization() == AUTH
                && uri.username().is_empty()
                && uri.password().is_none()
        })
        .ok_or("Could not find the ChatGPT revocation endpoint.")?;
    request(
        client
            .post(endpoint)
            .timeout(Duration::from_secs(8))
            .form(&[
                ("token", refresh),
                ("token_type_hint", "refresh_token"),
                ("client_id", client_id),
            ]),
    )
    .await?;
    Ok(())
}

async fn access_token(
    app: &AppHandle,
    state: &ChatGpt,
    client: &Client,
    account: &str,
) -> Result<String, String> {
    let _guard = state.store.lock().await;
    let path = store_path(app)?;
    let _file = lock_file(&path).await?;
    let mut accounts = read_accounts(&path)?;
    if accounts.active.as_deref() != Some(account) {
        return Err("The active ChatGPT account changed. Review your message again.".into());
    }
    let index = accounts
        .records
        .iter()
        .position(|record| record.client_id == account)
        .ok_or("Sign in with ChatGPT in AI settings.")?;
    let mut changed = false;
    let token = accounts.records[index]
        .tokens
        .as_ref()
        .filter(|token| plan_granted(&token.scope))
        .ok_or("Sign in with ChatGPT in AI settings.")?;
    if token.expires <= now() + 90 && token.pending_identity.is_none() {
        let grant = exchange(
            client,
            &[
                ("grant_type", "refresh_token"),
                ("client_id", account),
                ("refresh_token", &token.refresh),
                ("resource", API),
            ],
        )
        .await?;
        let pending_identity = grant.id_token.clone();
        let replacement = credentials(grant, Some(token))?;
        accounts.records[index].tokens = Some(Credentials {
            id_token: token.id_token.clone(),
            pending_identity,
            ..replacement
        });
        // Keep the rotated refresh token if key discovery temporarily fails. Never use
        // the resulting access token until any returned ID token has been verified.
        write_accounts(&path, &accounts)?;
    }
    if let Some(pending) = accounts.records[index]
        .tokens
        .as_ref()
        .and_then(|token| token.pending_identity.clone())
    {
        let verified = verified_identity(client, &pending, account, None).await?;
        if verified.sub != accounts.records[index].subject {
            accounts.records[index].tokens = None;
            accounts.active = None;
            write_accounts(&path, &accounts)?;
            return Err(
                "The renewed ChatGPT token belongs to another account. Sign in again.".into(),
            );
        }
        if let Some(token) = accounts.records[index].tokens.as_mut() {
            token.id_token = Some(pending);
            token.pending_identity = None;
            changed = true;
        }
    }
    if changed {
        write_accounts(&path, &accounts)?;
    }
    let token = accounts.records[index]
        .tokens
        .as_ref()
        .ok_or("Sign in with ChatGPT in AI settings.")?;
    if token.expires <= now() {
        return Err("The ChatGPT session expired. Reload models to renew it.".into());
    }
    Ok(token.access.clone())
}

#[derive(Deserialize, Serialize)]
pub struct Model {
    slug: String,
    display_name: String,
    visibility: String,
}

#[tauri::command]
pub async fn chatgpt_models(
    app: AppHandle,
    state: State<'_, ChatGpt>,
    account: String,
) -> Result<Vec<Model>, String> {
    #[derive(Deserialize)]
    struct Catalog {
        models: Vec<Model>,
    }
    let client = client()?;
    let token = access_token(&app, &state, &client, &account).await?;
    let text = request(
        client
            .get(format!("{API}/models"))
            .bearer_auth(token)
            .timeout(Duration::from_secs(20)),
    )
    .await?;
    let catalog: Catalog =
        serde_json::from_str(&text).map_err(|_| "ChatGPT returned an unexpected model list.")?;
    Ok(catalog
        .models
        .into_iter()
        .filter(|item| item.visibility == "list" && !item.slug.is_empty())
        .collect())
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
enum Role {
    User,
    Assistant,
}

#[derive(Deserialize, Serialize)]
pub struct Message {
    role: Role,
    content: String,
}

fn check_project(path: &str) -> Result<(), String> {
    let ai = crate::project::read_manifest(Path::new(path))
        .map_err(|error| error.to_string())?
        .ai;
    if ai.sanctuary || ai.privacy != "connected" {
        return Err("Set AI privacy to Connected before sending text to ChatGPT.".into());
    }
    Ok(())
}

#[tauri::command]
pub async fn chatgpt_complete(
    app: AppHandle,
    state: State<'_, ChatGpt>,
    request_id: String,
    account: String,
    project_path: String,
    model: String,
    instructions: String,
    input: Vec<Message>,
) -> Result<String, String> {
    check_project(&project_path)?;
    if uuid::Uuid::parse_str(&request_id).is_err() || model.trim().is_empty() || input.is_empty() {
        return Err("Choose a ChatGPT model and enter a message.".into());
    }
    let signal = Arc::new(Notify::new());
    {
        let mut pending = state.requests.lock().await;
        if pending.contains_key(&request_id) {
            return Err("This ChatGPT request is already running.".into());
        }
        pending.insert(request_id.clone(), signal.clone());
    }
    let result = async {
        let client = client()?;
        let token = access_token(&app, &state, &client, &account).await?;
        check_project(&project_path)?;
        let body = json!({ "model": model, "instructions": instructions, "input": input, "store": false, "stream": true });
        tokio::select! {
            biased;
            _ = signal.notified() => Err("ChatGPT request stopped.".into()),
            result = request(client.post(format!("{API}/responses")).bearer_auth(token)
                .header("content-type", "application/json").body(body.to_string())) => parse_response(&result?),
        }
    }.await;
    state.requests.lock().await.remove(&request_id);
    result
}

#[tauri::command]
pub async fn chatgpt_stop(state: State<'_, ChatGpt>, request_id: String) -> Result<(), String> {
    if let Some(request) = state.requests.lock().await.get(&request_id) {
        request.notify_one();
    }
    Ok(())
}

fn parse_response(text: &str) -> Result<String, String> {
    let mut answer = String::new();
    for data in text
        .lines()
        .filter_map(|line| line.strip_prefix("data:").map(str::trim))
    {
        if data.is_empty() || data == "[DONE]" {
            continue;
        }
        let event: Value =
            serde_json::from_str(data).map_err(|_| "Could not read the ChatGPT reply.")?;
        match event.get("type").and_then(Value::as_str) {
            Some("response.output_text.delta") => {
                if let Some(delta) = event.get("delta").and_then(Value::as_str) {
                    answer.push_str(delta);
                }
            }
            Some("response.completed") if !answer.trim().is_empty() => return Ok(answer),
            Some("response.completed") => {
                return Err("ChatGPT returned an empty reply. Try another model.".into());
            }
            Some("response.failed" | "response.incomplete" | "error") => {
                let code = event
                    .pointer("/response/error/code")
                    .or_else(|| event.get("code"))
                    .and_then(Value::as_str);
                return match code {
                    Some("subscription_sharing_usage_limit_exceeded" | "subscription_sharing_usage_unavailable") =>
                        Err("Your ChatGPT plan usage is limited or unavailable. Check ChatGPT Settings → Usage.".into()),
                    _ => Err("ChatGPT could not finish this reply. Retry or choose another model.".into()),
                };
            }
            _ => {}
        }
    }
    Err("The ChatGPT reply ended before completion. Retry the message.".into())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_callbacks_without_matching_state_or_with_duplicate_parameters() {
        assert!(parse_callback("/auth/callback?code=a&state=wrong", "expected").is_none());
        assert!(
            parse_callback(
                "/auth/callback?code=a&state=expected&state=other",
                "expected"
            )
            .is_none()
        );
        assert!(parse_callback("/another?code=a&state=expected", "expected").is_none());
        assert!(
            parse_callback(
                "/auth/callback?error=access_denied&state=expected",
                "expected"
            )
            .unwrap()
            .is_err()
        );
        assert_eq!(
            parse_callback(
                "/auth/callback?code=a%2Bb&state=expected&client_id=oaiapp_one",
                "expected"
            )
            .unwrap()
            .unwrap(),
            ("a+b".into(), Some("oaiapp_one".into()))
        );
    }

    #[test]
    fn requires_plan_grants_and_complete_responses() {
        assert!(!plan_granted("openid profile email"));
        assert!(plan_granted(
            "openid resource.invoke chatgpt.tokens.use.direct"
        ));
        let delta = "data: {\"type\":\"response.output_text.delta\",\"delta\":\"Hello\"}\r\n\r\n";
        assert!(parse_response(delta).is_err());
        let done = "data: {\"type\":\"response.completed\"}\n\n";
        assert_eq!(parse_response(&format!("{delta}{done}")).unwrap(), "Hello");
        assert!(
            parse_response(&format!(
                "{delta}data: {{\"type\":\"response.failed\"}}\n\n"
            ))
            .is_err()
        );
    }
}
