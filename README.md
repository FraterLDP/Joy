# Joy

Joy is a private desktop app for drafting a novel and keeping the world behind it. Your project is a folder of Markdown files on your computer. There is no Joy account and no analytics. If you choose to, you can keep a project in your own Google Drive and write in it on your phone. Joy does not contact a server at startup.

Classic has no AI module. Pioneer has optional AI that stays off until you enable it per project. Its local MCP connector requires Node.js on PATH. The writing desk itself runs without Node.js after installation.

The writing desk includes the manuscript editor, binder, snapshots, notes, goals, world and plot tools, continuity, focus, and local export. The feature checklist is in [docs/FEATURES.md](docs/FEATURES.md). See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for the project format and AI boundary.

## Windows download and installation

Download your edition's x64 setup executable from [Releases](https://github.com/FraterLDP/Joy/releases), or use the [Windows installers workflow](https://github.com/FraterLDP/Joy/actions/workflows/windows-installers.yml) for a preview. Sign in to GitHub to download an Actions artifact, then unzip it and run the setup executable inside. Choose Classic for the offline writing desk, or Pioneer for optional AI. The two editions use separate app IDs and can be installed side by side.

For a preview build, close Joy and run the newer installer for the same edition. For a signed release, select **App updates → Check for updates** on the welcome screen or in Settings. Download the update, then select **Install and restart**. Joy contacts GitHub only when you check for or download an update. Your project remains in the folder you chose when you created it.

See [Windows release setup](docs/WINDOWS_RELEASE.md) for signing and publication.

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

Pioneer shell:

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

On Windows, add `-- --bundles nsis --ci` to either build script to generate only the setup executable.

After a classic web build, this fails if the pioneer AI module was bundled by mistake:

```bash
npm run build:web:classic
npm run check:classic
```

## Project folder

Create a project from the welcome screen, or open a folder that already contains `joy.project.json`. Scenes are Markdown with YAML front matter. A `.yjs` file next to a scene holds editor state for a later sync design. `.joy/index.sqlite` is a search index and can be rebuilt from Settings.

Export a book as Markdown, DOCX, EPUB, or PDF from the Publish desk, which shows the first pages as they will look. Back up the whole folder as a zip from Settings.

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
