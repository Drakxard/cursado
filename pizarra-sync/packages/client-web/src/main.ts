import { installNightReadability } from "./night-readability";
import { readToolSettings, saveToolSettings } from './tool-settings';
import { installStudyBridge } from "./study-bridge";
import { createBoardSearch } from "./board-search";
import { loadBoardIdentity, saveBoardIdentity, PROFILE_KEY } from "./identity";
import { startVisibleTask } from '../../../../lib/client/visible-task';
import "./styles.css";
import * as Y from "yjs";
import YProvider from "y-partyserver/provider";
import type { Awareness } from "y-protocols/awareness";
import {
  CLOSE_RATE_LIMIT,
  CLOSE_ROOM_FULL,
  CONNECTOR_KINDS as CONNECTOR_KIND_LIST,
  DEFAULT_STICKY_COLOR,
  PARTY,
  randomRoomId,
  roomIdFromUrl,
  setUserProfile,
  SHAPE_KINDS,
  UPLOAD_IMAGE_TYPES,
  USER_COLORS,
  readPresence,
  usersMap,
  type PresenceState,
} from "@komuboard/shared";
import { BoardCanvas, type ToolId } from "./canvas";
import { createAppStore } from "./store";
import { createDialog } from "./dialog";
import { MOD_KEY, SHIFT_KEY, TOUCH_MEDIA } from "./platform";
import { settingsControlsHTML, syncSettingsControls } from "./settings-controls";
import "./avatar-presence-row";
import type { PresencePerson } from "./avatar-presence-row";
import "./tool-dock";
import "./sticky-bar";
import "./shape-menu";
import "./shape-panel";
import type { ShapePickDetail } from "./shape-panel";
import "./stamp-wheel";
import "./emoji-picker";
import { pushStampRecent } from "./stamp-wheel";
import { uploadImage, UploadError, imageSrcUrl } from "./uploads";
import type { PenChange } from "./draw-bar";
import "./zoombar";
import type { ZoomDetail } from "./zoombar";
import "./topbar";
import "./drawer";
import "./tooltip"; // body-level singleton tooltip for every [data-tip] element (always top-most)
import { icon, iconFilled } from "./icons";
import { createBoardA11y } from "./ui/board-a11y";
import { createProfileDialog } from "./ui/profile";
import { maybeShowIdentityNudge } from "./ui/identity-nudge";
import { createConnectionBanner } from "./ui/connection-banner";
import { createRefusedDialog } from "./ui/refused-dialog";
import { createJoinToasts } from "./ui/join-toast";
import { createSelectionBar } from "./ui/selection-bar";
import { createInsertSheet } from "./ui/insert-sheet";
import { createExportDialog, type ExportBackground, type ExportFormat } from "./ui/export-dialog";
import { createContextMenu } from "./ui/context-menu";
import { createShareDialog } from "./ui/share";
import { paintProfile } from "./util";
import { SWATCHES } from "./palette";
import { applyTranslations, initI18n, t as tr } from "./i18n";
import "./ui/lang-picker";

declare global {
  interface Window {
    /** Test/debug hook (used by the e2e two-client convergence test). */
    __komuboard?: { doc: Y.Doc; provider: YProvider; awareness: Awareness; canvas?: BoardCanvas };
  }
}

// --------------------------------------------------------------------------
// Theme: default to OS preference, follow it until the user picks, persist.
// --------------------------------------------------------------------------
// Drop the prerendered SEO splash (#seo-intro from the per-locale HTML) — the SPA is taking over.
// Non-JS crawlers/LLMs keep seeing it; real visitors never do.
document.getElementById("seo-intro")?.remove();

// Set the locale FIRST — before any component is built — so every build-time t() call (dialogs,
// toasts, the identity nudge, …) resolves in the detected language, not the default English. A final
// applyTranslations() at the very end re-sweeps the persistent chrome (tool dock, topbar, …).
initI18n();

const THEME_KEY = "komuboard-theme";
type Theme = "light" | "dark";
const darkMedia = window.matchMedia("(prefers-color-scheme: dark)");
const systemTheme = (): Theme => (darkMedia.matches ? "dark" : "light");
const storedTheme = (): Theme | null => {
  const v = localStorage.getItem(THEME_KEY);
  return v === "light" || v === "dark" ? v : null;
};
const applyTheme = (t: Theme): void => {
  document.documentElement.dataset.theme = t;
};
const embeddedStudy = new URLSearchParams(location.search).has('topicBoard') && window.parent !== window;
let theme: Theme = storedTheme() ?? (embeddedStudy ? "light" : systemTheme());
applyTheme(theme);

// --------------------------------------------------------------------------
// Grid style: dots (FigJam) vs lines (Figma). A per-viewer preference, persisted
// locally and applied as data-grid on the .canvas board element (never synced to
// the doc — two people in a room can view different grids). The LOD/crossfade
// rendering lives in styles.css + ViewportController.syncGrid().
// --------------------------------------------------------------------------
const GRID_KEY = "komuboard-grid";
type GridMode = "dots" | "lines";
const storedGrid = (): GridMode | null => {
  const v = localStorage.getItem(GRID_KEY);
  return v === "dots" || v === "lines" ? v : null;
};
let gridMode: GridMode = storedGrid() ?? "dots";
const applyGrid = (g: GridMode): void => {
  document.getElementById("board")?.setAttribute("data-grid", g);
};

// Icons now live in ./icons; the tool list lives inside <komu-tool-dock>.

// --------------------------------------------------------------------------
// Realtime: one Yjs document per room, synced via Y-PartyServer.
// --------------------------------------------------------------------------
// The room comes from the URL (?room= or first path segment). If there's no
// room, mint a fresh shareable one and write it into the address bar — so
// opening Komuboard with no link drops you into your own room, not a shared lobby.
const initialUrl = new URL(window.location.href);
let room = roomIdFromUrl(initialUrl, "");
if (!room) {
  room = randomRoomId();
  const u = new URL(window.location.href);
  u.searchParams.set("room", room);
  window.history.replaceState(null, "", u);
}
const host = import.meta.env.VITE_WORKER_HOST ?? "127.0.0.1:8787";
const serverUrl = `${host.includes("127.0.0.1") || host.includes("localhost") ? location.protocol : "https:"}//${host}`;
const desktopOffline = import.meta.env.VITE_CURSADO_DESKTOP === '1';
// Estudio already stores an exact room UUID in the selected folder. Opening
// that local document must not depend on resolving a room name on the worker.
if (!desktopOffline && !(embeddedStudy && /^study-[a-f0-9-]{36}$/.test(room))) try {
  const direct =
    !!initialUrl.searchParams.get("room") ||
    initialUrl.pathname.split("/").filter(Boolean).length > 1 ||
    !roomIdFromUrl(initialUrl, "");
  const response = await fetch(
    `${serverUrl}/rooms/resolve?name=${encodeURIComponent(room)}&direct=${direct ? 1 : 0}`,
    { signal: AbortSignal.timeout(15000) },
  );
  if (!response.ok) throw new Error("No se pudo abrir la sala");
  room = ((await response.json()) as { roomId: string }).roomId;
} catch (error) {
  const root = document.getElementById("app");
  if (root) {
    root.innerHTML =
      '<div style="padding:32px"><p>No se pudo conectar con la sala. Revisá tu conexión e intentá de nuevo.</p><button type="button">Reintentar</button></div>';
    root.querySelector("button")?.addEventListener("click", () => location.reload());
  }
  throw error;
}
await import('./study-local-assets').then(module => module.initializeStudyAssets());
const store = createAppStore(room);

let ydoc = new Y.Doc();
let provider = new YProvider(host, room, ydoc, { party: PARTY, protocol: serverUrl.startsWith("https:") ? "wss" : "ws" });
const pageSubscriptions: ((next: YProvider) => void)[] = [];
const onProvider = (event: string, listener: (...args: any[]) => void) => {
  provider.on(event, listener);
  pageSubscriptions.push(next => next.on(event, listener));
};
const onPresence = (event: string, listener: (...args: any[]) => void) => {
  provider.awareness.on(event, listener);
  pageSubscriptions.push(next => next.awareness.on(event, listener));
};
// Stable per-browser identity: multiple tabs read as the same person; open a
// private/incognito window (separate storage) to appear as a new user.
const identity = loadBoardIdentity();
// The old Pizarra account is also used by Cooperativo. Recover its display name
// when this engine has only an automatic guest profile; custom names take priority.
if (!identity.customized && new URLSearchParams(location.search).has('topicBoard') && localStorage.getItem('cursado-cooperation-user')) {
  try {
    const response = await fetch('/pizarra/api/auth/me', { credentials: 'include', signal: AbortSignal.timeout(1500) });
    if (response.ok) Object.assign(identity, loadBoardIdentity(localStorage, await response.json()));
  } catch { /* The saved local profile remains usable offline. */ }
}
const user: PresenceState = { name: identity.name, color: identity.color };
window.__komuboard = { doc: ydoc, provider, awareness: provider.awareness };

// pen state — fixed palette (./palette); a trailing rainbow swatch opens the custom picker.
const penColor = "#0e1116";

// --------------------------------------------------------------------------
// Shell.
// --------------------------------------------------------------------------
const app = document.querySelector<HTMLDivElement>("#app");
if (!app) throw new Error("#app root missing");

app.innerHTML = `
  <komu-topbar id="topbar" room="${room.startsWith('study-') ? '' : room}"></komu-topbar>

  <main class="canvas" id="board" data-grid="${gridMode}"></main>

  <div class="zoom-pill" id="zoom-pill" aria-hidden="true">100%</div>

  <komu-tool-dock></komu-tool-dock>

  <div class="sheet-wrap">
    <komu-draw-bar></komu-draw-bar>
    <komu-sticky-bar class="hidden"></komu-sticky-bar>
    <komu-shape-menu class="hidden"></komu-shape-menu>
    <komu-stamp-wheel class="hidden"></komu-stamp-wheel>
  </div>

  <komu-emoji-picker class="hidden"></komu-emoji-picker>

  <komu-shape-panel class="hidden"></komu-shape-panel>

  <komu-zoombar></komu-zoombar>


  <komu-drawer room="${room.startsWith('study-') ? '' : room}"></komu-drawer>
`;
if(room.startsWith('study-')) for(const element of app.querySelectorAll('komu-topbar, komu-drawer')) element.setAttribute('room',initialUrl.searchParams.get('studyTitle') || 'Pizarra compartida');

