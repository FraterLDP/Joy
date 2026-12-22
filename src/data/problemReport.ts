/** What Joy knows about itself. Nothing here comes from a project. */
export interface AppFacts {
  version: string;
  edition: "classic" | "pioneer";
  /** What the window says about the computer it runs on. */
  system: string;
  window: string;
  online: boolean;
}

/**
 * The words a writer can send with a problem. It takes only facts about the app and what the
 * writer typed, so no title, folder, message or sentence from a book can get in.
 */
export function problemReport(what: string, facts: AppFacts): string {
  return [
    "Joy problem report",
    "",
    "What happened:",
    what.trim() || "(not filled in)",
    "",
    `Joy ${facts.version}, ${facts.edition === "pioneer" ? "Pioneer edition" : "classic edition"}`,
    `System: ${facts.system}`,
    `Window: ${facts.window}`,
    `Online: ${facts.online ? "yes" : "no"}`,
  ].join("\n");
}
