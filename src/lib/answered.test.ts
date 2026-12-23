import { afterEach, expect, it, vi } from "vitest";
import { answered } from "./answered";

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

it("asks once when the answer comes", async () => {
  vi.useFakeTimers();
  const ask = vi.fn(() => Promise.resolve("here"));
  await expect(answered(ask)).resolves.toBe("here");
  await vi.advanceTimersByTimeAsync(60_000);
  expect(ask).toHaveBeenCalledTimes(1);
});

it("asks again when the first question is lost", async () => {
  vi.useFakeTimers();
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  const ask = vi
    .fn<() => Promise<string>>()
    .mockReturnValueOnce(new Promise(() => undefined))
    .mockResolvedValue("here");
  const answer = answered(ask);
  await vi.advanceTimersByTimeAsync(3000);
  await expect(answer).resolves.toBe("here");
  expect(ask).toHaveBeenCalledTimes(2);
});

it("passes on an error at once", async () => {
  const ask = vi.fn(() => Promise.reject(new Error("no")));
  await expect(answered(ask)).rejects.toThrow("no");
  expect(ask).toHaveBeenCalledTimes(1);
});
