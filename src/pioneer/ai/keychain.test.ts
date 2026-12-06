import { beforeEach, expect, it, vi } from "vitest";
import { currentKey, holdKey } from "./index";

const invoke = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke }));
vi.mock("@/persistence/api", () => ({ isTauri: () => true }));

beforeEach(() => invoke.mockReset());

it("only uses a Gemini key after confirming it was saved to the desktop keychain", async () => {
  invoke.mockResolvedValueOnce(undefined).mockResolvedValueOnce("verified-key");
  await holdKey("gemini", "verified-key");
  expect(invoke).toHaveBeenNthCalledWith(1, "keychain_set", {
    account: "gemini",
    secret: "verified-key",
  });
  expect(invoke).toHaveBeenNthCalledWith(2, "keychain_get", { account: "gemini" });
  expect(currentKey("gemini")).toBe("verified-key");

  invoke.mockRejectedValueOnce(new Error("credential store is unavailable"));
  await expect(holdKey("gemini", "rejected-key")).rejects.toThrow("unavailable");
  expect(currentKey("gemini")).toBe("verified-key");

  invoke.mockResolvedValueOnce(undefined).mockResolvedValueOnce(null);
  await expect(holdKey("gemini", "missing-key")).rejects.toThrow("could not verify");
  expect(currentKey("gemini")).toBe("verified-key");
});
