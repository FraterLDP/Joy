export interface AutoBackupSettings {
  when: "off" | "open" | "close";
  folder: string;
  keep: number;
}

export function normalizeAutoBackup(
  input: Partial<AutoBackupSettings> | null | undefined,
): AutoBackupSettings {
  const when = input?.when === "open" || input?.when === "close" ? input.when : "off";
  const raw = Number(input?.keep);
  const keep = Math.min(50, Math.max(1, Number.isFinite(raw) ? Math.round(raw) : 5));
  return { when, folder: (input?.folder ?? "").trim(), keep };
}
