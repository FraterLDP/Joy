//! Adds Joy's connector to Claude Desktop's settings file, so Claude Desktop starts
//! the connector itself (over standard input and output) whenever it runs. No port
//! and no token are involved. Joy keeps a small file saying which project is open,
//! and the connector reads it on every call.
#![cfg_attr(not(feature = "pioneer"), allow(dead_code))]

use std::fs;
use std::path::{Path, PathBuf};

use serde_json::{Map, Value, json};

use crate::error::{AppError, AppResult};

pub const SERVER_NAME: &str = "joy";
const CONFIG_FILE: &str = "claude_desktop_config.json";

#[derive(Debug, Clone, serde::Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct DesktopStatus {
    /// Joy is in Claude Desktop's settings file.
    pub installed: bool,
    /// Claude Desktop's settings files Joy found or would write.
    pub config_paths: Vec<String>,
    /// Whether Claude may send suggestions.
    pub write: bool,
}

/// Where Claude Desktop keeps its settings on this computer. The Windows Store
/// version keeps a private copy inside its package folder, so both are listed.
pub fn config_paths() -> Vec<PathBuf> {
    let mut paths = Vec::new();
    if cfg!(windows) {
        if let Some(roaming) = std::env::var_os("APPDATA") {
            paths.push(PathBuf::from(roaming).join("Claude").join(CONFIG_FILE));
        }
        if let Some(local) = std::env::var_os("LOCALAPPDATA") {
            let packages = PathBuf::from(local).join("Packages");
            if let Ok(entries) = fs::read_dir(&packages) {
                for entry in entries.flatten() {
                    let name = entry.file_name().to_string_lossy().to_string();
                    if name.starts_with("Claude_") && entry.path().is_dir() {
                        paths.push(
                            entry
                                .path()
                                .join("LocalCache")
                                .join("Roaming")
                                .join("Claude")
                                .join(CONFIG_FILE),
                        );
                    }
                }
            }
        }
    } else if cfg!(target_os = "macos") {
        if let Some(home) = std::env::var_os("HOME") {
            paths.push(
                PathBuf::from(home)
                    .join("Library")
                    .join("Application Support")
                    .join("Claude")
                    .join(CONFIG_FILE),
            );
        }
    } else if let Some(config) = std::env::var_os("XDG_CONFIG_HOME")
        .map(PathBuf::from)
        .or_else(|| std::env::var_os("HOME").map(|home| PathBuf::from(home).join(".config")))
    {
        paths.push(config.join("Claude").join(CONFIG_FILE));
    }
    paths
}

/// Finds Node.js on PATH, so Claude Desktop starts the same Node that Joy uses.
pub fn find_node() -> String {
    let name = if cfg!(windows) { "node.exe" } else { "node" };
    std::env::var_os("PATH")
        .and_then(|path| {
            std::env::split_paths(&path)
                .map(|dir| dir.join(name))
                .find(|candidate| candidate.is_file())
        })
        .map(|found| found.to_string_lossy().to_string())
        .unwrap_or_else(|| "node".into())
}

/// The entry Joy puts under `mcpServers` in Claude Desktop's settings.
pub fn server_entry(node: &str, script: &Path, current: &Path, write: bool) -> Value {
    json!({
        "command": node,
        "args": [script.to_string_lossy(), "--stdio"],
        "env": {
            "JOY_CURRENT": current.to_string_lossy(),
            "JOY_MCP_WRITE": if write { "1" } else { "0" },
        }
    })
}

/// Adds or replaces Joy's entry and keeps everything else in the file as it was.
pub fn merge_config(existing: Option<&str>, entry: Value) -> AppResult<String> {
    let mut root = parse_config(existing)?;
    let servers = root
        .entry("mcpServers")
        .or_insert_with(|| Value::Object(Map::new()));
    let Some(servers) = servers.as_object_mut() else {
        return Err(AppError::new(
            "Claude Desktop's settings have an mcpServers entry Joy can't read.",
        ));
    };
    servers.insert(SERVER_NAME.into(), entry);
    Ok(serde_json::to_string_pretty(&Value::Object(root))?)
}

/// Takes Joy's entry out and keeps everything else.
pub fn remove_from_config(existing: Option<&str>) -> AppResult<Option<String>> {
    let mut root = parse_config(existing)?;
    let removed = root
        .get_mut("mcpServers")
        .and_then(Value::as_object_mut)
        .and_then(|servers| servers.remove(SERVER_NAME))
        .is_some();
    if !removed {
        return Ok(None);
    }
    Ok(Some(serde_json::to_string_pretty(&Value::Object(root))?))
}

fn parse_config(existing: Option<&str>) -> AppResult<Map<String, Value>> {
    let text = existing.unwrap_or("").trim();
    let text = text.strip_prefix('\u{feff}').unwrap_or(text);
    if text.is_empty() {
        return Ok(Map::new());
    }
    match serde_json::from_str::<Value>(text) {
        Ok(Value::Object(map)) => Ok(map),
        _ => Err(AppError::new(
            "Claude Desktop's settings file is not valid JSON, so Joy left it alone. Fix it in Claude Desktop under Settings, Developer, Edit Config.",
        )),
    }
}

fn read_optional(path: &Path) -> AppResult<Option<String>> {
    if path.is_file() {
        Ok(Some(fs::read_to_string(path)?))
    } else {
        Ok(None)
    }
}

