# Joy architecture

Joy is a local-first desktop writing app. A project is a folder of ordinary files. The desktop shell is Tauri 2. The interface is React. Nothing in the default build talks to a network.

This document is the map of the Phase 1 code. Later phases plug into the same boundaries.

## Principles that constrain the structure

- User data lives only in the project folder the writer chooses, plus a short list of recent folders in the app config directory.
- The classic build has no AI module and shows nothing about AI. It contacts the network only when the writer asks it to check for updates, which goes to GitHub. The pioneer build includes the AI module. They are separate compile targets, not a runtime switch hidden in one binary.
- Markdown on disk is the readable copy. A SQLite file is a disposable index. Yjs bytes sit beside the Markdown so a later sync layer does not have to invent a second document model.
- Feature modules are independent screens behind the left rail. Settings can turn each one off.

## Processes

```
React UI  --invoke-->  Rust commands (files, zip, project model)
     |
     +-- Tauri SQL plugin -->  <project>/.joy/index.sqlite
     |
     +-- TipTap + Y.Doc (in memory) --on save-->  scene Markdown + .yjs
```

Rust is the only code that reads and writes the project folder. The webview never receives a broad filesystem capability. Export destinations are absolute paths the writer picked in a save dialog, and those writes go through one explicit command.

The webview can still call `fetch` on its own. Capabilities do not block that. The classic and pioneer content-security policies only allow connections to the Tauri IPC bridge and, during `tauri dev`, the local Vite server. That is what actually keeps the default build off the network.

## Modules

| Area                | Where it lives                                   | Role                                                                                                                                                           |
| ------------------- | ------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Shell, themes, rail | `src/components`, `src/styles`                   | Window chrome. No project rules.                                                                                                                               |
| Composition         | `src/components/editor`, `src/components/binder` | Manuscript, binder, notes, snapshots.                                                                                                                          |
| Plot, World         | `src/modules/plot`, `src/modules/world`          | Phase 1 screens are quiet placeholders. Their toggles already persist.                                                                                         |
| Brainstorm          | `src/modules/brainstorm`                         | The AI chat desk, Pioneer only. Classic does not show it.                                                                                                      |
| AI boundary         | `src/ai/stub.ts` and `src/pioneer/ai`            | Vite aliases `@joy/ai` to the stub in classic and to the pioneer module otherwise.                                                                             |
| Data helpers        | `src/data`                                       | Word count, tree edits, diff, Markdown and DOCX assembly, index SQL. Pure functions, tested in Vitest.                                                         |
| Persistence port    | `src/persistence`                                | `ProjectApi`. Tauri implements it with commands. A memory implementation exists for the browser dev server and for UI checks. It is not a second product mode. |
| Project files       | `src-tauri/src/project.rs` and neighbors         | Create, open, scan, write, move, snapshot, zip.                                                                                                                |
| Search index        | `src/data/searchIndex.ts` via the SQL plugin     | Schema, rebuild, and query. Tested against Node's built-in SQLite, which speaks the same file format.                                                          |

Phase 2 canon, maps, timelines, and graphs should land as new folders under `src/modules/world` and new file types under `canon/`, `maps/`, and `timelines/`. Phase 4 rules should be pure functions in `src/data/continuity` with the same test style as the index. Phase 6 providers should implement the interface in `src/pioneer/ai` and must not be imported from classic code.

## On-disk format

```
<project>/
  joy.project.json
  series/
    <series-id>/
      series.md
      books/
        <book-id>/
          book.md
          chapters/
            <chapter-id>/
              chapter.md
              scenes/
                <scene-id>.md
                <scene-id>.yjs
                <scene-id>.notes.json
                snapshots/
                  <snapshot-id>.md
  canon/            (empty until Phase 2)
  maps/
  timelines/
  assets/
  slate/
    sessions/
      <session-id>.md   (Blank Slate free writing, with stars and sprints in front matter)
    ideas.json          (the idea bank)
  .joy/
    index.sqlite
    ui.json         (last open scene)
    compile.json    (optional compile preset, front and back pages, and book fonts, per book)
    collections.json (named lists of scenes, by hand or from a saved search)
```

