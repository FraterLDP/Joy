use crate::error::{AppError, AppResult};
use crate::model::FrontMatter;

pub fn compose(front: &FrontMatter, body: &str) -> AppResult<String> {
    let yaml = serde_yaml::to_string(front)?;
    let body = if body.is_empty() {
        "\n".to_string()
    } else if body.ends_with('\n') {
        body.to_string()
    } else {
        format!("{body}\n")
    };
    Ok(format!("---\n{yaml}---\n{body}"))
}

pub fn split_document(text: &str) -> AppResult<(FrontMatter, String)> {
    let text = text.strip_prefix('\u{feff}').unwrap_or(text);
    let rest = text
        .strip_prefix("---\n")
        .or_else(|| text.strip_prefix("---\r\n"))
        .ok_or_else(|| AppError::new("This file has no Joy front matter."))?;
    let (yaml, raw_body) = split_closing(rest)
        .ok_or_else(|| AppError::new("This file has no closing front matter mark."))?;
    let front: FrontMatter = serde_yaml::from_str(yaml)?;
    let body = raw_body.strip_suffix('\n').unwrap_or(raw_body);
    let body = body.strip_suffix('\r').unwrap_or(body);
    Ok((front, body.to_string()))
}

fn split_closing(rest: &str) -> Option<(&str, &str)> {
    let mut offset = 0;
    for line in rest.split_inclusive('\n') {
        let trimmed = line.trim_end_matches(['\n', '\r']);
        if trimmed == "---" {
            let yaml = &rest[..offset];
            let body = &rest[offset + line.len()..];
            return Some((yaml, body));
        }
        offset += line.len();
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample() -> FrontMatter {
        FrontMatter {
            id: "scene-1".into(),
            kind: "scene".into(),
            title: "The \"harbor\"".into(),
            parent: Some("chapter-1".into()),
            order: 2,
            created: "2026-12-05T18:00:00Z".into(),
            updated: "2026-12-05T18:00:00Z".into(),
            words: 3,
            scene: None,
            label: None,
            group: None,
            synopsis: None,
            status: None,
            labels: Vec::new(),
        }
    }

    #[test]
    fn round_trips_front_matter_and_body() {
        let front = sample();
        let text = compose(&front, "Hello harbor.\n").unwrap();
        let (parsed, body) = split_document(&text).unwrap();
        assert_eq!(parsed, front);
        assert_eq!(body, "Hello harbor.");
    }

    #[test]
    fn empty_body_reads_back_empty() {
        let text = compose(&sample(), "").unwrap();
        let (_, body) = split_document(&text).unwrap();
        assert_eq!(body, "");
    }

    #[test]
    fn keeps_format_version_files_that_have_no_synopsis() {
        let legacy = "---\nid: scene-1\nkind: scene\ntitle: Harbor\nparent: chapter-1\norder: 2\ncreated: 2026-12-05T18:00:00Z\nupdated: 2026-12-05T18:00:00Z\nwords: 3\n---\nThe harbor.\n";
        let (front, body) = split_document(legacy).unwrap();
        assert_eq!(front.synopsis, None);
        assert_eq!(front.status, None);
        assert!(front.labels.is_empty());
        assert_eq!(body, "The harbor.");
        let again = compose(&front, &body).unwrap();
        assert!(!again.contains("synopsis:"));
        assert!(!again.contains("labels:"));
    }

    #[test]
    fn round_trips_optional_scene_fields_and_omits_them_when_blank() {
        let mut front = sample();
        front.synopsis = Some("A light on the water.".into());
        front.status = Some("draft".into());
        front.labels = vec!["night".into(), "harbor".into()];
        let text = compose(&front, "The harbor.").unwrap();
        let (parsed, _) = split_document(&text).unwrap();
        assert_eq!(parsed.synopsis.as_deref(), Some("A light on the water."));
        assert_eq!(parsed.status.as_deref(), Some("draft"));
        assert_eq!(parsed.labels, vec!["night", "harbor"]);
    }

    #[test]
    fn omits_missing_parent() {
        let mut front = sample();
        front.parent = None;
        let text = compose(&front, "A line").unwrap();
        assert!(!text.contains("parent:"));
        let (parsed, body) = split_document(&text).unwrap();
        assert_eq!(parsed.parent, None);
        assert_eq!(body, "A line");
    }
}
