import { decodeBase64 } from "@/lib/base64";
import { isOwnPicture, picturesIn } from "./pictures";
import { escapeLead } from "./safeParagraph";
import { isSceneBreak } from "./sceneBreaks";

export interface ImportedChapter {
  title: string;
  body: string;
  /** Text before the first heading: a title page, copyright, a dedication. */
  frontMatter?: boolean;
  /** Its scenes, when the file names them. Otherwise the marks between scenes part the body. */
  scenes?: ImportedScene[];
  synopsis?: string;
  /** Pictures from a Word file, by the address that stands for each in the text until it is saved. */
  pictures?: Record<string, File>;
}

export interface ImportedScene {
  title: string;
  body: string;
  synopsis?: string;
  status?: string;
  labels?: string[];
  notes?: { quote: string; body: string }[];
}

export const FRONT_MATTER_TITLE = "Front matter";

export function splitManuscript(text: string): ImportedChapter[] {
  const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/);
  const sections: Section[] = [];
  let current: Section | null = null;
  let headings = 0;
  for (const line of lines) {
    const title = headingTitle(line);
    if (title) {
      headings += 1;
      if (current) sections.push(current);
      current = { title, lines: [], level: /^#{1,2}(?=\s)/.exec(line)?.[0].length };
    } else if (current) {
      current.lines.push(line);
    } else if (line.trim()) {
      current = { title: FRONT_MATTER_TITLE, lines: [line], frontMatter: true };
    }
  }
  if (current) sections.push(current);
  // With no headings at all, the whole file is one opening chapter, as before.
  if (headings === 0) return text.trim() ? [{ title: "Opening", body: text.trim() }] : [];
  return joinHeadings(sections)
    .map((section) => {
      const chapter: ImportedChapter = {
        title: section.title,
        body: section.lines.join("\n").trim(),
      };
      if (section.frontMatter) chapter.frontMatter = true;
      return chapter;
    })
    .filter((section) => section.body || !section.frontMatter);
}

interface Section {
  title: string;
  lines: string[];
  frontMatter?: boolean;
  /** 1 or 2 for a Heading 1 or 2, and nothing for a plain "Chapter 3" line. */
  level?: number | undefined;
}

/**
 * Many manuscripts set a chapter's number on one line and its name on the next. Both are headings,
 * but they are one chapter: "Chapter One" then "The Quiet Harbor" is "Chapter One: The Quiet Harbor".
 * Any other bare Heading 1 takes the Heading 2 below it when that is the only one it has.
 */
function joinHeadings(sections: Section[]): Section[] {
  const empty = (section: Section) => !section.lines.some((line) => line.trim());
  const out: Section[] = [];
  for (let i = 0; i < sections.length; i += 1) {
    const section = sections[i]!;
    const next = sections[i + 1];
    const after = sections[i + 2];
    const pair = section.level === 1 && next?.level === 2 && after?.level !== 2;
    const label = BARE_LABEL.test(section.title);
    // The heading after "Part One" may be the part's name or its first chapter. With text under
    // it, it is a chapter.
    const part = /^part\b/i.test(section.title);
    const named =
      next !== undefined &&
      !section.frontMatter &&
      empty(section) &&
      !LABEL_START.test(next.title) &&
      (part ? label && empty(next) : label || pair);
    if (named) {
      out.push({ title: `${section.title}: ${next.title}`, lines: next.lines });
      i += 1;
    } else {
      out.push(section);
    }
  }
  return out;
}

const NUMBER_WORD =
  "(?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand)";
const SPELLED = `${NUMBER_WORD}(?:[-\\s]+(?:and[-\\s]+)?${NUMBER_WORD})*`;
const NUMBER = `(?:[0-9]+[A-Z]?|[IVXLC]+|${SPELLED})`;
const SEPARATOR = "\\s*[:.\\-–—]\\s*";

const CHAPTER_LINE = new RegExp(
  `^(chapter|part)\\s+(${NUMBER})\\]?(?=$|[\\s:.\\-–—])(?:${SEPARATOR}|\\s+)?(.*)$`,
  "i",
);
const SECTION_LINE = new RegExp(
  `^(prologue|epilogue|interlude)(?:\\s+(${NUMBER}))?(?=$|[\\s:.\\-–—])(?:${SEPARATOR}(.*))?$`,
  "i",
);

/** A chapter's number, or "Prologue", with no name after it. */
const BARE_LABEL = new RegExp(
  `^(?:(?:chapter|part)\\s+${NUMBER}|(?:prologue|epilogue|interlude)(?:\\s+${NUMBER})?)$`,
  "i",
);
const LABEL_START = new RegExp(
  `^(?:(?:chapter|part)\\s+${NUMBER}|prologue|epilogue|interlude)(?=$|[\\s:.\\-–—])`,
  "i",
);

/** Longer lines are prose that happens to start with "Chapter", not a heading. */
const MAX_HEADING = 90;