`joy.project.json` holds the project id, name, format version, feature toggles, and the session word goal. Appearance (light, dark, or system), whether the rail is hidden, and the writing font live on the device in `localStorage`, because they are properties of the screen, not of the book.

Every manuscript file is Markdown with YAML front matter:

```yaml
---
id: "uuid"
kind: scene
title: "Scene 1"
parent: "chapter-uuid"
order: 0
created: "2026-12-05T18:00:00Z"
updated: "2026-12-05T18:00:00Z"
words: 0
---
```

`kind` is `series`, `book`, `chapter`, or `scene`. `parent` is omitted on a series. `order` is the sibling index.

The folder layout follows the parent chain. Front matter is authoritative for identity. On a move, Joy renames the file or directory so the folders match the binder. A full scan on open rebuilds the in-memory tree from front matter, so a rebuilt index does not depend on the SQLite file being intact.

Blank Slate sits outside the series tree on purpose. A session is never part of a book, is not indexed with the manuscript, and is not exported with it. Sending an idea from the bank into a book copies it there as a new scene, a plot card, or a canon entry; the session and the bank entry are left as they were, apart from a note on the idea of where it was sent.

Canon entries, when they arrive, will be Markdown with YAML front matter under `canon/<type>/<id>.md`, as the product brief describes. Images will be files under `assets/` or beside a map. The Phase 1 writer does not invent those files yet.

### Yjs

Each scene's body is a `Y.Doc` in the editor, bound with TipTap's collaboration extension to a `Y.XmlFragment` named `default`. On save, Joy writes two files:

- `<id>.md` — YAML front matter plus Markdown exported from the editor, with margin-note markup removed so the file stays prose.
- `<id>.yjs` — `Y.encodeStateAsUpdate` of that document.

Front matter is not inside the Yjs document. Titles, order, and ids are structured data. The Yjs file is the body, which is the part a future sync engine has to merge.

If the `.yjs` file is missing, the editor seeds itself from the Markdown body and writes a `.yjs` on the next save. If both exist and hold the same prose, the editor opens the `.yjs` file, because it still holds marks (such as margin-note anchors) that Markdown does not. If the prose differs, another program changed the Markdown: the Markdown wins, and the text from the `.yjs` file is kept as a snapshot. Each save also sends the body the editor last knew was on disk. If the file holds anything else, `save_scene` snapshots that text before writing.

### Snapshots and margin notes

A snapshot is a Markdown copy of the body at that moment, with its own front matter (`id`, `scene`, `label`, `words`, `created`), under that chapter's `scenes/snapshots/`. Snapshots are immutable. Restoring one first snapshots the current body.

Margin notes live in `<scene-id>.notes.json` as `{ id, quote, body, created }`. The editor keeps a mark with the note id in the Yjs document. The quote is how a note finds its sentence again if the mark was lost.

### SQLite index

The index is `<project>/.joy/index.sqlite`. It is disposable. Opening a project scans the files and rebuilds it. Autosave updates the row for the scene just saved.

The Tauri SQL plugin is the query path the UI uses (`load`, `execute`, `select`). Its connection string is `sqlite:` plus the absolute path of `index.sqlite`. The plugin joins that string onto the app config directory with `PathBuf::push`. An absolute path replaces the config directory, so the file stays inside the project. Joy depends on that Rust behavior and tests it. The plugin does not offer a supported "database lives here" setting. If a future plugin release rejects absolute paths, the same schema in `src/data/searchIndex.ts` can be opened by a direct SQLite connection without a migration. See `docs/DECISIONS.md`.

Tables:

- `meta` — schema version.
- `documents` — one row per series, book, chapter, and scene.
- `documents_fts` — FTS5 index of title and body.
- `notes` — margin notes.
- `snapshots` — snapshot metadata.
- `links` — empty until auto-linking. Shape: `source_id`, `target_id`, `kind`.

Search turns the writer's words into a quoted FTS5 prefix query. It does not pass raw query syntax through.

