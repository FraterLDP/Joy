import { isTauri } from "@/persistence/api";

export const modelFetch: typeof fetch = async (input, init) => {
  if (!isTauri()) return fetch(input, { ...init, redirect: "error" });
  const { fetch: desktopFetch } = await import("@tauri-apps/plugin-http");
  const request = new Request(input, init);
  const loopback = new URL(request.url).hostname === "127.0.0.1";
  try {
    return await desktopFetch(request, {
      maxRedirections: 0,
      connectTimeout: 10_000,
      // An explicit proxy overrides the system proxy. Bypass it for the only loopback host we use.
      proxy: loopback ? { all: { url: "http://127.0.0.1", noProxy: "127.0.0.1" } } : undefined,
    });
  } catch (error) {
    request.signal.throwIfAborted();
    throw new TypeError("The model connection failed.", { cause: error });
  }
};