// --------------------------------------------------------------------------
// Canvas.
// --------------------------------------------------------------------------
const boardEl = document.getElementById("board");
if (!boardEl) throw new Error("#board missing");
const createPageCanvas = (): BoardCanvas => new BoardCanvas({
  study: embeddedStudy,
  container: boardEl,
  doc: ydoc,
  awareness: provider.awareness,
  user,
  // Persist + restore this room's camera (pan/zoom) across reloads (see the auto-fit block below).
  viewKey: `komuboard-view-${room}`,
  // Update the dock when text/sticky editing ends or a shape is explicitly cancelled.
  requestTool: (tool) => selectTool(tool),
  // After drawing / placing a sticky / placing a shape, collapse the mobile mini-sheet to reclaim
  // canvas space (desktop has no collapse — the sheets are floating panels).
  onPlaced: () => {
    if (!embeddedStudy && mobileMql.matches) sheetForTool(currentTool)?.classList.add("collapsed");
  },
  // A placed emoji becomes the most-recent (front of the 5, i.e. top-of-wheel going clockwise).
  onStampPlaced: (src) => {
    if (!src.startsWith("emoji:")) return;
    pushStampRecent(src.slice("emoji:".length));
    wheel?.render();
  },
});
let canvas = createPageCanvas();
if (window.__komuboard) window.__komuboard.canvas = canvas; // e2e hook: introspect remote presence
// Middle-button drag moves only the local camera; it never changes the selected tool.
let middlePan: { id: number; x: number; y: number; cursor: string } | null = null;
boardEl.addEventListener(
  "pointerdown",
  (e) => {
    if (e.button !== 1 || middlePan) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    middlePan = { id: e.pointerId, x: e.clientX, y: e.clientY, cursor: boardEl.style.cursor };
    boardEl.style.cursor = "grabbing";
    boardEl.setPointerCapture(e.pointerId);
  },
  true,
);
window.addEventListener(
  "pointermove",
  (e) => {
    if (!middlePan || e.pointerId !== middlePan.id) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    canvas.panByScreen(e.clientX - middlePan.x, e.clientY - middlePan.y);
    middlePan.x = e.clientX;
    middlePan.y = e.clientY;
  },
  true,
);
function endMiddlePan(): void {
  if (!middlePan) return;
  const { id, cursor } = middlePan;
  middlePan = null;
  if (boardEl!.hasPointerCapture(id)) boardEl!.releasePointerCapture(id);
  boardEl!.style.cursor = cursor;
}
for (const event of ["pointerup", "pointercancel"] as const) {
  window.addEventListener(
    event,
    (e) => {
      if (!middlePan || e.pointerId !== middlePan.id) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      endMiddlePan();
    },
    true,
  );
}
window.addEventListener("blur", endMiddlePan);
boardEl.addEventListener("lostpointercapture", endMiddlePan);
for (const event of ["mousedown", "auxclick"] as const) {
  boardEl.addEventListener(event, (e) => {
    if (e.button === 1) e.preventDefault();
  });
}
// Accessibility: mirror the board into a screen-reader-navigable list, announce presence, and let a
// mirror item's focus/activation select that object so the keyboard shortcuts can act on it (§5.1).
let boardA11y = createBoardA11y({
  doc: ydoc,
  awareness: provider.awareness,
  board: boardEl,
  selectObject: (id) => canvas.selectById(id),
});
canvas.setColor(penColor);
canvas.setWidth(8);

// Export dialog (PNG/PDF + background). Opened from the drawer/app-menu item and ⇧⌘E; its Export
// button runs the capture (runExport, defined below — hoisted).
const exportDialog = createExportDialog(
  ({ format, background }) => void runExport(format, background),
);

