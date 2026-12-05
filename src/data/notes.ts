export function stripNoteMarkup(markdown: string): string {
  return markdown.replace(/<span\b[^>]*\bdata-note-id="[^"]*"[^>]*>([\s\S]*?)<\/span>/gi, "$1");
}
