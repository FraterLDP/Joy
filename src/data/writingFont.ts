import { bookFontData, BOOK_TYPEFACES, type BookFontFace } from "./bookFonts";

/** Empty means the screen's current face, Newsreader. Not stored in the book. */
export const WRITING_FONT_DEFAULT = "";

const SIZES = new Set([16, 22]);

const FACES: { face: BookFontFace; weight: string; style: string }[] = [
  { face: "400", weight: "400", style: "normal" },
  { face: "400i", weight: "400", style: "italic" },
  { face: "700", weight: "700", style: "normal" },
  { face: "700i", weight: "700", style: "italic" },
];

const loaded = new Set<string>();

export function writingFontId(value: unknown): string {
  return typeof value === "string" && BOOK_TYPEFACES.some((face) => face.id === value) ? value : "";
}

/** 0 keeps the current manuscript size. 16 and 22 are the other steps. */
export function writingFontSize(value: unknown): number {
  const size = typeof value === "number" ? value : Number(value);
  return SIZES.has(size) ? size : 0;
}

/** The CSS font-family stack for a chosen face. Empty keeps Newsreader. */
export function writingFontStack(id: string): string {
  const face = BOOK_TYPEFACES.find((item) => item.id === id);
  if (!face) return "";
  const generic =
    face.generic === "sans-serif"
      ? "sans-serif"
      : face.generic === "monospace"
        ? "monospace"
        : "serif";
  return `"${face.name}", ${generic}`;
}

interface StyleTarget {
  style: {
    setProperty(name: string, value: string): void;
    removeProperty(name: string): void;
  };
}

/** Sets the writing-area variables. Other screens do not read them. */
export function applyWritingFont(
  id: string,
  size: number,
  root: StyleTarget = document.documentElement,
) {
  const stack = writingFontStack(writingFontId(id));
  const chosen = writingFontSize(size);
  if (stack) root.style.setProperty("--font-writing", stack);
  else root.style.removeProperty("--font-writing");
  if (chosen) root.style.setProperty("--font-writing-size", `${chosen}px`);
  else root.style.removeProperty("--font-writing-size");
  if (stack) void loadWritingFace(writingFontId(id));
}

/** Registers the bundled faces for the page. Newsreader is already on the screen. */
export async function loadWritingFace(id: string): Promise<void> {
  const fontId = writingFontId(id);
  if (!fontId || loaded.has(fontId)) return;
  if (typeof FontFace === "undefined" || typeof document === "undefined" || !document.fonts) return;
  const face = BOOK_TYPEFACES.find((item) => item.id === fontId);
  if (!face) return;
  loaded.add(fontId);
  await Promise.all(
    FACES.map(async (spec) => {
      const source = bookFontData(fontId, spec.face);
      const font = new FontFace(face.name, `url("${source}")`, {
        weight: spec.weight,
        style: spec.style,
      });
      await font.load();
      document.fonts.add(font);
    }),
  );
}