// Right-click context menus — object (acts on the selection) + canvas (paste / select all / zoom).
// The board suppresses the native menu (except inside a text editor, where paste etc. is wanted).
const contextMenu = createContextMenu({
  cut: () => {
    copyToClipboards();
    canvas.deleteSelection();
  },
  copy: () => copyToClipboards(),
  exportSvg: () => void runExport("svg", "transparent", true),
  exportPdf: () => void runExport("pdf", "solid", true),
  downloadImage: () => {
    const src = canvas.selectionMeta().imageSrc;
    if (!src) return;
    void (async () => {
      try {
        const response = await fetch(imageSrcUrl(src));
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const blob = await response.blob();
        const extension = /\.(png|jpe?g|webp|gif|svg|avif)$/i.exec(src)?.[1]?.toLowerCase()
          ?? ({ "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "image/gif": "gif", "image/svg+xml": "svg", "image/avif": "avif" } as Record<string, string>)[blob.type]
          ?? "png";
        downloadBlob(blob, `imagen.${extension}`);
      } catch {
        showToast(tr("toast.imageDownloadFailed"));
      }
    })();
  },
  paste: () => void pasteFromClipboards(),
  duplicate: () => {
    canvas.copySelection();
    canvas.pasteSelection();
  },
  remove: () => canvas.deleteSelection(),
  bringToFront: () => canvas.bringSelectionToFront(),
  sendToBack: () => canvas.sendSelectionToBack(),
  group: () => canvas.groupSelection(),
  ungroup: () => canvas.ungroupSelection(),
  toggleLock: () => canvas.toggleSelectionLock(),
  selectAll: () => canvas.selectAll(),
  zoomToFit: () => canvas.zoomToFit(),
  canPaste: () => canvas.hasClipboard(),
});
boardEl.addEventListener("contextmenu", (e) => {
  if ((e.target as HTMLElement).closest?.(".komu-text-editor")) return; // native edit menu applies there
  e.preventDefault();
  const kind = canvas.contextTargetAt(e.clientX, e.clientY);
  contextMenu.openAt(e.clientX, e.clientY, kind, canvas.selectionMeta());
});

// Enter VR (drawer item) — lazy-load the A-Frame scene; the same doc renders on the panel. Enters an
// immersive session where supported, else a mouse-look 3D preview (the magic-window fallback).
let vrActive = false;
document.addEventListener("click", (e) => {
  if (!(e.target as HTMLElement | null)?.closest('[data-act="vr"]')) return;
  closeAppMenu(); // the desktop app-menu variant closes itself like Export does
  if (vrActive) return;
  vrActive = true;
  const scrim = document.createElement("div");
  scrim.className = "export-scrim";
  scrim.textContent = tr("status.preparingVr");
  document.body.appendChild(scrim);
  void (async () => {
    try {
      const { enterVR } = await import("./vr/vr-mode");
      await enterVR({
        doc: ydoc,
        awareness: provider.awareness,
        viewport: canvas.worldViewport(),
        onUndo: () => canvas.undo(),
        onRedo: () => canvas.redo(),
        onExit: () => {
          vrActive = false;
        },
      });
    } catch (err) {
      console.error("[vr] failed to start:", err);
      showToast(tr("toast.vrStartFailed"));
      vrActive = false;
    } finally {
      scrim.remove();
    }
  })();
});
provider.awareness.setLocalStateField("id", identity.id);

// Publish my profile into the shared doc (synced once + persisted, never in
// awareness), and keep the avatar row in sync when anyone's profile changes.
function publishProfile(): void {
  setUserProfile(ydoc, identity.id, {
    name: identity.name,
    color: identity.color,
    photo: identity.photo,
  });
}
publishProfile();
usersMap(ydoc).observe(() => renderPresenceRow());

// --------------------------------------------------------------------------
// Tool dock + draw bar (<komu-tool-dock>, <komu-draw-bar>).
// --------------------------------------------------------------------------
const dock = document.querySelector("komu-tool-dock");
const drawBarEl = document.querySelector("komu-draw-bar");
if (drawBarEl) {
  drawBarEl.swatches = SWATCHES;
  const saved = drawBarEl.preferences;
  canvas.setColor(saved.color); canvas.setWidth(saved.width); canvas.setStyle(saved.style);
}
const stickyBarEl = document.querySelector("komu-sticky-bar");
if (stickyBarEl) {
  const saved = readToolSettings('sticky', { color: DEFAULT_STICKY_COLOR });
  stickyBarEl.color = CSS.supports('color', saved.color) ? saved.color : DEFAULT_STICKY_COLOR;
  canvas.setStickyColor(stickyBarEl.color);
}
const shapeMenuEl = document.querySelector("komu-shape-menu");
const shapePanelEl = document.querySelector("komu-shape-panel");
const stampWheelEl = document.querySelector("komu-stamp-wheel");
const emojiPickerEl = document.querySelector("komu-emoji-picker");
// The "Shapes and lines" menu has two groups: shape boxes (placed) and connectors (drawn as arrows).
const DRAWABLE_SHAPES = new Set<string>(SHAPE_KINDS); // shared with the schema (no drift)
const CONNECTOR_KINDS = new Set<string>(CONNECTOR_KIND_LIST);
const mobileMql = window.matchMedia(TOUCH_MEDIA);
let currentTool: ToolId = "select";

// Mobile "Insert" (+) launcher. On phones the five insert tools collapse behind the dock's + button
// (CSS hides them); tapping + opens this sheet to pick one. On tablet/desktop the + is hidden and the
// five tools show inline, so this sheet never appears there.
const dockInsertBtn = dock?.querySelector<HTMLElement>('[data-tool="insert"]') ?? null;
const isInsertTool = (t: ToolId): boolean =>
  t === "sticky" || t === "text" || t === "shapes" || t === "stamp" || t === "image";
const insertSheet = createInsertSheet((kind) => {
  if (kind === "image") {
    openImagePicker();
    insertSheet.close();
    app?.classList.remove("sheet-open");
  } else {
    selectTool(kind); // applyTool activates the tool, opens its option sheet, and hides this launcher
  }
  refreshInsertActive();
});
const INSERT_LABELS: Record<string, string> = {
  sticky: "Sticky note",
  text: "Text",
  shapes: "Shapes and lines",
  stamp: "Stamp",
  image: "Image",
};
function refreshInsertActive(): void {
  if (!dockInsertBtn) return;
  // "armed" = an insert tool is active AND a tap would actually place its node (so the Stamp tool with
  // nothing picked, or a cancelled pick, reads as not-armed → the + reverts rather than showing a stamp).
  const armed = isInsertTool(currentTool) && canvas.insertArmed();
  // The + reads as active while its launcher is open OR an armed insert tool stands behind it…
  dockInsertBtn.classList.toggle("active", insertSheet.isOpen || armed);
  // …and it morphs into that tool's glyph so you can see WHICH insert tool is selected once its sheet
  // collapses (the tool's own dock button is hidden on phones). Falls back to the + otherwise.
  dockInsertBtn.innerHTML = icon(armed ? currentTool : "plus");
  dockInsertBtn.dataset.tip = armed ? (INSERT_LABELS[currentTool] ?? "Insert") : "Insert";
}

// Mobile selection action bar — fills the bottom tool-sheet slot when an object is selected on the
// touch layout (desktop hides it via CSS, having the keyboard + transform chrome). Gated on select
// mode so it never collides with a drawing tool's option sheet. Group/Ungroup show by context.
const selectionBar = createSelectionBar({
  onDuplicate: () => {
    canvas.copySelection();
    canvas.pasteSelection(); // clones at the cursor and selects the copies
  },
  onRotate: () => canvas.rotateSelection(15),
  onBringFront: () => canvas.bringSelectionToFront(),
  onSendBack: () => canvas.sendSelectionToBack(),
  onGroup: () => canvas.groupSelection(),
  onUngroup: () => canvas.ungroupSelection(),
  onCenter: axis => canvas.centerSelection(axis),
  onStrokeColor: color => canvas.colorSelectedStrokes(color),
  onLock: () => canvas.toggleSelectionLock(),
  onDelete: () => canvas.deleteSelection(),
});
let lastSelCount = 0;
function updateSelectionBar(): void {
  const visible = lastSelCount > 0 && currentTool === "select";
  const meta = visible ? canvas.selectionMeta() : null;
  selectionBar.update({
    visible,
    locked: meta?.locked ?? false,
    canGroup: !!meta && meta.count >= 2 && !meta.grouped,
    canUngroup: meta?.grouped ?? false,
    canReorder: meta?.overlapping ?? false,
    strokeColor: meta?.strokeColor,
  });
}
const onPageSelection = (count: number) => {
  lastSelCount = count;
  updateSelectionBar();
};
canvas.setSelectionListener(onPageSelection);
// Each of these tools owns a mobile mini-sheet (draw bar / sticky palette / shape menu).
const sheetForTool = (tool: ToolId): Element | null =>
  (tool === "pen" || (embeddedStudy && tool === "eraser"))
    ? drawBarEl
    : tool === "sticky"
      ? stickyBarEl
      : tool === "shapes"
        ? shapeMenuEl
        : tool === "stamp"
          ? stampWheelEl
          : null;
const ALL_SHEETS = [drawBarEl, stickyBarEl, shapeMenuEl, stampWheelEl, insertSheet.el];
// Apply a tool to the canvas + sheet visibility (does NOT touch the dock highlight).
function applyTool(tool: ToolId): void {
  shapeMenuEl?.closeColorPicker();
  currentTool = tool;
  if (embeddedStudy && drawBarEl) drawBarEl.erasing = tool === 'eraser';
  if (tool !== "shapes") shapePanelEl?.close(); // the shapes library only lives with its tool
  canvas.setTool(tool);
  updateSelectionBar(); // a non-select tool hides the action bar; returning to select may show it
  const active = sheetForTool(tool);
  for (const el of ALL_SHEETS) {
    el?.classList.toggle("hidden", el !== active);
    if (el !== active) el?.classList.remove("collapsed");
  }
  active?.classList.remove("collapsed"); // newly shown → fully expanded
  // The mini-sheets (draw/sticky/shape) sit flush atop the dock so its top merges with them; the
  // stamp wheel floats free, so it must NOT trigger that merge.
  app?.classList.toggle("sheet-open", !!active && tool !== "stamp");
  // While the shapes panel is open it supersedes the small shape menu (desktop and phone alike).
  if (shapePanelEl?.isOpen) {
    shapeMenuEl?.classList.add("hidden");
    app?.classList.remove("sheet-open");
  }
  if (tool !== "stamp") emojiPickerEl?.classList.add("hidden"); // leaving stamp closes the picker
  // Replay the wheel's entrance (outer ring in first, inner emoji disc just after) each time it opens.
  if (tool === "stamp" && stampWheelEl) {
    const w = stampWheelEl as HTMLElement;
    w.classList.remove("sw-intro");
    void w.offsetWidth; // reflow → restart the animation
    w.classList.add("sw-intro");
    window.setTimeout(() => w.classList.remove("sw-intro"), 900);
    // Land focus on the wheel so keyboard users can arrow through the slots immediately (mouse users
    // get no visible ring — :focus-visible). Deferred a frame so it wins over the click that opened it.
    const kb = stampWheelEl as import("./stamp-wheel").CoStampWheel;
    requestAnimationFrame(() => currentTool === "stamp" && kb.focusFirst());
  }
  refreshInsertActive(); // applying any tool may close the insert launcher / light the + for inserts
}
// Dismiss the mobile Insert launcher and hand the bottom sheet back to the active tool — so backing
// out of "+" (tap it again / Esc) returns you to what you were doing (e.g. drawing, with the pen
// options showing) instead of leaving the tool active with no sheet. Picking an insert tool goes
// through applyTool instead, which shows that tool's own sheet.
function closeInsertSheet(): void {
  if (!insertSheet.isOpen) return;
  insertSheet.close();
  const active = sheetForTool(currentTool);
  for (const el of ALL_SHEETS) el?.classList.toggle("hidden", el !== active);
  active?.classList.remove("collapsed");
  app?.classList.toggle("sheet-open", !!active && currentTool !== "stamp");
  refreshInsertActive();
}
// Re-clicking the active tool toggles its sheet (the tool stays selected).
function toggleSheet(el: Element | null): void {
  if (!el) return;
  if (el === shapeMenuEl && shapePanelEl?.isOpen) {
    shapePanelEl.close(); // the panel stands in for the menu → closing it brings the menu back
    return;
  }
  // The stamp wheel isn't a sliding mini-sheet (it's a free-floating panel that closes on pick), so
  // it toggles its visibility outright on every platform — letting a re-tap of the Stamp tool reopen it.
  if (mobileMql.matches && el.classList.contains("mini-sheet")) {
    el.classList.toggle("collapsed"); // mobile: collapse to the pull-tab / re-expand
    return;
  }
  const open = !el.classList.contains("hidden");
  el.classList.toggle("hidden", open);
  if (el.classList.contains("mini-sheet")) app?.classList.toggle("sheet-open", !open);
  // Reopening the wheel replays its entrance animation.
  if (!open && el === stampWheelEl) {
    const w = el as HTMLElement;
    w.classList.remove("sw-intro");
    void w.offsetWidth;
    w.classList.add("sw-intro");
    window.setTimeout(() => w.classList.remove("sw-intro"), 900);
  }
}
// Programmatic selection (keyboard) also drives the dock's own highlight.
function selectTool(tool: ToolId): void {
  if (dock) dock.tool = tool;
  applyTool(tool);
}
// --------------------------------------------------------------------------
// Image insert: a place-once dock tool (photo icon → file picker), plus drag-drop and paste. The
// bytes upload to R2 via the worker; the doc only stores the returned key (see uploads.ts).
// --------------------------------------------------------------------------
const imageInput = document.createElement("input");
imageInput.type = "file";
imageInput.accept = UPLOAD_IMAGE_TYPES.join(",");
imageInput.multiple = true;
imageInput.style.display = "none";
document.body.appendChild(imageInput);
let imagePickerBranch: ReturnType<BoardCanvas["branchInsertionTarget"]> = null;

function openImagePicker(): void {
  imagePickerBranch = canvas.branchInsertionTarget();
  imageInput.value = ""; // reset so re-picking the same file still fires "change"
  imageInput.click();
}
imageInput.addEventListener("change", () => {
  const files = imageInput.files ? [...imageInput.files] : [];
  const branch = imagePickerBranch;
  imagePickerBranch = null;
  if (files.length) void placeImageFiles(files, undefined, branch);
});

/** Upload + place one or more image files. `atClient` is a drop point (viewport coords); without it
 *  they land at the viewport centre. Multiple files cascade so they don't stack exactly. */
async function placeImageFiles(
  files: File[],
  atClient?: { clientX: number; clientY: number },
  branch = canvas.branchInsertionTarget(),
): Promise<void> {
  const images = files.filter((f) => f.type.startsWith("image/"));
  if (!images.length) return;
  if (branch) canvas.finishBranchInsertion(branch.parent);
  selectTool("select"); // images live in select mode (transform chrome) — switch before placing
  const rect = boardEl?.getBoundingClientRect();
  const base =
    atClient ??
    (rect
      ? { clientX: rect.left + rect.width / 2, clientY: rect.top + rect.height / 2 }
      : undefined);
  let placed = 0;
  for (const file of images) {
    try {
      const upload = await uploadImage(file);
      const at = base
        ? { clientX: base.clientX + placed * 28, clientY: base.clientY + placed * 28 }
        : undefined;
      canvas.placeImage(upload, at, branch);
      placed++;
    } catch (err) {
      showToast(err instanceof UploadError ? err.message : tr("toast.imageAddFailed"));
    }
  }
}

/** A small, transient bottom toast — used for image-upload errors (bad type / too large / failed). */
function showToast(message: string): void {
  let host = document.querySelector<HTMLDivElement>(".komu-toasts");
  if (!host) {
    host = document.createElement("div");
    host.className = "komu-toasts";
    host.setAttribute("role", "status");
    host.setAttribute("aria-live", "polite");
    document.body.appendChild(host);
  }
  const el = document.createElement("div");
  el.className = "komu-toast";
  el.textContent = message;
  host.appendChild(el);
  requestAnimationFrame(() => el.classList.add("show"));
  window.setTimeout(() => {
    el.classList.remove("show");
    window.setTimeout(() => el.remove(), 300);
  }, 4200);
}

// Drag an image file onto the board → upload + place where it dropped.
boardEl?.addEventListener("dragover", (e) => {
  if (!e.dataTransfer || !e.dataTransfer.types.includes("Files")) return; // ignore internal drags
  e.preventDefault();
  e.dataTransfer.dropEffect = "copy";
  app?.classList.add("drag-target");
});
boardEl?.addEventListener("dragleave", (e) => {
  if (e.target === boardEl) app?.classList.remove("drag-target");
});
boardEl?.addEventListener("drop", (e) => {
  app?.classList.remove("drag-target");
  const files = e.dataTransfer?.files ? [...e.dataTransfer.files] : [];
  if (!files.some((f) => f.type.startsWith("image/"))) return;
  e.preventDefault();
  void placeImageFiles(files, { clientX: e.clientX, clientY: e.clientY });
});

// --- Cross-tab copy/paste ---------------------------------------------------------------------
// Board objects travel through the system clipboard as a tagged JSON payload `{n, o}`.
// Native paste handles objects and images once; a delayed fallback supports environments
// that do not deliver ClipboardEvent. The nonce preserves same-tab cascading offsets.
const CLIP_PREFIX = "komuboard/v1:";
let lastCopyNonce = "";
interface ClipPayload {
  n: string;
  o: unknown[];
}
function parseClipboard(text: string | null | undefined): ClipPayload | null {
  if (!text || !text.startsWith(CLIP_PREFIX)) return null;
  try {
    const p = JSON.parse(text.slice(CLIP_PREFIX.length)) as ClipPayload;
    return p && typeof p.n === "string" && Array.isArray(p.o) ? p : null;
  } catch {
    return null;
  }
}
/** Copy the selection to BOTH the in-app buffer and the system clipboard (the write is best-effort;
 *  it needs the copy user-gesture, which ⌘C/⌘X and the menu click provide). */
function copyToClipboards(): void {
  const objs = canvas.copySelection();
  if (!objs.length) return;
  lastCopyNonce = crypto.randomUUID();
  const payload: ClipPayload = { n: lastCopyNonce, o: objs };
  void navigator.clipboard
    ?.writeText?.(CLIP_PREFIX + JSON.stringify(payload))
    .catch(() => undefined);
}
/** Paste for click-driven callers (context menu) that have no ClipboardEvent: read the system
 *  clipboard async (cross-tab), else fall back to the in-app buffer (same-tab). */
async function pasteFromClipboards(): Promise<void> {
  try {
    if (navigator.clipboard?.read) {
      const items = await navigator.clipboard.read();
      let html = "", text = "";
      for (const item of items) {
        if (item.types.includes("text/html")) html = await (await item.getType("text/html")).text();
        if (item.types.includes("text/plain")) text = await (await item.getType("text/plain")).text();
      }
      const payload = parseClipboard(text);
      if (payload && canvas.pasteExternal(payload.o)) return;
      if (!payload && canvas.pasteText(html, text)) return;
      for (const item of items) {
        const type = item.types.find((type) => type.startsWith("image/"));
        if (type) {
          await placeImageFiles([
            new File([await item.getType(type)], "clipboard-image", { type }),
          ], canvas.pasteClientPosition());
          return;
        }
      }
    }
    const text = await navigator.clipboard?.readText?.();
    const payload = parseClipboard(text);
    if (payload && canvas.pasteExternal(payload.o)) return;
    if (text) { canvas.pasteText("", text); return; }
  } catch {
    /* clipboard read blocked → in-app fallback */
  }
  canvas.pasteSelection();
}

// Native paste owns board objects, editable external text and images.
let pasteFallbackTimer = 0;
window.addEventListener("paste", (e) => {
  window.clearTimeout(pasteFallbackTimer);
  const branch = canvas.branchInsertionTarget();
  const payload = parseClipboard(e.clipboardData?.getData("text/plain"));
  const files = (e.clipboardData?.items ? [...e.clipboardData.items] : [])
    .filter((it) => it.kind === "file" && it.type.startsWith("image/"))
    .map((it) => it.getAsFile())
    .filter((f): f is File => !!f);
  if (branch && (payload || files.length)) {
    e.preventDefault();
    canvas.finishBranchInsertion(branch.parent);
    selectTool("select");
    if (payload) canvas.pasteExternal(payload.o, branch);
    else void placeImageFiles(files, undefined, branch);
    return;
  }
  if (isTyping(e.target)) return; // ordinary text is handled by the focused editor
  if (payload) {
    e.preventDefault();
    if (payload.n === lastCopyNonce) canvas.pasteSelection();
    else canvas.pasteExternal(payload.o);
    return;
  }
  if (canvas.pasteText(e.clipboardData?.getData("text/html") ?? "", e.clipboardData?.getData("text/plain") ?? "")) {
    e.preventDefault();
    return;
  }
  if (files.length) {
    e.preventDefault();
    void placeImageFiles(files, canvas.pasteClientPosition());
  }
});

dock?.addEventListener("tool-change", (e) => {
  const tool = (e as CustomEvent<{ tool: ToolId }>).detail.tool;
  // The photo tool is a momentary action: open the picker, then restore the previous tool's highlight
  // (the canvas never enters an "image" mode).
  if (tool === "image") {
    openImagePicker();
    if (dock) dock.tool = currentTool;
    return;
  }
  // The mobile + launcher toggles the Insert sheet (a launcher, not a tool — keep the active tool).
  if (tool === "insert") {
    if (insertSheet.isOpen) {
      closeInsertSheet();
    } else {
      shapePanelEl?.close(); // the shapes library can't stack on the launcher
      for (const el of ALL_SHEETS) el?.classList.add("hidden"); // mutually exclusive with tool sheets
      emojiPickerEl?.classList.add("hidden");
      insertSheet.open();
      app?.classList.add("sheet-open");
    }
    if (dock) dock.tool = currentTool; // a launcher, not a tool — keep the active tool's dock highlight
    refreshInsertActive(); // …then re-assert the + state (the dock's #sync above clears it)
    return;
  }
  // Tapping a tool while the + launcher is open closes it and (re)activates that tool's sheet — so
  // tapping the tool you were on (e.g. Draw) brings its options back rather than toggling a hidden sheet.
  if (insertSheet.isOpen) {
    insertSheet.close();
    applyTool(tool);
    return;
  }
  // Clicking a sheet tool while it's already active toggles its sheet (the tool stays selected).
  if (tool === currentTool && sheetForTool(tool)) toggleSheet(sheetForTool(tool));
  else applyTool(tool);
});
applyTool(currentTool); // sync initial state: select is default → draw bar hidden

// <komu-draw-bar> emits `pen-change` (bubbling) → handle once on #app.
app?.addEventListener("pen-change", (e) => {
  const d = (e as CustomEvent<PenChange>).detail;
  if (d.color !== undefined) canvas.setColor(d.color);
  if (d.width !== undefined) canvas.setWidth(d.width);
  if (d.style !== undefined) canvas.setStyle(d.style);
});

// <komu-sticky-bar> emits `sticky-color` (bubbling) → set the colour for the next/edited sticky note.
app?.addEventListener("sticky-color", (e) => {
  const { color } = (e as CustomEvent<{ color: string }>).detail;
  canvas.setStickyColor(color); saveToolSettings('sticky', { color });
  if (stickyBarEl) stickyBarEl.color = color;
});

// <komu-shape-menu> / <komu-shape-panel> emit `shape-change` → either set the shape box drawn next
// (a custom shape carries its geometry), or switch the tool into connector-draw mode (line/arrow/
// elbow/block draw on drag, snapping to shape sides). A panel pick is mirrored on the menu's "More
// shapes" row (icon + name) so the armed shape is visible once the panel closes.
app?.addEventListener("shape-change", (e) => {
  const d = (e as CustomEvent<Partial<ShapePickDetail> & { kind: string }>).detail;
  const kind = d.kind;
  if (DRAWABLE_SHAPES.has(kind)) canvas.setShape(kind, d.custom);
  else if (CONNECTOR_KINDS.has(kind))
    canvas.setConnector(kind as Parameters<typeof canvas.setConnector>[0]);
  else return;
  if (d.source === "panel") {
    shapeMenuEl?.setArmed(kind, d.label && d.icon ? { label: d.label, icon: d.icon } : undefined);
    if (embeddedStudy || mobileMql.matches) shapePanelEl?.close(); // a pick returns to the compact menu
  } else if (shapePanelEl) {
    shapePanelEl.armed = kind; // a menu pick → the panel's highlight follows
  }
  if (embeddedStudy) selectTool('shapes');
  refreshInsertActive();
});
app?.addEventListener('shape-color', event => {
  const { color } = (event as CustomEvent<{ color: string }>).detail;
  canvas.setShapeColor(color);
  if (shapeMenuEl) shapeMenuEl.color = color;
  saveToolSettings('shape', { color }); saveToolSettings('text-shape', { fill: color });
});
// "More shapes" opens the shapes library panel, which replaces the small menu while open; closing
// it (X / Escape / a pick on phones / a tool switch) hands the sheet back to the Shapes tool.
function openShapePanel(): void {
  if (!shapePanelEl) return;
  shapePanelEl.open();
  shapeMenuEl?.classList.add("hidden");
  shapeMenuEl?.classList.remove("collapsed");
  app?.classList.remove("sheet-open");
}
app?.addEventListener("shape-more", openShapePanel);
app?.addEventListener('shape-cancel', () => {
  shapePanelEl?.close();
  if (currentTool === 'shapes') selectTool('select');
  canvas.clearSelection();
});
app?.addEventListener("shape-panel-close", () => {
  // Focus was inside the now-hidden panel (or fell to <body>) → hand it back to the menu's More row
  // so a keyboard user lands where they opened the panel from.
  const focusLost =
    !document.activeElement ||
    document.activeElement === document.body ||
    !!shapePanelEl?.contains(document.activeElement);
  if (currentTool === "shapes") applyTool("shapes"); // bring the menu back
  if (focusLost && currentTool === "shapes")
    shapeMenuEl?.querySelector<HTMLElement>(".sm-more")?.focus({ preventScroll: true });
});
// Components surface their transient errors (e.g. a rejected SVG upload) as toasts.
app?.addEventListener("komu-toast", (e) => {
  showToast((e as CustomEvent<{ message: string }>).detail.message);
});

// --------------------------------------------------------------------------
// Stamp tool (<komu-stamp-wheel> radial picker + <komu-emoji-picker> popover).
// --------------------------------------------------------------------------
const wheel = stampWheelEl as import("./stamp-wheel").CoStampWheel | null;
wheel?.setProfile({ name: identity.name, color: identity.color, photo: identity.photo });
// Picking a mark / recent emoji / avatar from the wheel arms it and closes the wheel — the armed
// stamp now rides the cursor, so the canvas is clear to place on (re-tap the Stamp tool to reopen).
app?.addEventListener("stamp-pick", (e) => {
  canvas.setStamp((e as CustomEvent<{ src: string }>).detail.src);
  stampWheelEl?.classList.add("hidden");
  refreshInsertActive(); // a stamp is now armed → the mobile + morphs to the stamp glyph
});
// The wheel's "+" opens the full emoji picker.
app?.addEventListener("stamp-picker-open", () => {
  emojiPickerEl?.classList.toggle("hidden");
});
// Picking from the full grid: remember it (front of recents), refresh the wheel, arm + highlight it,
// then close the picker.
app?.addEventListener("emoji-pick", (e) => {
  const cp = (e as CustomEvent<{ cp: string }>).detail.cp;
  pushStampRecent(cp);
  wheel?.render();
  canvas.setStamp(`emoji:${cp}`);
  if (wheel) wheel.active = `emoji:${cp}`;
  emojiPickerEl?.classList.add("hidden");
  stampWheelEl?.classList.add("hidden"); // armed → close the wheel (re-tap Stamp to reopen)
  refreshInsertActive(); // a stamp is now armed → the mobile + morphs to the stamp glyph
});
// Click anywhere outside the picker (and not on the wheel's "+") dismisses it.
document.addEventListener("pointerdown", (e) => {
  if (emojiPickerEl?.classList.contains("hidden")) return;
  const t = e.target as HTMLElement;
  if (emojiPickerEl?.contains(t) || t.closest("[data-plus]")) return;
  emojiPickerEl?.classList.add("hidden");
});

// Help overlay (reusable <komu-dialog>): a "report an issue" link + the keyboard-shortcuts reference.
const shortcutsDialog = createDialog({
  titleKey: "common.help",
  width: 340,
  body:
    // Report-an-issue link → GitHub issues (new tab). Full-width so it reads well on phone + desktop.
    '<a class="help-report" href="https://github.com/donth77/komuboard/issues" target="_blank" rel="noopener noreferrer">' +
    iconFilled("github") +
    '<span data-i18n="help.reportIssue">Found an issue? Submit</span></a>' +
    // Secondary, muted link to the project repo (open source) — subordinate to the issues CTA above.
    '<a class="help-repo-link" href="https://github.com/donth77/komuboard#komuboard" target="_blank" rel="noopener noreferrer" data-i18n="help.viewSource">View source on GitHub</a>' +
    // Keyboard shortcuts as a subsection of Help.
    '<h3 class="help-subhead" data-i18n="shortcuts.title">Keyboard shortcuts</h3>' +
    '<div class="kbd-row"><span data-i18n="tool.select">Select</span><kbd class="kbd">V</kbd></div>' +
    '<div class="kbd-row"><span data-i18n="shortcuts.handPan">Hand / pan</span><kbd class="kbd">H</kbd></div>' +
    '<div class="kbd-row"><span data-i18n="draw.pen">Pen</span><kbd class="kbd">P</kbd></div>' +
    '<div class="kbd-row"><span data-i18n="tool.eraser">Eraser</span><kbd class="kbd">E</kbd></div>' +
    '<div class="kbd-row"><span data-i18n="tool.sticky">Sticky note</span><kbd class="kbd">S</kbd></div>' +
    '<div class="kbd-row"><span data-i18n="tool.text">Text</span><kbd class="kbd">T</kbd></div>' +
    '<div class="kbd-row"><span data-i18n="tool.shapes">Shapes and lines</span><kbd class="kbd">R</kbd></div>' +
    '<div class="kbd-row"><span data-i18n="tool.stamp">Stamp</span><kbd class="kbd">K</kbd></div>' +
    '<div class="kbd-row"><span data-i18n="tool.image">Image</span><kbd class="kbd">I</kbd></div>' +
    `<div class="kbd-row"><span data-i18n="menu.selectAll">Select all</span><span><kbd class="kbd">${MOD_KEY}</kbd> <kbd class="kbd">A</kbd></span></div>` +
    `<div class="kbd-row"><span data-i18n="menu.copy">Copy</span><span><kbd class="kbd">${MOD_KEY}</kbd> <kbd class="kbd">C</kbd></span></div>` +
    `<div class="kbd-row"><span data-i18n="menu.cut">Cut</span><span><kbd class="kbd">${MOD_KEY}</kbd> <kbd class="kbd">X</kbd></span></div>` +
    `<div class="kbd-row"><span data-i18n="menu.paste">Paste</span><span><kbd class="kbd">${MOD_KEY}</kbd> <kbd class="kbd">V</kbd></span></div>` +
    '<div class="kbd-row"><span data-i18n="shortcuts.deleteSelection">Delete selection</span><span><kbd class="kbd">Del</kbd> / <kbd class="kbd">Backspace</kbd></span></div>' +
    `<div class="kbd-row"><span data-i18n="shortcuts.groupUngroup">Group / ungroup</span><span><kbd class="kbd">${MOD_KEY}</kbd> <kbd class="kbd">G</kbd> / <kbd class="kbd">${MOD_KEY}</kbd> <kbd class="kbd">${SHIFT_KEY}</kbd> <kbd class="kbd">G</kbd></span></div>` +
    `<div class="kbd-row"><span data-i18n="shortcuts.lockUnlock">Lock / unlock (toggle)</span><span><kbd class="kbd">${MOD_KEY}</kbd> <kbd class="kbd">L</kbd></span></div>` +
    '<div class="kbd-row"><span data-i18n="shortcuts.rotate">Rotate (±15° / ±90° with Shift)</span><span><kbd class="kbd">[</kbd> / <kbd class="kbd">]</kbd></span></div>' +
    '<div class="kbd-row"><span data-i18n="shortcuts.navigate">Navigate adjacent elements (tree: siblings / parent / child)</span><span><kbd class="kbd">←</kbd> <kbd class="kbd">↑</kbd> <kbd class="kbd">↓</kbd> <kbd class="kbd">→</kbd></span></div>' +
    `<div class="kbd-row"><span data-i18n="shortcuts.detachBranch">Detach selection</span><span><kbd class="kbd">${MOD_KEY}</kbd> <kbd class="kbd">Enter</kbd></span></div>` +
    '<div class="kbd-row"><span data-i18n="shortcuts.createSibling">Create sibling node</span><kbd class="kbd">Enter</kbd></div>' +
    `<div class="kbd-row"><span data-i18n="shortcuts.createChild">Create child node</span><kbd class="kbd">Tab</kbd></div>` +
    `<div class="kbd-row"><span data-i18n="shortcuts.zorder">Bring to front / send to back</span><span><kbd class="kbd">${MOD_KEY}</kbd> <kbd class="kbd">]</kbd> / <kbd class="kbd">[</kbd></span></div>` +
    `<div class="kbd-row"><span data-i18n="common.undo">Undo</span><span><kbd class="kbd">${MOD_KEY}</kbd> <kbd class="kbd">Z</kbd></span></div>` +
    `<div class="kbd-row"><span data-i18n="common.redo">Redo</span><span><kbd class="kbd">${MOD_KEY}</kbd> <kbd class="kbd">${SHIFT_KEY}</kbd> <kbd class="kbd">Z</kbd></span></div>` +
    '<div class="kbd-row"><span data-i18n="shortcuts.pan">Pan (hold)</span><kbd class="kbd">Space</kbd></div>' +
    `<div class="kbd-row"><span data-i18n="shortcuts.zoomInOut">Zoom in / out</span><span><kbd class="kbd">${MOD_KEY}</kbd> <kbd class="kbd">+</kbd> / <kbd class="kbd">−</kbd></span></div>` +
    `<div class="kbd-row"><span data-i18n="shortcuts.export">Export (PNG / PDF)</span><span><kbd class="kbd">${MOD_KEY}</kbd> <kbd class="kbd">${SHIFT_KEY}</kbd> <kbd class="kbd">E</kbd></span></div>` +
    '<div class="kbd-row"><span data-i18n="shortcuts.toggleMenu">Toggle this menu</span><kbd class="kbd">?</kbd></div>',
});

function isTyping(el: EventTarget | null): boolean {
  const n = el as HTMLElement | null;
  return !!n && (n.tagName === "INPUT" || n.tagName === "TEXTAREA" || n.isContentEditable);
}

const arrowPanKeys = new Set<string>();
let arrowPanFrame = 0, arrowPanTime = 0;
function arrowPanTarget(target: EventTarget | null): boolean {
  return !(target instanceof Element && target.closest('input,textarea,select,button,a,[contenteditable]:not([contenteditable="false"]),[role="textbox"],[role="slider"],[role="menu"],[role="listbox"],dialog'));
}
function stopArrowPan(): void {
  arrowPanKeys.clear();
  if (arrowPanFrame) cancelAnimationFrame(arrowPanFrame);
  arrowPanFrame = 0; arrowPanTime = 0;
}
function advanceArrowPan(time: number): void {
  arrowPanFrame = 0;
  if (!arrowPanKeys.size || canvas.hasSelection() || document.hidden || !boardEl || boardEl.inert ||
    !arrowPanTarget(document.activeElement) || document.querySelector('dialog[open],.vr-root')) { stopArrowPan(); return; }
  const x = Number(arrowPanKeys.has('ArrowRight')) - Number(arrowPanKeys.has('ArrowLeft'));
  const y = Number(arrowPanKeys.has('ArrowDown')) - Number(arrowPanKeys.has('ArrowUp'));
  const length = Math.hypot(x, y) || 1;
  const elapsed = arrowPanTime ? Math.min(32, time - arrowPanTime) / 1000 : 1 / 60;
  arrowPanTime = time;
  canvas.panByScreen(-x / length * 540 * elapsed, -y / length * 540 * elapsed, true);
  arrowPanFrame = requestAnimationFrame(advanceArrowPan);
}
window.addEventListener('blur', stopArrowPan);
window.addEventListener('pagehide', stopArrowPan);
window.addEventListener('pointerdown', stopArrowPan, true);
document.addEventListener('visibilitychange', () => { if (document.hidden) stopArrowPan(); });
document.addEventListener('focusin', event => { if (!arrowPanTarget(event.target)) stopArrowPan(); });

// Keyboard: V/H/P tools, hold Space to pan, ? for the shortcuts menu, Esc to close.
const KEY_TOOL: Record<string, ToolId> = {
  v: "select",
  h: "hand",
  p: "pen",
  e: "eraser",
  t: "text",
  s: "sticky",
  r: "shapes",
  k: "stamp",
};
let spacePanning = false;
window.addEventListener("keydown", (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey || e.key === 'Escape') stopArrowPan();
  if (document.querySelector("dialog[open]")) return; // an open dialog owns the keyboard (Esc closes it)
  // Canvas zoom (⌘/Ctrl + =/+ to zoom in, ⌘/Ctrl + -/_ to zoom out) — handled before the "is
  // typing" guard so it works even with a field focused (e.g. the zoom input); no text-editing
  // conflict, and preventDefault stops the browser's native page zoom regardless of focus.
  if ((e.metaKey || e.ctrlKey) && (e.key === "=" || e.key === "+")) {
    canvas.zoomStep(1);
    e.preventDefault();
    return;
  }
  if ((e.metaKey || e.ctrlKey) && (e.key === "-" || e.key === "_")) {
    canvas.zoomStep(-1);
    e.preventDefault();
    return;
  }
  if (isTyping(e.target)) return;
  if ((e.ctrlKey || e.metaKey) && e.key === "Enter" && !e.repeat && !document.querySelector(".vr-root")) {
    e.preventDefault(); canvas.toggleBranchSelection(); return;
  }
  // VR mode owns the keyboard while its scene is up (vr/vr-mode.ts): its handler drives the VR
  // tools, A-Frame's wasd-controls handle movement, and only ⌘Z/⌘⇧Z/⌘Y should land here (undo on
  // the shared doc). Everything else must not reach the invisible 2D board underneath.
  if (
    document.querySelector(".vr-root") &&
    !((e.metaKey || e.ctrlKey) && ["z", "y"].includes(e.key.toLowerCase()))
  )
    return;
  if ((e.key === "Enter" || e.key === "Tab") && !e.repeat && !e.isComposing &&
    !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey &&
    !(e.target as HTMLElement | null)?.closest("button,a,select,[role=button]")) {
    if (canvas.createBranchNodeSelection(e.key === "Enter" ? "sibling" : "child")) {
      e.preventDefault();
      return;
    }
  }
  if (e.key === "?") {
    shortcutsDialog.open();
    e.preventDefault();
    return;
  }
  if (e.key === " " && !e.repeat) {
    spacePanning = true;
    canvas.setTool("hand");
    e.preventDefault();
    return;
  }
  if (e.key === "Escape") {
    // An open modal <dialog> handles its own Esc (don't also touch the canvas); an open popover
    // consumes the press. Otherwise ONE Esc does the rest together: cancel the active tool (revert
    // to Select, hiding its sheet) AND clear the selection.
    if (document.querySelector("dialog[open]")) return;
    if (appMenu) {
      closeAppMenu();
      return;
    }
    if (insertSheet.isOpen) {
      closeInsertSheet();
      return;
    }
    if (emojiPickerEl && !emojiPickerEl.classList.contains("hidden")) {
      emojiPickerEl.classList.add("hidden");
      return;
    }
    if (shapePanelEl?.isOpen) {
      shapePanelEl.close(); // close the library and cancel the active tool below
    }
    if (drawBarEl?.popoverOpen) {
      drawBarEl.closePopover(); // dismiss the style/colour/width popover — don't yank the whole tool
      return;
    }
    if (currentTool !== "select") selectTool("select");
    canvas.cancelGestures();
    canvas.clearSelection();
    return;
  }
  if (e.key === "Delete" || e.key === "Backspace") {
    canvas.deleteSelection();
    e.preventDefault();
    return;
  }
  // ⌘] bring to front · ⌘[ send to back (z-order). NOT the ⇧ variant — macOS Chrome/Safari grab
  // ⌘⇧[ / ⌘⇧] for tab switching before the page sees them (un-preventable). ⌘[ / ⌘] map to history
  // back/forward, which IS preventable; we only override it when there's a selection. Checked before
  // the plain-bracket rotate below.
  if ((e.metaKey || e.ctrlKey) && (e.code === "BracketLeft" || e.code === "BracketRight")) {
    if (canvas.hasSelection()) {
      if (e.code === "BracketRight") canvas.bringSelectionToFront();
      else canvas.sendSelectionToBack();
      e.preventDefault();
    }
    return; // no selection → fall through to the browser's native history nav
  }
  // [ / ] rotate the selection by ±15° about its centre; Shift = ±90°. Uses e.code so Shift+[ (which
  // yields "{") still registers as the left bracket. No modifier → distinct from the ⌘⇧ z-order above.
  if ((e.code === "BracketLeft" || e.code === "BracketRight") && !e.metaKey && !e.ctrlKey) {
    if (canvas.hasSelection()) {
      canvas.rotateSelection((e.code === "BracketLeft" ? -1 : 1) * (e.shiftKey ? 90 : 15));
      e.preventDefault();
    }
    return;
  }
  // Shift + arrows extends the selection for grouping while continuing from its last neighbour.
  if (
    (e.key === "ArrowLeft" ||
      e.key === "ArrowRight" ||
      e.key === "ArrowUp" ||
      e.key === "ArrowDown") &&
    !e.metaKey &&
    !e.ctrlKey &&
    !e.altKey
  ) {
    if (canvas.hasSelection()) {
      stopArrowPan();
      canvas.navigateSelection(e.key, e.shiftKey);
      e.preventDefault();
    } else if (!e.defaultPrevented && !e.isComposing && arrowPanTarget(e.target)) {
      e.preventDefault();
      if (!arrowPanKeys.has(e.key)) {
        arrowPanKeys.add(e.key);
        // Short taps move immediately; holding a key pans at a steady frame-based speed.
        canvas.panByScreen(e.key === 'ArrowLeft' ? 32 : e.key === 'ArrowRight' ? -32 : 0,
          e.key === 'ArrowUp' ? 32 : e.key === 'ArrowDown' ? -32 : 0, true);
        if (!arrowPanFrame) { arrowPanTime = 0; arrowPanFrame = requestAnimationFrame(advanceArrowPan); }
      }
    }
    return;
  }
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z") {
    if (e.shiftKey) canvas.redo();
    else canvas.undo();
    e.preventDefault();
    return;
  }
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "y") {
    canvas.redo();
    e.preventDefault();
    return;
  }
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "a") {
    canvas.selectAll();
    e.preventDefault();
    return;
  }
  // ⌘G group · ⇧⌘G ungroup
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "g") {
    if (e.shiftKey) canvas.ungroupSelection();
    else canvas.groupSelection();
    e.preventDefault();
    return;
  }
  // ⌘L toggles lock/unlock (single key — some browser extensions grab ⇧⌘L); ⇧⌘L stays as an
  // explicit unlock for anyone whose ⇧⌘L is free.
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "l") {
    if (e.shiftKey) canvas.setSelectionLocked(false);
    else canvas.toggleSelectionLock();
    e.preventDefault();
    return;
  }
  // ⇧⌘E opens the Export dialog (file type + background).
  if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === "e") {
    exportDialog.open();
    e.preventDefault();
    return;
  }
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "c") {
    if (canvas.hasSelection()) {
      copyToClipboards();
      e.preventDefault(); // copying selected objects, not the page → suppress native copy
    }
    return; // nothing selected → let the browser handle ⌘/Ctrl+C (e.g. copy selected UI text)
  }
  // ⌘X cut = copy + delete (also in the right-click menu).
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "x") {
    if (canvas.hasSelection()) {
      copyToClipboards();
      canvas.deleteSelection();
      e.preventDefault();
    }
    return;
  }
  // Keep the native paste event enabled so clipboard images can reach the uploader.
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "v") {
    // Let the native paste event deliver images without an extra clipboard permission prompt.
    // Synthetic shortcuts / browsers without that event use the async/in-app fallback.
    window.clearTimeout(pasteFallbackTimer);
    pasteFallbackTimer = window.setTimeout(() => void pasteFromClipboards(), 250);
    return;
  }
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  if (e.key.toLowerCase() === "i") {
    openImagePicker(); // photo tool is a momentary action, not a sustained mode
    e.preventDefault();
    return;
  }
  const tool = KEY_TOOL[e.key.toLowerCase()];
  if (tool) {
    selectTool(tool);
    e.preventDefault();
  }
});
window.addEventListener("keyup", (e) => {
  arrowPanKeys.delete(e.key);
  if (!arrowPanKeys.size) stopArrowPan();
  if (document.querySelector(".vr-root")) return; // VR active — see the keydown guard
  if (e.key === " " && spacePanning) {
    spacePanning = false;
    canvas.setTool(currentTool);
  }
});

