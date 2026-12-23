import { diffArrays } from "diff";
import type { WordChange, WordComment } from "./editedWord";
import type { ImportedChapter } from "./importText";
import { isSceneBreak } from "./sceneBreaks";
import {
  joinPieces,
  keepOwnParagraphs,
  keepOwnPictures,
  plainWords,
  versionPieces,
  type VersionPiece,
} from "./versionEdits";

/** A scene as it stands in the book now. */
export interface ExistingScene {
  id: string;
  title: string;
  body: string;
  /** What its margin notes say, so a note that went out as a comment does not come back twice. */
  notes?: string[];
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
  /** The text as kept words and single edits, for a scene that changed. */
  pieces: VersionPiece[];
}

/** A comment from the file, and the scene it belongs beside. */
export interface PlacedComment extends WordComment {
  id: string;
  sceneId: string | null;
  /** For a comment in a new chapter: that chapter's plan. */
  key: string | null;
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
}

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
  // A mark between scenes that is not in the book yet stays, as text.
  if (scenes.length === 1) return [tidy(markBreaks(text))];
  const newParas = paragraphs(text);
  const breaks = newParas.filter((para) => isSceneBreak(para)).length;
  if (breaks === scenes.length - 1) {
    const parts: string[][] = [[]];
    for (const para of newParas) {
      if (isSceneBreak(para)) parts.push([]);
      else parts[parts.length - 1]!.push(para);
    }
    return parts.map((part) => part.join("\n\n"));
  }
  const kept = newParas.filter((para) => !isSceneBreak(para));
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

function markBreaks(text: string): string {
  return paragraphs(text)
    .map((para) => (isSceneBreak(para) ? "***" : para))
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
      /^\s*(chapter|part|prologue|epilogue|interlude)\b\s*([0-9]+[a-z]?|[ivxlc]+|[a-z-]+)?\s*[:.\-–—]?\s*/i,
      "",
    ),
  );
}

