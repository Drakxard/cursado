// src/text-runs.ts — convert between styled TextRun[] (the stored model) and the contenteditable
// DOM the editor manipulates. Pure + framework-free so it's straightforward to reason about/test.
//
// The stored model is intentionally flat: each run is a span of text plus optional marks
// (bold/italic/underline/strike/color/highlight/link and inline fonts). The base font, size and
// alignment live on the TextObject. Newlines live as "\n" inside run text and render as <br>.
//
// Marks are applied in the editor with document.execCommand (with styleWithCSS), which emits inline
// <span style> / <b> / <a> etc.; elementToRuns() flattens whatever the browser produced back into
// runs by resolving each text node's effective marks from its ancestors.

import { DEFAULT_TEXT_SIZE, DEFAULT_TEXT_FONT, type TextRun, type TextAlign } from "@komuboard/shared";

type Marks = Omit<TextRun, "text">;

function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}
function escapeAttr(s: string): string {
  return escapeHtml(s).replace(/"/g, "&quot;");
}

/** Normalize a CSS colour (rgb()/rgba()/#rgb/#rrggbb) to lowercase #rrggbb, or "" if unparseable. */
export function colorToHex(c: string): string {
  const s = c.trim();
  if (!s) return "";
  if (s[0] === "#") {
    if (s.length === 4) return ("#" + s[1] + s[1] + s[2] + s[2] + s[3] + s[3]).toLowerCase();
    return s.slice(0, 7).toLowerCase();
  }
  const m = s.match(/rgba?\(([^)]+)\)/i);
  if (m && m[1]) {
    const [r, g, b] = m[1].split(",").map((p) => parseFloat(p.trim()));
    if (r === undefined || g === undefined || b === undefined) return "";
    if ([r, g, b].some((n) => Number.isNaN(n))) return "";
    const hex = (n: number): string =>
      Math.max(0, Math.min(255, Math.round(n)))
        .toString(16)
        .padStart(2, "0");
    return ("#" + hex(r) + hex(g) + hex(b)).toLowerCase();
  }
  if (typeof document !== "undefined" && CSS.supports("color", s)) {
    const ctx = document.createElement("canvas").getContext("2d");
    if (ctx) {
      ctx.fillStyle = s;
      if (ctx.fillStyle !== s) return colorToHex(ctx.fillStyle);
    }
  }
  return "";
}

/** A colour safe to interpolate into a `style="…"` attribute we then set via innerHTML: strictly
 *  `#hex` (3–8 digits — what the toolbar emits). The anchored hex-only charset admits no CSS
 *  metacharacter (`;`, `:`, `(`, `"`, `>`), so a hostile peer can't smuggle `background:url(evil)` or
 *  markup through `run.color`/`run.highlight`. Anything else is dropped. (colorToHex is NOT safe here
 *  — its named-colour branch returns arbitrary strings.) */
export function safeColor(c: string): string {
  const s = c.trim();
  return /^#[0-9a-f]{3,8}$/i.test(s) ? s.toLowerCase() : "";
}

