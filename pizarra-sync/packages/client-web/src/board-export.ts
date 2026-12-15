import { toSvg } from "html-to-image";

export type ExportOptions = { selectionOnly?: boolean; background?: "solid" | "transparent" | "grid" };
export type ExportTile = { x: number; y: number; width: number; height: number; totalWidth: number; totalHeight: number };
export type ExportGrid = { x: number; y: number; spacing: number; radius: number; color: string; lines: boolean };
const SVG = "http://www.w3.org/2000/svg";
const XHTML = "http://www.w3.org/1999/xhtml";
export const EXPORT_SCALE = 2;

/** Like Síntesis: snapshot styles/resources once, then rasterize bounded PNG tiles
 * at a fixed resolution. Neither viewport size nor document length reduces detail. */
export async function renderBoardTiles(node: HTMLElement, width: number, height: number,
  filter: (node: HTMLElement) => boolean, background: string | undefined,
  grid: ExportGrid | undefined,
  write: (canvas: HTMLCanvasElement, tile: ExportTile) => void | Promise<void>): Promise<void> {
  await document.fonts.ready;
  const images = Array.from(node.querySelectorAll("img")).filter(image => {
    for (let parent: HTMLElement | null = image; parent && parent !== node; parent = parent.parentElement) {
      if (!filter(parent)) return false;
    }
    return true;
  });
  await Promise.all(images.map(image => image.decode()));
  const url = await toSvg(node, { width, height, filter, style: { overflow: "visible", transform: "none" } });
  const snapshot = new DOMParser().parseFromString(await (await fetch(url)).text(), "image/svg+xml");
  const root = snapshot.documentElement;
  if (snapshot.querySelector("parsererror")) throw new Error("Invalid export snapshot");
  // html-to-image may swallow a failed fetch. Never download an incomplete board.
  for (const image of Array.from(snapshot.querySelectorAll("img"))) {
    const src = image.getAttribute("src") || "";
    if (!src.startsWith("data:image/")) throw new Error("Could not embed board image");
    const check = new Image();
    check.src = src;
    await check.decode();
  }
  const foreign = root.querySelector("foreignObject")!;
  const content = foreign.firstElementChild!;
  const wrapper = snapshot.createElementNS(XHTML, "div");
  wrapper.setAttribute("style", "position:relative;overflow:hidden;");
  foreign.appendChild(wrapper);
  wrapper.appendChild(content);
  const style = (content as unknown as HTMLElement).style;
  style.position = "absolute";
  style.margin = "0";
  style.right = "auto";
  style.bottom = "auto";
  const serializer = new XMLSerializer();
  // A 1024×1024 world tile occupies at most 4M raster pixels, even on wide boards.
  for (let y = 0; y < height; y += 1024) {
    for (let x = 0; x < width; x += 1024) {
      const w = Math.min(1024, width - x), h = Math.min(1024, height - y);
      root.setAttribute("width", String(w)); root.setAttribute("height", String(h));
      root.setAttribute("viewBox", `0 0 ${w} ${h}`);
      foreign.setAttribute("width", String(w)); foreign.setAttribute("height", String(h));
      wrapper.setAttribute("style", `position:relative;overflow:hidden;width:${w}px;height:${h}px`);
      style.left = `${-x}px`; style.top = `${-y}px`;
      const image = new Image();
      image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(serializer.serializeToString(root))}`;
      await image.decode();
      const canvas = window.document.createElement("canvas");
      canvas.width = w * EXPORT_SCALE; canvas.height = h * EXPORT_SCALE;
      const ctx = canvas.getContext("2d")!;
      ctx.scale(EXPORT_SCALE, EXPORT_SCALE);
      if (background) { ctx.fillStyle = background; ctx.fillRect(0, 0, w, h); }
      if (grid) {
        const { spacing } = grid;
        const ox = ((-grid.x - x) % spacing + spacing) % spacing;
        const oy = ((-grid.y - y) % spacing + spacing) % spacing;
        ctx.fillStyle = grid.color; ctx.strokeStyle = grid.color;
        if (grid.lines) {
          ctx.beginPath(); ctx.lineWidth = 1;
          for (let gx = ox; gx < w; gx += spacing) { ctx.moveTo(gx, 0); ctx.lineTo(gx, h); }
          for (let gy = oy; gy < h; gy += spacing) { ctx.moveTo(0, gy); ctx.lineTo(w, gy); }
          ctx.stroke();
        } else {
          for (let gy = oy; gy < h + grid.radius; gy += spacing)
            for (let gx = ox; gx < w + grid.radius; gx += spacing) {
              ctx.beginPath(); ctx.arc(gx, gy, grid.radius, 0, Math.PI * 2); ctx.fill();
            }
        }
      }
      ctx.drawImage(image, 0, 0);
      try { await write(canvas, { x, y, width: w, height: h, totalWidth: width, totalHeight: height }); }
      finally { canvas.width = 0; canvas.height = 0; image.src = ""; }
      await new Promise<void>(resolve => {
        const channel = new MessageChannel();
        channel.port1.onmessage = () => { channel.port1.close(); channel.port2.close(); resolve(); };
        channel.port2.postMessage(null);
      });
    }
  }
}

export function rasterBoardSvg(width: number, height: number, tiles: string[]): Blob {
  return new Blob([`<svg xmlns="${SVG}" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">`, ...tiles, "</svg>"], { type: "image/svg+xml;charset=utf-8" });
}
