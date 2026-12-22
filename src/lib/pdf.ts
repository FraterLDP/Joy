import * as pdfjs from "pdfjs-dist";

pdfjs.GlobalWorkerOptions.workerSrc ||= new URL(
  "pdfjs-dist/build/pdf.worker.min.mjs",
  import.meta.url,
).toString();

/** Opens a PDF on this computer, to read its text or draw its pages. */
export function openPdf(data: Uint8Array) {
  return pdfjs.getDocument({ data }).promise;
}