/** Only allow benign link schemes — drops javascript:/data: etc. from untrusted peer data. */
export function safeHref(raw: string): string {
  const s = raw.trim();
  if (/^(https?:|mailto:)/i.test(s)) return s;
  if (/^[\w-]+(\.[\w-]+)+([/?#].*)?$/i.test(s)) return "https://" + s; // bare domain → assume https
  return "";
}

function runToHtml(run: TextRun, fontSize?: number, baseFont?: string): string {
  let html = escapeHtml(run.text).replace(/\n/g, "<br>");
  const styles: string[] = [];
  if (fontSize != null) styles.push(`font-size:${fontSize * (run.fontScale ?? 1)}px`);
  else if (run.fontScale && Number.isFinite(run.fontScale) && run.fontScale > 0 && run.fontScale <= 100)
    styles.push(`font-size:${run.fontScale}em`);
  const font = run.fontFamily ?? baseFont;
  if (font && /^[\p{L}\p{N}\s,'"_-]{1,200}$/u.test(font)) styles.push(`font-family:${font}`);
  if (run.bold) styles.push("font-weight:700");
  if (run.italic) styles.push("font-style:italic");
  const deco: string[] = [];
  if (run.underline) deco.push("underline");
  if (run.strike) deco.push("line-through");
  if (deco.length) styles.push("text-decoration:" + deco.join(" "));
  const color = run.color && safeColor(run.color);
  if (color) styles.push("color:" + color);
  const highlight = run.highlight && safeColor(run.highlight);
  if (highlight) styles.push("background-color:" + highlight);
  if (styles.length) html = `<span style="${escapeAttr(styles.join(";"))}">${html}</span>`;
  if (run.link) {
    const href = safeHref(run.link);
    if (href) html = `<a href="${escapeAttr(href)}" rel="noopener noreferrer">${html}</a>`;
  }
  return html;
}

/** Render runs to an HTML string (for display + for seeding the editor). Empty → "". */
export function runsToHtml(runs: TextRun[], fontSize?: number, fontFamily?: string): string {
  return runs.map((run) => runToHtml(run, fontSize, fontFamily)).join("");
}

/** Plain text of runs (newlines preserved) — for empty checks + width measuring. */
export function runsToText(runs: TextRun[]): string {
  return runs.map((r) => r.text).join("");
}

/** Split logical lines without losing marks, links, bullets or numbering. */
export function splitRunLines(runs: TextRun[]): TextRun[][] {
  const lines: TextRun[][] = [[]];
  for (const run of runs)
    run.text
      .replace(/\r\n?/g, "\n")
      .split("\n")
      .forEach((text, i) => {
        if (i) lines.push([]);
        if (text) lines[lines.length - 1]!.push({ ...run, text });
      });
  return lines.filter((line) => runsToText(line).trim());
}

/** Only sentence periods and explicit list items delimit rows; copied line wraps are spaces. */
export function splitBranchRunLines(runs: TextRun[]): TextRun[][] {
  const text = runsToText(runs);
  const items = new Set<number>(), numberingDots = new Set<number>();
  for (const match of text.matchAll(/(?:^|\r?\n)[ \t]*(?:\d+(?:\.\d+)*[.)]|[•●◦▪■‣⁃*+-])\s+/g)) {
    const start = match.index! + match[0].search(/\S/);
    items.add(start);
    for (let at = start; at < match.index! + match[0].length; at++)
      if (text[at] === ".") numberingDots.add(at);
  }
  // Typographic bullets also delimit inline lists, without treating hyphens in prose as bullets.
  for (const match of text.matchAll(/(?:^|\s)[•●◦▪■‣⁃]\s+/g))
    items.add(match.index! + match[0].search(/\S/));
  const separators = new Map<number, { end: number; value: string }>();
  for (const match of text.matchAll(/\s+/g)) {
    const start = match.index!, end = start + match[0].length;
    const before = text.slice(Math.max(0, start - 16), start - 1);
    const period = text[start - 1] === "." && !numberingDots.has(start - 1) &&
      !/\b(?:sr|sra|srta|dr|dra|prof|ing|lic|ud|uds|etc|ej|aprox)$/i.test(before);
    separators.set(start, { end, value: start === 0 || end === text.length ? "" : period || items.has(end) ? "\n" : " " });
  }
  let offset = 0, skipUntil = 0;
  const normalized: TextRun[] = [];
  for (const run of runs) {
    let value = "";
    for (const char of run.text) {
      const separator = separators.get(offset);
      if (separator) {
        value += separator.value;
        skipUntil = separator.end;
      }
      if (offset >= skipUntil) value += char;
      offset += char.length;
    }
    if (value) normalized.push({ ...run, text: value });
  }
  return splitRunLines(normalized);
}

/** Import only supported text formatting, never the source page's widths, layout or active DOM. */
export function clipboardToRuns(html: string, text: string, baseFontSize = DEFAULT_TEXT_SIZE): TextRun[] {
  if (!html) return [{ text: text.replace(/\r\n?/g, "\n") }];
  const parsed = new DOMParser().parseFromString(html, "text/html");
  parsed.querySelectorAll("script,style,iframe,object,embed,noscript,template").forEach((el) => el.remove());
  const runs = elementToRuns(parsed.body, baseFontSize);
  return runsToText(runs).trim() ? runs : [{ text: text.replace(/\r\n?/g, "\n") }];
}

/** A new board text uses the first span's font as its base; other spans keep their relative sizes. */
export function clipboardToText(html: string, text: string): { runs: TextRun[]; fontSize: number; fontFamily: string; align: TextAlign } {
  const runs = clipboardToRuns(html, text);
  const first = runs.find((run) => run.text.trim());
  const factor = first?.fontScale ?? 1;
  const fontFamily = first?.fontFamily ?? DEFAULT_TEXT_FONT;
  const fontSize = DEFAULT_TEXT_SIZE * factor;
  for (const run of runs) {
    const ratio = (run.fontScale ?? 1) / factor;
    if (Math.abs(ratio - 1) < .0001) delete run.fontScale;
    else run.fontScale = ratio;
    if (run.fontFamily === fontFamily) delete run.fontFamily;
  }
  const parsed = html ? new DOMParser().parseFromString(html, "text/html") : null;
  const alignment = parsed?.body.querySelector<HTMLElement>('[style*="text-align"], [align]');
  const value = alignment?.style.textAlign || alignment?.getAttribute("align");
  const align = value === "center" || value === "right" ? value : "left";
  return { runs, fontSize, fontFamily, align };
}

const BULLET = "• ";
/** True when every non-empty line of the runs begins with a bullet marker. */
export function runsAreBulleted(runs: TextRun[]): boolean {
  const lines = runsToText(runs)
    .split("\n")
    .filter((l) => l.trim());
  return lines.length > 0 && lines.every((l) => l.startsWith(BULLET));
}
/** Toggle a "• " prefix on every non-empty line (whole-box bullets), preserving inline formatting. */
export function toggleBulletRuns(runs: TextRun[]): TextRun[] {
  const add = !runsAreBulleted(runs);
  // Split the flat runs into per-line groups so we can prefix each line without losing marks.
  const lines: TextRun[][] = [[]];
  for (const r of runs) {
    const segs = r.text.split("\n");
    segs.forEach((seg, i) => {
      if (i > 0) lines.push([]);
      if (seg) lines[lines.length - 1]!.push({ ...r, text: seg });
    });
  }
  const lineText = (ln: TextRun[]): string => ln.map((r) => r.text).join("");
  for (const ln of lines) {
    if (!lineText(ln).trim()) continue;
    if (add) {
      if (!lineText(ln).startsWith(BULLET)) ln.unshift({ text: BULLET });
    } else {
      const first = ln[0];
      if (first?.text.startsWith(BULLET)) first.text = first.text.slice(BULLET.length);
    }
  }
  const out: TextRun[] = [];
  lines.forEach((ln, i) => {
    if (i > 0) out.push({ text: "\n" });
    out.push(...ln);
  });
  return out;
}

/** Boolean marks that can be toggled across a whole box (the selection-toolbar use). */
export type BoolMark = "bold" | "italic" | "underline" | "strike";
/** True when every non-empty run carries the boolean mark (so the toolbar shows it "on"). */
export function allRunsHaveMark(runs: TextRun[], mark: BoolMark): boolean {
  const real = runs.filter((r) => r.text.length > 0);
  return real.length > 0 && real.every((r) => !!r[mark]);
}
/** Toggle a boolean mark across every run (whole-box): if all have it, clear it; else set it. */
export function toggleBoolMarkAllRuns(runs: TextRun[], mark: BoolMark): TextRun[] {
  const turnOff = allRunsHaveMark(runs, mark);
  return runs.map((r) => {
    const next = { ...r };
    if (turnOff) delete next[mark];
    else next[mark] = true;
    return next;
  });
}
/** Set (or clear, when value is "") a colour/highlight/link mark across every run (whole-box). */
export function setMarkAllRuns(
  runs: TextRun[],
  key: "color" | "highlight" | "link",
  value: string,
): TextRun[] {
  return runs.map((r) => {
    const next = { ...r };
    if (value) next[key] = value;
    else delete next[key];
    return next;
  });
}

function sameMarks(a: Marks, b: Marks): boolean {
  return (
    (a.fontScale ?? 1) === (b.fontScale ?? 1) && (a.fontFamily ?? "") === (b.fontFamily ?? "") &&
    !!a.bold === !!b.bold &&
    !!a.italic === !!b.italic &&
    !!a.underline === !!b.underline &&
    !!a.strike === !!b.strike &&
    (a.color ?? "") === (b.color ?? "") &&
    (a.highlight ?? "") === (b.highlight ?? "") &&
    (a.link ?? "") === (b.link ?? "")
  );
}

/** Append text under the given marks, merging into the previous run when the marks match. */
function pushText(runs: TextRun[], text: string, marks: Marks): void {
  if (!text) return;
  const last = runs[runs.length - 1];
  if (last && sameMarks(last, marks)) last.text += text;
  else runs.push({ ...marks, text });
}

function hasDecoration(el: HTMLElement, kind: string): boolean {
  const d = el.style.textDecorationLine || el.style.textDecoration || "";
  return d.includes(kind);
}

function walk(node: Node, marks: Marks, runs: TextRun[], baseFontSize: number): void {
  for (const child of Array.from(node.childNodes)) {
    if (child.nodeType === Node.TEXT_NODE) {
      pushText(runs, child.nodeValue ?? "", marks);
      continue;
    }
    if (child.nodeType !== Node.ELEMENT_NODE) continue;
    const el = child as HTMLElement;
    const tag = el.tagName;
    if (tag === "BR") {
      pushText(runs, "\n", marks);
      continue;
    }
    // The browser wraps lines in <div>/<p> on Enter → newline before a block's content (but not
    // before the very first line).
    if (tag === "DIV" || tag === "P" || tag === "LI" || tag === "UL" || tag === "OL") {
      const last = runs[runs.length - 1];
      if (last && !last.text.endsWith("\n")) pushText(runs, "\n", marks);
    }
    const m: Marks = { ...marks };
    const size = el.style.fontSize;
    if (size) {
      const match = size.match(/^([\d.]+)(px|pt|em|rem|%)$/);
      if (match) {
        const n = Number(match[1]), unit = match[2];
        const inherited = (marks.fontScale ?? 1) * baseFontSize;
        const px = unit === "px" ? n : unit === "pt" ? n * 4 / 3 : unit === "rem" ? n * 16 : unit === "%" ? inherited * n / 100 : inherited * n;
        if (px > 0 && px / baseFontSize <= 100) m.fontScale = px / baseFontSize;
      }
    }
    if (el.style.fontFamily) m.fontFamily = el.style.fontFamily;
    if (tag === "LI") {
      const list = el.parentElement;
      if (list?.tagName === "OL") {
        let number = Number(list.getAttribute("start") || 1);
        for (const sibling of Array.from(list.children)) {
          if (sibling.tagName !== "LI") continue;
          if (sibling.hasAttribute("value")) number = Number(sibling.getAttribute("value"));
          if (sibling === el) break;
          number++;
        }
        pushText(runs, `${Number.isFinite(number) ? number : 1}. `, marks);
      } else pushText(runs, "• ", marks);
    }
    const fw = el.style.fontWeight;
    if (tag === "B" || tag === "STRONG" || fw === "bold" || (parseInt(fw, 10) || 0) >= 600)
      m.bold = true;
    if (tag === "I" || tag === "EM" || el.style.fontStyle === "italic") m.italic = true;
    if (tag === "U" || hasDecoration(el, "underline")) m.underline = true;
    if (tag === "S" || tag === "STRIKE" || tag === "DEL" || hasDecoration(el, "line-through"))
      m.strike = true;
    if (el.style.color) m.color = colorToHex(el.style.color);
    if (el.style.backgroundColor) m.highlight = colorToHex(el.style.backgroundColor);
    if (tag === "FONT" && el.getAttribute("color")) m.color = colorToHex(el.getAttribute("color")!);
    if (tag === "A") {
      const href = el.getAttribute("href");
      if (href) m.link = href;
    }
    walk(el, m, runs, baseFontSize);
    if (tag === "LI" || tag === "OL" || tag === "UL") {
      const last = runs[runs.length - 1];
      if (last && !last.text.endsWith("\n")) pushText(runs, "\n", marks);
    }
  }
}

/** Serialize a contenteditable element's content into flat styled runs. */
export function elementToRuns(root: HTMLElement, baseFontSize = parseFloat(root.style.fontSize) || DEFAULT_TEXT_SIZE): TextRun[] {
  const runs: TextRun[] = [];
  walk(root, {}, runs, baseFontSize);
  // Trim a single trailing newline the browser often leaves (e.g. a final empty <div>).
  const last = runs[runs.length - 1];
  if (last && last.text.endsWith("\n")) {
    last.text = last.text.slice(0, -1);
    if (!last.text) runs.pop();
  }
  return runs;
}
