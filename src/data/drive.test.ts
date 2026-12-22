import { describe, expect, it } from "vitest";
import { syncedText } from "./drive";

describe("syncedText", () => {
  const now = new Date("2026-12-22T12:00:00Z");
  it("says when the last sync was", () => {
    expect(syncedText("", now)).toBe("Not synced yet.");
    expect(syncedText("2026-12-22T11:59:40Z", now)).toBe("Synced just now.");
    expect(syncedText("2026-12-22T11:59:00Z", now)).toBe("Synced 1 minute ago.");
    expect(syncedText("2026-12-22T11:20:00Z", now)).toBe("Synced 40 minutes ago.");
    expect(syncedText("2026-12-20T11:20:00Z", now)).toContain("2026");
  });
});
