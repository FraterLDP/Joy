export interface DriveStatus {
  /** False in a build made without Google sign-in. Nothing about Drive is shown then. */
  available: boolean;
  connected: boolean;
  /** This project is kept in Drive. */
  on: boolean;
  /** When the last whole sync ended. Empty before the first. */
  synced: string;
  /** Google keeps this project as files it cannot read. */
  encrypted: boolean;
  /** This device needs the passphrase before it can sync. */
  locked: boolean;
  /** The folder the project is moving out of is still in Drive. */
  moving: boolean;
}

/** The same as `SHORTEST` in `src-tauri/src/drive/lock.rs`. */
export const SHORTEST_PASSPHRASE = 12;

/** What is wrong with a new passphrase, or nothing. */
export function passphraseTrouble(first: string, second: string): string {
  if ([...first].length < SHORTEST_PASSPHRASE)
    return `Use at least ${SHORTEST_PASSPHRASE} characters. Four or five unrelated words are easy to remember and hard to guess.`;
  if (first !== second) return "The two are not the same. Type them again.";
  return "";
}

export interface DriveReport {
  sent: number;
  received: number;
  changed: boolean;
  again: boolean;
  notices: string[];
}

/** What a writer chose on Google's own page, and the account it is in. */
export interface DrivePicked {
  account: string;
  files: string[];
}

export interface DrivePaper {
  /** Its ending says how to read it. A Google Doc comes as a Word file. */
  fileName: string;
  changed: string;
  base64: string;
}

export interface DriveProject {
  folder: string;
  name: string;
  /** It opens with a passphrase. */
  locked: boolean;
}

export function syncedText(synced: string, now: Date): string {
  if (!synced) return "Not synced yet.";
  const minutes = Math.floor((now.getTime() - new Date(synced).getTime()) / 60_000);
  if (minutes < 1) return "Synced just now.";
  if (minutes < 60) return `Synced ${minutes} ${minutes === 1 ? "minute" : "minutes"} ago.`;
  const time = new Date(synced).toLocaleString(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  });
  return `Synced ${time}.`;
}
