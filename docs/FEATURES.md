# Joy features

Status of the product brief. `[x]` means the behavior is in the app and covered by a test or by the running UI. `[ ]` means it is not built.

## Phase 1 — Foundation

- [x] Tauri 2 shell with a React, TypeScript, and Vite front end
- [x] Zustand for UI and project state
- [x] Tailwind and a small design system: warm paper palette, readable type, light and dark themes
- [x] Left rail with Write, Blank Slate, Plot, World, Library, and Publish (and Brainstorm in Pioneer), able to hide completely
- [x] Create a project folder, open an existing one, and close it from Settings back to the welcome screen. Closing saves the open scene first. The folder stays on disk
- [x] On-disk layout: series, books, chapters, and scenes as Markdown with YAML front matter
- [x] Yjs state saved beside each scene's Markdown
- [x] SQLite search index in the project folder, rebuilt from files, queried through the Tauri SQL plugin
- [x] Find and replace across scenes, with case, whole word, and project, book, or chapter scope. A preview lists the count in each scene and replaces only the checked matches. Each changed scene is snapshotted first, and the Markdown and editor state are written in the same step. The preview list is a plain placeholder.
- [x] Saved collections: named lists of scenes, built by hand or from a search, stored in `.joy/collections.json`. A saved search can be refreshed. Removing a scene from a list does not delete the scene
- [x] Distraction-free TipTap editor with autosave
- [x] The writing bar holds the goal ring, View, Versions, and Focus. View holds the manuscript outline, the whole chapter, split view, and read aloud. Clicking a chapter in the binder opens it as one page
- [x] Read aloud uses the computer's own speech. It speaks the selection, or the open page when nothing is selected. No network and no AI
- [x] Dictate opens the computer's own dictation over the page, on Windows and Mac. The menu says where the voice goes. Joy never uses the microphone itself
- [x] Typewriter scrolling is a setting on this computer. The caret stays near the middle of the writing pane
- [x] Curly quotes, apostrophes, and long dashes as the writer types, on unless turned off in Settings. Pasted text and old pages are left alone
- [x] A thesaurus inside the app: select a word, then Synonyms. Meanings, close words, and opposites, already in the form of the word they replace. From WordNet, no network
- [x] Revision desk: read the book in passes, one question each, and tick off chapters. Each chapter shows what is still waiting: TK, TODO, and [bracketed] marks, margin notes, continuity, empty scenes, and a chapter unlike the others in length or word habits. Clicking one goes to the words. A to-do list sits beside it. Kept in `.joy/revision.json`
- [x] A custom dictionary for the offline spell checker. Words are added in Settings and stored on the project, and the checker leaves them alone
- [x] Offline grammar checking on the scene page and the one-page chapter: repeated words, mixed-up words such as "your" and "you're", and agreement. It is lenient inside quotation marks, and any finding can be ignored where it stands
- [x] American spelling, British spelling, or either, chosen per project
- [x] Binder tree for books, chapters, and scenes
- [x] Delete a scene, chapter, or book into `.joy/trash/` and restore it, notes and snapshots included. Wiki entries, maps, and library documents use the same trash. The list in Settings is a plain placeholder.
- [x] Split a scene at the cursor, merge it with the next scene (a snapshot is kept first, and margin notes stay with the text that still contains their quote), and duplicate a scene or chapter without its snapshots
- [x] Edit a chapter as one document. Each scene starts with a boundary line. A save that cannot find every boundary writes nothing. A changed scene is snapshotted once (`Before chapter edit`), then written with its notes kept. The same hold, replace, and reload path used by import and suggestions covers the chapter editor
- [x] Drag to reorder within a parent and to move onto a new parent of the right kind
- [x] Snapshots and a side-by-side compare
- [x] Split view: the open scene beside another scene or a wiki page, using the same two-column compare layout. Nothing is synced or published
- [x] Word count and a session word goal
- [x] A daily plan: give a book a length and a date, with days off if wanted, and the words left are shared over the writing days left. A missed day is spread over the rest. The goal ring counts today's words, with the last 14 days as bars and the date the current pace would finish. Days follow the writer's own clock. Kept in `.joy/history.json`
- [x] Where you left off: opening a project shows the scene, its last line, the last day written, and what today needs. Continue puts the caret back where it was, on this computer
- [x] Margin notes on a text range
- [x] Optional scene synopsis, status, and labels in front matter. Older files still open, and the format version stays 1. A chapter synopsis is a planning note: export leaves it out unless "Print chapter synopses" is ticked in Publish. Search includes these fields. The margin list is a plain placeholder.
- [x] Manuscript outline: each chapter and scene with its synopsis, word count, status, and labels, plus totals. Click to open, write a synopsis in place, and drag or use the keyboard to reorder
- [x] Settings with a toggle for every module, in six groups: Writing, This project, Desks, Import and backup, AI or suggestions when there are any, and Help
- [x] A sample book to try, from the welcome screen: scenes, margin notes, a plot board, people, a place and a Library page. The story was written for Joy
- [x] A dated record of how a project was written, in both editions: what AI was asked for and with which model, what was accepted, replies copied, and words imported. It holds no text from the book. Settings, under This project, shows it and saves it as a statement to sign, with what the record cannot show
- [x] A suggestion that writes a whole sentence, or a whole scene, says so before it is accepted
- [x] Report a problem writes a short report to copy, with what the writer typed and facts about the app. Joy sends nothing, and nothing from a book is in it
- [x] Pictures in a Word file come in with the manuscript and are kept with the project. One that cannot be read is left out, and Joy says how many. A picture missing from an editor's returned file stays in the book
- [x] Export a book as Markdown, DOCX, EPUB, or PDF, with local compile presets (standard manuscript, ebook, print trim) and optional dedication, copyright, acknowledgments, and about-the-author pages. Choices live in `.joy/compile.json`. The binder has no part level, so a chapter titled Part stays a chapter
- [x] EPUB 3 for Kindle and other ebook stores: a title page, copyright, dedication, a contents document, one file per chapter, then acknowledgments, also by, and about the author when those pages have text. Scene breaks stay inside the chapter. No MOBI and no upload
- [x] Print-ready PDF when a trim is chosen: 5×8, 5.25×8, 5.5×8.5, 6×9, or a custom size. Inside margin follows KDP's page-count table, with optional 0.125 in bleed. Chapters start on a right-hand page. Page numbers and running headers stay off chapter openings and blank pages. The chosen book font is embedded. Nothing is uploaded
- [x] Publish desk: choose what the book is for (agent or editor, ebook, paperback), see the first pages as they will look, check, and export
- [x] Check before export: straight quotes, double spaces, empty chapters and scenes, missing titles, a very long paragraph, images under 300 dpi or with an unknown size, and a missing copyright page. A plain checklist for KDP print, Kindle, and Apple, Kobo, and Google Play. Fix quotes and double spaces in one step, and undo it
- [x] Books saved with the older page styles (Plain, Novel, Compact, Large print) keep their pages until a design is chosen
- [x] Body and heading fonts for the print PDF and the EPUB. The default body is Literata and the default headings are Source Sans 3. DejaVu Sans Mono stays available as a proof face. The manuscript page (no trim) stays monospace. Faces are stored in the app
- [x] The writing page can use one of those same faces, or stay on Newsreader. The choice and an optional size live on this computer, not in the book. Other screens stay as they are
- [x] A cover size for a paperback: spine width and the full wrap, in inches, millimetres, and pixels at 300 dpi, from KDP's published paper factors. The page count can be typed or taken from the print PDF. A plain guide PDF can be saved. Nothing is uploaded
- [x] A style report for a book: often-used words, repeated phrases, -ly adverbs, filter words, very long sentences, the share of dialogue, and a Flesch-Kincaid score, for each chapter and for the whole book. It only counts. Nothing is rewritten, and nothing leaves the computer
- [x] Export the project folder as a zip
- [x] A new project can start from a Scrivener project, version 2 or 3, picked as it is or zipped: chapters, scenes, italics, synopses, statuses, labels, comments, footnotes, and document notes. Research goes to the Library, and pages in folders called Characters or Places go to World. Joy lists what it cannot hold, such as pictures, and never writes to the Scrivener project
- [x] Library documents from Google Drive: Google Docs, Word, PDF, Markdown, and text files, chosen on Google's own page and kept up to date. Joy never changes the original. Needs a build with a Google client, and has been tested only against a stand-in for Google
- [x] A Word file back from an editor is reviewed one edit at a time, tracked or not, with who made it. Taken edits go into the scene and the old text stays as a snapshot. Word comments become margin notes on the words they point at, and margin notes can go out as Word comments (off unless ticked in Publish)
- [x] Pictures in a scene: paste, drop, or View, Add a picture. They live in the project's assets folder, print at up to the page width, and go into EPUB, print PDF, Word, and the reader copy. A manuscript PDF says where each one goes. Photos from a phone are stored without the place they were taken
- [x] Blurb, synopsis, and query letter pages in Publish, with the questions each one answers and the usual length
- [x] A copy for beta readers: one HTML file that opens in a browser, loads nothing, and calls nothing. Readers comment on any paragraph, answer the writer's questions, and send back a small file. Joy puts the comments in the margins on the words they are about, with who said it, and never twice. On an iPhone the file can be read but not commented on
- [x] Two computers, one synced folder: Joy says when the project is open elsewhere, and reads the book again when the writer comes back to the window. Unsaved words are never replaced. Joy has no server of its own, so the folder is synced by Dropbox, OneDrive, or iCloud
- [x] Automatic local zip backups when a project opens and closes, on unless turned off, into a chosen folder or the folder beside the project. Joy keeps the last ten and the last one of each of the 14 most recent days, and skips a backup when nothing changed. Any backup can be restored as a second project, from Settings or the welcome screen
- [x] Every project file is written beside the old one, flushed to disk, and swapped in, so a crash cannot leave half a file. A side file that cannot be read is copied aside before it is replaced
- [x] A second copy of a page left by Dropbox, OneDrive, or iCloud never stops a project from opening. Its words go into the scene's Versions, the file moves to `.joy/copies`, and Joy says so. A page that cannot be read is named
- [x] Classic and pioneer build targets, with the AI module only on pioneer. Classic shows nothing about AI
- [x] Vitest and `cargo test` for the data layer
- [x] ESLint and Prettier

