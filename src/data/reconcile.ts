import { diffArrays } from "diff";
import type { ImportedChapter } from "./importText";

/** A scene as it stands in the book now. */
export interface ExistingScene {
  id: string;
  title: string;
  body: string;
}

/** A chapter as it stands in the book now, with its scenes in order. */
export interface ExistingChapter {
  id: string;
  title: string;
  scenes: ExistingScene[];
}

/** One scene's text before and after the new version. */
export interface SceneUpdate {
  sceneId: string;
  title: string;
  before: string;
  after: string;
  changed: boolean;
}

export type ChapterStatus = "changed" | "same" | "new" | "missing";

/** What the new version does to one chapter. */
export interface ChapterPlan {
  /** Stable for the review list: the chapter id, or `new-<n>` for a chapter only in the file. */
  key: string;
  status: ChapterStatus;
  /** The chapter's title in the book, or in the file for a new chapter. */
  title: string;
  /** The title in the file, when it differs from the book's. */
  newTitle: string | null;
  existingId: string | null;
  /** Scene by scene, for a changed or unchanged chapter. */
  scenes: SceneUpdate[];
  /** The whole text, for a new chapter or an existing chapter that has no scenes. */
  body: string;
  frontMatter: boolean;
  /** For a new chapter: the key of the plan it follows (a chapter id or `new-<n>`), or null to go first. */
  afterId: string | null;
}

