import Konva from "konva";
import { ViewportGrid } from "./viewport-grid";

const MIN_ZOOM = 0.01; // 1% — the first ZOOM_STOPS rung
const MAX_ZOOM = 5; // 500% — the last ZOOM_STOPS rung
// Discrete zoom rungs (percent) the +/- buttons snap through.
const ZOOM_STOPS = [1, 5, 10, 15, 20, 33, 50, 75, 100, 125, 150, 200, 250, 300, 350, 400, 450, 500];

/**
 * ViewportController — owns the board *camera*: the Konva stage's scale + position
 * (pan/zoom), wheel scrolling, Ctrl+wheel zoom, the dot-grid background sync, and
 * the zoom-readout plumbing. It deliberately does NOT touch content or interaction —
 * BoardCanvas supplies an `onTransform` callback so its viewport-dependent chrome
 * (cursors, transform box, selection outlines) re-syncs after any camera change.
 *
 * The stage is created and shared by BoardCanvas; this controller only mutates its
 * transform. The single source of truth for "screen px ↔ world units at this zoom" is
 * `screenPx()`, replacing the `1 / stage.scaleX()` idiom that used to be scattered around.
 */
export class ViewportController {
  private readonly grid: ViewportGrid;
  private notifiedZoom: number | undefined;
  private zoomListener: ((pct: number) => void) | null = null;
  // Coalesces the downstream camera sync (chrome + text relayout + grid + Konva draw) to once per
  // animation frame. Wheel/pointer events fire far faster than frames (hundreds/s on a trackpad),
  // and the sync work is O(mounted objects) — running it per EVENT multiplied frame cost by the
  // event rate and froze dense boards. The stage transform itself stays synchronous per event (so
  // gesture math always reads fresh values); only the visual re-sync is deferred, and everything
  // it drives (Konva draw, grid, DOM boxes) updates atomically in the same frame.
  private syncScheduled = false;
  private syncFrame = 0;
  private interactiveSync = false;

