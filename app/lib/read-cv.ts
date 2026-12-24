export const MAX_BYTES = 2_097_152;
const PDF = "application/pdf";
const DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

export function isValidCvFile(f: File): boolean {
  const n = f.name.toLowerCase();
  const ok = (n.endsWith(".pdf") && (f.type === PDF || f.type === "")) || (n.endsWith(".docx") && (f.type === DOCX || f.type === ""));
  return ok && f.size > 0 && f.size <= MAX_BYTES;
}

export type PdfItem = { str?: string; hasEOL?: boolean; transform?: number[]; width?: number; height?: number };

// A line of the PDF is a line of the text: break at hasEOL or when the vertical position moves more than Y_TOLERANCE.
const Y_TOLERANCE = 2;
// pdfjs sends most spaces itself. It sends none for a small gap before smaller text or for a jump back on the line (an accent drawn over its letter jumps back too, but less than one letter). In font sizes.
const SPACE_GAP = 0.15;
const JUMP_BACK = 1;
function apart(a: PdfItem, b: PdfItem): boolean {
  const gap = (b.transform?.[4] ?? 0) - (a.transform?.[4] ?? 0) - (a.width ?? 0);
  const size = Math.min(a.height ?? 0, b.height ?? 0);
  return gap > SPACE_GAP * size || gap < -JUMP_BACK * size;
}

export function pageText(items: PdfItem[]): string {
  let out = "";
  let lastY: number | undefined;
  let last: PdfItem | undefined;
  for (const it of items) {
    if (typeof it.str !== "string") continue;
    const y = it.transform?.[5];
    if (out && lastY !== undefined && y !== undefined && Math.abs(y - lastY) > Y_TOLERANCE && !out.endsWith("\n")) out += "\n";
    else if (out && !out.endsWith("\n") && !/\s$/.test(out) && !/^\s/.test(it.str) && last && apart(last, it)) out += " ";
    out += it.str;
    if (it.hasEOL) out += "\n";
    if (y !== undefined) lastY = y;
    last = it;
  }
  return out.split("\n").map((l) => l.trim()).join("\n").trim();
}

export async function readCv(file: File): Promise<string> {
  let text: string;
  if (file.name.toLowerCase().endsWith(".pdf")) {
    const pdfjs = await import("pdfjs-dist");
    pdfjs.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url).toString();
    const pdf = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
    const pages: string[] = [];
    for (let i = 1; i <= pdf.numPages; i++) {
      const content = await (await pdf.getPage(i)).getTextContent();
      pages.push(pageText(content.items as PdfItem[]));
    }
    text = pages.join("\n\n");
  } else {
    // @ts-expect-error mammoth ships no types for its browser build
    const mammoth: { extractRawText(o: { arrayBuffer: ArrayBuffer }): Promise<{ value: string }> } = await import("mammoth/mammoth.browser");
    text = (await mammoth.extractRawText({ arrayBuffer: await file.arrayBuffer() })).value;
  }
  text = text.trim();
  if (text.length < 200) throw new Error("unreadable");
  return text;
}
