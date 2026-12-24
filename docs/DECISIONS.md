# Decisions

Choices the product brief left open. The shortest option that keeps data on the writer's disk won.

## Project shape

- A new project creates a folder named by the writer inside a parent directory they pick. Open expects that folder to already contain `joy.project.json`.
- A new project starts with one series, one book, one chapter, and one blank scene, all titled from the project name except the chapter ("Chapter 1") and the scene ("Scene 1"). The first screen is an empty page.
- Document ids are UUID v4. File and folder names use the id. The title lives in front matter, so renaming never breaks a link.
- `formatVersion` is `1`.

## What is stored where

- Feature toggles and the session word goal live in `joy.project.json`, so they travel with the project folder.
- Theme, rail visibility, and the writing font live in `localStorage` on the device. An empty writing font keeps Newsreader. The choice is not stored in the project.
- The last open scene lives in `<project>/.joy/ui.json`. The index database beside it is disposable.
- Composition cannot be turned off. It is the manuscript. Every other module in the brief has a toggle, including modules whose screens arrive in later phases. Turning one off hides its entry points and leaves its files alone.
- AI defaults to off. The classic build shows the AI toggle as unavailable because the module is not in the binary.

## Editor and files

- The Yjs document stores the scene body only. YAML front matter stays the source of truth for id, title, parent, order, and timestamps.
- Markdown is exported from the editor on each save with margin-note markup stripped. The `.yjs` file keeps the anchors. If `.yjs` is absent, Markdown seeds the editor.
- Autosave waits about 700ms after the last edit and also runs on scene change and on Command/Ctrl+S.
- A scene file, its `.yjs` sidecar, and its notes are written to a temporary file and renamed into place. A crash mid-save leaves the previous file. If the sidecar is unreadable, the editor opens the Markdown.
- The Markdown file is the book. When it and the sidecar disagree, the Markdown wins and the other text becomes a snapshot. Joy does not try to merge the two.
- Dragging reorders siblings, and it can move a scene to another chapter or a chapter to another book. A book stays inside its series. The drop updates `order` for the affected siblings and moves directories when the parent changes.
- Snapshots are immutable Markdown files. Restore writes a snapshot of the current body first, then loads the chosen one into the editor. A chapter or project snapshot writes one file per scene and marks them with an optional `group` id. Older snapshots omit it. A version is removed only when the writer chooses Remove.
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
- Compile presets only change that export. Front and back pages are optional text in `.joy/compile.json`. The binder kinds stay series, book, chapter, and scene. A part level is not added.
- The print PDF and the EPUB embed a body face and a heading face chosen in that same file. Empty means Literata and Source Sans 3. The manuscript page, with no trim, stays DejaVu Sans Mono. These faces are not the writing screen. They are shipped in the app under SIL OFL 1.1, except the existing DejaVu proof face (Bitstream Vera, with DejaVu's changes in the public domain). A store may substitute its own font in an ebook. That is allowed.
- DOCX is built in the webview with the `docx` package and written to a path from the save dialog. No conversion service is involved.
- Zip backup copies the project tree from Rust, skips symlinks that resolve outside the project, and includes the index even though it can be rebuilt.

## Libraries

- TipTap is the editor. dnd-kit is the binder drag implementation. Neither is wrapped in a second editor framework.
- UI type is Literata for prose and Source Sans 3 for chrome, vendored through Fontsource so the app does not request fonts at runtime.
- Icons in the rail are small original SVGs. The app icon is an original drawn mark, not a framework logo.
- Every desk in the rail does something. Brainstorm is the AI chat desk, so classic leaves it out.

## World desk

- Canon entries are Markdown with YAML front matter at `canon/<type>/<id>.md`. A `.yjs` file beside each entry stores the body as a `Y.Text` named `body`, so a later sync step can attach without renaming the page.
- Maps, calendars, timelines, relationship graphs, and custom templates are JSON. They are drawings and forms, not prose. A map image sits next to `maps/<id>/map.json`.
- Pin and region coordinates are fractions of the map, origin at the top left, so they do not depend on a screen size.
- Names and aliases become links by decoration. The Markdown stays plain prose. Longer names win, a name must be at least two characters, and a match has to land on a word boundary.
- Backlinks are computed from those same matches across scenes and entries. The wiki is the series bible: entries are not stored inside a book.
- Spoiler levels are open, hint, turn, and ending. A secret entry is omitted from the reader preview. A secret field, or a field above the reader's ceiling, is omitted while the rest of the entry stays.
- A new project’s world starts with a year of twelve 30-day months named Dawn, Thaw, Seed, Bloom, High Sun, Gold, Ember, Fade, Frost, Deep, Still, and Turn. The names and lengths can be edited.
- A drafted map lays places out from their links and saves an editable SVG plus pins. It does not call a tile server.

## Plot board

- Every view shows the same cards, so nothing has to be kept in step. A new bubble on the mind map is an unplaced card everywhere else.
- Cards have one running order across the whole board. Dropping a card on another puts it just before that one. Dropping it on empty space puts it last.
- A card wears its plot line's color unless it was given its own. An empty `color` means it follows the line.
- Mind map places (`x`, `y`) and links are optional fields in `plot/board.json`. A board without them opens as before, and the map lays itself out until the writer moves something. Tidy up forgets the places.
- A beat sheet spreads from the first chapter to the last when the book has at least half as many chapters as the sheet has beats. In a shorter book each chapter takes one beat and the rest stay unplaced.
- The built-in sheets use original wording. A writer can save another sheet in `plot/templates.json`. The board itself is `plot/board.json`.
- Card status is "Not started", "On the page", or "Settled". Color is a short fixed palette. Filters match the point-of-view field and the tags.

## Canon and continuity

- Import reads DOCX and PDF on this computer. Headings and lines that start with "Chapter" or "Part" become chapters. Images are copied into `assets/`.
- Name finding is rules only: repeated capitalized phrases, dialogue tags such as "said", and names that already match an entry. The writer accepts, merges, or rejects each one. Rejections are stored in `continuity/state.json`.
- The wiki is the series bible. An entry records which books mention it. It is not copied per book.
- Continuity has Warning and Proactive modes. Warning lists open contradictions. Proactive adds one plain suggestion and keeps resolved or ignored decisions in that same state file.
- A rewrite compare lists canon names that appear or disappear between a snapshot and the current scene. The same comparison runs on any two texts, including a chapter assembled from its scenes.

## Focus and first run

- Focus is a session, not a file. Drafting and editing stay on the manuscript. Worldbuilding stays on the world desk. The other rail sections do not switch until End Focus, or until the word, page, or timer target is met.
- A page in a focus target is 250 words. The timer counts minutes. The End Focus button is always available.
- Quick capture adds a margin note whose quote is "A stray thought". It does not insert prose into the scene.
- Ending focus reports the words gained and any new name that appears at least three times. Accepting adds character cards. Declining adds nothing.
- Ambience is two quiet sine tones generated in the browser. There are no audio files and no network request.
- The first screen asks one thing: start blank, import a manuscript, or open a Joy project. It never asks about AI. Import reads the file first, shows its chapters, and puts chapter one in place of the empty starter chapter.
- AI is offered where the writer first reaches for it, as three choices: a model on this computer, the writer's own account, or never use AI on this book. In files and code these are still `vault`, `connected` and `sanctuary`, so older projects open unchanged.
- The opening screen appears when a recent project is opened. It shows the first map title, up to three characters, and the last non-empty line of the current scene.
- A repeated unknown name offers a character card. A known place with no pin offers one pin on the first map, or a new map named Places if none exists. Not now dismisses that offer for the session.

## Pioneer AI

- AI settings live in `joy.project.json` under `ai`. Missing `ai` means off, preview on, and not a sanctuary. The format version stays 1. A key never has a field there.
- Classic does not include the pioneer module. The `@joy/ai` import is the stub, and the classic bundle check rejects provider host names.
- A model on this computer (`vault`) calls `127.0.0.1:11434` (Ollama) or `127.0.0.1:1234` (LM Studio). My own AI account (`connected`) calls the writer's own Anthropic, OpenAI, or Gemini account. Tests pass a fake fetch and do not open a socket to those companies.
- Joy sets Ollama's context window for each request, from the length of the text and the limit the model reports. Ollama drops the start of a longer request without saying so, so Joy refuses to send one that does not fit. A larger window uses more memory.
- A reply is only treated as whole when the provider says it finished. Card fills name each part whose reply was cut short.
- Edits from chat use the same suggestions file, cards, and checks as those from the connector. `source` names the model, and is missing on those from the connector. The model answers with find-and-replace passages, never with a whole rewritten scene, so what it does not mention cannot change.
- Chapter summaries live in `.joy/chapter-summaries` with a digest of the chapter they describe and the model that wrote them. Joy never writes one unasked, because it sends the full chapter. An outdated summary is still used, and the model is told it is outdated. A summary that was cut short is not kept. Chapters of up to 1,200 characters are sent whole.
- The connector is a small local MCP server, not a hosted service. It binds to 127.0.0.1 and requires a bearer token. Write tools append `.joy/suggestions.json`. They do not change the scene file.
- The system keychain is used when the desktop pioneer build is running. The browser preview keeps a key in memory for the session only.

## Proofreading

- Grammar is Harper, compiled to WebAssembly, running in a worker on this computer. It adds about 20 MB to the app. The content policy allows `wasm-unsafe-eval` for it, which permits WebAssembly and not JavaScript `eval`.
- Harper's style rules are off, along with the rules that misread fiction. Joy adds a few strict rules for slips Harper misses. `src/data/grammar.ts` holds both lists.
- Inside quotation marks, only slips of the keyboard are marked. A character may say "she don't".
- A capitalised word used three times in a scene, at least once in the middle of a sentence, counts as a name.
- "Ignore here" keeps a number made from the words around the finding, on this computer. It never keeps the text.

## Page design

- Page Design changes the print PDF and the EPUB. A Word file stays in standard manuscript format, because that is what agents ask for.
- The preview is drawn from the same code as the export, so what a writer sees is what prints.
- Layout and drawing share one line grid from `layoutPrint`. They used to work the space out separately, and with a custom page height the last line of a chapter's first page could be lost.
- A page never holds one stranded line of a paragraph at its top or foot, and a white-space scene break at a page edge prints as asterisks.
- Ornaments are drawn paths and not characters, so they print in every typeface.
- A designed ebook sets no fixed text size. The reader's own setting wins.
- A book with no saved design keeps its older page style, read through `designFromInterior`.

## Google Drive

- Joy syncs whole files, compared by SHA-256 against what the last sync saw. Text is never merged, because a wrong merge in prose is hard to notice. When both sides changed a scene, the page here stays and the other text goes to Versions.
- The scope is `drive.file`, so Joy sees only the files it made and the ones the writer chose for the Library. There is no Joy server.
- Library files are chosen on Google's own page in the browser, which gives Joy access to those files alone. A list of the whole Drive inside Joy would need a scope that Google calls restricted, with a security review every year.
- Joy reads a chosen file and never changes it. When it changes in Drive, the Library copy is brought up to date, unless the writer changed that copy too. Then the writer picks, and their own text is kept as a separate note.
- The link to Drive is in the document's front matter, so it travels with the project. It holds the file's id, its time, and a hash of the text that tells whether the copy was changed here.
- What a sync remembers is kept with the app and not in the project. A copied project folder must not think it was synced, or its missing files would be deleted in Drive.
- If the project file is missing in Drive, the sync stops with a message and deletes nothing here.
- A deletion moves a file to Drive's trash. A file deleted elsewhere that is not a scene goes to `.joy/copies` here first.
- Open Yjs state, the index, window state and backup settings stay on each device.
- The sign-in is kept in the password store on Windows and Mac. On Linux and phones it is a file only this user or app can read.

## Encrypted sync

- Encryption is a choice for each project and is off at first. A lost passphrase loses the copy in Drive, and a writer has to accept that knowingly. The files on the device are never encrypted, so a lost passphrase never costs the book itself.
- Each book has one random key. `joy.lock.json` in its Drive folder holds that key twice: sealed by the passphrase and sealed by a recovery code of 160 random bits. Argon2id (64 MiB, 3 rounds) turns either into a key. Joy refuses a lock that asks for far more memory than that.
- Files and their names are sealed with XChaCha20-Poly1305 under a fresh random nonce. A name holds the path and the SHA-256 of the contents, so the sync compares files without fetching them. Each file is bound to its path, so two files cannot be swapped.
- Google still sees how many files there are, their sizes, and when they change. It could also put back an older copy of a file, and Joy would take it as a change from another device.
- A file Joy cannot open stops the sync. Leaving it out would look like the writer had deleted it.
- Turning encryption on or off moves the book to a new folder. The old one goes to Drive's trash only after the new one is whole, and anything another device wrote there meanwhile is kept first. Encrypting files in place would leave the readable versions in Drive's file history.
- A new passphrase seals the same key again, so it does not shut out someone who has the old passphrase and an old copy of the lock. Turning encryption off and on makes a new key.
- The book's key is kept where the sign-in is kept. The passphrase and the recovery code are not kept anywhere.

## The record of how a book was written

- `.joy/record.jsonl` has one JSON object on each line and is only ever added to, so two devices join by keeping every line.
- It never holds a question, a reply, or words from the book. Kinds, counts, scene titles, models and dates are enough to answer a publisher.
- The statement speaks only for the time the record covers, and only for AI used through Joy. It says so, and that it supports the writer's word without proving it.
- A sentence counts as written by AI when at least half its words are new. Sentences under four words are not counted. This is Joy's own measure, not a publisher's.
- The edition without AI keeps the record too. Its screens do not mention AI, but the saved statement does, because that is the question people are asked.

## Contradictions between books

- Descriptions are read by rules that would rather miss one than report a wrong one. A sentence with two characters, an unknown name, or both "his" and "her" is skipped.
- World decides which side is wrong. Without an entry there, the first description in reading order does.
- Hair may turn grey, and near colors such as hazel and brown agree. A change recorded on the character's page is accepted from its scene on.

## Kinds of project

- A kind is one word in `joy.project.json`. A project without it is a novel, and changing it never touches a page, so nobody can lose work by choosing wrong.
- A script is plain paragraphs in Fountain's conventions, so its files still open in any text editor. What a line is comes from its words, and a mark in front (`.`, `@`, `>`, `!`) settles the cases the words don't.
- Script pages hold 54 lines of 12-point Courier. Scene numbers, two people speaking side by side, and locked or colored pages are production work and are left to Final Draft.
- A numbered note stays inside its sentence, so moving the sentence moves the note and the numbers are never wrong.
- A template file is read as something a stranger made: only known parts, with lengths capped and new ids. It never holds the writer's text. There is no Joy gallery, because that would need a server.

## Not chosen

- A single binary that downloads the AI module later. That would be a network feature in the default build.
- Storing the SQLite index in the app config directory. It would not travel with the project and could not be rebuilt from a copied folder without extra path logic.
- Putting front matter fields inside the Yjs document. Sync would then have to merge titles and order as prose.
- Accounts or telemetry. A new project is blank. The sample book opens only when someone asks for it, and its story was written for Joy.
