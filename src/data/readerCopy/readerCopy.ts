import { readProse, type ProseRun } from "../manuscriptText";
import css from "./page.css?raw";
import script from "./page.js?raw";

export interface ReaderCopy {
  bookId: string;
  /** One per saved file, so two rounds of reading never mix. */
  copyId: string;
  title: string;
  author: string;
  /** What the writer says to the reader before the first page. */
  hello: string;
  /** Asked after every chapter, and after the last page. */
  chapterQuestions: string[];
  endQuestions: string[];
  /** Addresses that hold the whole picture, by the address in the text. */
  pictures?: Record<string, string>;
  chapters: { title: string; scenes: { id: string; body: string }[] }[];
}

const escape = (text: string) =>
  text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");

function runsHtml(runs: ProseRun[]): string {
  return runs
    .map((run) => {
      let piece = escape(run.text).replace(/\n/g, "<br>");
      if (run.strike) piece = `<del>${piece}</del>`;
      if (run.underline) piece = `<u>${piece}</u>`;
      if (run.italic) piece = `<em>${piece}</em>`;
      if (run.bold) piece = `<strong>${piece}</strong>`;
      return piece;
    })
    .join("");
}

/**
 * One file that opens in any browser. The words are plain HTML, so they can be read even where
 * scripts are off. It may load nothing and call nothing, so the book stays in the file.
 */
export function readerCopyHtml(copy: ReaderCopy): string {
  const title = escape(copy.title);
  const chapters = copy.chapters
    .map((chapter, index) => {
      const heading = escape(chapter.title);
      let count = 0;
      const scenes = chapter.scenes
        .map((scene) => {
          const place = `data-scene="${escape(scene.id)}" data-chapter="${heading}"`;
          return readProse(scene.body)
            .map((block) => {
              if (block.kind === "rule") return `<p class="break">⁂</p>`;
              if (block.image) {
                const address = copy.pictures?.[block.image.src];
                const alt = escape(block.image.alt);
                return address ? `<p class="break"><img src="${address}" alt="${alt}"></p>` : "";
              }
              count += 1;
              const id = `id="p${index + 1}-${count}"`;
              const html = runsHtml(block.runs);
              if (block.kind === "heading") return `<h3>${html}</h3>`;
              if (block.kind === "quote")
                return `<blockquote><p class="p" ${id} ${place}>${html}</p></blockquote>`;
              const mark = block.kind === "item" && block.marker ? `${escape(block.marker)} ` : "";
              return `<p class="p${mark ? " item" : ""}" ${id} ${place}>${mark}${html}</p>`;
            })
            .join("\n");
        })
        .filter(Boolean)
        .join(`\n<p class="break">⁂</p>\n`);
      const last = index === copy.chapters.length - 1;
      const asked = [...copy.chapterQuestions, ...(last ? copy.endQuestions : [])];
      const sceneId = chapter.scenes[0]?.id ?? "";
      const questions = asked
        .map(
          (question, at) =>
            `<label>${escape(question)}<textarea data-question="q${index + 1}-${at + 1}" data-asked="${escape(question)}" data-scene="${escape(sceneId)}" data-chapter="${heading}"></textarea></label>`,
        )
        .join("");
      return `<section id="ch${index + 1}"><h2>${heading}</h2>\n${scenes}\n${questions ? `<div class="ask ui">${questions}</div>` : ""}</section>`;
    })
    .join("\n");
  const contents = copy.chapters
    .map((chapter, index) => `<li><a href="#ch${index + 1}">${escape(chapter.title)}</a></li>`)
    .join("");
  const facts = JSON.stringify({
    bookId: copy.bookId,
    copyId: copy.copyId,
    title: copy.title,
    author: copy.author,
  }).replaceAll("<", "\\u003c");
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data:">
<meta name="robots" content="noindex">
<title>${title}</title>
<style>${css}</style>
</head>
<body>
<main>
<h1>${title}</h1>
${copy.author ? `<p class="by ui">${escape(copy.author)}</p>` : ""}
<div class="intro ui">
${copy.hello.trim() ? `<p>${escape(copy.hello.trim())}</p>` : ""}
<div id="who" hidden>
<p>Tap any paragraph to leave a comment. Select words first to comment on just those. Your comments stay in this browser until you send them.</p>
<label>Your name<input id="reader" autocomplete="name" maxlength="60"></label>
</div>
<noscript><p>This preview cannot take comments. Open the file in a browser on a computer to leave them, or read here and write back by email.</p></noscript>
</div>
${copy.chapters.length > 1 ? `<nav class="ui" aria-label="Chapters"><ol>${contents}</ol></nav>` : ""}
${chapters}
</main>
<div class="bar ui" hidden>
<span id="count" role="status"></span>
<button id="smaller" class="size" type="button" aria-label="Smaller text">A−</button>
<button id="larger" class="size" type="button" aria-label="Larger text">A+</button>
<button id="send" class="main" type="button">Send comments</button>
</div>
<script type="application/json" id="book">${facts}</script>
<script>${script.replaceAll("</script", "<\\/script")}</script>
</body>
</html>
`;
}

export interface ReaderComment {
  id: string;
  sceneId: string;
  chapter: string;
  /** Empty for the answer to a question about the whole chapter. */
  quote: string;
  asked: string;
  text: string;
  created: string;
}

export interface ReaderComments {
  bookId: string;
  title: string;
  reader: string;
  comments: ReaderComment[];
}

/** Reads a file that came back by mail. Anything could be in it, so every field is checked. */
export function readReaderComments(source: string): ReaderComments {
  const wrong = new Error("That is not a comments file from a Joy reader copy.");
  let raw: unknown;
  try {
    raw = JSON.parse(source.replace(/^\uFEFF/, "").trim());
  } catch {
    throw wrong;
  }
  const file = raw as Partial<Record<string, unknown>> | null;
  if (file?.joy !== "reader-comments" || !Array.isArray(file.comments)) throw wrong;
  const text = (value: unknown, limit: number) =>
    typeof value === "string" ? value.trim().slice(0, limit) : "";
  const seen = new Set<string>();
  const comments: ReaderComment[] = [];
  for (const item of file.comments.slice(0, 5000) as unknown[]) {
    if (!item || typeof item !== "object") continue;
    const row = item as Record<string, unknown>;
    const id = text(row.id, 64).replace(/[^\w-]/g, "");
    const body = text(row.text, 5000);
    if (!id || !body || seen.has(id)) continue;
    seen.add(id);
    const when = Date.parse(text(row.created, 40));
    comments.push({
      id,
      sceneId: text(row.sceneId, 80),
      chapter: text(row.chapter, 300),
      quote: text(row.quote, 400),
      asked: text(row.asked, 300),
      text: body,
      created: new Date(Number.isNaN(when) ? Date.now() : when).toISOString(),
    });
  }
  return {
    bookId: text(file.bookId, 80),
    title: text(file.title, 300),
    reader: text(file.reader, 60) || "A reader",
    comments,
  };
}
