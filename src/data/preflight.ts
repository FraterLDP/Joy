export type PreflightCode =
  | "straight-quotes"
  | "double-space"
  | "empty-scene"
  | "empty-chapter"
  | "missing-heading"
  | "long-paragraph"
  | "image-dpi"
  | "image-unmeasured"
  | "missing-copyright"
  | "missing-title";

export interface PreflightIssue {
  code: PreflightCode;
  sceneId: string | null;
  message: string;
  /** A mechanical fix can change the text. The writer can undo it. */
  fixable: boolean;
}

export interface PreflightImage {
  sceneId: string;
  name: string;
  widthPx: number;
  heightPx: number;
  widthIn: number;
}

export interface PreflightChapter {
  title: string;
  scenes: { id: string; title: string; body: string }[];
}

export interface PreflightInput {
  title: string;
  chapterHeadings: boolean;
  copyright: string;
  chapters: PreflightChapter[];
  images?: PreflightImage[];
}

const STRAIGHT = /["']/;
const DOUBLE_SPACE = / {2,}/;
const IMAGE = /!\[[^\]]*]\(([^)\s]+)\)/g;
const LONG_WORDS = 200;

export function preflight(input: PreflightInput): PreflightIssue[] {
  const issues: PreflightIssue[] = [];
  if (!input.title.trim()) {
    issues.push({
      code: "missing-title",
      sceneId: null,
      message: "The book has no title.",
      fixable: false,
    });
  }
  if (!input.copyright.trim()) {
    issues.push({
      code: "missing-copyright",
      sceneId: null,
      message: "Copyright is empty. Print and ebook stores expect a copyright page.",
      fixable: false,
    });
  }
  if (!input.chapterHeadings) {
    issues.push({
      code: "missing-heading",
      sceneId: null,
      message: "Chapter headings are turned off, so the contents has nothing to list.",
      fixable: false,
    });
  }
  for (const chapter of input.chapters) {
    if (input.chapterHeadings && !chapter.title.trim()) {
      issues.push({
        code: "missing-heading",
        sceneId: chapter.scenes[0]?.id ?? null,
        message: "A chapter has no title.",
        fixable: false,
      });
    }
    const empty =
      chapter.scenes.length === 0 || chapter.scenes.every((scene) => !scene.body.trim());
    if (empty) {
      issues.push({
        code: "empty-chapter",
        sceneId: chapter.scenes[0]?.id ?? null,
        message: `${chapter.title || "A chapter"} has no text.`,
        fixable: false,
      });
    }
    for (const scene of chapter.scenes) {
      if (!scene.body.trim()) {
        issues.push({
          code: "empty-scene",
          sceneId: scene.id,
          message: `${scene.title || "A scene"} is empty.`,
          fixable: false,
        });
        continue;
      }
      if (STRAIGHT.test(scene.body)) {
        issues.push({
          code: "straight-quotes",
          sceneId: scene.id,
          message: `${scene.title || "A scene"} has straight quotes.`,
          fixable: true,
        });
      }
      if (DOUBLE_SPACE.test(scene.body)) {
        issues.push({
          code: "double-space",
          sceneId: scene.id,
          message: `${scene.title || "A scene"} has a double space.`,
          fixable: true,
        });
      }
      for (const paragraph of scene.body.split(/\n{2,}/u)) {
        const words = paragraph.trim().split(/\s+/u).filter(Boolean).length;
        if (words >= LONG_WORDS) {
          issues.push({
            code: "long-paragraph",
            sceneId: scene.id,
            message: `${scene.title || "A scene"} has a paragraph of ${words} words.`,
            fixable: false,
          });
          break;
        }
      }
      for (const match of scene.body.matchAll(IMAGE)) {
        const name = match[1] ?? "image";
        const measured = (input.images ?? []).find(
          (image) => image.sceneId === scene.id && image.name === name,
        );
        if (!measured || measured.widthIn <= 0) {
          issues.push({
            code: "image-unmeasured",
            sceneId: scene.id,
            message: `${name} is in ${scene.title || "a scene"}. Its print resolution was not measured.`,
            fixable: false,
          });
          continue;
        }
        const dpi = measured.widthPx / measured.widthIn;
        if (dpi < 300) {
          issues.push({
            code: "image-dpi",
            sceneId: scene.id,
            message: `${name} is about ${Math.round(dpi)} dots per inch. Print wants 300.`,
            fixable: false,
          });
        }
      }
    }
  }
  return issues;
}

/** Curly quotes and single spaces. Leaves the rest of the prose alone. */
export function fixMechanical(body: string): string {
  const quotes = body
    .replace(/(\w)'(\w)/gu, "$1’$2")
    .replace(/(^|[\s(])"/gu, "$1“")
    .replace(/"/gu, "”")
    .replace(/(^|[\s(])'/gu, "$1‘")
    .replace(/'/gu, "’");
  return quotes.replace(/ {2,}/gu, " ");
}

export interface CheckItem {
  label: string;
  ok: boolean;
  detail: string;
}

export interface PlatformChecklist {
  platform: string;
  items: CheckItem[];
}

export function platformChecklist(
  input: PreflightInput,
  issues: PreflightIssue[],
): PlatformChecklist[] {
  const codes = new Set(issues.map((issue) => issue.code));
  const hasChapter = input.chapters.some((chapter) =>
    chapter.scenes.some((scene) => scene.body.trim()),
  );
  const print: CheckItem[] = [
    item("Copyright page", !codes.has("missing-copyright"), "KDP print expects one."),
    item("Chapter titles", !codes.has("missing-heading"), "Each chapter needs a title."),
    item("No empty chapter", !codes.has("empty-chapter"), "An empty chapter still takes pages."),
    item(
      "Images at 300 dpi",
      !codes.has("image-dpi") && !codes.has("image-unmeasured"),
      "Low or unknown resolution is flagged.",
    ),
  ];
  const ebook: CheckItem[] = [
    item("Title", !codes.has("missing-title"), "The book needs a title."),
    item("Copyright page", !codes.has("missing-copyright"), "Stores show this in the front."),
    item("Chapter titles", !codes.has("missing-heading"), "The contents is built from them."),
    item("Some text", hasChapter, "An empty book is not a file a store can sell."),
  ];
  return [
    { platform: "KDP print", items: print },
    { platform: "Kindle eBook", items: ebook },
    { platform: "Apple, Kobo, and Google Play", items: ebook },
  ];
}

function item(label: string, ok: boolean, detail: string): CheckItem {
  return { label, ok, detail };
}
