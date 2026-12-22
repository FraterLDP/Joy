import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

function filesUnder(dir: string, acc: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name === "target" || name === "dist" || name === "pioneer")
      continue;
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) filesUnder(full, acc);
    else if (/\.(ts|tsx|rs|mjs|js|css)$/.test(name) && !name.endsWith(".test.ts")) acc.push(full);
  }
  return acc;
}

const NETWORK = [
  /\bfetch\s*\(/,
  /XMLHttpRequest/,
  /new\s+WebSocket\b/,
  /navigator\.sendBeacon/,
  /https?:\/\/(?!www\.w3\.org\/|www\.idpf\.org\/|purl\.org\/dc\/)/,
];

/** Google Drive sync, which runs only after the writer connects an account. */
const DRIVE = path.join(root, "src-tauri/src/drive");

describe("classic offline", () => {
  it("has no network call in the classic sources", () => {
    const hits: string[] = [];
    for (const file of [
      ...filesUnder(path.join(root, "src")),
      ...filesUnder(path.join(root, "src-tauri/src")),
    ]) {
      if (file.startsWith(DRIVE)) continue;
      const text = readFileSync(file, "utf8");
      for (const pattern of NETWORK) {
        if (pattern.test(text)) hits.push(`${path.relative(root, file)} matches ${pattern}`);
      }
    }
    expect(hits).toEqual([]);
  });

  it("reaches nothing but Google from the Drive sync", () => {
    const hosts = new Set<string>();
    for (const file of filesUnder(DRIVE)) {
      const text = readFileSync(file, "utf8");
      for (const found of text.matchAll(/https?:\/\/([^/"\s{:]+)/g)) hosts.add(found[1]);
    }
    expect([...hosts].sort()).toEqual([
      "127.0.0.1",
      "accounts.google.com",
      "oauth2.googleapis.com",
      "www.googleapis.com",
    ]);
  });
});
