use std::fs;
use std::path::Path;

use serde::{Deserialize, Serialize};

use crate::error::AppResult;
use crate::project::ensure_project;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Plotline {
    pub id: String,
    pub name: String,
    pub color: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub x: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub y: Option<f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct PlotField {
    pub key: String,
    pub value: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct PlotCard {
    pub id: String,
    pub plotline_id: String,
    #[serde(default)]
    pub chapter_id: Option<String>,
    #[serde(default)]
    pub scene_id: Option<String>,
    pub title: String,
    #[serde(default)]
    pub pov: String,
    #[serde(default)]
    pub goal: String,
    #[serde(default)]
    pub conflict: String,
    #[serde(default = "default_status")]
    pub status: String,
    #[serde(default)]
    pub color: String,
    #[serde(default)]
    pub tags: Vec<String>,
    #[serde(default)]
    pub custom: Vec<PlotField>,
    #[serde(default)]
    pub order: i64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub x: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub y: Option<f64>,
}

fn default_status() -> String {
    "not-started".into()
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct PlotBoard {
    pub plotlines: Vec<Plotline>,
    pub cards: Vec<PlotCard>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub links: Vec<PlotLink>,
}

/// A line the writer drew between two cards on the mind map.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct PlotLink {
    pub id: String,
    pub from: String,
    pub to: String,
    #[serde(default)]
    pub label: String,
}

impl Default for PlotBoard {
    fn default() -> Self {
        Self {
            plotlines: vec![Plotline {
                id: "main".into(),
                name: "Main".into(),
                color: "#8d4e34".into(),
                x: None,
                y: None,
            }],
            cards: Vec::new(),
            links: Vec::new(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct BeatTemplate {
    pub id: String,
    pub name: String,
    pub beats: Vec<Beat>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Beat {
    pub name: String,
    pub detail: String,
}

pub fn load_board(root: &Path) -> AppResult<PlotBoard> {
    ensure_project(root)?;
    let path = root.join("plot/board.json");
    if !path.is_file() {
        return Ok(PlotBoard::default());
    }
    let text = fs::read_to_string(path)?;
    Ok(serde_json::from_str(&text)?)
}

pub fn write_board(root: &Path, board: &PlotBoard) -> AppResult<()> {
    ensure_project(root)?;
    let path = root.join("plot/board.json");
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)?;
    }
    fs::write(path, serde_json::to_string_pretty(board)?)?;
    Ok(())
}

pub fn load_plot_templates(root: &Path) -> AppResult<Vec<BeatTemplate>> {
    ensure_project(root)?;
    let path = root.join("plot/templates.json");
    if !path.is_file() {
        return Ok(Vec::new());
    }
    let text = fs::read_to_string(path)?;
    Ok(serde_json::from_str(&text)?)
}

pub fn write_plot_templates(root: &Path, templates: &[BeatTemplate]) -> AppResult<()> {
    ensure_project(root)?;
    let path = root.join("plot/templates.json");
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)?;
    }
    let owned = templates.to_vec();
    fs::write(path, serde_json::to_string_pretty(&owned)?)?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::project::create_project;
    use std::path::PathBuf;

    #[test]
    fn saves_a_card_and_a_custom_template() {
        let dir = tempfile::tempdir().unwrap();
        let project = create_project(dir.path(), "Plot").unwrap();
        let root = PathBuf::from(&project.path);
        let mut board = PlotBoard::default();
        board.cards.push(PlotCard {
            id: "card".into(),
            plotline_id: "main".into(),
            chapter_id: Some("chapter".into()),
            scene_id: None,
            title: "The break".into(),
            pov: "Ada".into(),
            goal: "Leave".into(),
            conflict: "Fear".into(),
            status: "on-the-page".into(),
            color: "#8d4e34".into(),
            tags: vec!["harbor".into()],
            custom: vec![],
            order: 0,
            x: None,
            y: None,
        });
        write_board(&root, &board).unwrap();
        assert_eq!(load_board(&root).unwrap().cards[0].title, "The break");
        write_plot_templates(
            &root,
            &[BeatTemplate {
                id: "mine".into(),
                name: "Mine".into(),
                beats: vec![Beat {
                    name: "Spark".into(),
                    detail: "The first want.".into(),
                }],
            }],
        )
        .unwrap();
        assert_eq!(load_plot_templates(&root).unwrap()[0].name, "Mine");
    }

    #[test]
    fn keeps_the_mind_map_and_reads_a_board_made_before_it() {
        let dir = tempfile::tempdir().unwrap();
        let project = create_project(dir.path(), "Map").unwrap();
        let root = PathBuf::from(&project.path);
        fs::create_dir_all(root.join("plot")).unwrap();
        let old = r##"{"plotlines":[{"id":"main","name":"Main","color":"#8d4e34"}],
            "cards":[{"id":"a","plotlineId":"main","title":"A"},
                     {"id":"b","plotlineId":"main","title":"B"}]}"##;
        fs::write(root.join("plot/board.json"), old).unwrap();
        let mut board = load_board(&root).unwrap();
        assert!(board.links.is_empty() && board.cards[0].x.is_none());
        write_board(&root, &board).unwrap();
        let text = fs::read_to_string(root.join("plot/board.json")).unwrap();
        assert!(!text.contains("links") && !text.contains("\"x\""));

        board.cards[0].x = Some(-12.5);
        board.cards[0].y = Some(40.0);
        board.plotlines[0].x = Some(3.0);
        board.links.push(PlotLink {
            id: "l".into(),
            from: "a".into(),
            to: "b".into(),
            label: "because".into(),
        });
        write_board(&root, &board).unwrap();
        assert_eq!(load_board(&root).unwrap(), board);
    }
}
