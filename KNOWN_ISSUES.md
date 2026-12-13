# Known issues

Ranked by severity. Fixed items stay here so the reason is not lost.

## Critical

None open.

## High

None open.

Fixed while hardening:

- A torn `.yjs` sidecar used to throw while the scene opened, so a crash during that write could hide the manuscript. The editor now ignores a sidecar it cannot read and shows the Markdown. Markdown, the sidecar, and margin notes are written to a temporary file and renamed into place, so a crash mid-write keeps the previous file.
- Focus mode's timer incremented a clock and then never looked at it, so a timed sitting did not end. It now ends when the minutes are up.
- The continuity desk read scene text from the moment the project opened. A save now updates that text, so Warning and Proactive see the paragraph just written.

## Medium

- A scene of 120,000 words accepts a character in about a tenth of a second (three characters took 320 ms in the browser, and the save landed in 245 ms). Name matching on that same text with 300 entries took 84 ms. A chapter of a few thousand words does not show this. The stress project keeps 3,000 words in each of 40 scenes.
- The import panel sits at the bottom of the manuscript page.
- Draft cards from chapters keeps its drafts in memory too. Closing the app or opening another project drops drafts not yet accepted.
- Fill from book keeps its review list in memory. Closing the app or opening another project drops cards not yet accepted; run the fill again to get them back.

Fixed:

- Continuity used each scene's order inside its chapter, so a death in a later chapter could be compared as if it had happened first. Scenes are now ranked in reading order: series, then book, then chapter, then the scene.
- There was no Close project control, so leaving a project meant opening the folder again. Settings now has Close project, beside Back up the project. It saves the open scene, then returns to the welcome screen. The folder stays on disk.
- Dragging a node on the family or faction graph snapped back to its saved place if the desk redrawn mid-drag. A node that is still under the pointer keeps that place until the drag ends.
- A beat sheet always landed on the first plot line. The board now has a plot-line menu beside the beat sheet, and the cards land on the line that is chosen.

## Low

- The browser preview (`npm run dev`) keeps the project in memory. A reload drops it. The desktop app writes the folder.
- World tab buttons shift a few pixels when the active tab changes. The pressed tab uses font-weight 500, which makes the label a few pixels wider.
- The opening screen appears when a recent project is opened by its path. Choosing a folder with the Open button skips it.
- The first-run choice of Vault or Connected is stored on this computer and does not connect anything yet.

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
