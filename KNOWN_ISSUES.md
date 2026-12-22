# Known issues

Ranked by severity. Fixed items stay here so the reason is not lost.

## Critical

None open.

## High

None open.

Fixed while hardening:

- A conflicted copy from Dropbox or OneDrive made the whole project refuse to open ("Two files share the id"), and stopped saves if it arrived mid-session. The page Joy named is now used, and the copy's words are kept in Versions.
- Word files and the manuscript PDF printed `*italics*` with the asterisks, and every format printed `&` as `&amp;`. One reader now feeds every export.
- A chapter synopsis was printed inside the exported book.
- The desktop window could not be closed while a project was open. Joy listens for the close so it can back up first, and that needs the `core:window:allow-destroy` permission, which neither edition had. Closing now saves the open scene, a pending wiki or Library page, and Blank Slate, then backs up. A failed backup does not hold the window open. A failed save does, once, with the reason on screen.
- A scene's Markdown changed by another program was ignored and then written over as soon as the scene was opened. The changed file now wins, and Joy's earlier text is kept in Versions. If the file changes while its scene is open, the text on screen is saved and the other text is kept in Versions. Opening a scene no longer writes it.
- A torn `.yjs` sidecar used to throw while the scene opened, so a crash during that write could hide the manuscript. The editor now ignores a sidecar it cannot read and shows the Markdown. Markdown, the sidecar, and margin notes are written to a temporary file and renamed into place, so a crash mid-write keeps the previous file.
- Focus mode's timer incremented a clock and then never looked at it, so a timed sitting did not end. It now ends when the minutes are up.
- The continuity desk read scene text from the moment the project opened. A save now updates that text, so Warning and Proactive see the paragraph just written.

## Medium

- A scene of 120,000 words accepts a character in about a tenth of a second (three characters took 320 ms in the browser, and the save landed in 245 ms). Name matching on that same text with 300 entries took 84 ms. A chapter of a few thousand words does not show this. The stress project keeps 3,000 words in each of 40 scenes.
- The import panel sits at the bottom of the manuscript page.
- Grammar knows a list of common verbs after "children", "men", "women" and "people", not every verb. Other plurals are checked only with "was".
- A script has no dual dialogue and no scene numbers. A Final Draft or Fountain file that uses them imports with the lines in order.
- A beta reader's copy shows a numbered note as it was typed, `^[like this]`.
- The continuity check skips a description when it is not sure whose it is, such as "Her eyes were green." in a sentence with no name.

Fixed:

- Continuity used each scene's order inside its chapter, so a death in a later chapter could be compared as if it had happened first. Scenes are now ranked in reading order: series, then book, then chapter, then the scene.
- There was no Close project control, so leaving a project meant opening the folder again. Settings now has Close project, beside Back up the project. It saves the open scene, then returns to the welcome screen. The folder stays on disk.
- Dragging a node on the family or faction graph snapped back to its saved place if the desk redrawn mid-drag. A node that is still under the pointer keeps that place until the drag ends.
- A beat sheet always landed on the first plot line. The Beat sheets menu now asks which plot line, and the cards land on the line that is chosen.

## Low

- The binder has no part level. Compile treats every chapter the same, including one whose title starts with Part.
- The browser preview (`npm run dev`) keeps the project in memory. A reload drops it. The desktop app writes the folder.
- World tab buttons shift a few pixels when the active tab changes. The pressed tab uses font-weight 500, which makes the label a few pixels wider.
- The opening screen appears when a recent project is opened by its path. Choosing a folder with the Open button skips it.
  Fixed:

- The Publish preview draws the first few chapters only, so its page count is not the book's. The ebook and Word previews show a plain page, because those files reflow in each reader.

Fixed:

- Import said "Found 1 chapters." The count now says "1 chapter" or "2 chapters."

## Stress timings

Measured on this machine while hardening.

| Check                                                    | Result     |
| -------------------------------------------------------- | ---------- |
| Save one 3,000-word scene to disk                        | under 1 ms |
| Reopen 40 chapters (120,000 words) and 300 canon entries | 19 ms      |
| Name scan of 120,000 words against 300 entries           | 84 ms      |
| Paste 120,000 words into the editor                      | 226 ms     |
| Three characters typed into that scene                   | 320 ms     |
| Autosave after those characters                          | 245 ms     |