// Pen colour / width / style edits are handled inside <komu-draw-bar>,
// surfaced via the "pen-change" listener above.

// --------------------------------------------------------------------------
// Settings: theme + grid style. The same controls render in two places — the
// desktop gear → Settings dialog and the mobile drawer — and, since everything is
// light DOM, one delegated click handler + syncSettings() keep every instance in
// step (see settings-controls.ts). Both prefs are per-viewer, persisted locally.
// --------------------------------------------------------------------------
const topbar = document.querySelector("komu-topbar");
const drawer = document.querySelector("komu-drawer");
installNightReadability();
let roomMetadata = ydoc.getMap<string>("metadata");
let migratingTitle = "";
let renamingRoom = false;
async function renameRoom(title: string): Promise<void> {
  if (renamingRoom) {
    paintRoomName();
    return;
  }
  renamingRoom = true;
  try {
    const response = await fetch(`${serverUrl}/rooms/rename`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ roomId: room, title }),
      signal: AbortSignal.timeout(15000),
    });
    const data = (await response.json()) as { title: string; slug: string; error?: string };
    if (!response.ok) throw new Error(data.error || "No se pudo cambiar el nombre de la sala");
    ydoc.transact(() => {
      roomMetadata.set("title", data.title);
      roomMetadata.set("slug", data.slug);
    });
  } catch (error) {
    showToast(error instanceof Error ? error.message : "No se pudo cambiar el nombre de la sala");
    paintRoomName();
  } finally {
    renamingRoom = false;
  }
}
function paintRoomName(): void {
  const name = roomMetadata.get("title") || roomMetadata.get("studyName") || initialUrl.searchParams.get('studyTitle') || (room.startsWith('study-') ? 'Pizarra compartida' : room);
  if (topbar && !topbar.contains(document.activeElement)) topbar.room = name;
  if (drawer) drawer.room = name;
  document.title = `Komuboard — ${name}`;
  const slug = roomMetadata.get("slug");
  if (import.meta.env.BASE_URL === "/" && !initialUrl.searchParams.has("topicBoard") && slug && /^[a-z0-9-]{1,64}$/.test(slug)) {
    const url = new URL(window.location.href);
    url.pathname = `/${slug}`;
    url.searchParams.delete("room");
    if (url.href !== window.location.href) window.history.replaceState(null, "", url);
  } else if (import.meta.env.BASE_URL === "/" && !initialUrl.searchParams.has("topicBoard") && roomMetadata.get("title") && !roomMetadata.get("studyName") && migratingTitle !== name) {
    // Older boards retain their data and acquire a persistent short URL on first visit.
    migratingTitle = name;
    void renameRoom(name);
  }
}
roomMetadata.observe(paintRoomName);
const openSharedStudy = () => {
  if(import.meta.env.BASE_URL === '/study-board/' && !initialUrl.searchParams.has('topicBoard') && room.startsWith('study-') && roomMetadata.get('studyName')) location.replace(`/estudio/pizarra?room=${encodeURIComponent(room)}&name=${encodeURIComponent(roomMetadata.get('title') || roomMetadata.get('studyName')!)}`);
};
roomMetadata.observe(openSharedStudy);
openSharedStudy();
topbar?.addEventListener("room-rename", (e) => {
  void renameRoom((e as CustomEvent<string>).detail);
});
paintRoomName();
if (drawer) drawer.profile = { name: identity.name, color: identity.color, photo: identity.photo };