## Phase 2 — World

- [x] Wiki of canon entries
- [x] Type-specific templates (character, place, faction, item, creature, culture, religion, magic system, event, lore, custom)
- [x] Custom templates
- [x] Auto-linking of names and aliases in the manuscript and in entries
- [x] Backlinks ("mentioned in") on every entry
- [x] Image maps with pins, layers, regions, and labels
- [x] Pins linked to entries. A place in the wiki can be pinned on the first map, or on a new map named Places, from the entry itself
- [x] Maps inside maps
- [x] Timelines with a custom calendar
- [x] Timeline events linked to entries and map locations
- [x] Chronicle view that pans the map as the timeline moves
- [x] Family trees and faction webs (React Flow). A node keeps its place if the desk redraws while it is being dragged
- [x] Secret and spoiler flags, hidden in a reader preview
- [x] Procedural map draft from places in canon, still editable

## Phase 3 — Plot

- [x] One set of plot cards in four views: Timeline (chapters across, plot lines down), Board (columns by chapter, status, or plot line), Mind map (bubbles anywhere, joined by labeled lines), and Outline. A Series table appears when there is more than one book
- [x] Cards with POV, goal, conflict, status, and custom fields
- [x] Drag-and-drop cards, color coding, a search across everything on a card, and a plot line filter
- [x] Beat templates: Hero's Journey, Three Act, a save-the-cat style sheet, Seven Point, Five movements, Circle of change, Question and answer, Two people, Road out and back, A person changes, and user-defined templates, in original wording. The Beat sheets menu adds the beats to the plot line chosen in it, spread across the chapters, which starts as the first line
- [x] A character page lists every scene that character appears in, in reading order, from name mentions and from progressions pinned to a scene
- [x] Outline view generated from the board
- [x] Series view across books
- [x] Add a card with New card, from any square or column, by double-clicking the mind map, or by pulling the dot on a bubble into empty space. The card opens in a side panel with its title selected. Drag cards between places and into order, or use Move earlier, Move later, and the menus in the panel. Undo steps back through every change
- [x] Plot lines: click a name to rename it; the ⋯ menu changes the color or deletes the line. A line with cards asks first and moves its cards to the first other line in the same chapters. The last line cannot be deleted
- [x] An empty plot says what a card is and how to start

