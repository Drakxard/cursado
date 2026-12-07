import { objectsMap, orderArray } from "@komuboard/shared";
import type * as Y from "yjs";
import type { BoardCanvas } from "./canvas";
import { createFormulaEvaluator } from "../../../../pizarraproyecto-main/src/formulas_excel";
import { DEFAULT_SEARCH_OPTIONS, findBoardMatches, findTextMatches, type BoardMatch, type SearchItem, type SearchOptions } from "./board-search-model";
import "./board-search.css";

const NS = "http://www.w3.org/2000/svg";
const ALL = "board-find-matches", ACTIVE = "board-find-current";
const glyph = (path: string) => `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${path}"/></svg>`;

function searchableItems(doc: Y.Doc): SearchItem[] {
  const objects = objectsMap(doc);
  return [...new Set([...orderArray(doc).toArray(), ...objects.keys()])].flatMap(id => {
    const map = objects.get(id);
    if (map?.get("type") !== "text") return [];
    const study = map.get("study") as { kind?: string; table?: { name?: string; cells: { input: string }[][] } } | undefined;
    let text: string;
    if (study?.kind === "table" && study.table?.cells) {
      const evaluate = createFormulaEvaluator(study.table.cells);
      text = [study.table.name || "Tabla", ...study.table.cells.map((row, r) => row.map((_cell, c) => String(evaluate(r, c))).join("\t"))].join("\n");
    } else text = ((map.get("runs") || []) as { text?: string }[]).map(run => run.text || "").join("");
    return text ? [{ id, text }] : [];
  });
}

/** Map visible text back to real DOM ranges, keeping inline formatting and links intact. */
function matchingRanges(element: Element, query: string, options: SearchOptions): Range[] {
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
  const spans: { node: Text; start: number; end: number }[] = [];
  let text = "", node: Node | null;
  while ((node = walker.nextNode())) {
    if (node.nodeType === Node.ELEMENT_NODE) {
      if (["BR", "TR", "TD", "TH", "CAPTION"].includes((node as Element).tagName)) text += "\n";
      continue;
    }
    if (node.parentElement?.closest("button,script,style,.katex-mathml,.study-card-actions")) continue;
    const value = node.textContent || "", start = text.length;
    text += value;
    spans.push({ node: node as Text, start, end: text.length });
  }
  return findTextMatches(text, query, options).flatMap(match => {
    const first = spans.find(span => span.end > match.start), last = spans.find(span => span.end >= match.end && span.start < match.end);
    if (!first || !last) return [];
    const range = document.createRange();
    range.setStart(first.node, Math.max(0, match.start - first.start));
    range.setEnd(last.node, match.end - last.start);
    return [range];
  });
}