const syncSettings = (): void => syncSettingsControls(theme, gridMode);

function toggleTheme(): void {
  theme = theme === "dark" ? "light" : "dark";
  localStorage.setItem(THEME_KEY, theme);
  applyTheme(theme);
  syncSettings();
}
function setGridMode(g: GridMode): void {
  if (g === gridMode) return;
  gridMode = g;
  localStorage.setItem(GRID_KEY, g);
  applyGrid(g);
  syncSettings();
}

// The settings controls live in both the dialog and the drawer (light DOM), so a
// single delegated handler covers every instance.
document.addEventListener("click", (e) => {
  const t = e.target as HTMLElement | null;
  const g = t?.closest<HTMLElement>("[data-grid-opt]")?.dataset.gridOpt;
  if (g === "dots" || g === "lines") setGridMode(g);
  else if (t?.closest("[data-theme-toggle]")) toggleTheme();
});
syncSettings();

// Follow the OS theme until the user picks one explicitly (then the stored pref wins).
darkMedia.addEventListener("change", () => {
  if (storedTheme() || embeddedStudy) return;
  theme = systemTheme();
  applyTheme(theme);
  syncSettings();
});

// App menu: the hamburger opens a dropdown on desktop (branding + grid/theme — this replaces the
// old gear dialog) and the slide-out drawer on mobile (which hosts the same shared controls).
let appMenu: HTMLElement | null = null;
let onMenuPointer: ((e: PointerEvent) => void) | null = null;
function closeAppMenu(): void {
  const navBtn = topbar?.querySelector<HTMLElement>(".nav-btn");
  const hadFocus = !!appMenu && appMenu.contains(document.activeElement);
  appMenu?.remove();
  appMenu = null;
  if (onMenuPointer) {
    document.removeEventListener("pointerdown", onMenuPointer, true);
    onMenuPointer = null;
  }
  navBtn?.setAttribute("aria-expanded", "false");
  if (hadFocus) navBtn?.focus(); // keyboard close → return focus to the trigger
}
function toggleAppMenu(): void {
  if (appMenu) {
    closeAppMenu();
    return;
  }
  const navBtn = topbar?.querySelector<HTMLElement>(".nav-btn");
  if (!navBtn) return;
  const menu = document.createElement("div");
  menu.className = "app-menu";
  // A labelled popover, NOT role="menu" — it mixes action items with toggle settings controls, so it
  // has no valid menuitem children. Focus is managed on open/close instead (below).
  menu.setAttribute("aria-label", "Menu");
  menu.innerHTML =
    '<div class="app-menu-head"><img class="brand-logo" src="' + import.meta.env.BASE_URL + 'logo.webp" alt="" width="40" height="40" /> <strong>Komuboard</strong></div>' +
    '<div class="app-menu-body">' +
    `<button class="app-menu-item" type="button" data-act="profile"><span data-i18n="menu.editProfile"></span><span class="profile-id"><span class="profile-name" data-profile-name></span><span class="menu-avatar" data-profile-avatar aria-hidden="true"></span></span></button>` +
    '<div class="app-menu-sep"></div>' +
    settingsControlsHTML() +
    '<div class="app-menu-sep"></div>' +
    "<komu-lang-picker></komu-lang-picker>" +
    '<div class="app-menu-sep"></div>' +
    `<button class="app-menu-item" type="button" data-act="vr"><span data-i18n="menu.enterVr"></span><span class="drawer-item-ic">${icon("headset")}</span></button>` +
    '<div class="app-menu-sep"></div>' +
    `<button class="app-menu-item" type="button" data-act="export"><span data-i18n="menu.export"></span><span class="drawer-item-ic">${icon("download")}</span></button>` +
    `<button class="app-menu-item" type="button" data-act="help"><span data-i18n="common.help"></span><span class="drawer-item-ic">${icon("help")}</span></button>` +
    "</div>";
  document.body.appendChild(menu);
  applyTranslations(menu); // lazily-built subtree → sweep it now (picker label + item text)
  appMenu = menu;
  paintProfile(menu, { name: identity.name, color: identity.color, photo: identity.photo });
  const r = navBtn.getBoundingClientRect();
  menu.style.left = `${r.left}px`;
  menu.style.top = `${r.bottom + 8}px`;
  syncSettings(); // reflect current grid/theme in the freshly-rendered controls
  onMenuPointer = (ev) => {
    const t = ev.target as Node;
    if (menu.contains(t) || navBtn.contains(t)) return;
    closeAppMenu();
  };
  document.addEventListener("pointerdown", onMenuPointer, true);
  navBtn.setAttribute("aria-expanded", "true");
  menu.querySelector<HTMLElement>(".app-menu-item")?.focus(); // land focus in the menu for keyboard users
}
topbar?.addEventListener("nav-toggle", () => {
  if (mobileMql.matches) {
    if (drawer) drawer.open = true;
  } else {
    toggleAppMenu();
  }
});
mobileMql.addEventListener("change", closeAppMenu); // breakpoint flip → drop a stale desktop menu