export function headingTitle(line: string): string | null {
  // "# # #" parts two scenes; it does not name a chapter.
  if (isSceneBreak(line, "text")) return null;
  const markdown = /^(#{1,2})\s+(.+?)\s*#*\s*$/.exec(line);
  if (markdown?.[2]) return stripEmphasis(markdown[2]).trim() || null;
  const plain = stripEmphasis(line).replace(/\s+/g, " ").trim();
  if (!plain || plain.length > MAX_HEADING) return null;
  const chapter = CHAPTER_LINE.exec(plain);
  if (chapter?.[1] && chapter[2]) {
    const label = `${capitalize(chapter[1])} ${numberLabel(chapter[2])}`;
    const rest = (chapter[3] ?? "").replace(/^[\s\].:–—-]+/u, "").trim();
    return rest ? `${label}: ${rest}` : label;
  }
  const section = SECTION_LINE.exec(plain);
  if (section?.[1]) {
    const label = section[2]
      ? `${capitalize(section[1])} ${numberLabel(section[2])}`
      : capitalize(section[1]);
    const rest = section[3]?.trim() ?? "";
    return rest ? `${label}: ${rest}` : label;
  }
  return null;
}

/** Removes Markdown bold and italic marks that wrap a whole heading or words in it. */
function stripEmphasis(text: string): string {
  return text
    .replace(/(\*\*|__)(.+?)\1/g, "$2")
    .replace(/(^|[^*\w])[*_]([^*_]+)[*_](?=$|[^*\w])/g, "$1$2");
}

/** "forty-seven" → "Forty-Seven"; digits and Roman numerals stay as written. */
function numberLabel(number: string): string {
  if (/^[0-9]+[A-Z]?$/i.test(number)) return number.toUpperCase();
  if (/^[IVXLC]+$/i.test(number) && !new RegExp(`^${SPELLED}$`, "i").test(number)) {
    return number.toUpperCase();
  }
  return number
    .split(/([-\s]+)/)
    .map((part) => (/^and$/i.test(part) ? "and" : /[-\s]/.test(part) ? part : capitalize(part)))
    .join("");
}

function capitalize(word: string): string {
  return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
}

/** Files a manuscript can come from. */
export const MANUSCRIPT_FILES = ".docx,.pdf,.txt,.md,.markdown,.fountain,.fdx";

export const isScriptFile = (name: string) => /\.(?:fountain|fdx)$/i.test(name);

/** Reads a manuscript file on this computer and splits it into chapters. */
export async function readManuscriptFile(file: File): Promise<ImportedChapter[]> {
  const name = file.name.toLowerCase();
  if (name.endsWith(".docx")) {
    const pictures = new Map<string, File>();
    const markdown = htmlToMarkdown(await wordToHtml(await file.arrayBuffer(), pictures));
    return splitManuscript(markdown).map((chapter) => {
      const own = picturesIn(chapter.body).filter((src) => pictures.has(src));
      if (!own.length) return chapter;
      return {
        ...chapter,
        pictures: Object.fromEntries(own.map((src) => [src, pictures.get(src)!])),
      };
    });
  }
  if (isScriptFile(name)) {
    const { readFinalDraft, readFountain } = await import("./screenplay");
    const text = await file.text();
    return (name.endsWith(".fdx") ? readFinalDraft(text) : readFountain(text)).chapters;
  }
  if (name.endsWith(".pdf")) return splitManuscript(await pdfToText(await file.arrayBuffer()));
  return splitManuscript(await file.text());
}

export async function docxToMarkdown(data: ArrayBuffer): Promise<string> {
  return htmlToMarkdown(await wordToHtml(data));
}

/** Pictures are put in the map when there is one, and left out of the text when there is not. */
export async function wordToHtml(data: ArrayBuffer, pictures?: Map<string, File>): Promise<string> {
  const mammoth = await import("mammoth");
  // The browser build reads arrayBuffer; the Node build, used by the tests, reads buffer.
  const input = { arrayBuffer: data, buffer: data } as unknown as { arrayBuffer: ArrayBuffer };
  const convertImage = mammoth.default.images.imgElement(async (image) => {
    if (!pictures) return { src: "" };
    const end = image.contentType.split("/").pop()?.replace(/\W.*$/u, "") || "png";
    const src = `assets/from-word-${pictures.size + 1}.${end}`;
    const bytes = decodeBase64(await image.readAsBase64String());
    const name = `picture-${pictures.size + 1}.${end}`;
    pictures.set(src, new File([bytes as BlobPart], name, { type: image.contentType }));
    return { src };
  });
  const options = { styleMap: ["u => u"], convertImage };
  return (await mammoth.default.convertToHtml(input, options)).value;
}

/**
 * Turns the simple HTML mammoth writes into Markdown: one paragraph per block,
 * headings as #, and bold and italics kept as ** and *.
 */
