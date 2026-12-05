import { lstatSync, readdirSync, readFileSync, realpathSync } from "node:fs";
import path from "node:path";
import { parse } from "yaml";

const maxFileBytes = 2 * 1024 * 1024;
const documentId = /^[a-zA-Z0-9-]{1,80}$/;

function inside(root, target) {
  const relative = path.relative(root, realpathSync(target));
  return relative !== ".." && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
}

function entries(root, directory, isMatch) {
  try {
    if (!lstatSync(directory).isDirectory() || !inside(root, directory)) return [];
    return readdirSync(directory, { withFileTypes: true })
      .filter(isMatch)
      .map((entry) => path.join(directory, entry.name))
      .sort();
  } catch (error) {
    if (error.code === "ENOENT") return [];
    throw error;
  }
}

function folders(root, ...parts) {
  return entries(root, path.join(...parts), (entry) => entry.isDirectory());
}

function documents(root, ...parts) {
  return entries(
    root,
    path.join(...parts),
    (entry) => entry.isFile() && path.extname(entry.name) === ".md",
  );
}

function readText(root, file) {
  const stat = lstatSync(file);
  if (!stat.isFile() || stat.size > maxFileBytes || !inside(root, file)) return null;
  return readFileSync(file, "utf8");
}

function readManifest(root) {
  const manifest = JSON.parse(readText(root, path.join(root, "joy.project.json")));
  if (manifest?.formatVersion !== 1 || typeof manifest.id !== "string" || !manifest.id) {
    throw new Error("Choose a Joy project folder with a supported joy.project.json.");
  }
  return manifest;
}

function allowed(ids, id) {
  return ids == null || (Array.isArray(ids) && ids.includes(id));
}

function* candidates(root, { bookIds, chapterIds, entryIds }) {
  for (const series of folders(root, root, "series")) {
    for (const book of folders(root, series, "books")) {
      if (!allowed(bookIds, path.basename(book))) continue;
      for (const chapter of folders(root, book, "chapters")) {
        if (!allowed(chapterIds, path.basename(chapter))) continue;
        for (const file of documents(root, chapter, "scenes")) yield { file, kind: "scene" };
      }
    }
  }
  for (const type of folders(root, root, "canon")) {
    if (path.basename(type) === "templates") continue;
    for (const file of documents(root, type)) {
      if (allowed(entryIds, path.basename(file, ".md"))) yield { file, kind: "canon" };
    }
  }
}

function readDocument(root, { file, kind }) {
  try {
    const text = readText(root, file);
    const match = text?.match(/^\uFEFF?---\r?\n([\s\S]*?)^---(?:\r?\n|$)([\s\S]*)$/m);
    if (!match || match.index !== 0) return null;
    const front = parse(match[1], { maxAliasCount: 0, prettyErrors: false });
    if (
      front?.kind !== kind ||
      typeof front.id !== "string" ||
      !documentId.test(front.id) ||
      front.id !== path.basename(file, ".md") ||
      typeof front.title !== "string" ||
      (kind === "canon" && (front.secret || front.spoilerLevel > 0))
    )
      return null;
    return { id: front.id, kind, title: front.title, body: match[2].replace(/\r?\n$/, "") };
  } catch (error) {
    if (error.code === "ENOENT" || error.name.startsWith("YAML")) return null;
    throw error;
  }
}

export class ProjectAccessError extends Error {}

export function openProject(directory) {
  if (!directory) throw new Error("Set JOY_CHATGPT_PROJECT to a Joy project folder.");
  const root = realpathSync(directory);
  const initial = readManifest(root);
  return {
    *readDocuments(kind, id) {
      const current = readManifest(root);
      if (current.id !== initial.id) {
        throw new ProjectAccessError("The selected Joy project changed. Restart the connector.");
      }
      if (current.ai?.sanctuary) {
        throw new ProjectAccessError("This Joy project is sealed by Sanctuary.");
      }
      for (const candidate of candidates(root, current.ai?.context ?? {})) {
        if (kind && kind !== candidate.kind) continue;
        if (id && id !== path.basename(candidate.file, ".md")) continue;
        const document = readDocument(root, candidate);
        if (document) yield document;
      }
    },
  };
}
