# Decisions

Choices the product brief left open. The shortest option that keeps data on the writer's disk won.

## Project shape

- A new project creates a folder named by the writer inside a parent directory they pick. Open expects that folder to already contain `joy.project.json`.
- A new project starts with one series, one book, one chapter, and one blank scene, all titled from the project name except the chapter ("Chapter 1") and the scene ("Scene 1"). The first screen is an empty page.
- Document ids are UUID v4. File and folder names use the id. The title lives in front matter, so renaming never breaks a link.
- `formatVersion` is `1`.

## What is stored where

- Feature toggles and the session word goal live in `joy.project.json`, so they travel with the project folder.
- Theme and rail visibility live in `localStorage` on the device.
- The last open scene lives in `<project>/.joy/ui.json`. The index database beside it is disposable.
- Composition cannot be turned off. It is the manuscript. Every other module in the brief has a toggle, including modules whose screens arrive in later phases. Turning one off hides its entry points and leaves its files alone.
- AI defaults to off. The classic build shows the AI toggle as unavailable because the module is not in the binary.

## Editor and files

- The Yjs document stores the scene body only. YAML front matter stays the source of truth for id, title, parent, order, and timestamps.
- Markdown is exported from the editor on each save with margin-note markup stripped. The `.yjs` file keeps the anchors. If `.yjs` is absent, Markdown seeds the editor.
- Autosave waits about 700ms after the last edit and also runs on scene change and on Command/Ctrl+S.
- Dragging reorders siblings, and it can move a scene to another chapter or a chapter to another book. A book stays inside its series. The drop updates `order` for the affected siblings and moves directories when the parent changes.
- Snapshots are immutable Markdown files. Restore writes a snapshot of the current body first, then loads the chosen one into the editor.
- Session progress counts the change in word count across scenes touched since the app opened. It is not stored, and reaching the goal only fills the meter and changes the label. There is no streak, badge, or sound.
- Word count is Unicode letters and numbers, with an internal apostrophe kept inside a word. Markdown punctuation is not a word.

## Index

- The Tauri SQL plugin resolves `sqlite:` paths by pushing them onto the app config directory. `PathBuf::push` of an absolute path replaces that directory, which is how the index file stays at `<project>/.joy/index.sqlite`. This is a property of Rust's path API, not a documented plugin option. A unit test locks the path behavior. The schema and statements live in `src/data/searchIndex.ts` so a direct SQLite connection can replace the plugin later without a new file format.
- The index rebuilds from a full file scan whenever a project opens. Saving a scene updates that scene's row in place.
- Search quotes each word and adds a prefix operator. Writer input is not passed through as FTS syntax.
- `links` exists in the schema so backlinks have a place to land. Phase 1 does not write link rows.

## Builds

- Classic is the default of every unlabeled script.
- Pioneer is a separate app id (`app.joy.writer.pioneer`) so it can be installed next to classic.
- Pioneer links the Tauri HTTP plugin and grants it in the pioneer capability file. Phase 1 never calls it. Classic does not link it, and classic capabilities are compiled from a separate directory.
- Content-Security-Policy blocks outbound connections in both editions. `http://localhost:1420` is allowed only so the Vite dev server can attach. It is not permission for the writing app to use the network.
- The browser dev server (`npm run dev`) uses an in-memory project so the interface can be checked without a window toolkit. That store is a development stand-in. The product stores work in a real folder.

## Export

- Markdown export is one file: a title, then heading levels for chapters and scenes, then the scene prose.
- DOCX is built in the webview with the `docx` package and written to a path from the save dialog. No conversion service is involved.
- Zip backup copies the project tree from Rust, skips symlinks that resolve outside the project, and includes the index even though it can be rebuilt.

## Libraries

- TipTap is the editor. dnd-kit is the binder drag implementation. Neither is wrapped in a second editor framework.
- UI type is Literata for prose and Source Sans 3 for chrome, vendored through Fontsource so the app does not request fonts at runtime.
- Icons in the rail are small original SVGs. The app icon is an original drawn mark, not a framework logo.
- Plot, World, and Brainstorm have real screens in Phase 1 so the rail is honest. Plot and World say they are not built yet. Brainstorm shows the connection guide and, in classic, states that this build has no AI module.

## Not chosen

- A single binary that downloads the AI module later. That would be a network feature in the default build.
- Storing the SQLite index in the app config directory. It would not travel with the project and could not be rebuilt from a copied folder without extra path logic.
- Putting front matter fields inside the Yjs document. Sync would then have to merge titles and order as prose.
- Accounts, telemetry, or a sample project with invented copyrighted text. A new project is blank.
