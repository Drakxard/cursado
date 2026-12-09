import {
  BranchIndex,
  detachBranchChildren,
  objectsMap,
  setBranchParent,
  type BranchMode,
} from "@komuboard/shared";
import type * as Y from "yjs";
import type { Camera } from "./text-layer";
import "./branches.css";

export interface BranchRect {
  x: number;
  y: number;
  width: number;
  height: number;
}
interface BranchHost {
  doc: Y.Doc;
  root: HTMLElement;
  camera(): Camera;
  bounds(id: string): BranchRect | null;
  activate(id: string): void;
  expand(id: string): void;
  isDragging(): boolean;
  selectEdge(): void;
  canInteract(): boolean;
}

/** Outline chrome and derived edges; ordinary board objects remain the editable content. */
export class BranchLayer {
  index: BranchIndex;
  readonly folded = new Set<string>();
  private readonly root = document.createElement("div");
  private readonly svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  private readonly controls = document.createElement("div");
  private readonly bar = document.createElement("div");
  private selectedEdge: string | null = null;
  private candidate: string | undefined;
  draft: { parent: string; rect: BranchRect } | null = null;
  exporting = false;
  private highlighted?: HTMLElement;
  private readonly buttons = new Map<string, HTMLButtonElement>();
  private dropTarget: string | undefined;
  private dragActive = false;
  /** Drag expansion is local preview until a destination is committed. */
  readonly expanded = new Set<string>();
  /** Find reveals are local and independent of drag previews and saved folding. */
  readonly searchExpanded = new Set<string>();
  private dragRect?: BranchRect;
  private dragPoint?: { x: number; y: number };
  private dragMoving = new Set<string>();

  /** Saved space never shrinks when its contents are rearranged or folded. */
  area(id: string): BranchRect | null {
    const host = this.host.bounds(id);
    if (!host) return null;
    const saved = objectsMap(this.host.doc).get(id)?.get("branchArea") as BranchRect | undefined;
    const rows = (this.index.children.get(id) ?? []).filter(child => !this.dragMoving.has(child))
      .flatMap(child => { const r = this.host.bounds(child); return r ? [r] : []; });
    if (saved && [saved.x, saved.y, saved.width, saved.height].every(Number.isFinite) && saved.width > 0 && saved.height > 0)
      rows.push({ ...saved, x: host.x + saved.x + 72, y: host.y + saved.y + 72,
        width: Math.max(0, saved.width - 144), height: Math.max(0, saved.height - 144) });
    if (this.draft?.parent === id) rows.push(this.draft.rect);
    if (!rows.length) return null;
    const x = Math.min(...rows.map(r => r.x)) - 72, y = Math.min(...rows.map(r => r.y)) - 72;
    return { x, y, width: Math.max(320, Math.max(...rows.map(r => r.x + r.width)) + 72 - x),
      height: Math.max(180, Math.max(...rows.map(r => r.y + r.height)) + 72 - y) };
  }

  saveAreas(): void {
    this.sync();
    for (const id of this.index.enabled) {
      const map = objectsMap(this.host.doc).get(id), host = this.host.bounds(id), area = this.area(id);
      if (!map || map.get("locked") === true || !host || !area || this.index.collapsed.has(id)) continue;
      // Remember ownership before growing any areas. Open branches need the same
      // protection as folded branches when another node creates overlapping space.
      const contents = [...this.index.children.get(id) ?? []];
      if (JSON.stringify(map.get("branchAreaContents")) !== JSON.stringify(contents)) map.set("branchAreaContents", contents);
      const next = { ...area, x: area.x - host.x, y: area.y - host.y };
      if (JSON.stringify(map.get("branchArea")) !== JSON.stringify(next)) map.set("branchArea", next);
    }
  }

