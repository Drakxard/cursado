import { expect, test } from "@playwright/test";

import {
  calibrate,
  connectPeer,
  injectSticky,
  objectIds,
  uniqueRoom,
  worldToScreen,
} from "./helpers";

// Cross-tab copy/paste travels through the SYSTEM clipboard as a tagged JSON payload, so you can copy
// in one tab/room and paste in another. Two isolated browser contexts can't share the OS clipboard
// headlessly, so this validates the two halves in one context: ⌘C writes the real payload, and a
// crafted `paste` event (the shape a cross-tab ⌘V delivers) recreates the objects with fresh ids.
test("copy writes a tagged clipboard payload; a paste event recreates the objects", async ({
  browser,
}) => {
  const a = await connectPeer(browser, uniqueRoom("clip"), { clipboard: true });
  await injectSticky(a.page, { id: "s1", x: 200, y: 200, bg: "#ffd43b" });
  await expect(a.page.locator(".komu-text")).toBeVisible();

  // COPY path: select the sticky, ⌘C → the system clipboard holds the tagged payload.
  const cal = await calibrate(a.page);
  const c = worldToScreen(cal, 290, 290);
  await a.page.mouse.click(c.x, c.y);
  await a.page.keyboard.press("Control+c");
  const clip = await a.page.evaluate(() => navigator.clipboard.readText());
  expect(clip.startsWith("komuboard/v1:")).toBe(true);
  const payload = JSON.parse(clip.slice("komuboard/v1:".length));
  expect(typeof payload.n).toBe("string"); // the copy nonce
  expect(payload.o.length).toBe(1);
  expect(payload.o[0].type).toBe("text");

  // PASTE path: deliver a crafted payload with a DIFFERENT nonce — the shape a cross-tab ⌘V delivers
  // (a payload matching our own copy nonce is treated as same-tab and skipped by the event handler).
  const before = (await objectIds(a.page)).length;
  await a.page.evaluate(() => {
    const objs = [
      {
        id: "ext1",
        type: "text",
        x: 500,
        y: 500,
        width: 180,
        height: 180,
        fontSize: 22,
        fontFamily: "Inter, sans-serif",
        align: "left",
        runs: [{ text: "pasted from another tab" }],
        authorId: "x",
      },
    ];
    const dt = new DataTransfer();
    dt.setData("text/plain", "komuboard/v1:" + JSON.stringify({ n: "another-tab", o: objs }));
    window.dispatchEvent(
      new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }),
    );
  });
  await expect.poll(async () => (await objectIds(a.page)).length).toBe(before + 1);
  const ids = await objectIds(a.page);
  expect(ids).toContain("s1"); // original intact
  expect(ids.some((i) => i !== "s1" && i !== "ext1")).toBe(true); // clone got a fresh id, not "ext1"

  // External text creates an editable text object instead of duplicating the copied sticky.
  await a.page.evaluate(() => {
    const dt = new DataTransfer();
    dt.setData("text/plain", "just some text");
    window.dispatchEvent(
      new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }),
    );
  });
  await expect.poll(async () => (await objectIds(a.page)).length).toBe(before + 2);
  const pastedText = await a.page.evaluate(() => [...(window as any).__komuboard.doc.getMap("objects").values()]
    .map((map: any) => map.toJSON()).find((obj: any) => obj.runs?.some((run: any) => run.text === "just some text")));
  expect(pastedText.type).toBe("text");
  expect(pastedText.bg).toBeUndefined();
  await a.close();
});

test("Ctrl+V imports rich text with color, mixed sizes and fonts, and keeps it editable at any zoom", async ({ browser }) => {
  const a = await connectPeer(browser, uniqueRoom("rich-clipboard"), { clipboard: true });
  try {
    await a.page.mouse.move(450, 300);
    await a.page.evaluate(async () => {
      await navigator.clipboard.write([new ClipboardItem({
        "text/html": new Blob(['<div style="width:12px;text-align:center;font-family:Georgia;font-size:24pt;color:#123456"><b>Título</b><br><span style="font-family:Arial;font-size:16px;color:red"><i>Detalle</i></span><br><a href="https://example.org">Enlace</a></div>'], { type: "text/html" }),
        "text/plain": new Blob(["Título\nDetalle\nEnlace"], { type: "text/plain" }),
      })]);
    });
    await a.page.keyboard.press("Control+v");
    await expect.poll(async () => (await objectIds(a.page)).length).toBe(1);
    const id = (await objectIds(a.page))[0]!;
    const read = () => a.page.evaluate((id) => (window as any).__komuboard.doc.getMap("objects").get(id).toJSON(), id);
    const obj = await read();
    expect(obj.type).toBe("text");
    expect(obj.fontSize).toBe(32); // 24pt = 32 CSS pixels in world coordinates.
    expect(obj.fontFamily).toBe("Georgia");
    expect(obj.align).toBe("center");
    expect(obj.width).toBeUndefined();
    expect(obj.runs.find((run: any) => run.text.includes("Título"))).toMatchObject({ bold: true, color: "#123456" });
    expect(obj.runs.find((run: any) => run.text.includes("Detalle"))).toMatchObject({ fontScale: .5, fontFamily: "Arial", italic: true, color: "#ff0000" });
    const box = a.page.locator(`.komu-text[data-id="${id}"]`);
    const sizes = () => box.evaluate((el) => [...el.querySelectorAll("span")].filter((span) => /^(Título|Detalle)$/.test(span.textContent!))
      .map((span) => parseFloat(getComputedStyle(span).fontSize)));
    expect(await sizes()).toEqual([32, 16]);
    await a.page.keyboard.press("Control+z");
    await expect.poll(async () => (await objectIds(a.page)).length).toBe(0);
    await a.page.keyboard.press("Control+Shift+z");
    await expect(box).toBeVisible();
    expect(await sizes()).toEqual([32, 16]);
    await a.page.evaluate(() => (window as any).__komuboard.canvas.viewport.zoomTo(.5));
    await expect(a.page.locator(".text-layer")).not.toHaveAttribute("data-camera-motion");
    await expect.poll(sizes).toEqual([16, 8]);
    const rect = (await box.boundingBox())!;
    await a.page.mouse.dblclick(rect.x + rect.width / 2, rect.y + 5);
    const editor = a.page.locator('.komu-text-editor[contenteditable="true"]');
    await expect(editor).toBeFocused();
    await editor.press("Control+Enter");
    expect((await read()).runs.find((run: any) => run.text.includes("Detalle"))).toMatchObject({ fontScale: .5, color: "#ff0000" });
  } finally { await a.close(); }
});
