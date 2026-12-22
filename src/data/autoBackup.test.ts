import { describe, expect, it } from "vitest";
import { memoryApi } from "@/persistence/memory";
import { normalizeAutoBackup } from "./autoBackup";

describe("automatic backups", () => {
  it("is on until the writer turns it off, and clamps how many to keep", () => {
    expect(normalizeAutoBackup(null)).toEqual({ when: "both", folder: "", keep: 10 });
    expect(normalizeAutoBackup({ when: "close", folder: "  /tmp/kept  ", keep: 0 })).toEqual({
      when: "close",
      folder: "/tmp/kept",
      keep: 1,
    });
    expect(normalizeAutoBackup({ when: "open", folder: "", keep: 80 }).keep).toBe(50);
  });

  it("zips only on the moment the writer chose", async () => {
    const opened = await memoryApi.createProject("/memory", `Backup ${crypto.randomUUID()}`);
    expect(await memoryApi.readAutoBackup(opened.path)).toEqual({
      when: "both",
      folder: "",
      keep: 10,
    });
    await memoryApi.writeAutoBackup(opened.path, { when: "off", folder: "", keep: 2 });
    expect(await memoryApi.runAutoBackup(opened.path, "open")).toBeNull();
    await memoryApi.writeAutoBackup(opened.path, { when: "open", folder: "/kept", keep: 2 });
    expect(await memoryApi.runAutoBackup(opened.path, "close")).toBeNull();
    const first = await memoryApi.runAutoBackup(opened.path, "open");
    const second = await memoryApi.runAutoBackup(opened.path, "open");
    const third = await memoryApi.runAutoBackup(opened.path, "open");
    expect(first).toContain("/kept/");
    expect(second).toContain("/kept/");
    expect(third).toContain("/kept/");
    expect(first).not.toBe(third);
  });
});