export function htmlToMarkdown(html: string): string {
  const pictures: string[] = [];
  const text = html
    .replace(/<img\b[^>]*>/gi, (tag) => {
      const src = /\bsrc="([^"]*)"/i.exec(tag)?.[1] ?? "";
      if (!isOwnPicture(src)) return "";
      const alt = decodeEntities(/\balt="([^"]*)"/i.exec(tag)?.[1] ?? "");
      pictures.push(`![${alt.replace(/[[\]\\\s]+/g, " ").trim()}](${src})`);
      return `${PICTURE}${pictures.length - 1}${PICTURE}`;
    })
    // An asterisk or underscore typed in Word is that character, not Markdown.
    .replace(/(^|>)([^<]+)/g, (_, edge: string, words: string) => edge + escapeWords(words))
    .replace(/<(?:p|li|blockquote|div)(?:\s[^>]*)?>/gi, LEAD)
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1>/gi, (_, level: string, inner: string) => {
      // A picture in a heading stands below it.
      const shown = (inner.match(PICTURES) ?? []).join("");
      const words = inner.replace(PICTURES, "").trim();
      const named = words.replace(/<[^>]*>/g, "").trim();
      return `\n\n${named ? `${"#".repeat(Number(level))} ${words}` : ""}\n\n${shown}\n\n`;
    })
    .replace(/<(strong|b)\b[^>]*>([\s\S]*?)<\/\1>/gi, (_, _tag: string, inner: string) =>
      wrap(inner, "**"),
    )
    .replace(/<(em|i)\b[^>]*>([\s\S]*?)<\/\1>/gi, (_, _tag: string, inner: string) =>
      wrap(inner, "*"),
    )
    .replace(/<s\b[^>]*>([\s\S]*?)<\/s>/gi, (_, inner: string) => wrap(inner, "~~"))
    .replace(/<u>([\s\S]*?)<\/u>/gi, (_, inner: string) => wrap(inner, UNDER, UNDER_END))
    .replace(/<\/(p|li|blockquote|div|tr)>/gi, "\n\n")
    .replace(/<[^>]+>/g, "");
  return decodeEntities(text)
    .split("\n")
    .map((line) => {
      if (!line.includes(LEAD)) return line;
      const words = line.replaceAll(LEAD, "");
      return isSceneBreak(words) ? words : escapeLead(words);
    })
    .join("\n")
    .replace(/[ \t]*\ue013(\d+)\ue013[ \t]*/g, (_, at: string) => `\n\n${pictures[Number(at)]}\n\n`)
    .replaceAll(UNDER, "<u>")
    .replaceAll(UNDER_END, "</u>")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** For a page that shows its text as typed, such as the Library: no backslashes in front of marks. */
export function withoutEscapes(markdown: string): string {
  return markdown.replace(/\\(?=[^\w\s])/g, "");
}

/** Stands on both sides of a picture's number while its text is worked on. */
const PICTURE = "\ue013";
const PICTURES = /\ue013\d+\ue013/g;
/** Stands where a paragraph began, until its first words are known. */
const LEAD = "\ue010";
/** Hold an underline while other tags are dropped. */
const UNDER = "\ue011";
const UNDER_END = "\ue012";

function escapeWords(text: string): string {
  // A line of marks is a scene break, and is left as it was typed.
  if (/^[\s*_]*$/.test(text)) return text;
  return text.replace(/\\(?=[^\w\s])/g, "\\\\").replace(/[*_`]/g, "\\$&");
}

/** Wraps text in emphasis marks, keeping spaces outside them so the Markdown stays valid. */
function wrap(inner: string, mark: string, end = mark): string {
  const match = /^(\s*)([\s\S]*?)(\s*)$/.exec(inner);
  const core = match?.[2] ?? "";
  if (!core.replace(PICTURES, "").trim()) return inner;
  return `${match?.[1] ?? ""}${mark}${core}${end}${match?.[3] ?? ""}`;
}

function decodeEntities(text: string): string {
  return (
    text
      .replace(/&nbsp;/g, " ")
      // "<b" and "&copy;" typed as words would read back as a tag and a sign.
      .replace(/&lt;(?![a-z/!?])/gi, "<")
      .replace(/&gt;/g, ">")
      .replace(/&quot;/g, '"')
      .replace(/&#39;|&apos;/g, "'")
      .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => String.fromCodePoint(parseInt(hex, 16)))
      .replace(/&#([0-9]+);/g, (_, dec: string) => String.fromCodePoint(Number(dec)))
      .replace(/&amp;(?!#?\w+;)/g, "&")
  );
}

export async function pdfToText(data: ArrayBuffer): Promise<string> {
  const { openPdf } = await import("@/lib/pdf");
  const document = await openPdf(new Uint8Array(data));
  const pages: string[] = [];
  for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber += 1) {
    const page = await document.getPage(pageNumber);
    const content = await page.getTextContent();
    pages.push(
      content.items
        .map((item) => ("str" in item ? item.str : ""))
        .join(" ")
        .replace(/\s+/g, " ")
        .trim(),
    );
  }
  return pages.filter(Boolean).join("\n\n");
}
