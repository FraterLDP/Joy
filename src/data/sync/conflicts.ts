import { invoke } from "@tauri-apps/api/core";
import { MarkdownManager } from "@tiptap/markdown";
import StarterKit from "@tiptap/starter-kit";
import { yXmlFragmentToProsemirrorJSON } from "@tiptap/y-tiptap";
import { documentFromSidecar } from "@/data/sidecar";
import { decodeBase64, encodeBase64 } from "@/lib/base64";
import { joinNotes, mergeSidecars, originalName } from "./merge";
import type { MarginNote } from "@/data/types";

export function markdownFromState(state: string) {
  const side = documentFromSidecar(state);
  if (!side.trusted) throw Error("The scene sidecar could not be read.");
  try {
    const json = yXmlFragmentToProsemirrorJSON(side.doc.getXmlFragment("default"));
    return new MarkdownManager({ extensions: [StarterKit] }).serialize(json);
  } finally {
    side.doc.destroy();
  }
}
export function processConflict(original: string, main: string, copy: string): string | null {
  // Canon sidecars use a different Yjs document shape.
  if (/\/scenes\/[^/]+\.yjs$/.test(original)) return mergeSidecars(main, copy);
  if (original.endsWith(".notes.json")) {
    const read = (s: string): MarginNote[] => {
      const file = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(decodeBase64(s)));
      if (
        !Array.isArray(file.notes) ||
        file.notes.some(
          (n: MarginNote) => !n || typeof n.id !== "string" || typeof n.body !== "string",
        )
      )
        throw Error("Invalid notes file");
      return file.notes;
    };
    return encodeBase64(
      new TextEncoder().encode(
        JSON.stringify({ notes: joinNotes(read(main), read(copy)) }, null, 2),
      ),
    );
  }
  return null;
}
export async function collectConflicts(path: string) {
  const files = await invoke<string[]>("sync_files", { path });
  const names = new Set(files);
  const pending = files.filter((file) => /^\.joy\/conflicts\/[^/]+\/pending\//.test(file));
  for (const copy of files.filter((f) => !f.startsWith(".joy/"))) {
    const slash = copy.lastIndexOf("/");
    const base = originalName(copy.slice(slash + 1));
    if (!base) continue;
    const original = copy.slice(0, slash + 1) + base;
    if (names.has(original)) pending.push(await invoke("archive_copy", { path, copy, original }));
  }
  const manual: string[] = [];
  for (const archive of pending) {
    const original = archive.split("/").slice(4).join("/");
    if (!original.endsWith(".notes.json") && !/\/scenes\/[^/]+\.yjs$/.test(original)) {
      manual.push(archive);
      continue;
    }
    const [copy, main] = await invoke<[string, string]>("conflict_contents", { path, archive });
    const replacement = processConflict(original, main, copy);
    if (replacement === null) {
      manual.push(archive);
      continue;
    }
    // Keep the pending archive recoverable if updating the readable scene fails.
    if (original.endsWith(".yjs")) {
      const id = original.split("/").pop()!.slice(0, -4);
      const body = markdownFromState(replacement);
      await invoke("sync_markdown", { path, id, body, expected: main });
    }
    await invoke("resolve_conflict", { path, archive, expected: main, replacement });
  }
  return manual;
}
