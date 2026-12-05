export interface ImportedChapter {
  title: string;
  body: string;
}

export function splitManuscript(text: string): ImportedChapter[] {
  const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/);
  const sections: { title: string; lines: string[] }[] = [];
  let current: { title: string; lines: string[] } | null = null;
  for (const line of lines) {
    const title = headingTitle(line);
    if (title) {
      if (current) sections.push(current);
      current = { title, lines: [] };
    } else if (current) {
      current.lines.push(line);
    } else if (line.trim()) {
      current = { title: "Opening", lines: [line] };
    }
  }
  if (current) sections.push(current);
  const chapters = sections
    .map((section) => ({ title: section.title, body: section.lines.join("\n").trim() }))
    .filter((section) => section.body || section.title !== "Opening");
  if (chapters.length === 0 && text.trim()) return [{ title: "Opening", body: text.trim() }];
  return chapters;
}

function headingTitle(line: string): string | null {
  const markdown = /^(#{1,2})\s+(.+?)\s*$/.exec(line);
  if (markdown?.[2]) return markdown[2].trim();
  const chapter = /^(?:chapter|part)\s+([0-9IVXLC]+)\b[:.\-\s]*(.*)$/i.exec(line.trim());
  if (!chapter?.[1]) return null;
  const rest = chapter[2]?.trim() ?? "";
  return rest ? `Chapter ${chapter[1]}: ${rest}` : `Chapter ${chapter[1]}`;
}

export async function docxToMarkdown(data: ArrayBuffer): Promise<string> {
  const mammoth = await import("mammoth");
  const result = await mammoth.default.convertToHtml({ arrayBuffer: data });
  return result.value
    .replace(/<h1[^>]*>(.*?)<\/h1>/gi, "# $1\n")
    .replace(/<h2[^>]*>(.*?)<\/h2>/gi, "## $1\n")
    .replace(/<[^>]+>/g, "");
}

export async function pdfToText(data: ArrayBuffer): Promise<string> {
  const pdfjs = await import("pdfjs-dist");
  if (!pdfjs.GlobalWorkerOptions.workerSrc) {
    pdfjs.GlobalWorkerOptions.workerSrc = new URL(
      "pdfjs-dist/build/pdf.worker.min.mjs",
      import.meta.url,
    ).toString();
  }
  const document = await pdfjs.getDocument({ data: new Uint8Array(data) }).promise;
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
