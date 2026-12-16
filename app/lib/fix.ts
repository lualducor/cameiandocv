// Reads one fix string exactly as the API returns it. Pure: no imports, tested in test/fix.test.ts.
export type Part = { t: string; k: "same" | "del" | "ins" };
export type ParsedFix =
  | { kind: "diff"; parts: Part[] }
  | { kind: "quote"; note: string; sentence: string }
  | { kind: "plain"; text: string };

/** Word diff: shared leading and trailing words stay, the middle becomes one struck run and one fixed run. */
export function wordDiff(before: string, after: string): Part[] {
  const a = before.split(/\s+/).filter(Boolean);
  const b = after.split(/\s+/).filter(Boolean);
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  let j = 0;
  while (j < a.length - i && j < b.length - i && a[a.length - 1 - j] === b[b.length - 1 - j]) j++;
  const out: Part[] = [];
  if (i) out.push({ t: a.slice(0, i).join(" "), k: "same" });
  if (a.length - j > i) out.push({ t: a.slice(i, a.length - j).join(" "), k: "del" });
  if (b.length - j > i) out.push({ t: b.slice(i, b.length - j).join(" "), k: "ins" });
  if (j) out.push({ t: a.slice(a.length - j).join(" "), k: "same" });
  return out;
}

/** null means the fix changes nothing and is not shown. */
export function parseFix(f: string): ParsedFix | null {
  const diff = /^«([\s\S]+)» → «([\s\S]+)»$/.exec(f);
  if (diff) {
    const same = diff[1].trim() === diff[2].trim();
    return same ? null : { kind: "diff", parts: wordDiff(diff[1], diff[2]) };
  }
  const quote = /^([\s\S]*?): «([\s\S]+)»\.?$/.exec(f);
  // the note ends with the connector before the quote ("…, a" or "… en"), which reads as noise once the sentence sits above it
  if (quote) return { kind: "quote", note: quote[1].replace(/,?\s+(?:a|en)$/, ""), sentence: quote[2] };
  return { kind: "plain", text: f };
}
