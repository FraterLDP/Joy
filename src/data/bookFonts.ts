import dejavuLicense from "@/assets/DejaVu-Font-License.txt?raw";
import dejavuMono from "@/assets/DejaVuSansMono.woff?inline";

/**
 * Typefaces for the print PDF and the EPUB.
 * The writing screen can use the same files when the writer picks one.
 * The screen stays on Newsreader until then.
 * To add one: drop latin 400, 400i, 700, and 700i woff files plus OFL.txt in
 * src/assets/book-fonts/<id>/, add a row here, and list the id in compile.rs.
 * The files are bundled with the app. Nothing is downloaded at runtime.
 */
export type BookFontFace = "400" | "400i" | "700" | "700i";

export interface BookTypeface {
  id: string;
  /** Family name, matching the font file and the EPUB font-family. */
  name: string;
  /** Menu label. */
  label: string;
  generic: "serif" | "sans-serif" | "monospace";
  license: "OFL-1.1" | "Bitstream Vera";
}

export const DEFAULT_BODY_FONT = "literata";
export const DEFAULT_HEADING_FONT = "source-sans-3";

export const BOOK_TYPEFACES: BookTypeface[] = [
  {
    id: "literata",
    name: "Literata",
    label: "Literata",
    generic: "serif",
    license: "OFL-1.1",
  },
  {
    id: "eb-garamond",
    name: "EB Garamond",
    label: "EB Garamond",
    generic: "serif",
    license: "OFL-1.1",
  },
  {
    id: "libre-baskerville",
    name: "Libre Baskerville",
    label: "Libre Baskerville",
    generic: "serif",
    license: "OFL-1.1",
  },
  {
    id: "crimson-pro",
    name: "Crimson Pro",
    label: "Crimson Pro",
    generic: "serif",
    license: "OFL-1.1",
  },
  {
    id: "source-serif-4",
    name: "Source Serif 4",
    label: "Source Serif 4",
    generic: "serif",
    license: "OFL-1.1",
  },
  {
    id: "alegreya",
    name: "Alegreya",
    label: "Alegreya",
    generic: "serif",
    license: "OFL-1.1",
  },
  {
    id: "source-sans-3",
    name: "Source Sans 3",
    label: "Source Sans 3",
    generic: "sans-serif",
    license: "OFL-1.1",
  },
  {
    id: "courier-prime",
    name: "Courier Prime",
    label: "Courier Prime",
    generic: "monospace",
    license: "OFL-1.1",
  },
  {
    id: "dejavu",
    name: "DejaVu Sans Mono",
    label: "DejaVu Sans Mono (proof)",
    generic: "monospace",
    license: "Bitstream Vera",
  },
];

export const BOOK_FONT_IDS = new Set(BOOK_TYPEFACES.map((face) => face.id));

const bundled = import.meta.glob("../assets/book-fonts/*/*.woff", {
  eager: true,
  query: "?inline",
  import: "default",
}) as Record<string, string>;

const licenses = import.meta.glob("../assets/book-fonts/*/OFL.txt", {
  eager: true,
  query: "?raw",
  import: "default",
}) as Record<string, string>;

const FACE_SPEC: { face: BookFontFace; weight: 400 | 700; style: "normal" | "italic" }[] = [
  { face: "400", weight: 400, style: "normal" },
  { face: "400i", weight: 400, style: "italic" },
  { face: "700", weight: 700, style: "normal" },
  { face: "700i", weight: 700, style: "italic" },
];

function pathEnds(path: string, suffix: string): boolean {
  return path.replaceAll("\\", "/").endsWith(suffix);
}

export function resolveBookFont(id: string | undefined, fallbackId: string): BookTypeface {
  return (
    BOOK_TYPEFACES.find((face) => face.id === id) ??
    BOOK_TYPEFACES.find((face) => face.id === fallbackId) ??
    BOOK_TYPEFACES[0]!
  );
}

/** Inlined font bytes. A missing italic or bold falls back to the regular face. */
export function bookFontData(id: string, face: BookFontFace): string {
  const typeface = resolveBookFont(id, DEFAULT_BODY_FONT);
  if (typeface.id === "dejavu") return dejavuMono;
  const exact = Object.entries(bundled).find(([path]) =>
    pathEnds(path, `/${typeface.id}/${face}.woff`),
  );
  if (exact) return exact[1];
  const regular = Object.entries(bundled).find(([path]) =>
    pathEnds(path, `/${typeface.id}/400.woff`),
  );
  if (regular) return regular[1];
  const literata = Object.entries(bundled).find(([path]) => pathEnds(path, "/literata/400.woff"));
  if (!literata) throw new Error("The book fonts are missing.");
  return literata[1];
}

export function bookFontLicense(id: string): string {
  const typeface = resolveBookFont(id, DEFAULT_BODY_FONT);
  if (typeface.id === "dejavu") return dejavuLicense;
  const hit = Object.entries(licenses).find(([path]) => pathEnds(path, `/${typeface.id}/OFL.txt`));
  return hit?.[1] ?? "";
}

export interface PackagedFontFile {
  id: string;
  href: string;
  bytes: Uint8Array;
  mediaType: string;
}

export function bookFontPackage(
  bodyId: string | undefined,
  headingId: string | undefined,
): { body: BookTypeface; heading: BookTypeface; files: PackagedFontFile[]; rules: string } {
  const body = resolveBookFont(bodyId, DEFAULT_BODY_FONT);
  const heading = resolveBookFont(headingId, DEFAULT_HEADING_FONT);
  const files: PackagedFontFile[] = [];
  const rules: string[] = [];
  const seen = new Set<string>();
  for (const typeface of [body, heading]) {
    if (seen.has(typeface.id)) continue;
    seen.add(typeface.id);
    const regular = bookFontData(typeface.id, "400");
    for (const spec of FACE_SPEC) {
      const data = bookFontData(typeface.id, spec.face);
      const faceName = data === regular ? "400" : spec.face;
      const href = `fonts/${typeface.id}-${faceName}.woff`;
      if (!files.some((file) => file.href === href)) {
        files.push({
          id: `font-${typeface.id}-${faceName}`,
          href,
          bytes: dataUrlBytes(data),
          mediaType: "font/woff",
        });
      }
      rules.push(
        `@font-face { font-family: "${typeface.name}"; font-style: ${spec.style}; font-weight: ${spec.weight}; src: url("${href}") format("woff"); }`,
      );
    }
    const license = bookFontLicense(typeface.id);
    if (license) {
      const href = `fonts/${typeface.id}-license.txt`;
      files.push({
        id: `license-${typeface.id}`,
        href,
        bytes: new TextEncoder().encode(license),
        mediaType: "text/plain",
      });
    }
  }
  return { body, heading, files, rules: rules.join("\n") };
}

export function dataUrlBytes(value: string): Uint8Array {
  const comma = value.indexOf(",");
  if (value.startsWith("data:") && comma >= 0 && value.slice(0, comma).includes(";base64")) {
    const binary = atob(value.slice(comma + 1));
    const out = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) out[i] = binary.charCodeAt(i);
    return out;
  }
  throw new Error("The book font did not load.");
}
