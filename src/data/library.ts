import { docxToMarkdown, pdfToText, withoutEscapes } from "./importText";
import type { IndexDocument } from "./types";

/** The file in Google Drive that a document came from. */
export interface DriveLink {
  id: string;
  /** When the file in Drive had last changed, as far as this document knows. */
  changed: string;
}

export interface LibraryDoc {
  id: string;
  slug: string;
  title: string;
  tags: string[];
  sourceFileName: string | null;
  added: string;
  updated: string;
  useInChat: boolean;
  body: string;
  drive?: DriveLink | null;
  /** The text was changed here since it came from Drive. */
  edited?: boolean;
}

export interface LibraryDocInput {
  title: string;
  tags?: string[];
  sourceFileName?: string | null;
  useInChat?: boolean;
  body: string;
  drive?: DriveLink;
}

export interface LibraryDocUpdate {
  title?: string;
  tags?: string[];
  useInChat?: boolean;
  body?: string;
  /**
   * With a body, the text now comes from Drive. Without one, this version of the file in Drive
   * was seen and not taken.
   */
  drive?: DriveLink;
}

export const SUPPORTED_LIBRARY_EXTENSIONS = ["md", "txt", "docx", "pdf"] as const;

export function normalizeLibraryTags(tags: string[] | undefined): string[] {
  if (!tags) return [];
  const seen = new Set<string>();
  const clean: string[] = [];
  for (const raw of tags) {
    const tag = raw.trim();
    if (!tag) continue;
    const key = tag.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    clean.push(tag);
  }
  return clean;
}

export function slugifyLibraryTitle(title: string, existingSlugs: Iterable<string> = []): string {
  const base =
    title
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 64)
      .replace(/-+$/g, "") || "note";
  const taken = new Set<string>();
  for (const slug of existingSlugs) taken.add(slug.toLowerCase());
  if (!taken.has(base)) return base;
  let suffix = 2;
  while (taken.has(`${base}-${suffix}`)) suffix += 1;
  return `${base}-${suffix}`;
}

export function libraryTitleFromFileName(fileName: string): string {
  const base = fileName.replace(/\.[^.]+$/u, "").trim();
  return base || "Untitled note";
}

export async function libraryFileToText(fileName: string, buffer: ArrayBuffer): Promise<string> {
  const ext = fileName.split(".").pop()?.toLowerCase() ?? "";
  if (ext === "docx") return withoutEscapes(await docxToMarkdown(buffer));
  if (ext === "pdf") return pdfToText(buffer);
  if (ext === "md" || ext === "txt") {
    return new TextDecoder()
      .decode(buffer)
      .replace(/^\uFEFF/, "")
      .trim();
  }
  throw new Error("Choose a .md, .txt, .docx, or .pdf file.");
}

export function libraryIndexBody(doc: Pick<LibraryDoc, "body" | "tags">): string {
  if (doc.tags.length === 0) return doc.body;
  return doc.body ? `${doc.body}\n\nTags: ${doc.tags.join(", ")}` : `Tags: ${doc.tags.join(", ")}`;
}

export function libraryIndexDocument(doc: LibraryDoc): IndexDocument {
  return {
    id: doc.id,
    kind: "library",
    title: doc.title,
    parentId: null,
    path: `library/${doc.slug}.md`,
    orderIndex: 0,
    wordCount: 0,
    updatedAt: doc.updated,
    body: libraryIndexBody(doc),
  };
}

export function formatLibraryMarkdown(doc: LibraryDoc): string {
  const lines = [
    "---",
    `id: ${JSON.stringify(doc.id)}`,
    `title: ${JSON.stringify(doc.title)}`,
    `tags: [${doc.tags.map((tag) => JSON.stringify(tag)).join(", ")}]`,
    ...(doc.sourceFileName ? [`sourceFileName: ${JSON.stringify(doc.sourceFileName)}`] : []),
    `added: ${JSON.stringify(doc.added)}`,
    `updated: ${JSON.stringify(doc.updated)}`,
    `useInChat: ${doc.useInChat ? "true" : "false"}`,
    "---",
  ];
  const body = doc.body.trimEnd();
  return body ? `${lines.join("\n")}\n${body}\n` : `${lines.join("\n")}\n`;
}
