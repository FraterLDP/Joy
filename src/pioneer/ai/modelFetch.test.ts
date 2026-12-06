import { afterEach, describe, expect, it, vi } from "vitest";
import { modelFetch } from "./modelFetch";

const mocks = vi.hoisted(() => ({ desktop: vi.fn(), isTauri: vi.fn() }));
vi.mock("@tauri-apps/plugin-http", () => ({ fetch: mocks.desktop }));
vi.mock("@/persistence/api", () => ({ isTauri: mocks.isTauri }));

afterEach(() => {
  vi.resetAllMocks();
  vi.unstubAllGlobals();
});

describe("model transport", () => {
  it("uses scoped desktop HTTP without redirects or a system proxy for loopback", async () => {
    mocks.isTauri.mockReturnValue(true);
    mocks.desktop.mockResolvedValue(new Response("{}"));
    const controller = new AbortController();
    const result = await modelFetch("http://127.0.0.1:11434/api/chat", {
      method: "POST",
      body: "packet",
      signal: controller.signal,
    });
    expect(result.ok).toBe(true);
    const [request, options] = mocks.desktop.mock.calls[0];
    expect(request.url).toBe("http://127.0.0.1:11434/api/chat");
    expect(await request.text()).toBe("packet");
    expect(options).toMatchObject({ maxRedirections: 0, proxy: { all: { noProxy: "127.0.0.1" } } });
    controller.abort();
    expect(request.signal.aborted).toBe(true);
  });

  it("uses browser fetch only in the web preview", async () => {
    mocks.isTauri.mockReturnValue(false);
    const fetch = vi.fn().mockResolvedValue(new Response("{}"));
    vi.stubGlobal("fetch", fetch);
    await modelFetch("http://127.0.0.1:1234/v1/models");
    expect(fetch).toHaveBeenCalledWith("http://127.0.0.1:1234/v1/models", { redirect: "error" });
    expect(mocks.desktop).not.toHaveBeenCalled();
  });
});