## Phase 4 — Canon engine and continuity

- [x] Import DOCX, PDF, TXT, Markdown, and images
- [x] Split an imported manuscript into chapters by headings. The count says "1 chapter" or "2 chapters"
- [x] Rules-based extraction with no AI: candidate names, aliases, facts from typed fields
- [x] Split an imported manuscript into chapters by headings
- [x] Rules-based extraction with no AI: candidate names, aliases, places (prepositions, land words, a small gazetteer), who appears in each scene, and who appears together. One-off names are left out. Hope, God, and Sunday are left out, and the writer can add words to that stop-list. Suggestions, with a mention count and a sample sentence, wait in the Fill from book review list until the writer accepts, edits, merges, or rejects them. Accepting a shared appearance can add a bond on the Appears-with graph. Plot is not summarized by these rules
- [x] Review screen to accept, merge, or reject entities
- [x] Fill from book (World desk): rescan the chapters already in the project, one book or every book, without uploading again. Name cards land in a review list with a type picker, the chapter each name first shows up in, and Accept, Edit, Merge, Reject, and Accept all of a type
- [x] Set-aside names: names rejected in Import or Fill from book are listed with Restore and Restore all
- [x] Import's Accept lets the writer pick the entry type instead of always making a character
- [x] Living series bible shared across the books in a series
- [x] Continuity checker, Warning mode: flag contradictions inline and in a panel
- [x] Continuity desk under World: contradictions across every book in the project, each with the two passages next to each other and a button that goes to the words. It reads eye color, hair color and handedness from the prose and from World, with plain rules and no AI. It can show only contradictions between books, and what was set aside can be brought back
- [x] Continuity checker, Proactive mode: suggest fixes and keep open decisions
- [x] Starter rules: conflicting attributes, a character appearing after their death, events out of order, a place spelled two ways, a progression contradicted by a later scene. "Later" follows the book: series, then book, then chapter, then the scene inside that chapter
- [x] Rewrite compare: canon changes between two versions of a book or chapter
- [x] Starter rules: conflicting attributes, a character appearing after their death, events out of order, a place spelled two ways, a progression contradicted by a later scene
- [x] Rewrite compare: canon changes between two versions of a book or chapter, and open continuity conflicts that touch the newer scene are listed beside the diff