// Help → keyboard-shortcuts dialog: a floating "?" button on desktop, a drawer item on mobile.
document.getElementById("help-btn")?.addEventListener("click", () => shortcutsDialog.open());
document.addEventListener("click", (e) => {
  if (!(e.target as HTMLElement | null)?.closest('.app-menu [data-act="help"]')) return;
  closeAppMenu();
  shortcutsDialog.open();
});
drawer?.addEventListener("help", () => shortcutsDialog.open());

// Export → the whole board as PNG or PDF with the chosen background. An opaque overlay masks the brief
// camera fit/restore the capture needs. Called by the export dialog's Export button.
let exporting = false;
function downloadBlob(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
async function runExport(format: ExportFormat | "svg", background: ExportBackground, selectionOnly = false): Promise<void> {
  if (exporting) return; // ignore re-entrancy while a capture is in flight
  exporting = true;
  const scrim = document.createElement("div");
  scrim.className = "export-scrim";
  scrim.textContent = tr("status.exporting");
  document.body.appendChild(scrim);
  try {
    const stamp = new Date().toISOString().slice(0, 10);
    const filename = `komuboard-${selectionOnly ? "seleccion-" : ""}${stamp}`;
    if (format === "svg") {
      const blob = await canvas.exportSvg({ selectionOnly, background });
      if (blob) downloadBlob(blob, `${filename}.svg`);
      else showToast(tr("toast.nothingToExport"));
      return;
    }
    if (format === "pdf") {
      const { jsPDF } = await import("jspdf");
      let pdf: InstanceType<typeof jsPDF> | undefined;
      const size = await canvas.exportTiles({ background, selectionOnly }, (tile, region) => {
        if (!pdf) {
          // PDF viewers limit page dimensions to 14400 pt. Keep the same pixels
          // when scaling an exceptionally large board into that page boundary.
          const factor = Math.min(1, 14000 / Math.max(region.totalWidth, region.totalHeight));
          const w = region.totalWidth * factor, h = region.totalHeight * factor;
          pdf = new jsPDF({ orientation: w >= h ? "landscape" : "portrait", unit: "pt", format: [w, h] });
        }
        const sx = pdf.internal.pageSize.getWidth() / region.totalWidth;
        const sy = pdf.internal.pageSize.getHeight() / region.totalHeight;
        pdf.addImage(tile.toDataURL("image/png"), "PNG", region.x * sx, region.y * sy,
          region.width * sx, region.height * sy, undefined, "FAST");
      });
      if (size && pdf) pdf.save(`${filename}.pdf`);
      else showToast(tr("toast.nothingToExport"));
    } else {
      const cv = await canvas.exportCanvas({ background, selectionOnly });
      if (!cv) { showToast(tr("toast.nothingToExport")); return; }
      const blob = await new Promise<Blob | null>((res) => cv.toBlob(res, "image/png"));
      if (!blob) { showToast(tr("toast.exportFailed")); return; }
      downloadBlob(blob, `${filename}.png`);
    }
  } catch {
    showToast(tr("toast.exportFailed"));
  } finally {
    scrim.remove();
    exporting = false;
  }
}
// The export item lives in both the drawer (mobile) and the app menu (desktop) as [data-act="export"];
// one delegated handler opens the dialog from either (each menu closes itself).
document.addEventListener("click", (e) => {
  if (!(e.target as HTMLElement | null)?.closest('[data-act="export"]')) return;
  closeAppMenu();
  exportDialog.open();
});

// Share → "Share this board" dialog (room link + QR + Copy). Built lazily on first open; the room is
// fixed per page load, so the dialog is reused thereafter.
let shareDialog: ReturnType<typeof createShareDialog> | null = null;
let shareUrl = "";
function openShare(): void {
  const url = room.startsWith('study-') ? `${location.origin}/estudio/pizarra?room=${encodeURIComponent(room)}&name=${encodeURIComponent(roomMetadata.get('title') || roomMetadata.get('studyName') || initialUrl.searchParams.get('studyTitle') || 'Pizarra compartida')}` : window.location.href;
  if (!shareDialog || shareUrl !== url) {
    shareDialog?.close();
    shareDialog?.remove();
    shareDialog = createShareDialog(url);
    shareUrl = url;
  }
  shareDialog.open();
}
topbar?.addEventListener("share-board", openShare);
drawer?.addEventListener("share", openShare); // mobile overflow drawer item (if present)

// On-screen undo/redo (touch layout) — the same actions as ⌘Z / ⌘⇧Z, for devices with no keyboard.
topbar?.addEventListener("undo", () => canvas.undo());
topbar?.addEventListener("redo", () => canvas.redo());
topbar?.addEventListener("reset-view", () => canvas.zoomToFit()); // mobile "reset view" = frame content

// "Edit profile" (the dropdown + drawer item) → open the profile editor by re-dispatching the
// avatar row's `rename` intent, so it works even when that row is hidden (e.g. when solo).
document.addEventListener("click", (e) => {
  if (!(e.target as HTMLElement | null)?.closest('[data-act="profile"]')) return;
  document
    .querySelector("komu-avatar-presence-row")
    ?.dispatchEvent(new CustomEvent("rename", { bubbles: true }));
  closeAppMenu();
});

// --------------------------------------------------------------------------
// Status / presence dev readout.
// --------------------------------------------------------------------------
// A dropped-then-restored connection surfaces a top-center "Reconnecting…" → "Back online" pill
// (offline edits are buffered in the Yjs doc and resync automatically). Silent on first connect.
const connBanner = createConnectionBanner();
store.subscribe((state) => {
  topbar?.setStatus(state.status);
  if (!connectionRefused && !new URLSearchParams(location.search).has('topicBoard')) connBanner.update(state.status);
});

// When the room DO *deliberately* refuses us (full room / rate-limited flood) it closes with a 4xxx
// code. Without this we'd reconnect forever showing "Reconnecting…"; instead stop retrying and explain
// why, with a way to try again or start fresh.
let connectionRefused = false;
const refusedDialog = createRefusedDialog({
  onRetry: () => {
    connectionRefused = false;
    provider.connect(); // re-attempt; if the room is still full, connection-close fires again
  },
  onNewBoard: () => {
    const u = new URL(window.location.href);
    u.pathname = "/";
    u.searchParams.set("room", randomRoomId());
    window.location.href = u.toString(); // a fresh, empty room
  },
});
onProvider("connection-close", (event: { code?: number }) => {
  if (event?.code !== CLOSE_ROOM_FULL && event?.code !== CLOSE_RATE_LIMIT) return;
  connectionRefused = true;
  provider.disconnect(); // halt the auto-reconnect loop (shouldConnect = false)
  connBanner.update("connected"); // dismiss any "Reconnecting…" pill — the dialog owns this state
  refusedDialog.show(event.code);
});

// Presence avatar row — avatars from awareness; click your own to rename.
const presenceRowEl = document.querySelector("komu-avatar-presence-row");
if (presenceRowEl) presenceRowEl.max = 7; // show up to 7 avatars, then a clickable "+N" overflow

// Join toasts: announce peers who arrive *after* the room's initial roster settles, so the people
// already present when you connect don't all toast at once. Keyed by stable identity id (not
// clientId) so one toast per person, not per tab.
const joinToasts = createJoinToasts();
const knownPeerIds = new Set<string>();
let joinReady = false;
let joinSettleStarted = false;
onProvider("sync", () => {
  if (joinSettleStarted) return;
  joinSettleStarted = true;
  window.setTimeout(() => {
    joinReady = true;
  }, 800);
});
function detectJoins(list: PresencePerson[]): void {
  const present = new Set<string>();
  for (const p of list) {
    if (p.me) continue;
    present.add(p.id);
    if (knownPeerIds.has(p.id)) continue;
    knownPeerIds.add(p.id);
    if (joinReady) joinToasts.show(p.name, p.color);
  }
  for (const id of [...knownPeerIds]) if (!present.has(id)) knownPeerIds.delete(id); // a rejoin re-toasts
}

let lastPresenceKey = "";
function renderPresenceRow(): void {
  if (!presenceRowEl) return;
  const self = provider.awareness.clientID;
  // Dedup connections by stable identity id (multiple tabs => one person).
  const people = new Map<string, { name: string; color: string; me: boolean }>();
  provider.awareness.getStates().forEach((st, clientId) => {
    const s = st as Record<string, unknown>;
    const id = String(s["id"] ?? `c${clientId}`);
    const peer = readPresence(s); // typed identity read (name normalized from the wire `user`)
    const entry = people.get(id) ?? { name: peer.name, color: peer.color, me: false };
    if (clientId === self) entry.me = true;
    people.set(id, entry);
  });
  const users = usersMap(ydoc);
  const list: PresencePerson[] = [...people.entries()].map(([id, p]) => {
    const profile = users.get(id);
    return {
      id,
      name: profile?.name ?? p.name,
      color: profile?.color ?? p.color,
      photo: profile?.photo,
      me: p.me,
    };
  }); // natural awareness order — your avatar stacks in line (Edit profile lives in the menu now)
  // awareness "change" fires on every cursor move (≈30Hz × peers); only touch the DOM when the
  // membership-relevant data actually changed — cursor-only ticks produce an identical list.
  const key = list
    .map((p) => `${p.id}|${p.name}|${p.color}|${p.photo ?? ""}|${p.me ? 1 : 0}`)
    .join("/");
  if (key === lastPresenceKey) return;
  lastPresenceKey = key;
  presenceRowEl.people = list; // the <komu-avatar-presence-row> element renders + animates
  detectJoins(list); // membership changed → check for newcomers to toast
}
onPresence("change", renderPresenceRow);
renderPresenceRow();
// ---- "Your profile" dialog (name + colour + avatar photo) — UI lives in ./ui/profile ----
const profile = createProfileDialog({
  swatches: [...USER_COLORS], // the 12-colour identity palette (matches auto-assigned avatar colours)
  initial: () => ({ name: identity.name, color: identity.color, photo: identity.photo }),
  // Empty name → keep the existing one (we own the identity, so the fallback lives here).
  onSave: (p) => {
    identity.name = (p.name.trim() || identity.name).slice(0, 40);
    identity.color = p.color;
    identity.photo = p.photo;
    user.name = identity.name;
    user.color = identity.color;
    identity.customized = true;
    identity.fresh = false;
    saveBoardIdentity(identity);
    provider.awareness.setLocalStateField("user", identity.name);
    provider.awareness.setLocalStateField("color", identity.color);
    publishProfile();
    if (appMenu) paintProfile(appMenu, identity);
    renderPresenceRow();
    if (drawer)
      drawer.profile = { name: identity.name, color: identity.color, photo: identity.photo };
    wheel?.setProfile({ name: identity.name, color: identity.color, photo: identity.photo });
  },
});
// Keep already open boards on the same saved profile when another tab edits it.
window.addEventListener('storage', event => {
  if (event.key !== PROFILE_KEY || !event.newValue) return;
  // Read without writing again, so two tabs cannot echo storage events forever.
  try {
    const next = JSON.parse(event.newValue);
    if (next.version !== 1 || typeof next.name !== 'string' || !next.name.trim() || typeof next.color !== 'string' || !/^#[a-f0-9]{6}$/i.test(next.color)) return;
    identity.name = next.name.trim().slice(0, 40); identity.color = next.color;
    identity.photo = typeof next.photo === 'string' ? next.photo : undefined;
    identity.customized = next.customized === true; identity.fresh = false;
    user.name = identity.name; user.color = identity.color;
    provider.awareness.setLocalStateField('user', identity.name);
    provider.awareness.setLocalStateField('color', identity.color);
    publishProfile(); renderPresenceRow();
    if (appMenu) paintProfile(appMenu, identity);
    if (drawer) drawer.profile = identity;
    wheel?.setProfile(identity);
  } catch { /* Ignore incomplete records from older or interrupted writes. */ }
});
// Clicking your own avatar (the row's `rename` intent) opens the profile editor.
presenceRowEl?.addEventListener("rename", () => profile.open());

// First-run only: gently point a brand-new (auto-named) visitor at the profile editor, since the
// presence row that normally hosts your clickable avatar is hidden while you're alone. Non-blocking.
maybeShowIdentityNudge({
  name: identity.name,
  color: identity.color,
  fresh: identity.fresh,
  onEdit: () => profile.open(),
});
// The provider only drops our presence on the legacy "unload" event, which modern
// browsers routinely skip on tab close (bfcache). Announce departure on pagehide so
// remaining peers remove our avatar immediately instead of waiting for a timeout.
window.addEventListener("pagehide", () => provider.awareness.setLocalState(null));

// Zoom + fullscreen widget (<komu-zoombar>).
const zoombar = document.querySelector("komu-zoombar");
const zoomPill = document.getElementById("zoom-pill");
let zoomPillTimer = 0;
const onPageZoom = (pct: number) => {
  if (zoombar) zoombar.percent = pct;
  // Transient zoom readout — the main indicator on mobile, where the zoombar is hidden.
  if (zoomPill) {
    zoomPill.textContent = `${pct}%`;
    zoomPill.classList.add("show");
    clearTimeout(zoomPillTimer);
    zoomPillTimer = window.setTimeout(() => zoomPill.classList.remove("show"), 900);
  }
};
canvas.setZoomListener(onPageZoom);
zoombar?.addEventListener("zoom", (e) => {
  const d = (e as CustomEvent<ZoomDetail>).detail;
  if (d.action === "in") canvas.zoomStep(1);
  else if (d.action === "out") canvas.zoomStep(-1);
  else if (d.action === "reset") canvas.resetZoom();
  else if (d.action === "fullscreen") {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void document.documentElement.requestFullscreen?.();
  } else if (d.action === "set" && d.value) canvas.zoomTo(d.value / 100);
});

// Read the real connection state directly (robust to provider event quirks),
// refreshed on events + a 1 s poll so the readout never sticks.
let lastConnStatus = "";
function updateConn(): void {
  const connected = provider.wsconnected;
  const status = connected
    ? "connected"
    : provider.wsUnsuccessfulReconnects > 1
      ? "disconnected"
      : "connecting";
  if (status === lastConnStatus) return; // skip no-op store/DOM writes
  lastConnStatus = status;
  store.getState().setStatus(status);
}
onProvider("status", updateConn);
onProvider("sync", updateConn);

// Land a link/QR joiner on the board's content: zoom-to-fit once, on the first sync, when the board
// already has content and they haven't started interacting. Only on the *initial* sync — never on
// later edits, which would yank the viewport mid-work. Suppressed in e2e (geometry tests assume 100%).
const autoFitEnabled =
  (window as Window & { __komuboardAutoFit?: boolean }).__komuboardAutoFit !== false;
// Restore this room's persisted camera if there is one — and count that as "already framed" so the
// auto-fit doesn't override it. A genuine first-time visitor has no saved view, so they still get
// the auto-fit (now capped at 100%, so a sparse board no longer slams to 500%).
const restoredView = canvas.restoreSavedView();
let didInitialFit = restoredView;
let userMovedViewport = false;
const repairedBranchDocs = new WeakSet<Y.Doc>();
const repairInitialBranches = (synced = provider.synced): void => {
  if (!synced || repairedBranchDocs.has(ydoc)) return;
  const initialDoc = ydoc, initialCanvas = canvas;
  repairedBranchDocs.add(initialDoc);
  void document.fonts.ready.then(() => {
    if (ydoc === initialDoc && canvas === initialCanvas) initialCanvas.repairBranchOverlaps();
  });
};
onProvider("sync", repairInitialBranches);
repairInitialBranches();
const markViewportMoved = (): void => {
  userMovedViewport = true;
};
boardEl.addEventListener("pointerdown", markViewportMoved, { capture: true });
boardEl.addEventListener("wheel", markViewportMoved, { capture: true, passive: true });
boardEl.addEventListener('board-view-restored', markViewportMoved);
onProvider("sync", () => {
  if (!autoFitEnabled || didInitialFit || userMovedViewport) return;
  if (ydoc.getMap("objects").size === 0) return; // empty board → nothing to frame
  didInitialFit = true;
  requestAnimationFrame(() => {
    if (!userMovedViewport) canvas.zoomToFit();
  });
});

let lastConnCount = -1;
onPresence("change", () => {
  // Connection state doesn't change at cursor frequency; only react when the peer count
  // actually changes (status/sync are covered by the provider events + the 1 s poll below).
  const n = provider.awareness.getStates().size;
  if (n === lastConnCount) return;
  lastConnCount = n;
  store.getState().setConnections(n);
});
startVisibleTask(updateConn, 1000);
updateConn();

// Connection state drives the room-pill dot inside <komu-topbar> (setStatus).

// Final localization sweep — the locale was set at the top; this resolves the data-i18n attributes on
// the persistent chrome (tool dock, topbar, zoombar, settings) now that every component is built.
applyTranslations();

let disposeStudyBridge = installStudyBridge(ydoc, provider, canvas);
let boardSearch = createBoardSearch({ doc: ydoc, canvas, board: boardEl });
let changingStudyPage = false;
window.addEventListener('message', event => {
  const data = event.data;
  if (!initialUrl.searchParams.get('topicBoard') || !initialUrl.searchParams.get('session') || event.origin !== location.origin || event.source !== parent || data?.type !== 'study-board:switch-page' || data.session !== initialUrl.searchParams.get('session')) return;
  if (changingStudyPage || !/^[a-zA-Z0-9-]{1,100}$/.test(data.boardId) || !/^study-[a-f0-9-]{36}$/.test(data.roomId)) return;
  changingStudyPage = true;
  boardEl.inert = true;
  try {
    const preferences = canvas.studyToolPreferences();
    boardSearch.destroy();
    stopArrowPan();
    endMiddlePan();
    contextMenu.close();
    // Flush and release the old page before allocating any new content.
    canvas.finishStudyEdits();
    disposeStudyBridge?.();
    boardA11y.destroy();
    canvas.destroy();
    provider.awareness.setLocalState(null);
    provider.destroy();
    ydoc.destroy();
    room = data.roomId;
    initialUrl.searchParams.set('topicBoard', data.boardId);
    initialUrl.searchParams.set('room', room);
    initialUrl.searchParams.set('studyTitle', String(data.name || 'Page'));
    history.replaceState(null, '', initialUrl);
    ydoc = new Y.Doc();
    provider = new YProvider(host, room, ydoc, { party: PARTY, protocol: serverUrl.startsWith('https:') ? 'wss' : 'ws' });
    store.setState({ room });
    roomMetadata = ydoc.getMap<string>('metadata');
    roomMetadata.observe(paintRoomName);
    roomMetadata.observe(openSharedStudy);
    usersMap(ydoc).observe(renderPresenceRow);
    knownPeerIds.clear(); joinReady = false; joinSettleStarted = false;
    lastPresenceKey = ''; lastConnCount = -1; lastConnStatus = ''; connectionRefused = false;
    didInitialFit = false; userMovedViewport = false;
    canvas = createPageCanvas();
    canvas.setColor(preferences.color); canvas.setWidth(preferences.width); canvas.setStyle(preferences.style);
    canvas.setStickyColor(preferences.sticky);
    canvas.setShapeColor(preferences.shapeColor);
    canvas.setShape(preferences.shape, preferences.custom || undefined);
    if (preferences.connector) canvas.setConnector(preferences.connector);
    if (preferences.stamp) canvas.setStamp(preferences.stamp);
    canvas.setTool(currentTool);
    canvas.setSelectionListener(onPageSelection); canvas.setZoomListener(onPageZoom);
    lastSelCount = 0; updateSelectionBar();
    didInitialFit = canvas.restoreSavedView();
    boardA11y = createBoardA11y({ doc: ydoc, awareness: provider.awareness, board: boardEl, selectObject: id => canvas.selectById(id) });
    provider.awareness.setLocalStateField('id', identity.id);
    publishProfile();
    for (const subscribe of pageSubscriptions) subscribe(provider);
    window.__komuboard = { doc: ydoc, provider, awareness: provider.awareness, canvas };
    paintRoomName(); renderPresenceRow(); updateConn();
    disposeStudyBridge = installStudyBridge(ydoc, provider, canvas);
    boardSearch = createBoardSearch({ doc: ydoc, canvas, board: boardEl });
  } catch (error) {
    boardEl.inert = false;
    parent.postMessage({ type: 'study-board:error', session: data.session, boardId: data.boardId, error: String(error) }, location.origin);
  } finally {
    changingStudyPage = false;
  }
});
