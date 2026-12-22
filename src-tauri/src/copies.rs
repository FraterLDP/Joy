//! Second copies of a page, left by Dropbox, OneDrive, iCloud, or a hand-copied folder.
//! Nothing in them is thrown away: the words go into the scene's Versions, and the file itself
//! moves to `.joy/copies`.

use std::fs;
use std::path::{Path, PathBuf};

use crate::error::AppResult;
use crate::project::{scan_files, snapshot_text};

pub fn settle(root: &Path) -> AppResult<Vec<String>> {
    let scan = scan_files(root)?;
    let mut notices = Vec::new();
    let mut kept_words = Vec::new();
    let mut others = 0;
    for (path, copy) in &scan.copies {
        let page = scan
            .kept
            .iter()
            .find(|(_, doc)| doc.front.id == copy.front.id)
            .map(|(_, doc)| doc);
        let differs = page.is_none_or(|page| page.body.trim() != copy.body.trim());
        if differs && !copy.body.trim().is_empty() && copy.front.kind == "scene" {
            snapshot_text(root, &copy.front.id, &copy.body, "Second copy from sync")?;
            kept_words.push(format!("“{}”", copy.front.title));
        } else if differs {
            others += 1;
        }
        set_aside(root, path)?;
    }
    if !kept_words.is_empty() {
        notices.push(format!(
            "A sync program left a second copy of {}. Its words are in Versions as “Second copy from sync”, so you can compare them.",
            kept_words.join(", ")
        ));
    }
    if others > 0 {
        notices.push(format!(
            "Joy found {others} other second {} and kept {} in .joy/copies inside the project folder.",
            if others == 1 { "copy" } else { "copies" },
            if others == 1 { "it" } else { "them" },
        ));
    }
    if !scan.unreadable.is_empty() {
        let names: Vec<_> = scan
            .unreadable
            .iter()
            .map(|path| {
                path.strip_prefix(root)
                    .unwrap_or(path)
                    .to_string_lossy()
                    .to_string()
            })
            .collect();
        notices.push(format!(
            "Joy could not read {} {} and left {} as it was: {}. A backup may hold a good copy. See Backups in Settings.",
            names.len(),
            if names.len() == 1 { "page" } else { "pages" },
            if names.len() == 1 { "it" } else { "each" },
            names.join(", ")
        ));
    }
    Ok(notices)
}

/// Moves a file out of the book without losing it.
pub fn set_aside(root: &Path, path: &Path) -> AppResult<()> {
    let name = path.file_name().unwrap_or_default().to_string_lossy();
    fs::rename(path, free_name(root, &name)?)?;
    Ok(())
}

/// A path in `.joy/copies` that holds nothing yet.
pub fn free_name(root: &Path, name: &str) -> AppResult<PathBuf> {
    let dir = root.join(".joy/copies");
    fs::create_dir_all(&dir)?;
    let mut dest = dir.join(name);
    for number in 2.. {
        if !dest.exists() {
            break;
        }
        dest = dir.join(format!("{number}-{name}"));
    }
    Ok(dest)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::project::{create_project, open_project, read_scene, write_scene};

    fn scene_file(root: &Path, id: &str) -> PathBuf {
        scan_files(root)
            .unwrap()
            .kept
            .into_iter()
            .find(|(_, doc)| doc.front.id == id)
            .unwrap()
            .0
    }

    #[test]
    fn a_conflicted_copy_never_locks_the_book_and_its_words_are_kept() {
        let dir = tempfile::tempdir().unwrap();
        let project = create_project(dir.path(), "Synced").unwrap();
        let root = PathBuf::from(&project.path);
        let id = &project
            .nodes
            .iter()
            .find(|node| node.kind == "scene")
            .unwrap()
            .id;
        write_scene(&root, id, "From the laptop.", 3, None, &[]).unwrap();
        let file = scene_file(&root, id);
        let copy = file.with_file_name(format!("{id} (Desk's conflicted copy 2026-12-22).md"));
        let text = fs::read_to_string(&file).unwrap();
        fs::write(&copy, text.replace("From the laptop.", "From the desk.")).unwrap();

        // It can arrive while the writer is typing: reading and saving go on.
        assert_eq!(read_scene(&root, id).unwrap().body, "From the laptop.");
        write_scene(&root, id, "From the laptop, longer.", 4, None, &[]).unwrap();

        let opened = open_project(&root).unwrap();
        assert_eq!(opened.notices.len(), 1);
        assert_eq!(opened.nodes.iter().filter(|node| &node.id == id).count(), 1);
        let scene = read_scene(&root, id).unwrap();
        assert_eq!(scene.body, "From the laptop, longer.");
        let version = &scene.snapshots[0];
        let (_, body) = crate::project::read_snapshot(&root, &version.id).unwrap();
        assert_eq!(body, "From the desk.");
        assert!(!copy.exists());
        assert_eq!(fs::read_dir(root.join(".joy/copies")).unwrap().count(), 1);
        assert!(open_project(&root).unwrap().notices.is_empty());
    }

    #[test]
    fn a_page_that_cannot_be_read_is_named_and_left_alone() {
        let dir = tempfile::tempdir().unwrap();
        let project = create_project(dir.path(), "Torn").unwrap();
        let root = PathBuf::from(&project.path);
        let id = &project
            .nodes
            .iter()
            .find(|node| node.kind == "scene")
            .unwrap()
            .id;
        let file = scene_file(&root, id);
        fs::write(&file, vec![0u8; 64]).unwrap();
        let opened = open_project(&root).unwrap();
        assert!(opened.notices[0].contains(id.as_str()));
        assert!(file.exists());
    }
}
