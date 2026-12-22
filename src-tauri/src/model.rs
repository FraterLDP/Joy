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
    #[serde(default = "preview_on")]
    pub live_proofreading: bool,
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
            live_proofreading: true,
            ai: false,
        }
    }
}

fn preview_on() -> bool {
    true
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AiContext {
    #[serde(default)]
    pub book_ids: Option<Vec<String>>,
    #[serde(default)]
    pub chapter_ids: Option<Vec<String>>,
    #[serde(default)]
    pub entry_ids: Option<Vec<String>>,
}

impl Default for AiContext {
    fn default() -> Self {
        Self {
            book_ids: None,
            chapter_ids: None,
            entry_ids: None,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ProjectAi {
    #[serde(default)]
    pub sanctuary: bool,
    #[serde(default = "ai_off")]
    pub privacy: String,
    #[serde(default = "preview_on")]
    pub preview: bool,
    #[serde(default)]
    pub host: String,
    #[serde(default)]
    pub model: String,
    #[serde(default)]
    pub context: AiContext,
    #[serde(default)]
    pub allow_chat_in_focus: bool,
    #[serde(default)]
    pub dont_save_chat_history: bool,
    #[serde(default)]
    pub sealed_chapters: Vec<String>,
}

fn ai_off() -> String {
    "off".into()
}

impl Default for ProjectAi {
    fn default() -> Self {
        Self {
            sanctuary: false,
            privacy: ai_off(),
            preview: true,
            host: String::new(),
            model: String::new(),
            context: AiContext::default(),
            allow_chat_in_focus: false,
            dont_save_chat_history: false,
            sealed_chapters: Vec::new(),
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
    #[serde(default)]
    pub ai: ProjectAi,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub dictionary: Vec<String>,
    /// Which English spelling counts as right: "american" or "british". Empty means either.
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub spelling: String,
    /// The kind of project, such as "memoir". Empty means a novel.
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub form: String,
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
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub group: Option<String>,
    /// Optional scene synopsis. Omitted when empty so older files stay format version 1.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub synopsis: Option<String>,
    /// Optional scene status, in the writer's own words.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub status: Option<String>,
    /// Optional scene labels. An empty list is omitted.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub labels: Vec<String>,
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
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub group: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SceneContent {
    pub id: String,
    pub body: String,
    pub yjs_base64: Option<String>,
    pub notes: Vec<MarginNote>,
    pub snapshots: Vec<SnapshotMeta>,
    #[serde(default)]
    pub synopsis: String,
    #[serde(default)]
    pub status: String,
    #[serde(default)]
    pub labels: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SceneMetaCard {
    pub id: String,
    pub synopsis: String,
    pub status: String,
    pub labels: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OpenedProject {
    pub path: String,
    pub manifest: Manifest,
    pub nodes: Vec<NodeMeta>,
    pub last_scene_id: Option<String>,
    /// What Joy had to put right, or could not read, while opening the folder.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub notices: Vec<String>,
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
    #[serde(default)]
    pub notes: Vec<MarginNote>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BookExport {
    pub title: String,
    pub chapters: Vec<ChapterExport>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectUpdate {
    pub name: Option<String>,
    pub features: Option<Features>,
    pub session_goal_words: Option<u32>,
    pub last_scene_id: Option<String>,
    #[serde(default)]
    pub ai: Option<ProjectAi>,
    #[serde(default)]
    pub dictionary: Option<Vec<String>>,
    #[serde(default)]
    pub spelling: Option<String>,
    #[serde(default)]
    pub form: Option<String>,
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