  private targetAt(rect: BranchRect, moving: Set<string>, point?: { x: number; y: number }): string | undefined {
    let target: string | undefined, best = Infinity, bestGap = Infinity;
    const center = point ?? { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
    // A nearby row to the left is a more precise destination than its parent's
    // large free area. Compare vertical spans to accommodate multiline notes.
    for (const id of [...objectsMap(this.host.doc).keys()].sort()) {
      // A closed row is still a visible horizontal destination. Its hidden area
      // remains excluded below; only dropping beside the title opens the branch.
      if (!this.acceptsChildren(id, moving) || this.folded.has(id)) continue;
      const row = this.host.bounds(id);
      if (!row) continue;
      const gap = rect.x - (row.x + row.width);
      const offset = Math.max(0, rect.y - (row.y + row.height), row.y - (rect.y + rect.height));
      // Tree leaf nodes can receive their first child. Compare vertical spans
      // so a short title can associate beside the middle of a multiline note.
      if (gap < 0 || gap > 180 || offset > 0) continue;
      const blocked = [...objectsMap(this.host.doc).keys()].some(other => {
        if (moving.has(other) || !this.isVisible(other) || objectsMap(this.host.doc).get(other)?.get("type") === "connector") return false;
        const bounds = this.host.bounds(other);
        return bounds && rect.x < bounds.x + bounds.width && rect.x + rect.width > bounds.x &&
          rect.y < bounds.y + bounds.height && rect.y + rect.height > bounds.y;
      });
      if (blocked) continue;
      // A tall image can overlap several rows. Aim with the cursor rather than
      // always choosing the row closest to the image's left edge.
      const score = Math.abs(center.y - (row.y + row.height / 2));
      if (score < best || (score === best && gap < bestGap)) {
        best = score; bestGap = gap; target = id;
      }
    }
    if (target) return target;
    best = Infinity;
    for (const id of [...this.index.enabled].sort()) {
      if (!this.acceptsChildren(id, moving) || this.index.collapsed.has(id) || this.folded.has(id)) continue;
      const area = this.area(id);
      if (!area || center.x < area.x || center.x > area.x + area.width ||
          center.y < area.y || center.y > area.y + area.height) continue;
      const score = area.width * area.height;
      if (score < best) { best = score; target = id; }
    }
    return target;
  }

  private acceptsChildren(id: string, exclude: Set<string>): boolean {
    const map = objectsMap(this.host.doc).get(id);
    if (!map || !this.index.enabled.has(id) || exclude.has(id) || !this.isVisible(id) || map.get("locked") === true ||
      map.get("type") === "connector" || map.get("type") === "stroke") return false;
    // An empty text editor must not become an invisible association target.
    if (map.get("type") === "text" && !map.get("shape") && !map.get("bg")) {
      const runs = map.get("runs") as { text?: string }[] | undefined;
      if (!runs?.some(run => run.text?.trim())) return false;
    }
    return true;
  }

  /** Pointer capture keeps DOM enter events on the canvas during a drag; hit-test controls in world space. */
  dragOver(point: { x: number; y: number }, moving: Set<string>, rect?: BranchRect, _id?: string): void {
    this.dragActive = true;
    this.dragRect = rect;
    this.dragPoint = { ...point };
    this.dragMoving = new Set(moving);
    // Rearranging existing contents keeps their owner until explicitly detached.
    const bound = [...moving].some(id => {
      const parent = this.index.parents.get(id);
      return parent && !moving.has(parent);
    });
    const target = rect && !bound ? this.targetAt(rect, moving, this.dragPoint) : undefined;
    // Never retain a target after leaving its actual hit area.
    this.dropTarget = target;
  }

  endDrag(): void {
    this.dropTarget = undefined;
    this.dragActive = false;
    this.expanded.clear();
    this.dragRect = undefined;
    this.dragPoint = undefined;
    this.dragMoving.clear();
  }

  constructor(private readonly host: BranchHost) {
    this.index = new BranchIndex(host.doc);
    this.root.className = "branch-layer";
    this.svg.classList.add("branch-edges");
    this.controls.className = "branch-controls";
    this.bar.className = "branch-bar";
    this.bar.setAttribute("role", "toolbar");
    this.bar.setAttribute("aria-label", "Tipo de conexión de la rama");
    for (const [mode, icon, label] of [
      ["block", "─┤", "Bloque"],
      ["implication", "⋖", "Implicación"],
    ] as const) {
      const button = document.createElement("button");
      button.type = "button";
      button.dataset.mode = mode;
      button.textContent = `${icon} ${label}`;
      button.addEventListener("click", () => this.setMode(mode));
      this.bar.append(button);
    }
    this.bar.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      e.stopPropagation();
    });
    this.root.append(this.svg, this.controls, this.bar);
    host.root.append(this.root);
    host.root.addEventListener("pointerdown", this.dismiss, true);
  }

  private readonly dismiss = (e: PointerEvent): void => {
    if ((e.target as Element).closest(".branch-layer")) return;
    this.clearEdge();
  };

  sync(): void {
    this.index = new BranchIndex(this.host.doc, this.folded, [...this.expanded, ...this.searchExpanded]);
    if (
      this.selectedEdge &&
      (!this.isVisible(this.selectedEdge) ||
        this.index.collapsed.has(this.selectedEdge) ||
        !this.index.children.get(this.selectedEdge)?.length)
    )
      this.selectedEdge = null;
  }

  isVisible(id: string): boolean {
    return !this.index.hidden.has(id);
  }

  clearEdge(): void {
    this.selectedEdge = null;
    this.bar.hidden = true;
    this.svg.querySelectorAll(".selected").forEach((el) => el.classList.remove("selected"));
  }

  deleteEdge(): boolean {
    if (!this.selectedEdge) return false;
    const id = this.selectedEdge;
    this.clearEdge();
    if (objectsMap(this.host.doc).get(id)?.get("locked") !== true)
      detachBranchChildren(this.host.doc, id);
    return true;
  }

  private setMode(mode: BranchMode): void {
    if (!this.selectedEdge) return;
    const map = objectsMap(this.host.doc).get(this.selectedEdge);
    if (map?.get("locked") !== true) map?.set("branchMode", mode);
  }

  preview(_point?: { x: number; y: number }, _id?: string): void {
    this.candidate = this.dragActive ? this.dropTarget : undefined;
    this.layout();
  }

  /** Grow saved space around moved contents instead of disconnecting at its border. */
  retainContents(selected: Iterable<string>, moving: Set<string>): void {
    for (const id of selected) {
      const parent = this.index.parents.get(id);
      if (!parent || moving.has(parent)) continue;
      const map = objectsMap(this.host.doc).get(parent), host = this.host.bounds(parent), r = this.host.bounds(id);
      const area = this.area(parent);
      if (!map || !host || !r || !area || map.get("locked") === true) continue;
      const x = Math.min(area.x, r.x - 72), y = Math.min(area.y, r.y - 72);
      map.set("branchArea", { x: x - host.x, y: y - host.y,
        width: Math.max(area.x + area.width, r.x + r.width + 72) - x,
        height: Math.max(area.y + area.height, r.y + r.height + 72) - y });
    }
  }

  associate(id: string): void {
    const r = this.host.bounds(id);
    if (!r) return;
    const parent = this.index.parents.get(id);
    // Commit precisely the destination shown during the last drag update.
    const exclude = this.index.descendants(id); exclude.add(id);
    const actual = this.dragRect ? this.targetAt(this.dragRect, new Set([...this.dragMoving, ...exclude]), this.dragPoint) : undefined;
    const target = actual === this.dropTarget && actual && this.acceptsChildren(actual, exclude) ? actual : undefined;
    // A deliberate drop makes spatial membership an explicit tree connection.
    if (target && (target !== parent || this.index.spatial.has(id))) {
      setBranchParent(this.host.doc, id, target);
    }
    if (target) {
      if (this.index.collapsed.has(target)) objectsMap(this.host.doc).get(target)?.set("branchCollapsed", false);
      // Persist only the preview-expanded path leading to the chosen destination.
      let at: string | undefined = target;
      while (at) {
        if (this.expanded.has(at)) objectsMap(this.host.doc).get(at)?.set("branchCollapsed", false);
        at = this.index.parents.get(at);
      }
    }
    this.candidate = undefined;
  }

  layout(): void {
    const { scale, x: cx, y: cy } = this.host.camera();
    this.root.style.setProperty("--branch-scale", String(scale));
    const screen = (x: number, y: number) => `${x * scale + cx} ${y * scale + cy}`;
    const paths: SVGPathElement[] = [],
      buttons: HTMLButtonElement[] = [];
    this.highlighted?.classList.remove("branch-association-candidate");
    this.highlighted = this.candidate
      ? (this.host.root.querySelector<HTMLElement>(`[data-id="${CSS.escape(this.candidate)}"]`) ??
        undefined)
      : undefined;
    if (!this.exporting) this.highlighted?.classList.add("branch-association-candidate");
    let barAt: { x: number; y: number } | null = null;
    for (const id of this.index.enabled) {
      if (!this.isVisible(id)) continue;
      const p = this.host.bounds(id);
      if (!p) continue;
      const collapsed = this.index.collapsed.has(id) || this.folded.has(id);
      // Area membership also contributes to the visible connection, including ink.
      const children = (this.index.children.get(id) ?? []).filter((child) => this.isVisible(child));
      const rows = children.flatMap((child) => {
        const r = this.host.bounds(child);
        return r ? [r] : [];
      });
      if (!this.exporting && this.draft?.parent === id) rows.push(this.draft.rect);
      const startX = p.x + p.width + 34,
        startY = p.y + p.height / 2;
      if (!collapsed && rows.length) {
        const mode = this.index.mode(id);
        let d: string;
        if (mode === "block") {
          const endX = Math.min(...rows.map((r) => r.x)) - 10;
          const top = Math.min(...rows.map((r) => r.y)),
            bottom = Math.max(...rows.map((r) => r.y + r.height));
          d = `M ${screen(startX, startY)} L ${screen(endX, startY)} M ${screen(endX, Math.min(top, startY))} L ${screen(endX, Math.max(bottom, startY))}`;
        } else
          d = rows
            .map((r) => `M ${screen(startX, startY)} L ${screen(r.x - 8, r.y + r.height / 2)}`)
            .join(" ");
        const path = document.createElementNS(this.svg.namespaceURI, "path") as SVGPathElement;
        path.setAttribute("d", d);
        path.dataset.branchEdge = id;
        path.classList.toggle("selected", !this.exporting && this.selectedEdge === id);
        path.classList.toggle("candidate", !this.exporting && this.candidate === id);
        const select = (e: Event): void => {
          if (!this.host.canInteract()) return;
          e.preventDefault();
          e.stopPropagation();
          this.host.selectEdge();
          this.selectedEdge = id;
          this.layout();
          this.bar.querySelector<HTMLButtonElement>("button")?.focus({ preventScroll: true });
        };
        path.setAttribute("role", "button");
        path.setAttribute("tabindex", "0");
        path.setAttribute("aria-label", "Seleccionar conexión de la rama");
        path.addEventListener("pointerdown", select);
        path.addEventListener("keydown", (e) => {
          if (e.key === "Enter" || e.key === " ") select(e);
        });
        const hit = document.createElementNS(this.svg.namespaceURI, "path") as SVGPathElement;
        hit.setAttribute("d", d);
        hit.classList.add("branch-edge-hit");
        hit.addEventListener("pointerdown", select);
        paths.push(hit, path);
        if (this.selectedEdge === id)
          barAt = {
            x: startX * scale + cx,
            y: (Math.min(p.y, ...rows.map((r) => r.y)) - 44) * scale + cy,
          };
      }
      // A root keeps its tree indicator even before its first child is created.
      if ((!this.index.children.get(id)?.length && this.index.parents.has(id)) ||
        !this.acceptsChildren(id, new Set())) continue;
      let button = this.buttons.get(id);
      if (!button) {
        button = document.createElement("button");
        this.buttons.set(id, button);
        button.addEventListener("pointerdown", (e) => { e.preventDefault(); e.stopPropagation(); });
        button.addEventListener("keydown", (e) => {
          if (e.key !== "Enter" && e.key !== " ") return;
          // Keep native button activation; Space must not start canvas panning.
          e.stopPropagation();
          if (e.repeat) e.preventDefault();
        });
        button.addEventListener("click", (e) => {
          e.stopPropagation();
          if (this.host.canInteract()) this.host.activate(id);
        });
      }
      button.type = "button";
      button.className = "branch-toggle";
      button.dataset.branchToggle = id;
      const open = !collapsed && ((this.index.children.get(id)?.length ?? 0) > 0 || this.draft?.parent === id);
      button.textContent = open ? "<" : ">";
      button.setAttribute("aria-label", open ? "Compactar rama" : "Expandir rama");
      button.setAttribute("aria-expanded", String(open));
      button.title = `${open ? "Compactar" : "Expandir"} rama`;
      button.style.left = `${(p.x + p.width + 5) * scale + cx}px`;
      button.style.top = `${(startY - 14) * scale + cy}px`;
      button.disabled = objectsMap(this.host.doc).get(id)?.get("locked") === true;
      buttons.push(button);
    }
    this.svg.replaceChildren(...paths);
    const seen = new Set(buttons);
    for (const [id, button] of this.buttons) if (!seen.has(button)) {
      button.remove(); this.buttons.delete(id);
    }
    // Reuse nodes so layout preserves keyboard focus.
    buttons.forEach((button, i) => {
      if (this.controls.children[i] !== button) this.controls.insertBefore(button, this.controls.children[i] ?? null);
    });
    this.controls.hidden = this.exporting;
    this.bar.hidden = !barAt || this.exporting;
    if (barAt) {
      this.bar.style.left = `${Math.max(4, barAt.x)}px`;
      this.bar.style.top = `${Math.max(4, barAt.y)}px`;
      for (const button of this.bar.querySelectorAll("button"))
        button.setAttribute(
          "aria-pressed",
          String(button.dataset.mode === this.index.mode(this.selectedEdge!)),
        );
    }
  }

  destroy(): void {
    this.endDrag();
    this.buttons.clear();
    this.host.root.removeEventListener("pointerdown", this.dismiss, true);
    this.root.remove();
  }
}
