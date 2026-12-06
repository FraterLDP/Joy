use std::path::{Component, Path, PathBuf};

use crate::error::{AppError, AppResult};

/// The SQL plugin joins a `sqlite:` path onto the app config directory with
/// `PathBuf::push`. An absolute path replaces that base, which is how the
/// index stays inside the project folder.
#[cfg_attr(not(test), allow(dead_code))]
pub fn sqlite_target_after_plugin_join(app_config_dir: &Path, absolute_db: &Path) -> PathBuf {
    let mut base = app_config_dir.to_path_buf();
    base.push(absolute_db);
    base
}

pub fn reject_escape(relative: &str) -> AppResult<()> {
    if relative.contains('\0') {
        return Err(AppError::new("That path is not valid."));
    }
    let path = Path::new(relative);
    if path.is_absolute() {
        return Err(AppError::new(
            "Project files use a path inside the project.",
        ));
    }
    if path
        .components()
        .any(|component| component == Component::ParentDir)
    {
        return Err(AppError::new("That path leaves the project folder."));
    }
    Ok(())
}

pub fn inside(root: &Path, relative: &str) -> AppResult<PathBuf> {
    reject_escape(relative)?;
    Ok(root.join(relative))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn absolute_sqlite_path_replaces_the_app_config_base() {
        let base = Path::new("/home/writer/.config/joy");
        let db = Path::new("/tmp/lantern/.joy/index.sqlite");
        assert_eq!(sqlite_target_after_plugin_join(base, db), db);
    }

    #[test]
    fn rejects_parent_segments() {
        assert!(reject_escape("../secret.md").is_err());
        assert!(reject_escape("series/../../secret.md").is_err());
        assert!(reject_escape("series/book.md").is_ok());
    }
}
