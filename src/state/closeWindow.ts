import { projectApi } from "@/persistence/api";
import { syncBeforeClosing } from "@/state/drive";
import { flushEditor, flushPending } from "@/state/editorBridge";
import { leaveProject } from "@/state/otherComputers";
import { settleSaves, useProject } from "@/state/project";
import { useSlate } from "@/state/slate";

const NOT_SAVED =
  "Joy could not save your last change. Close the window again to leave without it.";

let warned = false;

/**
 * Saves what was typed, then says whether the window may close. A change that cannot be
 * saved keeps the window open once, with the reason on screen. The next close goes through,
 * so a failed save or backup never traps the writer.
 */
export async function prepareToClose(): Promise<boolean> {
  const opened = useProject.getState().opened;
  if (!opened) return true;
  let saved = true;
  try {
    await flushEditor();
    await settleSaves();
    await flushPending();
    await useSlate.getState().flush();
    saved =
      useProject.getState().saveState === "saved" &&
      Object.keys(useSlate.getState().pending).length === 0;
  } catch {
    saved = false;
  }
  if (!saved && !warned) {
    warned = true;
    const reason = useProject.getState().error ?? useSlate.getState().error;
    useProject.setState({ error: reason ? `${NOT_SAVED} ${reason}` : NOT_SAVED });
    return false;
  }
  warned = false;
  try {
    await (await projectApi()).runAutoBackup(opened.path, "close");
  } catch {
    // The book is saved. A backup folder that is missing must not hold the window open.
  }
  await syncBeforeClosing();
  await leaveProject(opened.path);
  return true;
}