  // Debounced persistence of the camera (pan/zoom), keyed by storageKey, so a reload restores
  // exactly where the user was instead of resetting + auto-fitting.
  private saveTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private readonly stage: Konva.Stage,
    private readonly container: HTMLElement,
    /** Re-sync viewport-dependent chrome owned by BoardCanvas (cursors, transformer, outlines). */
    private readonly onTransform: (interactive: boolean) => void,
    /** localStorage key to persist this board's camera across reloads; omitted = no persistence. */
    private readonly storageKey?: string,
  ) {
    this.grid = new ViewportGrid(container);
    this.bindWheel();
    this.stage.on("dragmove", () => {
      this.scheduleSync(true); // hand-pan: composite the existing layer during the gesture
      this.scheduleSave();
    });
    this.syncGrid();
  }

  /** Run the full downstream camera sync at most once per animation frame (see syncScheduled). */
  scheduleSync(interactive = false): void {
    this.interactiveSync ||= interactive;
    if (this.syncScheduled) return;
    this.syncScheduled = true;
    this.syncFrame = requestAnimationFrame(() => {
      this.syncFrame = 0;
      this.syncScheduled = false;
      const interactive = this.interactiveSync;
      this.interactiveSync = false;
      this.onTransform(interactive);
      this.syncGrid();
      // Already inside the presentation frame: batchDraw would defer canvas pixels again.
      this.stage.draw();
      this.notifyZoom();
      this.container.dispatchEvent(new Event('board-view-changed'));
    });
  }

  /** Current uniform zoom (1 = 100%). */
  scale(): number {
    return this.stage.scaleX();
  }
  /** A screen-pixel length expressed in world units at the current zoom (the old `1/scale` idiom). */
  screenPx(n: number): number {
    return n / this.stage.scaleX();
  }
  /** The on-screen viewport mapped into world coords (used for viewport culling). */
  worldViewport(): { x: number; y: number; width: number; height: number } {
    const s = this.stage.scaleX();
    return {
      x: -this.stage.x() / s,
      y: -this.stage.y() / s,
      width: this.stage.width() / s,
      height: this.stage.height() / s,
    };
  }
  getZoomPercent(): number {
    return Math.round(this.stage.scaleX() * 100);
  }
  setZoomListener(cb: (pct: number) => void): void {
    this.zoomListener = cb;
    this.notifiedZoom = undefined;
    this.notifyZoom();
  }
  /** Clamp a raw scale into the supported zoom range. */
  clamp(scale: number): number {
    return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, scale));
  }

  zoomBy(factor: number): void {
    this.zoomAroundCenter(this.clamp(this.stage.scaleX() * factor), true);
  }
  /** Snap directly to the next zoom rung, without an animation tail. */
  zoomStep(dir: number): void {
    const pct = this.stage.scaleX() * 100;
    const max = ZOOM_STOPS[ZOOM_STOPS.length - 1] ?? 500;
    const min = ZOOM_STOPS[0] ?? 1;
    const next =
      dir > 0
        ? (ZOOM_STOPS.find((s) => s > pct + 0.5) ?? max)
        : ([...ZOOM_STOPS].reverse().find((s) => s < pct - 0.5) ?? min);
    this.zoomAroundCenter(next / 100, true);
  }

  /** Kept for callers that cancel camera animations; direct zoom has none. */
  stopZoomAnim(): void {}

  resetZoom(): void {
    // Reset to the initial view: 100% zoom AND recenter the canvas (world origin at
    // the viewport center) — returns to exactly where the board opened.
    this.applyTransform(1, { x: this.stage.width() / 2, y: this.stage.height() / 2 });
  }
  /** Set an absolute zoom (1 = 100%), clamped to the supported range. */
  zoomTo(scale: number): void {
    this.stopZoomAnim();
    this.zoomAroundCenter(this.clamp(scale));
  }
  /** Frame a world-space box in view (or reset when the box is empty). `maxScale` caps how far it
   *  may zoom IN — the on-load auto-fit passes 1 (100%) so a small/sparse board lands at natural
   *  size + centred rather than slamming to the 500% zoom cap. */
  zoomToFitBox(
    box: { x: number; y: number; width: number; height: number },
    maxScale = MAX_ZOOM,
  ): void {
    if (!box.width || !box.height) {
      this.resetZoom();
      return;
    }
    const pad = 96;
    const sw = this.stage.width();
    const sh = this.stage.height();
    const fit = Math.min((sw - pad) / box.width, (sh - pad) / box.height);
    const scale = this.clamp(Math.min(fit, maxScale));
    this.stage.scale({ x: scale, y: scale });
    this.stage.position({
      x: (sw - box.width * scale) / 2 - box.x * scale,
      y: (sh - box.height * scale) / 2 - box.y * scale,
    });
    this.afterTransform();
  }

  /** Low-level: set the camera transform directly (used by pinch), then re-sync. */
  applyTransform(scale: number, position: { x: number; y: number }, interactive = false): void {
    this.stopZoomAnim();
    this.stage.scale({ x: scale, y: scale });
    this.stage.position(position);
    this.afterTransform(interactive);
  }

  /** Resize the stage to the container (called from BoardCanvas's ResizeObserver). */
  resize(): void {
    this.stage.size({ width: this.container.clientWidth, height: this.container.clientHeight });
    this.scheduleSync();
  }

  /** Paint the background at screen resolution in the same frame as the content. */
  syncGrid(): void {
    this.grid.draw({ scale: this.scale(), x: this.stage.x(), y: this.stage.y(), width: this.stage.width(), height: this.stage.height() });
  }

  private notifyZoom(): void {
    const pct = this.getZoomPercent();
    if (pct === this.notifiedZoom) return;
    this.notifiedZoom = pct;
    this.zoomListener?.(pct);
  }

  private afterTransform(interactive = false): void {
    this.scheduleSync(interactive);
    this.scheduleSave();
  }

  /** Persist the camera (debounced) so a reload restores exactly where the user was. */
  private scheduleSave(): void {
    const key = this.storageKey;
    if (!key) return;
    if (this.saveTimer !== null) clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      try {
        localStorage.setItem(
          key,
          JSON.stringify({ s: this.stage.scaleX(), x: this.stage.x(), y: this.stage.y() }),
        );
      } catch {
        /* storage disabled/full → silently skip persistence */
      }
    }, 250);
  }

  /** Apply this board's persisted camera if one exists. Returns whether a view was restored — the
   *  caller uses that to skip the on-load auto-fit (a restored view is already "framed"). */
  restoreSavedView(): boolean {
    const key = this.storageKey;
    if (!key) return false;
    let raw: string | null = null;
    try {
      raw = localStorage.getItem(key);
    } catch {
      return false;
    }
    if (!raw) return false;
    try {
      const v = JSON.parse(raw) as { s?: unknown; x?: unknown; y?: unknown };
      if (
        typeof v.s !== "number" ||
        typeof v.x !== "number" ||
        typeof v.y !== "number" ||
        !Number.isFinite(v.s) ||
        !Number.isFinite(v.x) ||
        !Number.isFinite(v.y)
      ) {
        return false;
      }
      this.applyTransform(this.clamp(v.s), { x: v.x, y: v.y });
      return true;
    } catch {
      return false;
    }
  }

  private zoomAroundCenter(newScale: number, interactive = false): void {
    const old = this.stage.scaleX();
    const cx = this.stage.width() / 2;
    const cy = this.stage.height() / 2;
    const origin = { x: (cx - this.stage.x()) / old, y: (cy - this.stage.y()) / old };
    this.stage.scale({ x: newScale, y: newScale });
    this.stage.position({ x: cx - origin.x * newScale, y: cy - origin.y * newScale });
    this.afterTransform(interactive);
  }

  private bindWheel(): void {
    this.stage.on("wheel", (e) => this.handleWheel(e.evt));
  }

  /** The canvas and its floating toolbars share exactly the same wheel navigation. */
  handleWheel(event: WheelEvent): void {
    event.preventDefault();
    this.stopZoomAnim();
    // Wheel scrolls vertically; Ctrl+wheel (also emitted by trackpad pinch)
    // zooms around the pointer. Both paths use screen pixels after normalization.
    const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? this.stage.height() : 1;
    const delta = event.deltaY * unit;
    if (!Number.isFinite(delta) || delta === 0) return;
    if (!event.ctrlKey) {
      this.stage.position({ x: this.stage.x(), y: this.stage.y() - delta });
      this.afterTransform(true);
      return;
    }
    const oldScale = this.stage.scaleX();
    this.stage.setPointersPositions(event);
    const pointer = this.stage.getPointerPosition();
    if (!pointer) return;
    const origin = {
      x: (pointer.x - this.stage.x()) / oldScale,
      y: (pointer.y - this.stage.y()) / oldScale,
    };
    const newScale = this.clamp(oldScale * Math.exp(-Math.max(-100, Math.min(100, delta)) * .002));
    this.stage.scale({ x: newScale, y: newScale });
    this.stage.position({
      x: pointer.x - origin.x * newScale,
      y: pointer.y - origin.y * newScale,
    });
    this.afterTransform(true);
  }

  destroy(): void {
    this.grid.destroy();
    this.stopZoomAnim();
    cancelAnimationFrame(this.syncFrame);
    if (this.saveTimer !== null) {
      clearTimeout(this.saveTimer);
      if (this.storageKey) {
        try { localStorage.setItem(this.storageKey, JSON.stringify({ s: this.scale(), x: this.stage.x(), y: this.stage.y() })) } catch { /* Storage may be unavailable. */ }
      }
    }
  }
}
