# Joy features

Status of the product brief. `[x]` means the behavior is in the app and covered by a test or by the running UI. `[ ]` means it is not built.

## Phase 1 — Foundation

- [x] Tauri 2 shell with a React, TypeScript, and Vite front end
- [x] Zustand for UI and project state
- [x] Tailwind and a small design system: warm paper palette, readable type, light and dark themes
- [x] Left rail with Composition, Plot, World, and Brainstorm, able to hide completely
- [x] Create a project folder and open an existing one
- [x] On-disk layout: series, books, chapters, and scenes as Markdown with YAML front matter
- [x] Yjs state saved beside each scene's Markdown
- [x] SQLite search index in the project folder, rebuilt from files, queried through the Tauri SQL plugin
- [x] Distraction-free TipTap editor with autosave
- [x] Binder tree for books, chapters, and scenes
- [x] Drag to reorder within a parent and to move onto a new parent of the right kind
- [x] Snapshots and a side-by-side compare
- [x] Word count and a session word goal
- [x] Margin notes on a text range
- [x] Settings with a toggle for every module
- [x] Export a book as Markdown and as DOCX
- [x] Export the project folder as a zip
- [x] Classic and pioneer build targets, with the AI module and network permission only on pioneer
- [x] Vitest and `cargo test` for the data layer
- [x] ESLint and Prettier

## Phase 2 — World

- [x] Wiki of canon entries
- [x] Type-specific templates (character, place, faction, item, creature, culture, religion, magic system, event, lore, custom)
- [x] Custom templates
- [x] Auto-linking of names and aliases in the manuscript and in entries
- [x] Backlinks ("mentioned in") on every entry
- [x] Image maps with pins, layers, regions, and labels
- [x] Pins linked to entries
- [x] Maps inside maps
- [x] Timelines with a custom calendar
- [x] Timeline events linked to entries and map locations
- [x] Chronicle view that pans the map as the timeline moves
- [x] Family trees and faction webs (React Flow)
- [x] Secret and spoiler flags, hidden in a reader preview
- [x] Procedural map draft from places in canon, still editable

## Phase 3 — Plot

- [x] Scene board with plotline rows and chapter or beat columns
- [x] Cards with POV, goal, conflict, status, and custom fields
- [x] Drag-and-drop cards, color coding, filters by character, place, or tag
- [x] Beat templates: Hero's Journey, Three Act, a save-the-cat style sheet, Seven Point, and user-defined templates, in original wording
- [x] Outline view generated from the board
- [x] Series view across books

## Phase 4 — Canon engine and continuity

- [ ] Import DOCX, PDF, TXT, Markdown, and images
- [ ] Split an imported manuscript into chapters by headings
- [ ] Rules-based extraction with no AI: candidate names, aliases, facts from typed fields
- [ ] Review screen to accept, merge, or reject entities
- [ ] Living series bible shared across the books in a series
- [ ] Continuity checker, Warning mode: flag contradictions inline and in a panel
- [ ] Continuity checker, Proactive mode: suggest fixes and keep open decisions
- [ ] Starter rules: conflicting attributes, a character appearing after their death, events out of order, a place spelled two ways, a progression contradicted by a later scene
- [ ] Rewrite compare: canon changes between two versions of a book or chapter

## Phase 5 — Focus mode, first run, opening screen

- [ ] Focus mode for drafting, editing, or worldbuilding, with other areas locked until exit
- [ ] End focus by word count, page count, timer, or an End Focus button
- [ ] Quick-capture margin note inside focus mode
- [ ] On exit, show what changed and offer to log new facts to the bible
- [ ] Optional ambience from original or properly licensed audio only
- [ ] First-run wizard: blank slate or import
- [ ] First-run choice of AI off, Vault, or Connected, and the choice can be skipped
- [ ] Opening screen for an existing project: the map, key characters, and the last line written
- [ ] Gentle unlocks: offer a character card when a new name repeats, offer to pin a place when it is mentioned

## Phase 6 — Pioneer AI

- [ ] Provider interface: local (Ollama or LM Studio), user-supplied API key in the OS keychain, and MCP
- [ ] Bundled local MCP server (official TypeScript SDK, stdio) for Claude Desktop
- [ ] Read tools: `search_canon`, `get_entry`, `get_scene`, `get_outline`, `list_continuity_issues`
- [ ] Write tools return proposals only: `propose_canon_update`, `propose_note`
- [ ] Brainstorm chat with project context
- [ ] Character interviews, writer's block prompts, speech-to-text, handwriting import with a review step
- [ ] AI-assisted extraction and continuity suggestions feeding Phase 4
- [ ] Privacy screen in plain words for each provider, linking to that provider's own privacy settings

## Explicitly out of scope

- [ ] Accounts, servers, cloud sync, co-writing, phone apps, payments
- [ ] Social features: likes, followers, streaks, badges, gamification
- [ ] Telemetry or analytics

The file format and the Yjs sidecar are the hooks those later sync and co-writing designs will use. They are not features yet.