## Editions

|                 | Classic                                       | Pioneer                                               |
| --------------- | --------------------------------------------- | ----------------------------------------------------- |
| Script          | `npm run tauri:dev` / `npm run build:classic` | `npm run tauri:dev:pioneer` / `npm run build:pioneer` |
| `JOY_EDITION`   | `classic`                                     | `pioneer`                                             |
| `@joy/ai` alias | `src/ai/stub.ts`                              | `src/pioneer/ai/index.ts`                             |
| Capabilities    | `capabilities/classic`                        | `capabilities/pioneer`                                |
| HTTP plugin     | not linked                                    | linked, granted, unused in Phase 1                    |
| App id          | `app.joy.writer`                              | `app.joy.writer.pioneer`                              |

`src-tauri/build.rs` points Tauri at one capabilities directory from `JOY_EDITION`. The other directory is not compiled in, so a classic build never grants a permission that only exists on a pioneer plugin.

The pioneer AI module in Phase 1 exports the provider interface and nothing else. It must not open a socket. Phase 6 fills the interface in that module: local OpenAI-compatible endpoint, a keychain-stored key, and MCP. Classic builds keep aliasing the stub, so those imports never enter the classic bundle. `npm run check:classic` fails the build if the pioneer marker string shows up in `dist/`.

## Feature toggles

Toggles are stored in `joy.project.json` and applied in the UI. Composition, the manuscript itself, stays available. Margin notes, snapshots, session goals, word count, plot, world, brainstorm, and the later world and plot tools have keys already. Turning a rail module off removes its icon. Turning a writing aid off hides its controls and leaves stored data where it is.

## Editing data flow

1. The writer opens a folder. Rust checks for `joy.project.json`, scans Markdown, and returns the manifest plus node metadata (no scene bodies).
2. The UI loads the SQL plugin against `.joy/index.sqlite` and rebuilds the index from a full scan that includes bodies.
3. Choosing a scene calls `read_scene`. Rust returns Markdown body, base64 Yjs state, notes, and snapshot metadata.
4. The editor applies Yjs state, or seeds from Markdown.
5. Edits update the in-memory `Y.Doc`. A debounced save writes Markdown, Yjs bytes, word count, and notes, then updates that index row.
6. Reorder and move send the new parent and the ordered sibling ids. Rust rewrites `order`, moves directories when the parent changed, and the UI refreshes the tree.

## Sync and co-writing later

No sync and no server are built now. The intended path, when someone adds them:

- **Folder sync.** The writer points a cloud-folder tool at the project directory. Joy already stores each scene as Markdown plus a Yjs state file. A later startup step can merge `.yjs` updates from disk (another device saved, the folder sync brought the bytes here) with `Y.applyUpdate` before opening the editor. Conflict handling belongs in that step, not in a new document model. `.joy/index.sqlite` stays out of the meaningful sync set because any device can rebuild it. `.joy/ui.json` is per-device workspace state.
- **Co-writing.** A future end-to-end-encrypted relay would exchange Yjs updates for the body fragment only. The `ProjectApi` and the file writer stay the persistence ports. The relay is a `Y.Doc` provider beside the file provider, added in the pioneer (or a later) network surface. It must not become a required account, and the classic build must keep compiling without it.
- **Mobile.** The Rust library uses `#[cfg_attr(mobile, tauri::mobile_entry_point)]` and ordinary `PathBuf` IO. The rail is a view switch, not a desktop-only menu bar. Phone layouts are not designed yet. Avoid adding desktop-only plugins (global shortcuts, menu trays) to the core path.

## Testing

- Vitest covers the TypeScript data layer: words, tree edits, diff, export, feature defaults, note markup, and the index SQL run on `node:sqlite`.
- `cargo test` covers front matter, path containment, create/open/write/move/snapshot, and zip contents.
- The classic bundle check guards the AI boundary.

Canon rules and continuity rules get the same kind of pure tests when those phases are built. There is no rule engine in Phase 1, so there is nothing to pretend to test.