export function createBoardSearch({ doc, canvas, board }: { doc: Y.Doc; canvas: BoardCanvas; board: HTMLElement }) {
  const lifetime = new AbortController(), options: SearchOptions = { ...DEFAULT_SEARCH_OPTIONS };
  const panel = document.createElement("section");
  panel.className = "board-find"; panel.hidden = true;
  panel.setAttribute("role", "search"); panel.setAttribute("aria-label", "Buscar en la pizarra");
  panel.innerHTML = `${glyph("m21 21-5-5M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0")}
    <input type="text" role="searchbox" aria-label="Buscar en la pizarra" placeholder="Buscar…" maxlength="500" spellcheck="false" autocomplete="off">
    <span class="board-find-count" role="status" aria-live="polite"></span>
    <button type="button" data-find="previous" aria-label="Coincidencia anterior" title="Anterior (Mayús + Enter)">${glyph("m7 14 5-5 5 5")}</button>
    <button type="button" data-find="next" aria-label="Coincidencia siguiente" title="Siguiente (Enter)">${glyph("m7 10 5 5 5-5")}</button>
    <button type="button" data-find="options" aria-label="Opciones de búsqueda" aria-expanded="false" title="Opciones">${glyph("M6 3v5m0 5v8M12 3v11m0 5v2M18 3v2m0 5v11M3 8h6m0 6h6m0-9h6")}</button>
    <button type="button" data-find="close" aria-label="Cerrar búsqueda" title="Cerrar (Esc)">${glyph("m6 6 12 12M6 18 18 6")}</button>
    <div class="board-find-options" hidden>
      <label><input type="checkbox" data-option="matchCase"> Distinguir mayúsculas</label>
      <label><input type="checkbox" data-option="matchAccents"> Distinguir tildes</label>
      <label><input type="checkbox" data-option="wholeWord"> Palabras completas</label>
    </div>`;
  const query = panel.querySelector<HTMLInputElement>('input[role="searchbox"]')!;
  const count = panel.querySelector<HTMLElement>(".board-find-count")!;
  const previous = panel.querySelector<HTMLButtonElement>('[data-find="previous"]')!;
  const next = panel.querySelector<HTMLButtonElement>('[data-find="next"]')!;
  const settings = panel.querySelector<HTMLElement>(".board-find-options")!;
  const settingsButton = panel.querySelector<HTMLButtonElement>('[data-find="options"]')!;
  const veil = document.createElementNS(NS, "svg");
  veil.classList.add("board-find-veil"); veil.setAttribute("aria-hidden", "true"); veil.style.display = "none";
  const fallback = document.createElementNS(NS, "g"), wash = document.createElementNS(NS, "path");
  wash.setAttribute("fill", "white"); wash.setAttribute("fill-opacity", ".62"); wash.setAttribute("fill-rule", "evenodd");
  veil.append(fallback, wash); document.body.append(veil, panel);
  const hasHighlights = typeof Highlight !== "undefined" && typeof CSS !== "undefined" && "highlights" in CSS;
  let opened = false, hits: BoardMatch[] = [], current = -1, frame = 0, refreshFrame = 0;
  let resumeEdit: (() => void) | undefined;
  let editingView: ReturnType<BoardCanvas["captureStudyReviewView"]> | undefined;

  const clearHighlights = () => {
    if (hasHighlights) { CSS.highlights.delete(ALL); CSS.highlights.delete(ACTIVE); }
    fallback.replaceChildren();
  };
  const paint = () => {
    frame = 0; clearHighlights();
    const hit = hits[current];
    if (!opened || !hit || !query.value.trim()) { veil.style.display = "none"; return; }
    const activeElement = board.querySelector<HTMLElement>(`.text-layer > [data-id="${CSS.escape(hit.id)}"]`);
    if (!activeElement) { veil.style.display = "none"; return; }
    const bounds = activeElement.getBoundingClientRect(), width = innerWidth, height = innerHeight;
    const x = Math.max(0, bounds.left - 4), y = Math.max(0, bounds.top - 4);
    const right = Math.min(width, bounds.right + 4), bottom = Math.min(height, bounds.bottom + 4);
    if (right <= x || bottom <= y) { veil.style.display = "none"; return; }
    veil.setAttribute("viewBox", `0 0 ${width} ${height}`);
    wash.setAttribute("d", `M0 0H${width}V${height}H0Z M${x} ${y}H${right}V${bottom}H${x}Z`);
    veil.style.display = "block";
    const matchingIds = new Set(hits.map(match => match.id)), passive: Range[] = [], active: Range[] = [];
    for (const id of matchingIds) {
      const element = board.querySelector<HTMLElement>(`.text-layer > [data-id="${CSS.escape(id)}"]`);
      if (!element) continue;
      const ranges = matchingRanges(element, query.value, options);
      ranges.forEach((range, occurrence) => {
        if (id === hit.id && occurrence === hit.occurrence) active.push(range);
        else if (passive.length < 2000) passive.push(range);
      });
    }
    if (hasHighlights) {
      CSS.highlights.set(ALL, new Highlight(...passive));
      CSS.highlights.set(ACTIVE, new Highlight(...active));
    } else {
      for (const [ranges, color] of [[passive, "#ffe65a"], [active, "#ff9d2e"]] as const)
        for (const range of ranges) for (const rect of range.getClientRects()) {
          const box = document.createElementNS(NS, "rect");
          for (const [key, value] of Object.entries({ x: rect.x, y: rect.y, width: rect.width, height: rect.height, rx: 2 })) box.setAttribute(key, String(value));
          box.setAttribute("fill", color); box.setAttribute("fill-opacity", ".65"); fallback.append(box);
        }
    }
  };
  const schedulePaint = () => { if (opened && !frame) frame = requestAnimationFrame(paint); };
  const showCurrent = () => {
    count.textContent = `${hits.length ? current + 1 : 0} de ${hits.length}`;
    previous.disabled = next.disabled = !hits.length;
    canvas.revealSearchResult(hits[current]?.id);
    schedulePaint();
  };
  const refresh = (reset = false) => {
    refreshFrame = 0;
    if (!opened) return;
    const old = hits[current];
    hits = findBoardMatches(searchableItems(doc), query.value, options);
    const retained = !reset && old ? hits.findIndex(hit => hit.id === old.id && hit.start === old.start && hit.end === old.end) : -1;
    current = hits.length ? retained >= 0 ? retained : reset ? 0 : Math.min(Math.max(current, 0), hits.length - 1) : -1;
    showCurrent();
  };
  const scheduleRefresh = () => { if (opened && !refreshFrame) refreshFrame = requestAnimationFrame(() => refresh()); };
  const step = (direction: number) => { if (hits.length) { current = (current + direction + hits.length) % hits.length; showCurrent(); } };
  const open = () => {
    if (!opened) {
      const view = canvas.captureStudyReviewView();
      resumeEdit = canvas.suspendStudyEdits(); editingView = resumeEdit ? view : undefined;
      opened = true; panel.hidden = false;
      refresh(true);
    }
    query.focus(); query.select();
  };
  const close = (resume = true) => {
    if (!opened) return;
    opened = false; panel.hidden = true; settings.hidden = true; settingsButton.setAttribute("aria-expanded", "false");
    cancelAnimationFrame(frame); cancelAnimationFrame(refreshFrame); frame = refreshFrame = 0;
    clearHighlights(); veil.style.display = "none"; canvas.revealSearchResult();
    const restore = resumeEdit; resumeEdit = undefined;
    if (resume) {
      if (restore) {
        if (editingView && !board.querySelector(".komu-text-editor")) canvas.restoreStudyReviewView(editingView);
        restore();
      } else if (!board.querySelector(".komu-text-editor")) { board.tabIndex = -1; board.focus({ preventScroll: true }); }
    }
    editingView = undefined;
  };
  query.addEventListener("input", () => refresh(true));
  panel.addEventListener("keydown", event => { event.stopPropagation(); if (event.key === "Enter") { event.preventDefault(); step(event.shiftKey ? -1 : 1); } });
  panel.addEventListener("click", event => {
    const action = (event.target as Element).closest<HTMLElement>("[data-find]")?.dataset.find;
    if (action === "previous") step(-1);
    if (action === "next") step(1);
    if (action === "close") close();
    if (action === "options") { settings.hidden = !settings.hidden; settingsButton.setAttribute("aria-expanded", String(!settings.hidden)); }
  });
  panel.addEventListener("change", event => {
    const checkbox = event.target as HTMLInputElement, key = checkbox.dataset.option as keyof SearchOptions;
    if (key in options) { options[key] = checkbox.checked; refresh(true); }
  });
  window.addEventListener("keydown", event => {
    if (document.querySelector("dialog[open],.vr-root")) return;
    const modifier = event.ctrlKey || event.metaKey;
    if (modifier && !event.altKey && event.key.toLowerCase() === "f") { event.preventDefault(); event.stopImmediatePropagation(); open(); }
    else if (opened && event.key === "Escape") { event.preventDefault(); event.stopImmediatePropagation(); close(); }
    else if (event.key === "F3" || (opened && modifier && event.key.toLowerCase() === "g")) {
      event.preventDefault(); event.stopImmediatePropagation(); if (!opened) open(); else step(event.shiftKey ? -1 : 1);
    }
  }, { capture: true, signal: lifetime.signal });
  document.addEventListener("board-find-open", open, { signal: lifetime.signal });
  window.addEventListener("resize", schedulePaint, { signal: lifetime.signal });
  const observer = new MutationObserver(schedulePaint);
  observer.observe(board, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ["style", "class"] });
  objectsMap(doc).observeDeep(scheduleRefresh); orderArray(doc).observe(scheduleRefresh);
  return {
    destroy() {
      close(false); lifetime.abort(); observer.disconnect();
      objectsMap(doc).unobserveDeep(scheduleRefresh); orderArray(doc).unobserve(scheduleRefresh);
      veil.remove(); panel.remove();
    },
  };
}
