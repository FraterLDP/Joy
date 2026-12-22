export interface DriveStatus {
  /** False in a build made without Google sign-in. Nothing about Drive is shown then. */
  available: boolean;
  connected: boolean;
  /** This project is kept in Drive. */
  on: boolean;
  /** When the last whole sync ended. Empty before the first. */
  synced: string;
}

export interface DriveReport {
  sent: number;
  received: number;
  changed: boolean;
  again: boolean;
  notices: string[];
}

export interface DriveProject {
  folder: string;
  name: string;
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