/** "chapter one" from "Chapter One: The Quiet Harbor", or nothing for a title with no number. */
function titleLabel(title: string): string {
  const [label = "", ...name] = title.split(/\s*:\s*/);
  const numbered = /^\s*(?:(?:chapter|part)\s+\S|prologue|epilogue|interlude)/i.test(label);
  return numbered && (name.length || !titleTail(title)) ? titleKey(label) : "";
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
/** Words in a row. Two chapters by one writer share most of their words, but few whole phrases. */
const PHRASE = 4;
const SAME_PHRASES = 0.08;
/** Under this many words a text has too few phrases to tell by, so its words are compared. */
const SHORT = 150;

function phrases(text: string): { count: number; set: Set<string> } {
  const list = looseKey(text).match(/[\p{L}\p{N}']+/gu) ?? [];
  const set = new Set<string>();
  for (let i = 0; i + PHRASE <= list.length; i += 1) set.add(list.slice(i, i + PHRASE).join(" "));
  return { count: list.length, set };
}

/** Every pair of chapters that share enough of their text, the closest pair first. */
function closest(
  existing: { index: number; text: string }[],
  imported: { index: number; text: string }[],
): { from: number; to: number }[] {
  const old = existing.map((item) => ({ ...item, ...phrases(item.text) }));
  const where = new Map<string, number[]>();
  old.forEach((item, j) => {
    for (const phrase of item.set) where.set(phrase, [...(where.get(phrase) ?? []), j]);
  });
  const pairs: { from: number; to: number; score: number }[] = [];
  for (const chapter of imported) {
    const own = phrases(chapter.text);
    const shared = old.map(() => 0);
    for (const phrase of own.set) for (const j of where.get(phrase) ?? []) shared[j]! += 1;
    old.forEach((item, j) => {
      const short = own.count < SHORT || item.count < SHORT;
      const score = short
        ? likeness(chapter.text, item.text)
        : shared[j]! / Math.min(own.set.size, item.set.size);
      if (score >= (short ? LIKE_ENOUGH : SAME_PHRASES))
        pairs.push({ from: chapter.index, to: item.index, score });
    });
  }
  return pairs.sort((a, b) => b.score - a.score);
}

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
  // The closest pair goes first, so a new chapter cannot take the place of the real one.
  const pairs = closest(
    existing
      .map((item, index) => ({ index, text: chapterText(item) }))
      .filter((item) => !used.has(item.index)),
    imported
      .map((item, index) => ({ index, text: item.body }))
      .filter((item) => match[item.index] === null && item.text),
  );
  for (const { from, to } of pairs) {
    if (match[from] !== null || used.has(to)) continue;
    match[from] = to;
    used.add(to);
  }
  pass(titleKey, false);
  // The book says "Chapter 2" and the file "Chapter 2: The Ferry", or the other way round.
  imported.forEach((chapter, i) => {
    const label = titleLabel(chapter.title);
    if (match[i] !== null || !label) return;
    const found = existing.findIndex(
      (item, j) =>
        !used.has(j) &&
        titleLabel(item.title) === label &&
        (!titleTail(item.title) || !titleTail(chapter.title)),
    );
    if (found < 0) return;
    match[i] = found;
    used.add(found);
  });
  return match;
}

/** Works out what importing `imported` over the book's `existing` chapters would change. */
export function planVersion(
  existing: ExistingChapter[],
  imported: ImportedChapter[],
  changes: WordChange[] = [],
): ChapterPlan[] {
  const match = matchChapters(existing, imported);
  const plans: ChapterPlan[] = [];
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
      });
      return;
    }
    const current = existing[index]!;
    plans.push(
      updatePlan(current, chapter.body, chapter.title, chapter.frontMatter === true, changes),
    );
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
        pieces: [],
      })),
      body: "",
      frontMatter: false,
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
  changes: WordChange[] = [],
): ChapterPlan {
  const bodies = alignScenes(chapter.scenes, text);
  const scenes = chapter.scenes.map((scene, i) => {
    const before = tidy(scene.body);
    const wanted = keepOwnPictures(before, keepOwnParagraphs(before, bodies[i] ?? ""));
    const pieces = before === wanted ? [] : versionPieces(scene.id, before, wanted, changes);
    const changed = pieces.some((piece) => piece.kind === "edit");
    return {
      sceneId: scene.id,
      title: scene.title,
      before: scene.body,
      after: changed ? joinPieces(pieces, () => true) : scene.body,
      changed,
      pieces: changed ? pieces : [],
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

/** Finds the scene each comment belongs beside. A comment on a chapter's title goes to its first scene. */
export function placeComments(
  comments: WordComment[],
  plans: ChapterPlan[],
  existing: ExistingChapter[],
): PlacedComment[] {
  const key = (text: string) => looseKey(plainWords(text));
  const scenes = plans
    .filter((plan) => plan.status !== "missing")
    .flatMap((plan) =>
      plan.scenes.map((scene) => ({
        id: scene.sceneId,
        whole: key(scene.after),
        parts: new Set(paragraphs(scene.after).map(key)),
      })),
    );
  const fresh = plans.filter((plan) => plan.status === "new");
  const said = new Map(
    existing.flatMap((chapter) =>
      chapter.scenes.map((scene) => [scene.id, new Set(scene.notes ?? [])] as const),
    ),
  );
  const placed: PlacedComment[] = [];
  comments.forEach((comment, index) => {
    const paragraph = looseKey(comment.paragraph);
    const quote = looseKey(comment.quote);
    const titled = plans.find(
      (plan) =>
        plan.scenes.length > 0 &&
        [plan.title, plan.newTitle].some(
          (title) => title && titleKey(title) === titleKey(paragraph),
        ),
    );
    const sceneId =
      scenes.find((scene) => paragraph && scene.parts.has(paragraph))?.id ??
      titled?.scenes[0]?.sceneId ??
      scenes.find((scene) => quote.length >= 8 && scene.whole.includes(quote))?.id ??
      null;
    if (sceneId && said.get(sceneId)?.has(comment.text)) return;
    const inNew = sceneId
      ? undefined
      : fresh.find((plan) => paragraph && key(plan.body).includes(paragraph));
    placed.push({ ...comment, id: `note:${index}`, sceneId, key: inNew?.key ?? null });
  });
  return placed;
}

/**
 * A book exported with its scene titles printed has each as a smaller heading. Those are where
 * scenes part, not chapters.
 */
export function sceneTitlesToBreaks(text: string, chapters: ExistingChapter[]): string {
  const scenes = new Set(chapters.flatMap((item) => item.scenes.map((s) => titleKey(s.title))));
  const named = new Set(chapters.map((item) => titleKey(item.title)));
  const out: string[] = [];
  for (const para of paragraphs(text)) {
    const heading = /^##+\s+(.+)$/.exec(para)?.[1]?.replace(/\*/g, "");
    const key = heading ? titleKey(heading) : "";
    if (!key || !scenes.has(key) || named.has(key)) out.push(para);
    else if (out.length && !/^#+\s/.test(out[out.length - 1]!)) out.push("***");
  }
  return out.join("\n\n");
}

const MATTER = /^(dedication|copyright|acknowledge?ments|also by|about the author|contents)$/i;

/** Pages Publish adds around a book. A file that comes back has them, and they are not chapters. */
export function isMatterPage(plan: ChapterPlan): boolean {
  return plan.status === "new" && (plan.frontMatter || MATTER.test(plan.title.trim()));
}

/**
 * The book's chapters in the file's order. `placed` gives the id of each new chapter that was added.
 * A chapter the file does not have stays after the one it followed in the book, and after any new
 * chapters added there.
 */
export function chapterOrder(
  current: string[],
  plans: ChapterPlan[],
  placed: Record<string, string> = {},
): string[] {
  const order = plans
    .filter((plan) => plan.status !== "missing")
    .map((plan) => plan.existingId ?? placed[plan.key])
    .filter((id): id is string => Boolean(id));
  current.forEach((id, i) => {
    if (order.includes(id)) return;
    const before = i ? order.indexOf(current[i - 1]!) : -1;
    let at = before + 1;
    while (at < order.length && !current.includes(order[at]!)) at += 1;
    order.splice(at, 0, id);
  });
  return order;
}

/** Whether chapters the book already has stand in another order in the file. */
export function orderDiffers(current: string[], plans: ChapterPlan[]): boolean {
  return chapterOrder(current, plans).some((id, i) => id !== current[i]);
}

/** The label on the snapshot of each scene's old text. */
export function versionLabel(fileName: string, when: Date = new Date()): string {
  const day = when.toLocaleDateString(undefined, { month: "short", day: "numeric" });
  return `Before ${fileName} (${day})`;
}
