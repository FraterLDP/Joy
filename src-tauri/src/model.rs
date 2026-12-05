use serde::{Deserialize, Serialize};

pub const FORMAT_VERSION: u32 = 1;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Features {
    pub margin_notes: bool,
    pub snapshots: bool,
    pub session_goals: bool,
    pub word_count: bool,
    pub plot: bool,
    pub world: bool,
    pub brainstorm: bool,
    pub maps: bool,
    pub timelines: bool,
    pub relationships: bool,
    pub secrets: bool,
    pub continuity: bool,
    pub focus_mode: bool,
    pub ai: bool,
}

impl Default for Features {
    fn default() -> Self {
        Self {
            margin_notes: true,
            snapshots: true,
            session_goals: true,
            word_count: true,
            plot: true,
            world: true,
            brainstorm: true,
            maps: true,
            timelines: true,
            relationships: true,
            secrets: true,
            continuity: true,
            focus_mode: true,
            ai: false,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Manifest {
    pub format_version: u32,
    pub id: String,
    pub name: String,
    pub created: String,
    pub updated: String,
    pub features: Features,
    pub session_goal_words: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct FrontMatter {
    pub id: String,
    pub kind: String,
    pub title: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub parent: Option<String>,
    pub order: i64,
    pub created: String,
    pub updated: String,
    #[serde(default)]
    pub words: u32,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub scene: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub label: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct NodeMeta {
    pub id: String,
    pub kind: String,
    pub title: String,
    pub parent_id: Option<String>,
    pub order: i64,
    pub word_count: u32,
    pub path: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct MarginNote {
    pub id: String,
    pub quote: String,
    pub body: String,
    pub created: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct NotesFile {
    pub notes: Vec<MarginNote>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SnapshotMeta {
    pub id: String,
    pub scene_id: String,
    pub label: String,
    pub word_count: u32,
    pub created: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SceneContent {
    pub id: String,
    pub body: String,
    pub yjs_base64: Option<String>,
    pub notes: Vec<MarginNote>,
    pub snapshots: Vec<SnapshotMeta>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OpenedProject {
    pub path: String,
    pub manifest: Manifest,
    pub nodes: Vec<NodeMeta>,
    pub last_scene_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct IndexDocument {
    pub id: String,
    pub kind: String,
    pub title: String,
    pub parent_id: Option<String>,
    pub path: String,
    pub order_index: i64,
    pub word_count: u32,
    pub updated_at: String,
    pub body: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct IndexNote {
    pub id: String,
    pub scene_id: String,
    pub quote: String,
    pub body: String,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct IndexSnapshot {
    pub id: String,
    pub scene_id: String,
    pub label: String,
    pub path: String,
    pub word_count: u32,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct IndexDump {
    pub documents: Vec<IndexDocument>,
    pub notes: Vec<IndexNote>,
    pub snapshots: Vec<IndexSnapshot>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChapterExport {
    pub title: String,
    pub synopsis: String,
    pub scenes: Vec<SceneExport>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SceneExport {
    pub title: String,
    pub body: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BookExport {
    pub title: String,
    pub chapters: Vec<ChapterExport>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectUpdate {
    pub name: Option<String>,
    pub features: Option<Features>,
    pub session_goal_words: Option<u32>,
    pub last_scene_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RecentProject {
    pub path: String,
    pub name: String,
    pub opened: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct UiState {
    pub last_scene_id: Option<String>,
}

pub fn is_tree_kind(kind: &str) -> bool {
    matches!(kind, "series" | "book" | "chapter" | "scene")
}

pub fn parent_kind(kind: &str) -> Option<&'static str> {
    match kind {
        "book" => Some("series"),
        "chapter" => Some("book"),
        "scene" => Some("chapter"),
        _ => None,
    }
}
