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
    this.index = new BranchIndex(this.host.doc, this.folded);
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

  /** Distance to the sibling column, excluding the entire moving subtree. */
  private distance(parent: string, point: { x: number; y: number }, exclude: Set<string>): number {
    const rows = (this.index.children.get(parent) ?? [])
      .filter((id) => !exclude.has(id))
      .flatMap((id) => {
        const r = this.host.bounds(id);
        return r ? [r] : [];
      });
    const p = this.host.bounds(parent);
    if (!p) return Infinity;
    const x = rows.length
      ? rows.map((r) => r.x).sort((a, b) => a - b)[Math.floor(rows.length / 2)]!
      : p.x + p.width + 170;
    const top = rows.length ? Math.min(...rows.map((r) => r.y)) : p.y;
    const bottom = rows.length
      ? Math.max(...rows.map((r) => r.y + r.height))
      : p.y + Math.max(32, p.height);
    return Math.hypot(
      Math.max(0, Math.abs(point.x - x) - 16),
      Math.max(0, top - point.y, point.y - bottom),
    );
  }

  nearby(point: { x: number; y: number }, id?: string): string | undefined {
    const exclude = id ? this.index.descendants(id) : new Set<string>();
    if (id) exclude.add(id);
    let best: string | undefined,
      distance = 48;
    for (const parent of [...this.index.enabled].sort()) {
      if (
        exclude.has(parent) ||
        !this.isVisible(parent) ||
        this.index.collapsed.has(parent) ||
        this.folded.has(parent) ||
        objectsMap(this.host.doc).get(parent)?.get("locked") === true
      )
        continue;
      const d = this.distance(parent, point, exclude);
      if (d <= distance) {
        best = parent;
        distance = d;
      }
    }
    return best;
  }

  preview(point?: { x: number; y: number }, id?: string): void {
    this.candidate = point ? this.nearby(point, id) : undefined;
    this.layout();
  }

  associate(id: string): void {
    const r = this.host.bounds(id);
    if (!r) return;
    const target = this.nearby(r, id),
      parent = this.index.parents.get(id);
    if (target && target !== parent) setBranchParent(this.host.doc, id, target);
    else if (parent && this.distance(parent, r, new Set([id, ...this.index.descendants(id)])) > 160)
      setBranchParent(this.host.doc, id);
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
      const button = document.createElement("button");
      button.type = "button";
      button.className = "branch-toggle";
      button.dataset.branchToggle = id;
      const open = !collapsed && rows.length > 0;
      button.textContent = open ? "<" : ">";
      button.setAttribute("aria-label", open ? "Compactar rama" : "Expandir rama");
      button.setAttribute("aria-expanded", String(open));
      button.title = `${open ? "Compactar" : "Expandir"} rama (Ctrl+Enter)`;
      button.style.left = `${(p.x + p.width + 5) * scale + cx}px`;
      button.style.top = `${(startY - 14) * scale + cy}px`;
      button.disabled = objectsMap(this.host.doc).get(id)?.get("locked") === true;
      button.addEventListener("pointerdown", (e) => {
        e.preventDefault();
        e.stopPropagation();
      });
      button.addEventListener("click", (e) => {
        e.stopPropagation();
        if (this.host.canInteract()) this.host.activate(id);
      });
      buttons.push(button);
    }
    this.svg.replaceChildren(...paths);
    this.controls.replaceChildren(...buttons);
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
    this.host.root.removeEventListener("pointerdown", this.dismiss, true);
    this.root.remove();
  }
}
