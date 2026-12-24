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

// pdfjs ends the line where slanted text starts (an italic made by slanting, as Chrome does), even inside a word: "ana@e" / "xample.com".
function glued(a: PdfItem, b: PdfItem): boolean {
  const [s, t] = [a.transform, b.transform];
  return !!s && !!t && !s[1] && !t[1] && s[2] !== t[2] && Math.abs(s[5] - t[5]) <= Y_TOLERANCE && !apart(a, b);
}

export function pageText(items: PdfItem[]): string {
  let out = "";
  let lastY: number | undefined;
  let last: PdfItem | undefined;
  let word: PdfItem | undefined; // the last item with text: a line end can be an empty item of its own
  for (const it of items) {
    if (typeof it.str !== "string") continue;
    const y = it.transform?.[5];
    if (it.str && word && out.endsWith("\n") && glued(word, it)) out = out.slice(0, -1);
    else if (out && lastY !== undefined && y !== undefined && Math.abs(y - lastY) > Y_TOLERANCE && !out.endsWith("\n")) out += "\n";
    else if (out && (it.str || !it.hasEOL) && !out.endsWith("\n") && !/\s$/.test(out) && !/^\s/.test(it.str) && last && apart(last, it)) out += " ";
    out += it.str;
    if (it.hasEOL) out += "\n";
    if (y !== undefined) lastY = y;
    last = it;
    if (it.str) word = it;
  }
  return out.split("\n").map((l) => l.trim()).join("\n").trim();
}

const HEADERS_MAX = 20; // three for each section
const HEADER_MAX = 200_000; // bytes of one header once unpacked; a letterhead has a few thousand
const XML_CHARS: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

/** The lines of the page headers of a DOCX, where letterheads keep the contact data: mammoth reads only the body. Empty when there is none or it cannot be read. */
export async function docxHeader(file: ArrayBuffer): Promise<string> {
  let headers = 0;
  const lines = new Set<string>(); // the first page, the even pages and the old copy of a text box repeat them
  try {
    const zip = new DataView(file);
    let end = file.byteLength - 22; // the end record of the zip, after which only a comment of up to 64 KB can come
    while (end >= 0 && end > file.byteLength - 65_558 && zip.getUint32(end, true) !== 0x06054b50) end--;
    for (let at = zip.getUint32(end + 16, true), n = zip.getUint16(end + 10, true); n > 0 && zip.getUint32(at, true) === 0x02014b50; n--) {
      const name = zip.getUint16(at + 28, true), start = zip.getUint32(at + 42, true), packed = zip.getUint16(at + 10, true) === 8;
      if (/^word\/header\d*\.xml$/.test(new TextDecoder().decode(new Uint8Array(file, at + 46, name))) && headers++ < HEADERS_MAX) {
        const data = new Uint8Array(file, start + 30 + zip.getUint16(start + 26, true) + zip.getUint16(start + 28, true), zip.getUint32(at + 20, true));
        const stream = new Blob([data]).stream();
        const reader = (packed ? stream.pipeThrough(new DecompressionStream("deflate-raw")) : stream).getReader();
        const decoder = new TextDecoder();
        let xml = "", size = 0;
        for (let r = await reader.read(); !r.done && size <= HEADER_MAX; r = await reader.read()) { size += r.value.byteLength; xml += decoder.decode(r.value, { stream: true }); }
        if (size > HEADER_MAX) await reader.cancel();
        else for (const p of xml.split("</w:p>")) {
          // a paragraph that starts inside another one is a text box; whatever separates two texts on the page separates them here
          const text = [...p.matchAll(/<w:t(?: [^<>]*)?>([^<]*)|<w:(tab|ptab|br|cr|p|noBreakHyphen)(?=[\s/>])[^<>]*>/g)].map((m) => m[1] ?? (m[2] === "noBreakHyphen" ? "-" : /tab/.test(m[2]) ? " " : "\n")).join("");
          lines.add(text.replace(/&(amp|lt|gt|quot|apos);/g, (_, c: string) => XML_CHARS[c]).trim());
        }
      }
      at += 46 + name + zip.getUint16(at + 30, true) + zip.getUint16(at + 32, true);
    }
  } catch { /* the body is still read */ }
  return [...lines].filter(Boolean).join("\n");
}

type DocxNode = { type: string; value?: string; children?: DocxNode[] };
/** The text of a DOCX body as mammoth's own extractRawText writes it, plus the line ends that it drops: a break inside a paragraph, and the start of a text box. */
export function docxBody(root: DocxNode): string {
  let out = "";
  const walk = (node: DocxNode) => {
    if (node.type === "text") out += node.value;
    else if (node.type === "tab") out += "\t";
    else if (node.type === "break") out += "\n";
    else {
      const paragraph = node.type === "paragraph";
      if (paragraph && out && !out.endsWith("\n")) out += "\n";
      node.children?.forEach(walk);
      if (paragraph) out += "\n\n";
    }
  };
  walk(root);
  return out;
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
    const mammoth: { convertToHtml(o: { arrayBuffer: ArrayBuffer }, options: { transformDocument(d: DocxNode): DocxNode }): Promise<unknown> } = await import("mammoth/mammoth.browser.js");
    const arrayBuffer = await file.arrayBuffer();
    let body = "";
    await mammoth.convertToHtml({ arrayBuffer }, { transformDocument: (d) => { body = docxBody(d); return { ...d, children: [] }; } }); // the text is all we need: no HTML is made
    text = `${await docxHeader(arrayBuffer)}\n\n${body}`;
  }
  text = text.trim();
  if (text.length < 200) throw new Error("unreadable");
  return text;
}
