/** Reads a stored-only zip, which is how Joy writes an EPUB. */
export function readStoredZip(
  bytes: Uint8Array,
): { name: string; data: Uint8Array; method: number; extra: number }[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const files: { name: string; data: Uint8Array; method: number; extra: number }[] = [];
  let offset = 0;
  while (offset + 30 <= bytes.length) {
    if (view.getUint32(offset, true) !== 0x04034b50) break;
    const method = view.getUint16(offset + 8, true);
    const size = view.getUint32(offset + 18, true);
    const nameLen = view.getUint16(offset + 26, true);
    const extra = view.getUint16(offset + 28, true);
    const name = new TextDecoder().decode(bytes.slice(offset + 30, offset + 30 + nameLen));
    const start = offset + 30 + nameLen + extra;
    files.push({ name, data: bytes.slice(start, start + size), method, extra });
    offset = start + size;
  }
  return files;
}

/**
 * Structural checks an EPUB 3 reader and epubcheck both require of this package.
 * The official epubcheck jar is not shipped with Joy; these are the rules it would
 * fail this generator on.
 */
export function epubPackageIssues(bytes: Uint8Array): string[] {
  const issues: string[] = [];
  const files = readStoredZip(bytes);
  const first = files[0];
  if (!first || first.name !== "mimetype") issues.push("mimetype is not the first file.");
  else {
    if (first.method !== 0) issues.push("mimetype is compressed.");
    if (first.extra !== 0) issues.push("mimetype has an extra field.");
    if (new TextDecoder().decode(first.data) !== "application/epub+zip") {
      issues.push("mimetype is not application/epub+zip.");
    }
  }
  const text = new Map(files.map((file) => [file.name, new TextDecoder().decode(file.data)]));
  const container = text.get("META-INF/container.xml") ?? "";
  if (!container.includes('full-path="OEBPS/content.opf"')) {
    issues.push("container.xml does not point at the package.");
  }
  const opf = text.get("OEBPS/content.opf") ?? "";
  if (!opf.includes('version="3.0"')) issues.push("package is not EPUB 3.");
  if (!opf.includes('properties="nav"')) issues.push("the navigation document is not marked.");
  if (!opf.includes('property="dcterms:modified"'))
    issues.push("the package has no modified date.");
  if (!opf.includes("<dc:title>")) issues.push("the package has no title.");
  if (!opf.includes("<dc:language>")) issues.push("the package has no language.");
  const spine = [...opf.matchAll(/idref="([^"]+)"/g)].map((match) => match[1] ?? "");
  if (!spine.includes("title")) issues.push("the spine has no title page.");
  if (!spine.includes("nav")) issues.push("the spine has no contents.");
  if (!spine.some((id) => id.startsWith("chapter-"))) issues.push("the spine has no chapter.");
  const titleAt = spine.indexOf("title");
  const navAt = spine.indexOf("nav");
  const firstChapter = spine.findIndex((id) => id.startsWith("chapter-"));
  if (!(titleAt >= 0 && navAt > titleAt && firstChapter > navAt)) {
    issues.push("front matter is not before the chapters.");
  }
  for (const [name, body] of text) {
    if (!name.endsWith(".xhtml") && !name.endsWith(".opf") && name !== "META-INF/container.xml") {
      continue;
    }
    if (!body.startsWith("<?xml")) issues.push(`${name} is not XML.`);
    if ((body.match(/<html/g) ?? []).length !== 1 && name.endsWith(".xhtml")) {
      issues.push(`${name} is missing its html root.`);
    }
  }
  const nav = text.get("OEBPS/nav.xhtml") ?? "";
  if (!nav.includes('epub:type="toc"')) issues.push("contents has no toc nav.");
  if (!nav.includes('epub:type="landmarks"')) issues.push("contents has no landmarks.");
  if (!nav.includes("chapter-1.xhtml") && spine.some((id) => id.startsWith("chapter-"))) {
    issues.push("the contents does not link to the first chapter.");
  }
  return issues;
}