/** A line on its own that marks a scene break: #, ***, * * *, or ⁂. */
const BREAK_LINE = /^\s*(#|\*\s*\*\s*\*|⁂|~\s*~\s*~)\s*$/;

export function paragraphs(text: string): string[] {
  return text
    .replace(/\r\n?/g, "\n")
    .split(/\n\s*\n/)
    .map((part) => part.trim())
    .filter(Boolean);
}

/**
 * The text a paragraph is matched on: emphasis marks, Markdown escapes, curly
 * quotes and spacing ignored, so the same sentence matches after a trip through Word.
 */
export function looseKey(text: string): string {
  return text
    .replace(/\\([\\`*_{}[\]()#+\-.!>])/g, "$1")
    .replace(/[*_]+/g, "")
    .replace(/[‘’‚‛]/g, "'")
    .replace(/[“”„‟]/g, '"')
    .replace(/[–—]/g, "-")
    .replace(/…/g, "...")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

function tidy(text: string): string {
  return paragraphs(text).join("\n\n");
}

/**
 * Splits a chapter's new text across its existing scenes. When the text has
 * exactly one break line between each pair of scenes, the breaks decide.
 * Otherwise paragraphs are lined up with the old ones, and each new paragraph
 * goes to the scene whose paragraph it replaced or followed.
 */
export function alignScenes(scenes: ExistingScene[], text: string): string[] {
  if (scenes.length === 0) return [];
  if (scenes.length === 1) return [tidy(stripBreaks(text))];
  const newParas = paragraphs(text);
  const breaks = newParas.filter((para) => BREAK_LINE.test(para)).length;
  if (breaks === scenes.length - 1) {
    const parts: string[][] = [[]];
    for (const para of newParas) {
      if (BREAK_LINE.test(para)) parts.push([]);
      else parts[parts.length - 1]!.push(para);
    }
    return parts.map((part) => part.join("\n\n"));
  }
  const kept = newParas.filter((para) => !BREAK_LINE.test(para));
  const old: { key: string; scene: number }[] = [];
  scenes.forEach((scene, index) => {
    for (const para of paragraphs(scene.body)) old.push({ key: looseKey(para), scene: index });
  });
  const out: string[][] = scenes.map(() => []);
  const gapOld: number[] = [];
  const gapNew: string[] = [];
  let lastScene: number | null = null;
  let oldIndex = 0;
  let newIndex = 0;
  const flush = (nextScene: number | null) => {
    gapNew.forEach((para, j) => {
      const scene = gapOld.length
        ? gapOld[Math.floor((j * gapOld.length) / gapNew.length)]!
        : (lastScene ?? nextScene ?? 0);
      out[scene]!.push(para);
    });
    gapOld.length = 0;
    gapNew.length = 0;
  };
  const parts = diffArrays(
    old.map((item) => item.key),
    kept.map(looseKey),
  );
  for (const part of parts) {
    if (part.removed) {
      for (let i = 0; i < part.value.length; i += 1) gapOld.push(old[oldIndex++]!.scene);
    } else if (part.added) {
      for (let i = 0; i < part.value.length; i += 1) gapNew.push(kept[newIndex++]!);
    } else {
      flush(old[oldIndex]?.scene ?? null);
      for (let i = 0; i < part.value.length; i += 1) {
        const scene = old[oldIndex++]!.scene;
        out[scene]!.push(kept[newIndex++]!);
        lastScene = scene;
      }
    }
  }
  flush(null);
  return out.map((part) => part.join("\n\n"));
}

function stripBreaks(text: string): string {
  return paragraphs(text)
    .filter((para) => !BREAK_LINE.test(para))
    .join("\n\n");
}

function titleKey(title: string): string {
  return title
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

/** The part of a title after "Chapter 3:", so a renumbered chapter still matches. */
function titleTail(title: string): string {
  return titleKey(
    title.replace(
      /^\s*(chapter|part|prologue|epilogue|interlude)\b\s*([0-9]+|[ivxlc]+|[a-z-]+)?\s*[:.\-–—]?\s*/i,
      "",
    ),
  );
}

function words(text: string): Set<string> {
  return new Set(looseKey(text).match(/[\p{L}\p{N}']+/gu) ?? []);
}

/** Shared words over all words, 0 to 1. */
export function likeness(a: string, b: string): number {
  const left = words(a);
  const right = words(b);
  if (!left.size || !right.size) return 0;
  let shared = 0;
  for (const word of left) if (right.has(word)) shared += 1;
  return shared / (left.size + right.size - shared);
}

const LIKE_ENOUGH = 0.3;

function chapterText(chapter: ExistingChapter): string {
  return chapter.scenes.map((scene) => scene.body).join("\n\n");
}

/**
 * Pairs the file's chapters with the book's: by title, then by the title without
 * its number, then by how much of the text they share, and last by a bare
 * numbered title such as "Chapter 2". Each chapter of the book
 * is used once. Chapters left over in the file are new; in the book, missing.
 */
export function matchChapters(
  existing: ExistingChapter[],
  imported: ImportedChapter[],
): (number | null)[] {
  const match: (number | null)[] = imported.map(() => null);
  const used = new Set<number>();
  const pass = (key: (title: string) => string, namedOnly: boolean) => {
    imported.forEach((chapter, i) => {
      if (match[i] !== null) return;
      // "Chapter 2" alone says little once chapters are renumbered: text decides first.
      if (namedOnly && !titleTail(chapter.title)) return;
      const wanted = key(chapter.title);
      if (!wanted) return;
      const found = existing.findIndex((item, j) => !used.has(j) && key(item.title) === wanted);
      if (found >= 0) {
        match[i] = found;
        used.add(found);
      }
    });
  };
  pass(titleKey, true);
  pass(titleTail, true);
  imported.forEach((chapter, i) => {
    if (match[i] !== null) return;
    let best = -1;
    let score = LIKE_ENOUGH;
    existing.forEach((item, j) => {
      if (used.has(j)) return;
      const like = likeness(chapter.body, chapterText(item));
      if (like >= score) {
        best = j;
        score = like;
      }
    });
    if (best >= 0) {
      match[i] = best;
      used.add(best);
    }
  });
  pass(titleKey, false);
  return match;
}

/** Works out what importing `imported` over the book's `existing` chapters would change. */
export function planVersion(
  existing: ExistingChapter[],
  imported: ImportedChapter[],
): ChapterPlan[] {
  const match = matchChapters(existing, imported);
  const plans: ChapterPlan[] = [];
  let afterId: string | null = null;
  imported.forEach((chapter, i) => {
    const index = match[i];
    if (index === null || index === undefined) {
      plans.push({
        key: `new-${i}`,
        status: "new",
        title: chapter.title,
        newTitle: null,
        existingId: null,
        scenes: [],
        body: tidy(chapter.body),
        frontMatter: chapter.frontMatter === true,
        afterId,
      });
      afterId = `new-${i}`;
      return;
    }
    const current = existing[index]!;
    plans.push(updatePlan(current, chapter.body, chapter.title, chapter.frontMatter === true));
    afterId = current.id;
  });
  existing.forEach((chapter, j) => {
    if (match.includes(j)) return;
    plans.push({
      key: chapter.id,
      status: "missing",
      title: chapter.title,
      newTitle: null,
      existingId: chapter.id,
      scenes: chapter.scenes.map((scene) => ({
        sceneId: scene.id,
        title: scene.title,
        before: scene.body,
        after: scene.body,
        changed: false,
      })),
      body: "",
      frontMatter: false,
      afterId: null,
    });
  });
  return plans;
}

/** The plan for new text over one existing chapter, as when importing a single chapter. */
export function updatePlan(
  chapter: ExistingChapter,
  text: string,
  title: string | null = null,
  frontMatter = false,
): ChapterPlan {
  const bodies = alignScenes(chapter.scenes, text);
  const scenes = chapter.scenes.map((scene, i) => {
    const after = bodies[i] ?? "";
    return {
      sceneId: scene.id,
      title: scene.title,
      before: scene.body,
      after,
      changed: tidy(scene.body) !== after,
    };
  });
  const newTitle = title && titleKey(title) !== titleKey(chapter.title) ? title : null;
  // A chapter with no scenes yet gets one holding the new text.
  const body = chapter.scenes.length ? "" : tidy(text);
  return {
    key: chapter.id,
    status: scenes.some((scene) => scene.changed) || newTitle || body ? "changed" : "same",
    title: chapter.title,
    newTitle,
    existingId: chapter.id,
    scenes,
    body,
    frontMatter,
    afterId: null,
  };
}

/**
 * The text to use when a file is imported over one chapter: a file holding just
 * that chapter gives its body; any other file is used whole.
 */
export function chapterImportText(chapters: ImportedChapter[], raw: string): string {
  const body = chapters.filter((chapter) => !chapter.frontMatter);
  if (body.length === 1 && !chapters.some((chapter) => chapter.frontMatter)) return body[0]!.body;
  return raw.trim();
}

/** The label on the snapshot of each scene's old text. */
export function versionLabel(fileName: string, when: Date = new Date()): string {
  const day = when.toLocaleDateString(undefined, { month: "short", day: "numeric" });
  return `Before ${fileName} (${day})`;
}