## Phase 5 — Focus mode, first run, opening screen

- [x] Focus mode for drafting, editing, or worldbuilding, with other areas locked until exit. Drafting and editing show only the page and one quiet line
- [x] End focus by word count, page count, timer, or an End Focus button
- [x] Quick-capture margin note inside focus mode
- [x] On exit, show what changed and offer to log new facts to the bible
- [x] Optional ambience from original or properly licensed audio only
- [x] First screen: start blank, import a manuscript (with its chapters shown before anything is made), or open a Joy project
- [x] AI is never asked about at first run. The first time a writer opens chat, they choose a model on this computer, their own account, or never using AI on this book
- [x] Opening screen for an existing project: the map, key characters, and the last line written
- [x] Gentle unlocks: offer a character card when a new name repeats, offer to pin a place when it is mentioned

## Phase 6 — Pioneer AI

- [x] Classic build has no AI client. Pioneer keeps AI off until the writer turns it on for that project
- [x] A preview of the text and canon that would be sent, with Send and Cancel. The preview can be turned off
- [x] Never use AI seals a project against AI, with no override. A chapter can be sealed on its own from Settings, under AI. Chat, fill, plot drafts, and any other send that would include that chapter are blocked in the request itself, not only in the button
- [x] API keys go to the operating system keychain, not the project, logs, or exports
- [x] Where AI runs: Off, On this computer (Ollama or LM Studio), My own AI account (the writer's own Anthropic, OpenAI, or Gemini key). Only hosts that fit the switch are offered
- [x] Look for models lists what a host has, so a name need not be typed. Test the model sends one line with none of the project in it
- [x] Chat replies appear as they are written, except on a ChatGPT plan. Stop keeps what was written. A reply that was cut short says so and can be continued
- [x] Suggest edits, in the chat beside the page: the model proposes changes to the open scene, or to the selected passage. Each is shown as struck and added words and changes nothing until it is accepted. Accepting keeps a snapshot. Changes whose passage cannot be found exactly once are left out and counted
- [x] Chapter summaries for questions about a whole book or series. The chosen model writes one per chapter on request, after a preview, with progress and Stop. A summary is kept until its chapter changes, and then the writer is offered an update. Chapters without one are sent as their opening, middle, and end, and labelled that way. Sealed chapters are never read
- [x] Local connector on 127.0.0.1 with a token. Read tools for chapters, canon, timelines, the beat sheet, and continuity notes. Writes are suggestions, off until allowed
- [x] Ask the bible, continuity questions, brainstorm prompts, margin notes, and a focus wrap-up. None of them edit the manuscript
- [x] The writer can limit which books and chapters the model sees
- [x] AI card fill (Fill from book): the model reads the chosen book chapter by chapter (long chapters in parts sized for the model) and proposes cards for every entry type the templates define, with aliases, filled fields, a short summary, and the chapter each fact came from. Cards that share a name or alias are merged across chapters. A card that names an existing entry is offered as an update that only fills empty fields and adds names, so nothing the writer wrote is replaced. One send preview covers the run: requests, chapters, parts, a token estimate, the instructions, and the first part. Progress shows while it runs, Stop ends it and keeps what was found, and nothing reaches the canon until the writer accepts it. Unaccepted cards stay in the project folder and come back when that project is opened again. Respects Sanctuary, the privacy switch, and the books, chapters, and entries the model may see. Secret entries are not sent
- [x] Draft cards from chapters (Plot desk): the model reads the book on the board one chapter at a time and proposes plot cards with a title, point of view, goal, conflict, tags, the chapter, and a plot line. A card names an existing plot line or suggests a new one, which is only made if the writer accepts that card. Cards already on the board in that chapter are not offered again. Same send preview, progress, Stop, and gates as AI card fill. Only chapter text and plot line names are sent, no canon. Nothing lands on the board until the writer accepts it, and the manuscript is never changed. Unaccepted drafts stay in the project folder and come back when that project is opened again. Classic has no button and no AI
- [ ] Speech-to-text and handwriting import. Not part of this pass
- [ ] Character interviews as a separate desk. Brainstorm covers character, plot, and what-if questions

## Blank Slate

- [x] Its own icon in the rail, not a series. A plain free-writing page with no AI while typing, a live word count, and an optional sprint timer (5, 10, 15, or 25 minutes) that records the words written
- [x] New idea button (Ctrl or Cmd + Enter) drops a marker line, so one sitting can hold several ideas. The ideas in a session are listed under the page
- [x] Every session is kept as a dated page under `slate/sessions/`, searchable from the session list, with stars on good passages. Empty sessions are not saved. Delete asks first
- [x] Idea bank: bank a piece or a starred passage by hand, add an idea from scratch, edit, drop, search, and filter by not placed or sent
- [x] Send to a book in one click: as a draft scene (in a chosen chapter, or a new chapter called From Blank Slate), a plot card, or a canon card. The idea is copied; the session is never changed
- [x] Pull it apart (Pioneer): the model splits a session into ideas, which land in the idea bank. Same send preview, Stop, and gates as the other AI desks: Never use AI and AI off block it, and the model never edits the session or a book. Classic has no button and no AI

## Kinds of project

- [x] Novel or series, memoir, nonfiction, short stories, or script, chosen when a project starts and changed in Settings. Each has its own names for the parts of a book, beat sheets, World entry types, and pages to sell it with
- [x] Scripts: the page is laid out as you type, with Tab or a bar to say what a line is. Out as PDF script pages, Final Draft and Fountain, and in from Final Draft and Fountain
- [x] Numbered notes for sources, written in the sentence as `^[Smith, p. 4.]`: footnotes in Word, a linked Notes page in the ebook, a Notes section in print
- [x] One story of a collection sent out alone, with its own title page
- [x] Templates in one file: beat sheets, World entry types and a page design, saved from one project and opened in another

## Page design

- [x] Page Design, a step before Publish: six looks to start from, then the page size, margins, fonts, sizes, line spacing, chapter openings, drop caps, chapter numbers, scene breaks, headers, page numbers, a contents page, and front and back pages
- [x] A live view of facing pages as they will print, with a jump to any chapter, and a view of the ebook

## Phone and Google Drive

- [x] A phone app of the classic edition for Android and iPhone: Write, Book, World, Search and More. See [MOBILE.md](MOBILE.md)
- [x] Google Drive sync, off until the writer connects an account and turns it on for a project. It runs when a project opens, after a pause in writing, on return to the app, every five minutes, and at close
- [x] A scene written on two devices before they sync keeps both texts: one on the page and one in Versions
- [x] Open from Google Drive on the welcome screen, to carry on with a book on another device
- [x] Encrypted sync, a choice for each project: Google keeps files and file names it cannot read. The book opens with a passphrase typed once on each device, or with a recovery code. The passphrase can be changed, and encryption can be turned off again

## Explicitly out of scope

- [ ] Joy accounts, servers, co-writing, payments
- [ ] Social features: likes, followers, streaks, badges, gamification
- [ ] Telemetry or analytics

The file format and the Yjs sidecar are the hooks a later co-writing design will use. It is not a feature yet.
