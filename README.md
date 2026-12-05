# Joy

Joy is a private desktop app for drafting a novel and keeping the world behind it. Your project is a folder of Markdown files on your computer. There is no account, no analytics, and no network call in the default build.

The classic build is the default. It has no AI module. The pioneer build is a separate target with room for an optional AI provider. AI is not connected in this version. It never inserts prose unless you accept it, and that path is not built yet.

Phase 1 covers the manuscript: a quiet editor, a binder, snapshots, margin notes, goals, settings, and export. Later phases (world, plot, continuity, focus, pioneer AI) are listed in [docs/FEATURES.md](docs/FEATURES.md). The design of the files and the AI boundary is in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md). Choices the brief left open are in [docs/DECISIONS.md](docs/DECISIONS.md).

## What you need

- Node.js 22 or newer
- Rust stable (edition 2024, currently 1.85 or newer)
- Tauri's system packages for your OS: <https://tauri.app/start/prerequisites/>

On Debian or Ubuntu the desktop shell needs WebKitGTK and the SVG loader, among the packages that page lists.

## Install

```bash
npm install
```

## Run

Classic (default), desktop shell:

```bash
npm run tauri:dev
```

Pioneer shell (AI module stub, HTTP plugin linked, still no requests in this version):

```bash
npm run tauri:dev:pioneer
```

Front end only, with an in-memory project so you can click through the interface without the desktop shell:

```bash
npm run dev
```

Then open <http://localhost:1420>. Work you create there is not written to a folder.

## Test and lint

```bash
npm test
npm run lint
npm run cargo:test
```

`npm test` runs Vitest on the data layer. `npm run cargo:test` runs the Rust tests for the file format, path checks, and zip backup.

## Build

```bash
npm run build:classic
npm run build:pioneer
```

Installers are written under `src-tauri/target/release/bundle/`. Classic uses the app id `app.joy.writer`. Pioneer uses `app.joy.writer.pioneer`, so both can be installed at once.

After a classic web build, this fails if the pioneer AI module was bundled by mistake:

```bash
npm run build:web:classic
npm run check:classic
```

## Project folder

Create a project from the welcome screen, or open a folder that already contains `joy.project.json`. Scenes are Markdown with YAML front matter. A `.yjs` file next to a scene holds editor state for a later sync design. `.joy/index.sqlite` is a search index and can be rebuilt from Settings.

Export a book as Markdown or DOCX from the book menu in the binder. Back up the whole folder as a zip from Settings.

## Scripts

| Script                      | What it does                 |
| --------------------------- | ---------------------------- |
| `npm run dev`               | Vite only, in-memory project |
| `npm run tauri:dev`         | Classic desktop app          |
| `npm run tauri:dev:pioneer` | Pioneer desktop app          |
| `npm test`                  | Vitest                       |
| `npm run lint`              | ESLint and Prettier check    |
| `npm run format`            | Prettier write               |
| `npm run cargo:test`        | Rust tests                   |
| `npm run build:classic`     | Classic installer            |
| `npm run build:pioneer`     | Pioneer installer            |