/// Writes Joy's entry into every Claude Desktop settings file this computer has,
/// keeping a backup of each file as it was.
pub fn install(paths: &[PathBuf], entry: &Value) -> AppResult<Vec<String>> {
    if paths.is_empty() {
        return Err(AppError::new(
            "Joy could not find where Claude Desktop keeps its settings.",
        ));
    }
    let mut written = Vec::new();
    for path in paths {
        let existing = read_optional(path)?;
        let next = merge_config(existing.as_deref(), entry.clone())?;
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent)?;
        }
        if let Some(old) = &existing {
            fs::write(path.with_extension("json.joy-backup"), old)?;
        }
        fs::write(path, next)?;
        written.push(path.to_string_lossy().to_string());
    }
    Ok(written)
}

pub fn uninstall(paths: &[PathBuf]) -> AppResult<()> {
    for path in paths {
        let existing = read_optional(path)?;
        if let Some(next) = remove_from_config(existing.as_deref())? {
            fs::write(path, next)?;
        }
    }
    Ok(())
}

pub fn status(paths: &[PathBuf]) -> DesktopStatus {
    let mut installed = false;
    let mut write = false;
    for path in paths {
        let Ok(Some(text)) = read_optional(path) else {
            continue;
        };
        let Ok(root) = parse_config(Some(&text)) else {
            continue;
        };
        if let Some(entry) = root
            .get("mcpServers")
            .and_then(|servers| servers.get(SERVER_NAME))
        {
            installed = true;
            write = write
                || entry
                    .pointer("/env/JOY_MCP_WRITE")
                    .and_then(Value::as_str)
                    .is_some_and(|value| value == "1");
        }
    }
    DesktopStatus {
        installed,
        config_paths: paths
            .iter()
            .map(|path| path.to_string_lossy().to_string())
            .collect(),
        write,
    }
}

/// Records which project is open, for the connector. `None` means none is shared:
/// no project is open, or the open one is in Sanctuary.
pub fn write_current(file: &Path, project: Option<&str>, sealed: bool) -> AppResult<()> {
    if let Some(parent) = file.parent() {
        fs::create_dir_all(parent)?;
    }
    let body = json!({ "path": project, "sealed": sealed });
    let mut temporary = file.as_os_str().to_owned();
    temporary.push(".partial");
    let temporary = PathBuf::from(temporary);
    fs::write(&temporary, serde_json::to_string_pretty(&body)?)?;
    fs::rename(temporary, file)?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keeps_other_servers_and_settings() {
        let existing =
            r#"{"globalShortcut":"Ctrl+Space","mcpServers":{"files":{"command":"npx"}}}"#;
        let entry = server_entry(
            "C:\\Node\\node.exe",
            Path::new("C:\\Joy\\pioneer\\mcp\\server.mjs"),
            Path::new("C:\\Users\\w\\AppData\\Roaming\\joy\\claude-desktop.json"),
            true,
        );
        let merged: Value =
            serde_json::from_str(&merge_config(Some(existing), entry).unwrap()).unwrap();
        assert_eq!(merged["globalShortcut"], "Ctrl+Space");
        assert_eq!(merged["mcpServers"]["files"]["command"], "npx");
        assert_eq!(merged["mcpServers"]["joy"]["args"][1], "--stdio");
        assert_eq!(merged["mcpServers"]["joy"]["env"]["JOY_MCP_WRITE"], "1");
    }

    #[test]
    fn refuses_a_broken_file_and_starts_an_empty_one() {
        assert!(merge_config(Some("{ not json"), json!({})).is_err());
        let fresh: Value =
            serde_json::from_str(&merge_config(None, json!({"command": "node"})).unwrap()).unwrap();
        assert_eq!(fresh["mcpServers"]["joy"]["command"], "node");
    }

    #[test]
    fn installs_reports_and_removes() {
        let dir = tempfile::tempdir().unwrap();
        let config = dir.path().join("Claude").join(CONFIG_FILE);
        let paths = vec![config.clone()];
        assert!(!status(&paths).installed);
        let entry = server_entry(
            "node",
            Path::new("server.mjs"),
            Path::new("current.json"),
            false,
        );
        install(&paths, &entry).unwrap();
        let after = status(&paths);
        assert!(after.installed);
        assert!(!after.write);
        install(&paths, &entry).unwrap();
        assert!(config.with_extension("json.joy-backup").is_file());
        uninstall(&paths).unwrap();
        assert!(!status(&paths).installed);
        let left: Value = serde_json::from_str(&fs::read_to_string(&config).unwrap()).unwrap();
        assert!(left["mcpServers"].as_object().unwrap().is_empty());
    }

    #[test]
    fn records_the_open_project() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("claude-desktop.json");
        write_current(&file, Some("C:\\Books\\Veil"), false).unwrap();
        let body: Value = serde_json::from_str(&fs::read_to_string(&file).unwrap()).unwrap();
        assert_eq!(body["path"], "C:\\Books\\Veil");
        write_current(&file, None, true).unwrap();
        let body: Value = serde_json::from_str(&fs::read_to_string(&file).unwrap()).unwrap();
        assert!(body["path"].is_null());
        assert_eq!(body["sealed"], true);
    }
}
