export interface AutoBackupSettings {
  when: "off" | "open" | "close" | "both";
  folder: string;
  keep: number;
}

export interface BackupFile {
  path: string;
  /** When it was made, as an ISO time. */
  saved: string;
  bytes: number;
}

/** Backups are on until the writer turns them off. Keep in step with backup.rs. */
export function normalizeAutoBackup(
  input: Partial<AutoBackupSettings> | null | undefined,
): AutoBackupSettings {
  const when =
    input?.when === "off" || input?.when === "open" || input?.when === "close"
      ? input.when
      : "both";
  const raw = Number(input?.keep ?? 10);
  const keep = Math.min(50, Math.max(1, Number.isFinite(raw) ? Math.round(raw) : 10));
  return { when, folder: (input?.folder ?? "").trim(), keep };
}
