use std::fs;
use std::path::{Path, PathBuf};

use base64::{Engine, engine::general_purpose::STANDARD};
use serde::{Deserialize, Serialize};

use crate::error::{AppError, AppResult};
use crate::project::ensure_project;

fn stamp() -> String {
    chrono::Utc::now().format("%Y-%m-%dT%H:%M:%SZ").to_string()
}

fn slug_ok(slug: &str) -> bool {
    !slug.is_empty()
        && slug.len() < 80
        && slug
            .chars()
            .all(|ch| ch.is_ascii_lowercase() || ch.is_ascii_digit() || ch == '-')
        && !slug.starts_with('-')
        && !slug.ends_with('-')
}

fn safe_id(id: &str) -> AppResult<()> {
    if id.is_empty()
        || id.len() > 80
        || id.contains(['/', '\\', '.', '\0'])
        || !id.chars().all(|ch| ch.is_ascii_alphanumeric() || ch == '-')
    {
        return Err(AppError::new("That id cannot be used as a file name."));
    }
    Ok(())
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct CanonField {
    pub key: String,
    pub label: String,
    pub value: String,
    #[serde(default)]
    pub secret: bool,
    #[serde(default)]
    pub spoiler_level: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Progression {
    pub id: String,
    pub field_key: String,
    pub value: String,
    #[serde(default)]
    pub scene_id: String,
    #[serde(default)]
    pub year: Option<i32>,
    #[serde(default)]
    pub month: Option<u32>,
    #[serde(default)]
    pub day: Option<u32>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct EntryLink {
    pub target_id: String,
    pub label: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
struct CanonFile {
    id: String,
    kind: String,
    title: String,
    entry_type: String,
    order: i64,
    created: String,
    updated: String,
    #[serde(default)]
    words: u32,
    #[serde(default)]
    aliases: Vec<String>,
    #[serde(default)]
    tags: Vec<String>,
    #[serde(default)]
    secret: bool,
    #[serde(default)]
    spoiler_level: u32,
    #[serde(default)]
    fields: Vec<CanonField>,
    #[serde(default)]
    progressions: Vec<Progression>,
    #[serde(default)]
    links: Vec<EntryLink>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct CanonEntry {
    pub id: String,
    pub entry_type: String,
    pub title: String,
    #[serde(default)]
    pub aliases: Vec<String>,
    #[serde(default)]
    pub tags: Vec<String>,
    #[serde(default)]
    pub secret: bool,
    #[serde(default)]
    pub spoiler_level: u32,
    #[serde(default)]
    pub fields: Vec<CanonField>,
    #[serde(default)]
    pub progressions: Vec<Progression>,
    #[serde(default)]
    pub links: Vec<EntryLink>,
    #[serde(default)]
    pub body: String,
    pub created: String,
    pub updated: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct CustomTemplate {
    pub id: String,
    pub name: String,
    pub slug: String,
    #[serde(default)]
    pub fields: Vec<TemplateField>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct TemplateField {
    pub key: String,
    pub label: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct MapLayer {
    pub id: String,
    pub name: String,
    pub visible: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct MapPin {
    pub id: String,
    pub x: f64,
    pub y: f64,
    pub layer_id: String,
    #[serde(default)]
    pub entry_id: Option<String>,
    #[serde(default)]
    pub child_map_id: Option<String>,
    #[serde(default)]
    pub label: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct MapRegion {
    pub id: String,
    pub layer_id: String,
    #[serde(default)]
    pub entry_id: Option<String>,
    #[serde(default)]
    pub label: String,
    #[serde(default)]
    pub points: Vec<(f64, f64)>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct StoryMap {
    pub id: String,
    pub title: String,
    #[serde(default)]
    pub parent_id: Option<String>,
    #[serde(default)]
    pub image_name: Option<String>,
    #[serde(default)]
    pub layers: Vec<MapLayer>,
    #[serde(default)]
    pub pins: Vec<MapPin>,
    #[serde(default)]
    pub regions: Vec<MapRegion>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct StoryCalendar {
    pub id: String,
    pub name: String,
    pub months: Vec<CalendarMonth>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct CalendarMonth {
    pub name: String,
    pub days: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct TimelineEvent {
    pub id: String,
    pub title: String,
    pub year: i32,
    pub month: u32,
    pub day: u32,
    #[serde(default)]
    pub entry_ids: Vec<String>,
    #[serde(default)]
    pub map_id: Option<String>,
    #[serde(default)]
    pub pin_id: Option<String>,
    #[serde(default)]
    pub summary: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Timeline {
    pub id: String,
    pub title: String,
    pub calendar_id: String,
    #[serde(default)]
    pub events: Vec<TimelineEvent>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct GraphNode {
    pub id: String,
    pub entry_id: String,
    pub x: f64,
    pub y: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct GraphEdge {
    pub id: String,
    pub source: String,
    pub target: String,
    #[serde(default)]
    pub label: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct StoryGraph {
    pub id: String,
    pub title: String,
    pub kind: String,
    #[serde(default)]
    pub nodes: Vec<GraphNode>,
    #[serde(default)]
    pub edges: Vec<GraphEdge>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct WorldBundle {
    pub entries: Vec<CanonEntry>,
    pub templates: Vec<CustomTemplate>,
    pub maps: Vec<StoryMap>,
    pub calendars: Vec<StoryCalendar>,
    pub timelines: Vec<Timeline>,
    pub graphs: Vec<StoryGraph>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MapImage {
    pub name: String,
    pub media_type: String,
    pub base64: String,
}

pub fn load_world(root: &Path) -> AppResult<WorldBundle> {
    ensure_project(root)?;
    Ok(WorldBundle {
        entries: read_entries(root)?,
        templates: read_json_file(&root.join("canon/templates.json")).unwrap_or_default(),
        maps: read_maps(root)?,
        calendars: read_json_dir(&root.join("timelines/calendars"))?,
        timelines: read_json_dir(&root.join("timelines"))?,
        graphs: read_json_dir(&root.join("relationships"))?,
    })
}

pub fn write_entry(root: &Path, entry: &CanonEntry, yjs_base64: Option<&str>) -> AppResult<()> {
    ensure_project(root)?;
    safe_id(&entry.id)?;
    if !slug_ok(&entry.entry_type) {
        return Err(AppError::new("That entry type cannot name a folder."));
    }
    if entry.title.trim().is_empty() {
        return Err(AppError::new("Give the entry a name."));
    }
    if let Some(old) = find_canon_file(root, &entry.id)? {
        let next = canon_path(root, &entry.entry_type, &entry.id);
        if old != next && old.exists() {
            let yjs = old.with_extension("yjs");
            fs::remove_file(old)?;
            if yjs.exists() {
                fs::remove_file(yjs)?;
            }
        }
    }
    let now = stamp();
    let created = if entry.created.is_empty() {
        now.clone()
    } else {
        entry.created.clone()
    };
    let file = CanonFile {
        id: entry.id.clone(),
        kind: "canon".into(),
        title: entry.title.trim().to_string(),
        entry_type: entry.entry_type.clone(),
        order: 0,
        created,
        updated: now,
        words: 0,
        aliases: entry.aliases.clone(),
        tags: entry.tags.clone(),
        secret: entry.secret,
        spoiler_level: entry.spoiler_level,
        fields: entry.fields.clone(),
        progressions: entry.progressions.clone(),
        links: entry.links.clone(),
    };
    let path = canon_path(root, &entry.entry_type, &entry.id);
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)?;
    }
    let yaml = serde_yaml::to_string(&file)?;
    let body = entry.body.trim_end();
    let text = if body.is_empty() {
        format!("---\n{yaml}---\n")
    } else {
        format!("---\n{yaml}---\n{body}\n")
    };
    crate::store::write_atomic(&path, text.as_bytes())?;
    if let Some(encoded) = yjs_base64 {
        let bytes = STANDARD
            .decode(encoded.trim())
            .map_err(|_| AppError::new("The entry state could not be saved."))?;
        crate::store::write_atomic(&path.with_extension("yjs"), &bytes)?;
    }
    Ok(())
}

pub fn delete_entry(root: &Path, id: &str) -> AppResult<()> {
    ensure_project(root)?;
    safe_id(id)?;
    if let Some(path) = find_canon_file(root, id)? {
        let title = read_entries(root)?
            .into_iter()
            .find(|entry| entry.id == id)
            .map(|entry| entry.title)
            .unwrap_or_else(|| "Entry".into());
        let rel = relative_slash(root, &path)?;
        crate::trash::stash(root, id, "canon", &title, None, "Canon", 0, &rel)?;
        let yjs = path.with_extension("yjs");
        fs::remove_file(path)?;
        if yjs.exists() {
            fs::remove_file(yjs)?;
        }
    }
    Ok(())
}

pub fn write_templates(root: &Path, templates: &[CustomTemplate]) -> AppResult<()> {
    ensure_project(root)?;
    for template in templates {
        if !slug_ok(&template.slug) {
            return Err(AppError::new("A custom template needs a plain slug."));
        }
    }
    let owned = templates.to_vec();
    write_json(&root.join("canon/templates.json"), &owned)
}

pub fn write_map(root: &Path, map: &StoryMap) -> AppResult<()> {
    ensure_project(root)?;
    safe_id(&map.id)?;
    if map.title.trim().is_empty() {
        return Err(AppError::new("Give the map a name."));
    }
    let path = root.join("maps").join(&map.id).join("map.json");
    write_json(&path, map)
}

pub fn delete_map(root: &Path, id: &str) -> AppResult<()> {
    ensure_project(root)?;
    safe_id(id)?;
    let dir = root.join("maps").join(id);
    if dir.exists() {
        let title = read_maps(root)?
            .into_iter()
            .find(|map| map.id == id)
            .map(|map| map.title)
            .unwrap_or_else(|| "Map".into());
        crate::trash::stash(
            root,
            id,
            "map",
            &title,
            None,
            "Maps",
            0,
            &format!("maps/{id}"),
        )?;
        fs::remove_dir_all(dir)?;
    }
    Ok(())
}

pub fn write_map_image(
    root: &Path,
    id: &str,
    file_name: &str,
    bytes_base64: &str,
) -> AppResult<String> {
    ensure_project(root)?;
    safe_id(id)?;
    let ext = Path::new(file_name)
        .extension()
        .and_then(|value| value.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();
    if !matches!(
        ext.as_str(),
        "png" | "jpg" | "jpeg" | "gif" | "webp" | "svg"
    ) {
        return Err(AppError::new("Use a png, jpeg, gif, webp, or svg image."));
    }
    let bytes = STANDARD
        .decode(bytes_base64.trim())
        .map_err(|_| AppError::new("The image could not be read."))?;
    if bytes.len() > 20 * 1024 * 1024 {
        return Err(AppError::new("That image is larger than 20 MB."));
    }
    let stored = format!("image.{ext}");
    let path = root.join("maps").join(id).join(&stored);
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)?;
    }
    crate::store::write_atomic(&path, &bytes)?;
    let mut map = read_one::<StoryMap>(&root.join("maps").join(id).join("map.json"))?;
    map.image_name = Some(stored.clone());
    write_map(root, &map)?;
    Ok(stored)
}

pub fn read_map_image(root: &Path, id: &str) -> AppResult<Option<MapImage>> {
    ensure_project(root)?;
    safe_id(id)?;
    let map = read_one::<StoryMap>(&root.join("maps").join(id).join("map.json"))?;
    let Some(name) = map.image_name else {
        return Ok(None);
    };
    if name.contains(['/', '\\']) {
        return Err(AppError::new("The map image path is not valid."));
    }
    let path = root.join("maps").join(id).join(&name);
    if !path.is_file() {
        return Ok(None);
    }
    let bytes = fs::read(path)?;
    let media_type = match Path::new(&name)
        .extension()
        .and_then(|value| value.to_str())
        .unwrap_or("")
    {
        "jpg" | "jpeg" => "image/jpeg",
        "gif" => "image/gif",
        "webp" => "image/webp",
        "svg" => "image/svg+xml",
        _ => "image/png",
    };
    Ok(Some(MapImage {
        name,
        media_type: media_type.into(),
        base64: STANDARD.encode(bytes),
    }))
}

pub fn write_calendar(root: &Path, calendar: &StoryCalendar) -> AppResult<()> {
    ensure_project(root)?;
    safe_id(&calendar.id)?;
    if calendar.months.is_empty() || calendar.months.iter().any(|month| month.days == 0) {
        return Err(AppError::new("Each month needs at least one day."));
    }
    write_json(
        &root
            .join("timelines/calendars")
            .join(format!("{}.json", calendar.id)),
        calendar,
    )
}

pub fn delete_calendar(root: &Path, id: &str) -> AppResult<()> {
    ensure_project(root)?;
    safe_id(id)?;
    let path = root.join("timelines/calendars").join(format!("{id}.json"));
    if path.exists() {
        fs::remove_file(path)?;
    }
    Ok(())
}

pub fn write_timeline(root: &Path, timeline: &Timeline) -> AppResult<()> {
    ensure_project(root)?;
    safe_id(&timeline.id)?;
    write_json(
        &root.join("timelines").join(format!("{}.json", timeline.id)),
        timeline,
    )
}

pub fn delete_timeline(root: &Path, id: &str) -> AppResult<()> {
    ensure_project(root)?;
    safe_id(id)?;
    let path = root.join("timelines").join(format!("{id}.json"));
    if path.exists() {
        fs::remove_file(path)?;
    }
    Ok(())
}

pub fn write_graph(root: &Path, graph: &StoryGraph) -> AppResult<()> {
    ensure_project(root)?;
    safe_id(&graph.id)?;
    if graph.kind != "family" && graph.kind != "faction" {
        return Err(AppError::new(
            "A bond graph is either a family or a faction.",
        ));
    }
    write_json(
        &root
            .join("relationships")
            .join(format!("{}.json", graph.id)),
        graph,
    )
}

pub fn delete_graph(root: &Path, id: &str) -> AppResult<()> {
    ensure_project(root)?;
    safe_id(id)?;
    let path = root.join("relationships").join(format!("{id}.json"));
    if path.exists() {
        fs::remove_file(path)?;
    }
    Ok(())
}

pub fn list_prose(root: &Path) -> AppResult<Vec<ProseDoc>> {
    let world = load_world(root)?;
    let mut docs: Vec<ProseDoc> = world
        .entries
        .into_iter()
        .map(|entry| ProseDoc {
            id: entry.id,
            title: entry.title,
            kind: "canon".into(),
            body: entry.body,
        })
        .collect();
    let scanned = crate::project::scan_index(root)?;
    for doc in scanned.documents {
        if doc.kind == "scene" || doc.kind == "chapter" || doc.kind == "book" {
            docs.push(ProseDoc {
                id: doc.id,
                title: doc.title,
                kind: doc.kind,
                body: doc.body,
            });
        }
    }
    Ok(docs)
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProseDoc {
    pub id: String,
    pub title: String,
    pub kind: String,
    pub body: String,
}

fn relative_slash(root: &Path, path: &Path) -> AppResult<String> {
    let rel = path
        .strip_prefix(root)
        .map_err(|_| AppError::new("The trash record has a path Joy will not restore."))?;
    Ok(rel
        .components()
        .map(|part| part.as_os_str().to_string_lossy())
        .collect::<Vec<_>>()
        .join("/"))
}

fn canon_path(root: &Path, entry_type: &str, id: &str) -> PathBuf {
    root.join("canon").join(entry_type).join(format!("{id}.md"))
}

fn read_entries(root: &Path) -> AppResult<Vec<CanonEntry>> {
    let mut entries = Vec::new();
    let dir = root.join("canon");
    if !dir.exists() {
        return Ok(entries);
    }
    walk_canon(&dir, &mut entries)?;
    entries.sort_by(|a, b| a.title.cmp(&b.title));
    Ok(entries)
}

fn walk_canon(dir: &Path, entries: &mut Vec<CanonEntry>) -> AppResult<()> {
    for entry in fs::read_dir(dir)? {
        let entry = entry?;
        let path = entry.path();
        let meta = fs::symlink_metadata(&path)?;
        if meta.file_type().is_symlink() {
            continue;
        }
        if meta.is_dir() {
            if path.file_name().and_then(|name| name.to_str()) == Some("templates") {
                continue;
            }
            walk_canon(&path, entries)?;
        } else if path.extension().and_then(|ext| ext.to_str()) == Some("md") {
            if let Some(parsed) = read_canon_file(&path)? {
                entries.push(parsed);
            }
        }
    }
    Ok(())
}

fn read_canon_file(path: &Path) -> AppResult<Option<CanonEntry>> {
    let text = fs::read_to_string(path)?;
    let Some((yaml, body)) = split_front(&text) else {
        return Ok(None);
    };
    let file: CanonFile = serde_yaml::from_str(&yaml)?;
    if file.kind != "canon" {
        return Ok(None);
    }
    Ok(Some(CanonEntry {
        id: file.id,
        entry_type: file.entry_type,
        title: file.title,
        aliases: file.aliases,
        tags: file.tags,
        secret: file.secret,
        spoiler_level: file.spoiler_level,
        fields: file.fields,
        progressions: file.progressions,
        links: file.links,
        body,
        created: file.created,
        updated: file.updated,
    }))
}

fn find_canon_file(root: &Path, id: &str) -> AppResult<Option<PathBuf>> {
    let mut found = None;
    let dir = root.join("canon");
    if dir.exists() {
        find_id(&dir, id, &mut found)?;
    }
    Ok(found)
}

fn find_id(dir: &Path, id: &str, found: &mut Option<PathBuf>) -> AppResult<()> {
    for entry in fs::read_dir(dir)? {
        let entry = entry?;
        let path = entry.path();
        if path.is_dir() {
            find_id(&path, id, found)?;
        } else if path.file_stem().and_then(|stem| stem.to_str()) == Some(id)
            && path.extension().and_then(|ext| ext.to_str()) == Some("md")
        {
            *found = Some(path);
        }
    }
    Ok(())
}

fn read_maps(root: &Path) -> AppResult<Vec<StoryMap>> {
    let dir = root.join("maps");
    if !dir.exists() {
        return Ok(Vec::new());
    }
    let mut maps: Vec<StoryMap> = Vec::new();
    for entry in fs::read_dir(dir)? {
        let path = entry?.path().join("map.json");
        if path.is_file() {
            maps.push(read_one(&path)?);
        }
    }
    maps.sort_by(|a, b| a.title.cmp(&b.title));
    Ok(maps)
}

fn read_json_dir<T: for<'de> Deserialize<'de>>(dir: &Path) -> AppResult<Vec<T>> {
    if !dir.exists() {
        return Ok(Vec::new());
    }
    let mut items = Vec::new();
    for entry in fs::read_dir(dir)? {
        let path = entry?.path();
        if path.extension().and_then(|ext| ext.to_str()) == Some("json") {
            items.push(read_one(&path)?);
        }
    }
    Ok(items)
}

fn read_json_file<T: for<'de> Deserialize<'de> + Default>(path: &Path) -> AppResult<T> {
    if !path.is_file() {
        return Ok(T::default());
    }
    read_one(path)
}

fn read_one<T: for<'de> Deserialize<'de>>(path: &Path) -> AppResult<T> {
    let text = fs::read_to_string(path)?;
    Ok(serde_json::from_str(&text)?)
}

fn write_json<T: Serialize>(path: &Path, value: &T) -> AppResult<()> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)?;
    }
    crate::store::write_json(path, value)
}

fn split_front(text: &str) -> Option<(String, String)> {
    let text = text.strip_prefix('\u{feff}').unwrap_or(text);
    let rest = text
        .strip_prefix("---\n")
        .or_else(|| text.strip_prefix("---\r\n"))?;
    let mut offset = 0;
    for line in rest.split_inclusive('\n') {
        if line.trim_end_matches(['\n', '\r']) == "---" {
            let yaml = rest[..offset].to_string();
            let mut body = rest[offset + line.len()..].to_string();
            if let Some(stripped) = body.strip_suffix('\n') {
                body = stripped.to_string();
            }
            return Some((yaml, body));
        }
        offset += line.len();
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::project::create_project;

    fn sample_entry() -> CanonEntry {
        CanonEntry {
            id: "ada-voss".into(),
            entry_type: "character".into(),
            title: "Ada Voss".into(),
            aliases: vec!["Ada".into()],
            tags: vec!["court".into()],
            secret: false,
            spoiler_level: 1,
            fields: vec![CanonField {
                key: "role".into(),
                label: "Role".into(),
                value: "Healer".into(),
                secret: false,
                spoiler_level: 0,
            }],
            progressions: vec![],
            links: vec![],
            body: "She arrives with the tide.".into(),
            created: String::new(),
            updated: String::new(),
        }
    }

    #[test]
    fn round_trips_an_entry_a_map_and_a_calendar() {
        let dir = tempfile::tempdir().unwrap();
        let project = create_project(dir.path(), "World").unwrap();
        let root = PathBuf::from(&project.path);
        write_entry(&root, &sample_entry(), Some(&STANDARD.encode(b"yjs"))).unwrap();
        let loaded = load_world(&root).unwrap();
        assert_eq!(loaded.entries.len(), 1);
        assert_eq!(loaded.entries[0].title, "Ada Voss");
        assert_eq!(loaded.entries[0].body, "She arrives with the tide.");
        assert!(root.join("canon/character/ada-voss.md").is_file());

        write_map(
            &root,
            &StoryMap {
                id: "coast".into(),
                title: "Coast".into(),
                parent_id: None,
                image_name: None,
                layers: vec![MapLayer {
                    id: "land".into(),
                    name: "Land".into(),
                    visible: true,
                }],
                pins: vec![],
                regions: vec![],
            },
        )
        .unwrap();
        let png = STANDARD.encode(b"png-bytes");
        write_map_image(&root, "coast", "coast.png", &png).unwrap();
        let image = read_map_image(&root, "coast").unwrap().unwrap();
        assert_eq!(image.media_type, "image/png");
        assert_eq!(STANDARD.decode(image.base64).unwrap(), b"png-bytes");

        write_calendar(
            &root,
            &StoryCalendar {
                id: "year".into(),
                name: "Year".into(),
                months: vec![CalendarMonth {
                    name: "Dawn".into(),
                    days: 30,
                }],
            },
        )
        .unwrap();
        assert_eq!(load_world(&root).unwrap().calendars.len(), 1);
        delete_entry(&root, "ada-voss").unwrap();
        assert!(load_world(&root).unwrap().entries.is_empty());
    }

    #[test]
    fn trashing_an_entry_a_map_and_a_library_document_can_be_undone() {
        use crate::library::{LibraryDocInput, create_library_doc, list_library};
        use crate::project::{list_trash, restore_trash};

        let dir = tempfile::tempdir().unwrap();
        let project = create_project(dir.path(), "Trash desk").unwrap();
        let root = PathBuf::from(&project.path);
        write_entry(&root, &sample_entry(), Some(&STANDARD.encode(b"yjs"))).unwrap();
        write_map(
            &root,
            &StoryMap {
                id: "coast".into(),
                title: "Coast".into(),
                parent_id: None,
                image_name: None,
                layers: vec![],
                pins: vec![],
                regions: vec![],
            },
        )
        .unwrap();
        write_map_image(&root, "coast", "coast.png", &STANDARD.encode(b"png-bytes")).unwrap();
        create_library_doc(
            &root,
            &LibraryDocInput {
                title: "Harbor notes".into(),
                tags: vec![],
                source_file_name: None,
                use_in_chat: true,
                body: "The lamp.".into(),
                drive: None,
            },
        )
        .unwrap();
        delete_entry(&root, "ada-voss").unwrap();
        delete_map(&root, "coast").unwrap();
        let library_id = list_library(&root).unwrap()[0].id.clone();
        crate::library::delete_library_doc(&root, &library_id).unwrap();
        assert!(load_world(&root).unwrap().entries.is_empty());
        assert!(load_world(&root).unwrap().maps.is_empty());
        assert!(list_library(&root).unwrap().is_empty());
        assert!(!root.join("canon/character/ada-voss.md").exists());
        let trashed = list_trash(&root).unwrap();
        assert_eq!(trashed.len(), 3);
        for item in trashed {
            restore_trash(&root, &item.id).unwrap();
        }
        let world = load_world(&root).unwrap();
        assert_eq!(world.entries[0].title, "Ada Voss");
        assert_eq!(world.entries[0].body, "She arrives with the tide.");
        assert!(root.join("canon/character/ada-voss.yjs").is_file());
        assert_eq!(world.maps[0].title, "Coast");
        let image = read_map_image(&root, "coast").unwrap().unwrap();
        assert_eq!(STANDARD.decode(image.base64).unwrap(), b"png-bytes");
        let docs = list_library(&root).unwrap();
        assert_eq!(docs[0].title, "Harbor notes");
        assert_eq!(docs[0].body, "The lamp.");
        assert!(list_trash(&root).unwrap().is_empty());
    }
}
