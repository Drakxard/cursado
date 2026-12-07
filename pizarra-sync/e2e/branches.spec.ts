import { test, expect, type Page } from "@playwright/test";
import { connectPeer, uniqueRoom, objJSON, calibrate, worldToScreen } from "./helpers";

test("moving a selected subtree preserves its internal fold states and undoes as one action", async ({
  browser,
}) => {
  const a = await connectPeer(browser, uniqueRoom("branch-group"), {
    viewport: { width: 1800, height: 1100 },
  });
  await seed(a.page, [
    {
      id: "child",
      x: 390,
      y: 160,
      runs: [{ text: "Tema" }],
      branchParent: "root",
      branchEnabled: true,
    },
    {
      id: "detail",
      x: 650,
      y: 160,
      runs: [{ text: "Detalle" }],
      branchParent: "child",
      branchEnabled: true,
    },
  ]);
  await a.page.evaluate(() => (window as any).__komuboard.canvas.selectAll());
  const cal = await calibrate(a.page),
    at = worldToScreen(cal, 120, 175);
  await a.page.mouse.move(at.x, at.y);
  await a.page.mouse.down();
  await a.page.mouse.move(at.x + 40, at.y + 50, { steps: 8 });
  await a.page.mouse.up();
  expect((await objJSON(a.page, "root"))?.branchCollapsed).toBe(true);
  expect((await objJSON(a.page, "child"))?.branchCollapsed).not.toBe(true);
  expect((await objJSON(a.page, "detail"))?.x).toBe(690);
  await toggle(a.page).click();
  await expect(a.page.locator('.komu-text[data-id="detail"]')).toBeVisible();
  // Undo the expansion, then the complete move (geometry + folding in one step).
  await a.page.keyboard.press("Control+z");
  await a.page.keyboard.press("Control+z");
  expect((await objJSON(a.page, "root"))?.x).toBe(100);
  expect((await objJSON(a.page, "detail"))?.x).toBe(650);
  expect((await objJSON(a.page, "root"))?.branchCollapsed).not.toBe(true);
  await a.close();
});

async function seed(page: Page, rows: Record<string, unknown>[] = [], origin?: string) {
  await page.evaluate(({ rows, origin }) => {
    const { doc } = (window as any).__komuboard,
      objects = doc.getMap("objects"),
      MapType = objects.constructor;
    doc.transact(() => {
      for (const row of [{ id: "root", x: 100, y: 160, runs: [{ text: "Ejemplo" }] }, ...rows]) {
        const map = new MapType();
        for (const [k, v] of Object.entries({
          type: "text",
          fontSize: 24,
          fontFamily: "Arial",
          align: "left",
          authorId: "test",
          ...row,
        }))
          map.set(k, v);
        objects.set(row.id, map);
        doc.getArray("order").push([row.id]);
      }
    }, origin ?? null);
  }, { rows, origin });
}
async function select(page: Page, id = "root") {
  await page.evaluate((id) => (window as any).__komuboard.canvas.selectById(id), id);
}
const editor = (page: Page) => page.locator(".komu-text-editor[contenteditable=true]");
const toggle = (page: Page, id = "root") => page.locator(`[data-branch-toggle="${id}"]`);
async function pasteRows(page: Page, text: string) {
  await editor(page).evaluate((el, text) => {
    const clipboardData = new DataTransfer();
    clipboardData.setData("text/plain", text);
    el.dispatchEvent(new ClipboardEvent("paste", { bubbles: true, clipboardData }));
  }, text);
}

for (const pasted of [false, true]) test(`new branch writing preserves paragraphs, blank lines and draft geometry on the first commit (pasted: ${pasted})`, async ({ browser }) => {
  const a = await connectPeer(browser, uniqueRoom("branch-first-writing"));
  try {
    await seed(a.page); await select(a.page);
    await a.page.keyboard.press("Control+Enter");
    if (pasted) await pasteRows(a.page, "Texto pegado. Para acomodar manualmente.");
    const text = "Primera frase. Segunda frase.\n\nTexto acomodado manualmente.\nOtra línea.";
    await editor(a.page).fill(text);
    const geometry = await a.page.evaluate(() => {
      const e = (window as any).__komuboard.canvas.textLayer.edit;
      return { x: e.x, y: e.y };
    });
    await editor(a.page).press("Control+Enter");
    const rows = await children(a.page);
    expect(rows).toHaveLength(1);
    expect(rows[0].runs.map((r: any) => r.text).join("")).toBe(text);
    expect(rows[0]).toMatchObject(geometry);
    await toggle(a.page).click(); await toggle(a.page).click();
    await a.page.reload();
    await expect(a.page.locator(`.komu-text[data-id="${rows[0].id}"]`)).toBeVisible();
    expect(await objJSON(a.page, rows[0].id)).toEqual(rows[0]);
  } finally { await a.close(); }
});

test("forward and sibling arrows preserve open subtrees until returning left", async ({ browser }) => {
  const a = await connectPeer(browser, uniqueRoom("branch-open-navigation"));
  try {
    await seed(a.page, [
      { id: "a", x: 390, y: 160, runs: [{ text: "A" }], branchParent: "root" },
      { id: "a-detail", x: 650, y: 160, runs: [{ text: "Detalle A" }], branchParent: "a" },
      { id: "b", x: 390, y: 300, runs: [{ text: "B" }], branchParent: "root" },
      { id: "b-detail", x: 650, y: 300, runs: [{ text: "Detalle B" }], branchParent: "b" },
    ]);
    await select(a.page);
    for (const key of ["ArrowRight", "ArrowDown", "ArrowUp"])
      await a.page.keyboard.press(key);
    for (const id of ["a-detail", "b-detail"])
      await expect(a.page.locator(`.komu-text[data-id="${id}"]`)).toBeVisible();
    await a.page.keyboard.press("ArrowLeft");
    await expect(toggle(a.page)).toHaveText(">");
    expect((await objJSON(a.page, "a"))?.branchCollapsed).toBe(true);
    expect((await objJSON(a.page, "b"))?.branchCollapsed).toBe(true);
  } finally { await a.close(); }
});

for (const state of ["open", "collapsed", "leaf"] as const) {
  test(`association targets ${state} nodes consistently at different zoom levels`, async ({ browser }) => {
    for (const scale of [.6, 1.4]) {
      const a = await connectPeer(browser, uniqueRoom(`branch-associate-${state}`), { viewport: { width: 2200, height: 1300 } });
      try {
        await seed(a.page, [
          { id: "target", x: 390, y: 180, runs: [{ text: "Destino" }], branchParent: "root",
            ...(state === "collapsed" ? { branchCollapsed: true } : {}) },
          ...(state === "leaf" ? [] : [
            { id: "existing", x: 700, y: 180, runs: [{ text: "Hijo existente" }], branchParent: "target" },
          ]),
          { id: "moving", x: 100, y: 500, runs: [{ text: "Elemento para asociar" }] },
        ]);
        await a.page.evaluate(scale => {
          const { stage, viewport } = (window as any).__komuboard.canvas;
          stage.scale({ x: scale, y: scale }); stage.position({ x: 100, y: 100 }); viewport.scheduleSync(true);
        }, scale);
        await expect(a.page.locator(".text-layer")).not.toHaveAttribute("data-camera-motion");
        const source = (await a.page.locator('.komu-text[data-id="moving"]').boundingBox())!;
        const target = a.page.locator('.komu-text[data-id="target"]');
        const box = (await target.boundingBox())!;
        await a.page.mouse.move(source.x + 10 * scale, source.y + source.height / 2);
        await a.page.mouse.down();
        // Leave 22 screen pixels between the dragged object and the toggle.
        await a.page.mouse.move(box.x + box.width + 39 * scale + 22, box.y + box.height / 2, { steps: 12 });
        await expect(target).toHaveClass(/branch-association-candidate/);
        await a.page.mouse.up();
        expect((await objJSON(a.page, "moving"))?.branchParent).toBe("target");
        if (state !== "leaf") expect((await objJSON(a.page, "existing"))?.branchParent).toBe("target");
        await a.page.keyboard.press("Control+z");
        expect((await objJSON(a.page, "moving"))?.branchParent).toBeUndefined();
      } finally { await a.close(); }
    }
  });
}

test("leaving a destination clears its highlight and never commits a stale association", async ({ browser }) => {
  const a = await connectPeer(browser, uniqueRoom("branch-stale-drop"), { viewport: { width: 2200, height: 1300 } });
  try {
    await seed(a.page, [
      { id: "target", x: 700, y: 180, runs: [{ text: "Destino" }], branchParent: "root" },
      { id: "moving", x: 100, y: 500, runs: [{ text: "Suelto" }] },
    ]);
    const source = (await a.page.locator('.komu-text[data-id="moving"]').boundingBox())!;
    const target = a.page.locator('.komu-text[data-id="target"]'), box = (await target.boundingBox())!;
    await a.page.mouse.move(source.x + 10, source.y + source.height / 2); await a.page.mouse.down();
    const end = { x: box.x + box.width + 17, y: box.y + box.height / 2 };
    await a.page.mouse.move(end.x, end.y, { steps: 12 });
    await expect(target).toHaveClass(/branch-association-candidate/);
    await a.page.mouse.move(end.x + 110, end.y + 110, { steps: 8 });
    await expect(a.page.locator(".branch-association-candidate")).toHaveCount(0);
    await a.page.mouse.up();
    expect((await objJSON(a.page, "moving"))?.branchParent).toBeUndefined();
  } finally { await a.close(); }
});

test("blank, locked and descendant nodes cannot capture an association", async ({ browser }) => {
  const a = await connectPeer(browser, uniqueRoom("branch-invalid-drop"), { viewport: { width: 2400, height: 1400 } });
  try {
    await seed(a.page, [
      { id: "blank", x: 700, y: 200, width: 100, height: 40, runs: [{ text: "  " }], branchEnabled: true },
      { id: "locked", x: 700, y: 400, runs: [{ text: "Bloqueado" }], locked: true, branchEnabled: true },
      { id: "moving", x: 100, y: 600, runs: [{ text: "Rama" }] },
      { id: "descendant", x: 390, y: 600, runs: [{ text: "Descendiente" }], branchParent: "moving" },
    ]);
    await a.page.evaluate(() => {
      const { textLayer } = (window as any).__komuboard.canvas;
      const branches = textLayer.branches;
      for (const id of ["blank", "locked", "descendant"]) {
        const r = textLayer.worldRectOf(id, true);
        const moving = new Set(["moving", ...branches.index.descendants("moving")]);
        branches.dragOver({ x: r.x + r.width + 17, y: r.y + r.height / 2 }, moving,
          { x: r.x + r.width + 5, y: r.y, width: 30, height: r.height }, "moving");
        branches.preview();
        if (document.querySelector(".branch-association-candidate")) throw new Error(`Invalid target: ${id}`);
        branches.endDrag();
      }
    });
    expect((await objJSON(a.page, "moving"))?.branchParent).toBeUndefined();
  } finally { await a.close(); }
});

test("Enter creates a sibling and Tab creates a child of the selected tree node", async ({ browser }) => {
  const a = await connectPeer(browser, uniqueRoom("branch-enter-tab"));
  try {
    await seed(a.page, [
      { id: "child", x: 390, y: 160, runs: [{ text: "Tema" }], branchParent: "root" },
    ]);
    await select(a.page, "child");
    await a.page.keyboard.press("Enter");
    await expect(editor(a.page)).toBeFocused();
    await expect(editor(a.page)).toHaveAttribute("data-branch-draft", "root");
    await editor(a.page).fill("Hermano nuevo");
    await editor(a.page).press("Control+Enter");
    await expect.poll(async () => (await children(a.page)).length).toBe(2);
    const sibling = (await children(a.page)).find(row => row.id !== "child")!;
    expect(sibling.branchParent).toBe("root");
    await a.page.keyboard.press("Control+z");
    await expect.poll(async () => (await children(a.page)).length).toBe(1);
    await a.page.keyboard.press("Control+Shift+z");
    await expect.poll(async () => (await children(a.page)).length).toBe(2);

    await select(a.page, "child");
    await a.page.keyboard.press("Tab");
    await expect(editor(a.page)).toBeFocused();
    await expect(editor(a.page)).toHaveAttribute("data-branch-draft", "child");
    await editor(a.page).fill("Hijo nuevo");
    await editor(a.page).press("Control+Enter");
    await expect.poll(async () => (await children(a.page, "child")).length).toBe(1);
    expect((await children(a.page, "child"))[0].branchParent).toBe("child");

    await select(a.page, "root");
    await a.page.keyboard.press("Enter"); // A root has no parent to receive a sibling.
    await expect(editor(a.page)).toHaveCount(0);
    await a.page.keyboard.press("Tab");
    await expect(editor(a.page)).toHaveAttribute("data-branch-draft", "root");
    await editor(a.page).press("Escape");
  } finally { await a.close(); }
});

test("tree insertion shortcuts respect editing, modifiers, locked nodes and ordinary selections", async ({ browser }) => {
  const a = await connectPeer(browser, uniqueRoom("branch-insert-guards"));
  try {
    await seed(a.page, [
      { id: "child", x: 390, y: 160, runs: [{ text: "Tema" }], branchParent: "root" },
      { id: "ordinary", x: 100, y: 400, runs: [{ text: "Suelto" }] },
    ]);
    const handled = (key: string, extra: Record<string, unknown> = {}) => a.page.evaluate(({ key, extra }) => {
      const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...extra });
      document.body.dispatchEvent(event);
      return event.defaultPrevented;
    }, { key, extra });
    await select(a.page, "ordinary");
    for (const key of ["Enter", "Tab"]) expect(await handled(key)).toBe(false);
    await select(a.page, "child");
    for (const extra of [{ shiftKey: true }, { altKey: true }, { repeat: true }, { isComposing: true }]) {
      for (const key of ["Enter", "Tab"]) expect(await handled(key, extra)).toBe(false);
    }
    await a.page.evaluate(() => (window as any).__komuboard.doc.getMap("objects").get("child").set("locked", true));
    for (const key of ["Enter", "Tab"]) expect(await handled(key)).toBe(false);
    await a.page.evaluate(() => (window as any).__komuboard.doc.getMap("objects").get("child").set("locked", false));
    await select(a.page, "child");
    await a.page.keyboard.press("Tab");
    await expect(editor(a.page)).toBeFocused();
    await editor(a.page).fill("Primera");
    await editor(a.page).press("Enter");
    await editor(a.page).press("X");
    await expect(editor(a.page)).toHaveAttribute("data-branch-draft", "child");
    expect(await children(a.page, "child")).toHaveLength(0);
    await editor(a.page).press("Escape");
  } finally { await a.close(); }
});

test("arrows navigate siblings, ancestors and folded descendants without moving objects", async ({ browser }) => {
  const a = await connectPeer(browser, uniqueRoom("branch-keyboard"));
  try {
    await seed(a.page, [
      { id: "lower", x: 390, y: 320, runs: [{ text: "Lower" }], branchParent: "root" },
      { id: "upper", x: 390, y: 160, runs: [{ text: "Upper" }], branchParent: "root", branchCollapsed: true },
      { id: "detail", x: 650, y: 160, runs: [{ text: "Detail" }], branchParent: "upper" },
    ]);
    await a.page.evaluate(() => (window as any).__komuboard.doc.getMap("objects").get("root").set("branchCollapsed", true));
    const before = await a.page.evaluate(() => [...(window as any).__komuboard.doc.getMap("objects").values()]
      .map((m: any) => [m.get("id"), m.get("x"), m.get("y")]));
    await select(a.page);
    const selected = () => a.page.evaluate(() => (window as any).__komuboard.canvas.textLayer.selectedIds());
    for (const [key, id] of [
      ["ArrowLeft", "root"], ["ArrowUp", "root"], ["ArrowRight", "upper"],
      ["ArrowDown", "lower"], ["ArrowDown", "lower"], ["ArrowRight", "lower"],
      ["ArrowUp", "upper"], ["ArrowRight", "detail"], ["ArrowLeft", "upper"],
      ["ArrowLeft", "root"],
    ]) {
      await a.page.keyboard.press(key!);
      await expect.poll(selected).toEqual([id]);
    }
    await expect(toggle(a.page, "lower")).toHaveCount(0);
    await expect(toggle(a.page, "detail")).toHaveCount(0);
    await expect(toggle(a.page, "root")).toHaveText(">");
    await expect(toggle(a.page, "upper")).toHaveCount(0);
    await a.page.keyboard.press("ArrowRight");
    await expect(toggle(a.page, "upper")).toHaveText(">");
    await a.page.keyboard.press("ArrowRight");
    await expect(a.page.locator('.komu-text[data-id="detail"]')).toBeVisible();
    await a.page.keyboard.press("ArrowLeft");
    await expect(a.page.locator('.komu-text[data-id="detail"]')).toHaveCount(0);
    await a.page.keyboard.press("ArrowDown");
    await expect.poll(selected).toEqual(["lower"]);
    await expect(toggle(a.page, "upper")).toHaveText(">");
    expect(await a.page.evaluate(() => [...(window as any).__komuboard.doc.getMap("objects").values()]
      .map((m: any) => [m.get("id"), m.get("x"), m.get("y")]))).toEqual(before);
  } finally { await a.close(); }
});

test("explicit branch clicks preserve the other open subbranches", async ({ browser }) => {
  const a = await connectPeer(browser, uniqueRoom("branch-hover-path"), { viewport: { width: 2200, height: 1300 } });
  try {
    await seed(a.page, [
      { id: "first", x: 390, y: 160, runs: [{ text: "Primera" }], branchParent: "root", branchCollapsed: true },
      { id: "first-detail", x: 650, y: 160, runs: [{ text: "Detalle uno" }], branchParent: "first" },
      { id: "second", x: 390, y: 260, runs: [{ text: "Segunda" }], branchParent: "root", branchCollapsed: true },
      { id: "second-detail", x: 650, y: 260, runs: [{ text: "Detalle dos" }], branchParent: "second" },
    ]);
    await toggle(a.page, "first").click();
    await expect(a.page.locator('.komu-text[data-id="first-detail"]')).toBeVisible();
    await toggle(a.page, "second").click();
    await expect(a.page.locator('.komu-text[data-id="second-detail"]')).toBeVisible();
    await expect(a.page.locator('.komu-text[data-id="first-detail"]')).toBeVisible();
    await toggle(a.page).click();
    await expect(toggle(a.page)).toHaveText(">");
    await toggle(a.page).click();
    await expect(toggle(a.page)).toHaveText("<");
    await expect(toggle(a.page, "first")).toHaveText("<");
    await expect(toggle(a.page, "second")).toHaveText("<");
  } finally { await a.close(); }
});

for (const [direction, dx, dy] of [["right", 450, 0], ["back", -250, 0], ["down", 0, 400]] as const) {
  test(`dragging ${direction} disconnects the edge before release and undoes with the move`, async ({ browser }) => {
    const a = await connectPeer(browser, uniqueRoom(`branch-detach-${direction}`), {
      viewport: { width: 1800, height: 1100 },
    });
    try {
      await seed(a.page, [
        { id: "child", x: 390, y: 160, runs: [{ text: "Tema" }], branchParent: "root" },
        { id: "sibling", x: 390, y: 230, runs: [{ text: "Otra rama" }], branchParent: "root" },
      ]);
      const before = await objJSON(a.page, "child");
      const edge = a.page.locator('[data-branch-edge="root"]');
      const originalPath = await edge.getAttribute("d");
      const cal = await calibrate(a.page);
      const box = (await a.page.locator('.komu-text[data-id="child"]').boundingBox())!;
      const start = { x: box.x + 10 * cal.scale, y: box.y + box.height / 2 };
      await a.page.mouse.move(start.x, start.y);
      await a.page.mouse.down();
      await a.page.mouse.move(start.x + dx * cal.scale, start.y + dy * cal.scale, { steps: 12 });
      // The remaining edge must describe only the stationary sibling during the live drag.
      const detachedPath = await edge.getAttribute("d");
      expect(detachedPath).not.toBe(originalPath);
      await a.page.mouse.move(start.x + (dx + 50) * cal.scale, start.y + (dy + 40) * cal.scale, { steps: 4 });
      await expect(edge).toHaveAttribute("d", detachedPath!);
      await a.page.mouse.up();
      expect((await objJSON(a.page, "child"))?.branchParent).toBeUndefined();
      await a.page.keyboard.press("Control+z");
      expect(await objJSON(a.page, "child")).toMatchObject({ x: before!.x, y: before!.y, branchParent: "root" });
    } finally { await a.close(); }
  });
}

test("Ctrl+Enter appends children to existing folded branches and leaves the editor arrow keys intact", async ({ browser }) => {
  const a = await connectPeer(browser, uniqueRoom("branch-append"));
  try {
    await seed(a.page, [
      { id: "first", x: 390, y: 160, runs: [{ text: "First" }], branchParent: "root" },
      { id: "detail", x: 650, y: 250, runs: [{ text: "Detail" }], branchParent: "first" },
    ]);
    await a.page.evaluate(() => (window as any).__komuboard.doc.getMap("objects").get("root").set("branchCollapsed", true));
    await select(a.page);
    await a.page.keyboard.press("Control+Enter");
    await expect(editor(a.page)).toBeFocused();
    await editor(a.page).fill("New");
    await editor(a.page).press("ArrowLeft");
    await editor(a.page).press("X");
    await expect(editor(a.page)).toHaveText("NeXw");
    await editor(a.page).press("Control+Enter");
    const rows = await children(a.page);
    expect(rows).toHaveLength(2);
    expect(rows[1].runs.map((r: any) => r.text).join("")).toBe("NeXw");
    expect(rows[1].y).toBeGreaterThan(Number((await objJSON(a.page, "first"))!.y));
    await select(a.page, rows[1].id);
    await expect(toggle(a.page, rows[1].id)).toHaveCount(1);
    await a.page.keyboard.press("Control+Enter");
    await expect(editor(a.page)).toBeFocused();
    await editor(a.page).press("Escape");
    await expect(toggle(a.page, rows[1].id)).toHaveCount(1);
    expect(await children(a.page, rows[1].id)).toHaveLength(0);
  } finally { await a.close(); }
});

test("arrows select adjacent ordinary objects without translating them", async ({ browser }) => {
  const a = await connectPeer(browser, uniqueRoom("object-keyboard"));
  try {
    await seed(a.page, [{ id: "near", x: 390, y: 160, runs: [{ text: "Near" }] }]);
    await select(a.page);
    await a.page.keyboard.press("ArrowRight");
    expect(await a.page.evaluate(() => (window as any).__komuboard.canvas.textLayer.selectedIds())).toEqual(["near"]);
    await a.page.keyboard.press("ArrowLeft");
    expect(await a.page.evaluate(() => (window as any).__komuboard.canvas.textLayer.selectedIds())).toEqual(["root"]);
    expect((await objJSON(a.page, "root"))!.x).toBe(100);
    expect((await objJSON(a.page, "near"))!.x).toBe(390);
  } finally { await a.close(); }
});

test("branch controls, edges and floating bars follow the content zoom", async ({ browser }) => {
  const a = await connectPeer(browser, uniqueRoom("branch-zoom"));
  try {
    await seed(a.page, [
      { id: "child", x: 390, y: 160, runs: [{ text: "Tema" }], branchParent: "root" },
    ]);
    await a.page.evaluate(() => (window as any).__komuboard.doc.getMap("objects").get("root").set("branchEnabled", true));
    const zoom = async (scale: number) => {
      await a.page.evaluate(async (scale) => {
        const { stage, viewport } = (window as any).__komuboard.canvas;
        stage.scale({ x: scale, y: scale });
        stage.position({ x: 200, y: 200 });
        viewport.scheduleSync(true);
        await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
      }, scale);
    };
    for (const scale of [1, .1, .5, 2, 1]) {
      await zoom(scale);
      // Check during the composited gesture and again after the final relayout.
      for (const settled of [false, true]) {
        if (settled) await expect(a.page.locator(".text-layer")).not.toHaveAttribute("data-camera-motion");
        const metrics = await a.page.evaluate(() => {
          const button = document.querySelector('[data-branch-toggle="root"]')!;
          const edge = document.querySelector('[data-branch-edge="root"]')!;
          return { width: button.getBoundingClientRect().width, stroke: parseFloat(getComputedStyle(edge).strokeWidth) };
        });
        expect(metrics.width).toBeCloseTo(24 * scale, 1);
        // During the gesture CSS is still expressed in the base camera's pixels.
        if (settled) expect(metrics.stroke).toBeCloseTo(2.5 * scale, 2);
      }
    }
    await a.page.locator('[data-branch-edge="root"]').dispatchEvent("pointerdown");
    const branchBar = a.page.locator(".branch-bar");
    const barWidth = (await branchBar.boundingBox())!.width;
    await zoom(.1);
    await expect(a.page.locator(".text-layer")).not.toHaveAttribute("data-camera-motion");
    expect((await branchBar.boundingBox())!.width).toBeCloseTo(barWidth * .1, 1);
    await zoom(1);
    await expect(a.page.locator(".text-layer")).not.toHaveAttribute("data-camera-motion");
    await toggle(a.page).click();
    await expect(toggle(a.page)).toHaveText(">");
    await toggle(a.page).click();
    const rootBox = (await a.page.locator('.komu-text[data-id="root"]').boundingBox())!;
    await a.page.mouse.dblclick(rootBox.x + rootBox.width / 2, rootBox.y + rootBox.height / 2);
    await expect(editor(a.page)).toBeFocused();
    const textBar = a.page.locator(".komu-text-bar");
    await expect(textBar).toBeVisible();
    const textWidth = (await textBar.boundingBox())!.width;
    for (const scale of [.1, .5, 2, 1]) {
      await zoom(scale);
      expect((await textBar.boundingBox())!.width).toBeCloseTo(textWidth * scale, 1);
      const box = await textBar.boundingBox();
      const editBox = await editor(a.page).boundingBox();
      const centered = editBox!.x + editBox!.width / 2 - box!.width / 2;
      const expectedLeft = Math.max(8, Math.min(centered, a.page.viewportSize()!.width - box!.width - 8));
      expect(box!.x).toBeCloseTo(expectedLeft, 0);
    }
  } finally {
    await a.close();
  }
});

async function children(page: Page, parent = "root"): Promise<any[]> {
  return page.evaluate(
    (parent) =>
      [...(window as any).__komuboard.doc.getMap("objects").values()]
        .map((m: any) => m.toJSON())
        .filter((o: any) => o.branchParent === parent)
        .sort((a: any, b: any) => a.y - b.y),
    parent,
  );
}

test("images 1–4: immediate editor, independent rich rows, edge selector and recursive folding", async ({
  browser,
}, testInfo) => {
  const a = await connectPeer(browser, uniqueRoom("branches"));
  await seed(a.page);
  await select(a.page);
  await a.page.keyboard.press("Control+Enter");
  await expect(editor(a.page)).toBeFocused();
  await expect(toggle(a.page)).toHaveCount(1);
  await expect(a.page.locator('[data-branch-edge="root"]')).toBeVisible();
  await a.page.screenshot({ path: testInfo.outputPath("initial-editor.png") });
  await pasteRows(a.page,
    "Unidad 1: Probabilidad.\nUnidad 2: Variables aleatorias.\n\nUnidad 3: Características.",
  );
  await editor(a.page).press("Control+Enter");
  await expect.poll(async () => (await children(a.page)).length).toBe(3);
  const rows = await children(a.page);
  for (const row of rows) await expect(toggle(a.page, row.id)).toHaveCount(1);
  const edgePoint = await a.page.locator('[data-branch-edge="root"]').evaluate((el) => {
    const path = el as SVGPathElement,
      at = path.getPointAtLength(30),
      r = path.ownerSVGElement!.getBoundingClientRect();
    return { x: at.x + r.x, y: at.y + r.y };
  });
  await a.page.mouse.click(edgePoint.x, edgePoint.y);
  await expect(a.page.getByRole("toolbar", { name: "Tipo de conexión de la rama" })).toBeVisible();
  await a.page.screenshot({ path: testInfo.outputPath("block-rows.png") });
  await a.page.getByRole("button", { name: "⋖ Implicación", exact: true }).click();
  await expect.poll(async () => (await objJSON(a.page, "root"))?.branchMode).toBe("implication");
  await a.page.screenshot({ path: testInfo.outputPath("implication-rows.png") });
  await select(a.page, rows[0].id);
  await a.page.keyboard.press("Control+Enter");
  await editor(a.page).fill("Detalle");
  await editor(a.page).press("Control+Enter");
  const detail = (await children(a.page, rows[0].id))[0];
  await toggle(a.page, rows[0].id).click();
  await toggle(a.page).click();
  await expect(a.page.locator(`.komu-text[data-id="${rows[0].id}"]`)).toHaveCount(0);
  await toggle(a.page).click();
  await expect(a.page.locator(`.komu-text[data-id="${rows[0].id}"]`)).toBeVisible();
  await expect(a.page.locator(`.komu-text[data-id="${detail.id}"]`)).toHaveCount(0);
  await select(a.page);
  await toggle(a.page).click();
  await a.page.keyboard.press("Control+a");
  expect(
    await a.page.evaluate(() => (window as any).__komuboard.canvas.textLayer.selectedIds()),
  ).toEqual(["root"]);
  await a.page.keyboard.press("Delete");
  await expect.poll(async () => (await objJSON(a.page, "root")) === null).toBe(true);
  await expect(a.page.locator(`.komu-text[data-id="${rows[0].id}"]`)).toBeVisible();
  expect((await objJSON(a.page, detail.id))?.branchParent).toBe(rows[0].id);
  await a.close();
});

test("paste ignores source layout and periods create independent branch rows", async ({ browser }) => {
  const a = await connectPeer(browser, uniqueRoom("branch-paste"), { clipboard: true });
  try {
    await seed(a.page);
    await select(a.page);
    await a.page.keyboard.press("Control+Enter");
    await a.page.evaluate(async () => {
      (window as any).__komuboard.canvas.viewport.zoomTo(.71);
      await navigator.clipboard.write([new ClipboardItem({
        "text/html": new Blob(['<div style="width:14px;white-space:normal;font-size:80px"><b>Predicción y pronóstico.</b> <span>Representaciones gráficas.</span><p>Probabilidad 0.25 y example.org.</p><ol start="3"><li>Primer tema. Segundo tema.</li></ol></div>'], { type: "text/html" }),
        "text/plain": new Blob(["Predicción y pronóstico. Representaciones gráficas.\nProbabilidad 0.25 y example.org.\n3. Primer tema. Segundo tema."], { type: "text/plain" }),
      })]);
    });
    await editor(a.page).press("Control+v");
    await expect(editor(a.page)).toContainText("Segundo tema.");
    const geometry = await editor(a.page).evaluate((el) => ({
      width: el.getBoundingClientRect().width,
      height: el.getBoundingClientRect().height,
      importedWidths: [...el.querySelectorAll<HTMLElement>("*")].some((child) => !!child.style.width),
    }));
    expect(geometry.importedWidths).toBe(false);
    expect(geometry.width).toBeGreaterThan(150);
    expect(geometry.height).toBeLessThan(500);
    await editor(a.page).press("Control+Enter");
    const rows = await children(a.page);
    expect(rows.map((row) => row.runs.map((r: any) => r.text).join(""))).toEqual([
      "Predicción y pronóstico.", "Representaciones gráficas.", "Probabilidad 0.25 y example.org.",
      "3. Primer tema.", "Segundo tema.",
    ]);
    expect(rows[0].runs.some((run: any) => run.bold)).toBe(true);
    for (let i = 1; i < rows.length; i++) expect(rows[i].y).toBeGreaterThan(rows[i - 1].y);
    await a.page.keyboard.press("Control+z");
    expect(await children(a.page)).toHaveLength(0);
    await expect(toggle(a.page)).toHaveCount(1);
    await select(a.page);
    await a.page.keyboard.press("Control+Enter");
    await a.page.evaluate(() => navigator.clipboard.writeText("Aislamiento. Eliminación. Valor 3.14."));
    await editor(a.page).press("Control+v");
    await editor(a.page).press("Control+Enter");
    expect((await children(a.page)).map((row) => row.runs.map((r: any) => r.text).join(""))).toEqual([
      "Aislamiento.", "Eliminación.", "Valor 3.14.",
    ]);
  } finally {
    await a.close();
  }
});

test("copied line wraps join sentences; only periods, numbering and bullets create branch rows", async ({ browser }) => {
  const a = await connectPeer(browser, uniqueRoom("branch-wraps"), { clipboard: true });
  try {
    await seed(a.page);
    await select(a.page);
    await a.page.keyboard.press("Control+Enter");
    const scenarios = [
      {
        html: '<div style="color:#123456;font-size:28px">Información adicional. <b>Se priorizará el modelo multiplicativo por sobre el aditivo.</b><div>Se</div><div>trabajará con el suavizado exponencial y por promedios móviles.</div><div>Para la estimación, se</div><div>pondrá énfasis en la predicción por sobre el pronóstico.</div></div>',
        text: "Información adicional. Se priorizará el modelo multiplicativo por sobre el aditivo.\nSe\ntrabajará con el suavizado exponencial y por promedios móviles.\nPara la estimación, se\npondrá énfasis en la predicción por sobre el pronóstico.",
        expected: ["Información adicional.", "Se priorizará el modelo multiplicativo por sobre el aditivo.", "Se trabajará con el suavizado exponencial y por promedios móviles.", "Para la estimación, se pondrá énfasis en la predicción por sobre el pronóstico."],
      },
      {
        html: "",
        text: "1. Primera\nlínea sin corte\n2) Segunda\nparte\n• Una viñeta\ncon continuación\n- Otra viñeta\nsin corte. Valor 3.14 y example.org permanecen completos.",
        expected: ["1. Primera línea sin corte", "2) Segunda parte", "• Una viñeta con continuación", "- Otra viñeta sin corte.", "Valor 3.14 y example.org permanecen completos."],
      },
    ];
    for (const scenario of scenarios) {
      await a.page.evaluate(async ({ html, text }) => {
        if (html) await navigator.clipboard.write([new ClipboardItem({
          "text/html": new Blob([html], { type: "text/html" }),
          "text/plain": new Blob([text], { type: "text/plain" }),
        })]);
        else await navigator.clipboard.writeText(text);
      }, scenario);
      await editor(a.page).press("Control+v");
      await editor(a.page).press("Control+Enter");
      const rows = await children(a.page);
      expect(rows.map((row) => row.runs.map((run: any) => run.text).join(""))).toEqual(scenario.expected);
      if (scenario.html) {
        expect(rows[1].runs.some((run: any) => run.bold && run.color === "#123456")).toBe(true);
        expect(rows[2].runs.every((run: any) => run.color === "#123456")).toBe(true);
      }
      await a.page.keyboard.press("Control+z");
      expect(await children(a.page)).toHaveLength(0);
      await expect(toggle(a.page)).toHaveCount(1);
      await select(a.page);
      await a.page.keyboard.press("Control+Enter");
    }
    await editor(a.page).press("Escape");
  } finally { await a.close(); }
});

test("manual spacing survives folding, editing, deletion, reload and zoom without render transactions", async ({ browser }) => {
  const a = await connectPeer(browser, uniqueRoom("branch-manual-spacing"));
  try {
    await seed(a.page, [
      { id: "first", x: 390, y: 100, runs: [{ text: "Primero" }], branchParent: "root" },
      { id: "middle", x: 390, y: 600, runs: [{ text: "Segundo" }], branchParent: "root" },
      { id: "last", x: 390, y: 1600, runs: [{ text: "Tercero\nOtra linea" }], branchParent: "root" },
      { id: "detail1", x: 650, y: 600, runs: [{ text: "Detalle 1" }], branchParent: "middle" },
      { id: "detail2", x: 650, y: 1100, runs: [{ text: "Detalle 2" }], branchParent: "middle" },
    ]);
    const positions = () => a.page.evaluate(() => [...(window as any).__komuboard.doc.getMap("objects")]
      .map(([id, map]: any) => ({ id, x: map.get("x"), y: map.get("y") })).sort((a, b) => a.id.localeCompare(b.id)));
    const original = await positions();
    await toggle(a.page, "middle").click();
    await expect(a.page.locator('.komu-text[data-id="detail1"]')).toHaveCount(0);
    expect(await positions()).toEqual(original);
    await toggle(a.page, "middle").click();
    expect(await positions()).toEqual(original);
    await a.page.evaluate(() => (window as any).__komuboard.doc.getMap("objects").get("last").set("runs", [{ text: "Una\nDos\nTres\nCuatro" }]));
    expect(await positions()).toEqual(original);
    await a.page.reload();
    await expect(toggle(a.page, "middle")).toBeVisible();
    expect(await positions()).toEqual(original);
    const writes = await a.page.evaluate(async () => {
      const { doc, canvas } = (window as any).__komuboard;
      let writes = 0;
      const observer = () => writes++;
      doc.getMap("objects").observeDeep(observer);
      canvas.textLayer.render(); canvas.textLayer.branches.layout();
      canvas.viewport.zoomTo(.25);
      await new Promise(resolve => setTimeout(resolve, 500));
      doc.getMap("objects").unobserveDeep(observer);
      return writes;
    });
    expect(writes).toBe(0);
    expect(await positions()).toEqual(original);
    await a.page.evaluate(() => (window as any).__komuboard.doc.getMap("objects").delete("first"));
    expect(await positions()).toEqual(original.filter(row => row.id !== "first"));
  } finally { await a.close(); }
});

test("expanding near long text separates neighboring contours with short edges and reversible spacing", async ({ browser }) => {
  const a = await connectPeer(browser, uniqueRoom("branch-collision"), { viewport: { width: 2200, height: 1200 } });
  try {
    await seed(a.page, [
      { id: "long", x: 390, y: 100, runs: [{ text: "Análisis de los componentes: variación estacional, tendencia, cíclica e irregular." }], branchParent: "root", branchEnabled: true },
      { id: "expand", x: 390, y: 300, runs: [{ text: "Más detalles" }], branchParent: "root", branchCollapsed: true },
      ...[0, 1, 2].map((i) => ({ id: `row${i}`, x: 650, y: 600 + 200 * i, runs: [{ text: `Detalle ${i}` }], branchParent: "expand", branchCollapsed: true })),
      { id: "hidden", x: 900, y: 600, runs: [{ text: "Subdetalle" }], branchParent: "row0" },
    ]);
    const positions = async () => Promise.all(["root", "long", "expand"].map((id) => objJSON(a.page, id)));
    const original = await positions();
    await toggle(a.page, "expand").click();
    await expect(a.page.locator('.komu-text[data-id="row0"]')).toBeVisible();
    const expanded = await positions();
    expect(expanded.map((r) => r!.x)).toEqual(original.map((r) => r!.x));
    expect(expanded[0]!.y).toBe(original[0]!.y);
    expect(Math.abs(Number(expanded[1]!.y) - Number(original[1]!.y))).toBeLessThan(160);
    const child = (await objJSON(a.page, "row0"))!;
    expect(child.x).toBe(650);
    expect(Number((await objJSON(a.page, "hidden"))!.x) - 900).toBe(Number(child.x) - 650);
    const collision = await a.page.evaluate(() => {
      const obstacle = document.querySelector('.komu-text[data-id="long"]')!.getBoundingClientRect();
      const rows = [...document.querySelectorAll<HTMLElement>('.komu-text[data-id^="row"]')].map((el) => el.getBoundingClientRect());
      return { verticallyOverlapping: rows.some((r) => r.top < obstacle.bottom && r.bottom > obstacle.top),
        verticalGap: Math.min(...rows.map((r) => r.top)) - obstacle.bottom };
    });
    expect(collision.verticallyOverlapping).toBe(false);
    expect(collision.verticalGap).toBeGreaterThanOrEqual(15);
    await a.page.keyboard.press("Control+z");
    expect((await objJSON(a.page, "expand"))!.branchCollapsed).toBe(true);
    expect((await objJSON(a.page, "row0"))!.x).toBe(650);
    await a.page.keyboard.press("Control+Shift+z");
    expect((await objJSON(a.page, "row0"))!.x).toBe(child.x);
    await toggle(a.page, "expand").click();
    await toggle(a.page, "expand").click();
    expect((await objJSON(a.page, "row0"))!.x).toBe(child.x);
    const reopened = await positions();
    for (let i = 0; i < reopened.length; i++) {
      expect(reopened[i]!.x).toBe(expanded[i]!.x);
      expect(Number(reopened[i]!.y)).toBeCloseTo(Number(expanded[i]!.y), 5);
    }
  } finally { await a.close(); }
});

test("contour spacing readjusts after editing and manual edge adjustment preserves the nested hierarchy", async ({ browser }) => {
  const a = await connectPeer(browser, uniqueRoom("branch-readjust"), { viewport: { width: 2400, height: 1200 } });
  try {
    const longText = "Un hermano con una redacción extensa que obliga a alargar la arista de la rama vecina.";
    await seed(a.page, [
      { id: "sibling", x: 390, y: 100, runs: [{ text: longText }], branchParent: "root" },
      { id: "parent", x: 390, y: 300, runs: [{ text: "Tema" }], branchParent: "root" },
      ...[0, 1, 2].map((i) => ({ id: `detail${i}`, x: 650, y: 600 + i * 100,
        runs: [{ text: `Detalle ${i}` }], branchParent: "parent" })),
    ]);
    const original = await Promise.all(["root", "sibling", "parent"].map((id) => objJSON(a.page, id)));
    const expanded = Number((await objJSON(a.page, "detail0"))!.x);
    expect(expanded).toBe(650);
    // Reload and content edits preserve existing manual offsets.
    await a.page.reload();
    await expect(toggle(a.page, "parent")).toBeVisible();
    expect((await objJSON(a.page, "detail0"))!.x).toBe(expanded);
    await a.page.evaluate(() => (window as any).__komuboard.doc.getMap("objects").get("sibling").set("width", 200));
    expect((await objJSON(a.page, "detail0"))!.x).toBe(650);
    await a.page.evaluate(() => (window as any).__komuboard.doc.getMap("objects").get("sibling").delete("width"));
    expect((await objJSON(a.page, "detail0"))!.x).toBe(expanded);
    await a.page.evaluate(() => (window as any).__komuboard.doc.getMap("objects").get("sibling").set("runs", [{ text: "Breve" }]));
    expect((await objJSON(a.page, "detail0"))!.x).toBe(650);
    // Retained manual spacing can put this row below the camera restored on reload.
    await a.page.evaluate(() => {
      const { stage, viewport } = (window as any).__komuboard.canvas;
      stage.position({ x: 100, y: 100 }); viewport.scheduleSync(true);
    });
    await expect(a.page.locator(".text-layer")).not.toHaveAttribute("data-camera-motion");
    const cal = await calibrate(a.page);
    const row = (await objJSON(a.page, "detail1"))!;
    const start = worldToScreen(cal, Number(row.x) + 20, Number(row.y) + 15);
    await a.page.mouse.move(start.x, start.y); await a.page.mouse.down();
    await a.page.mouse.move(start.x + 150 * cal.scale, start.y, { steps: 12 }); await a.page.mouse.up();
    expect(await objJSON(a.page, "detail1")).toMatchObject({ x: 800, branchParent: "parent" });
    const after = await Promise.all(["root", "sibling", "parent"].map((id) => objJSON(a.page, id)));
    expect(after.map((r) => r!.x)).toEqual(original.map((r) => r!.x));
    expect(after[0]!.y).toBe(original[0]!.y);
    await a.page.keyboard.press("Control+z");
    expect(await objJSON(a.page, "detail1")).toMatchObject({ x: 650, branchParent: "parent" });
  } finally { await a.close(); }
});

test("copying editor text preserves original fonts and mixed sizes across zoom and a differently styled destination", async ({ browser }) => {
  const a = await connectPeer(browser, uniqueRoom("font-copy"), { clipboard: true, viewport: { width: 2200, height: 1400 } });
  try {
    await seed(a.page, [
      { id: "source", x: 100, y: 300, fontSize: 32, fontFamily: "Georgia", runs: [
        { text: "Original ", color: "#336699" },
        { text: "Grande", fontScale: 1.5, fontFamily: "Courier New", bold: true },
      ] },
      { id: "destination", x: 100, y: 550, fontSize: 56, fontFamily: "Arial", runs: [{ text: "Destino" }] },
    ]);
    for (const zoom of [.6, 1.5]) {
      await a.page.evaluate((zoom) => {
        const { stage, viewport } = (window as any).__komuboard.canvas;
        stage.scale({ x: zoom, y: zoom }); stage.position({ x: 100, y: 100 }); viewport.scheduleSync(true);
      }, zoom);
      await expect(a.page.locator(".text-layer")).not.toHaveAttribute("data-camera-motion");
      const source = (await a.page.locator('.komu-text[data-id="source"]').boundingBox())!;
      await a.page.mouse.dblclick(source.x + 10, source.y + 10);
      await editor(a.page).press("Control+a"); await editor(a.page).press("Control+c");
      await editor(a.page).press("Control+Enter");
      const destination = (await a.page.locator('.komu-text[data-id="destination"]').boundingBox())!;
      await a.page.mouse.dblclick(destination.x + 10, destination.y + 10);
      await editor(a.page).press("Control+a"); await editor(a.page).press("Control+v");
      await editor(a.page).press("Control+Enter");
      const dest = (await objJSON(a.page, "destination"))!;
      expect(dest.fontSize).toBeCloseTo(32, 3);
      expect(dest.fontFamily).toBe("Georgia");
      const runs = dest.runs as any[];
      expect(runs.map((r) => r.text).join("")).toBe("Original Grande");
      expect(runs.find((r) => r.text.includes("Original")).color).toBe("#336699");
      const large = runs.find((r) => r.text.includes("Grande"));
      expect(large.fontScale).toBeCloseTo(1.5, 3);
      expect(large.fontFamily.replaceAll('"', '')).toBe("Courier New");
      expect(large.bold).toBe(true);
    }
    await a.page.reload();
    await expect(a.page.locator('.komu-text[data-id="destination"]')).toBeVisible();
    expect((await objJSON(a.page, "destination"))!.fontSize).toBeCloseTo(32, 3);
  } finally { await a.close(); }
});

test("an image pasted into the child editor becomes a foldable branch item with its original aspect", async ({ browser }) => {
  const a = await connectPeer(browser, uniqueRoom("branch-image"), { clipboard: true });
  try {
    await seed(a.page);
    await select(a.page);
    await a.page.keyboard.press("Control+Enter");
    await a.page.evaluate(async () => {
      const canvas = document.createElement("canvas");
      canvas.width = 400; canvas.height = 120;
      const ctx = canvas.getContext("2d")!;
      ctx.fillStyle = "white"; ctx.fillRect(0, 0, 400, 120);
      ctx.fillStyle = "black"; ctx.font = "24px Arial"; ctx.fillText("Verano | Otoño | Invierno", 10, 45);
      const png = await new Promise<Blob>((resolve) => canvas.toBlob((blob) => resolve(blob!), "image/png"));
      await navigator.clipboard.write([new ClipboardItem({ "image/png": png })]);
    });
    await editor(a.page).press("Control+v");
    await expect.poll(async () => (await children(a.page)).length).toBe(1);
    const image = (await children(a.page))[0];
    expect(image.type).toBe("image");
    expect(image.width / image.height).toBeCloseTo(400 / 120, 3);
    expect(image.src).toMatch(/^[a-f0-9]{64}\.png$/);
    await expect(editor(a.page)).toHaveCount(0);
    await expect(a.page.locator(`.komu-image[data-id="${image.id}"] img`)).toBeVisible();
    await a.page.keyboard.press("Control+z");
    expect(await children(a.page)).toHaveLength(0);
    await a.page.keyboard.press("Control+Shift+z");
    await toggle(a.page).click();
    await expect(a.page.locator(`.komu-image[data-id="${image.id}"]`)).toHaveCount(0);
    await toggle(a.page).click();
    await expect(a.page.locator(`.komu-image[data-id="${image.id}"]`)).toBeVisible();
  } finally { await a.close(); }
});

test("images can join a branch by dragging and detach again with undo", async ({ browser }) => {
  const a = await connectPeer(browser, uniqueRoom("branch-image-drag"), { viewport: { width: 1800, height: 1100 } });
  try {
    await seed(a.page, [{ id: "picture", type: "image", x: 650, y: 350, width: 200, height: 100, src: "missing.png" }]);
    await a.page.evaluate(() => (window as any).__komuboard.doc.getMap("objects").get("root").set("branchEnabled", true));
    const root = await a.page.locator('.komu-text[data-id="root"]').boundingBox();
    const cal = await calibrate(a.page);
    const start = worldToScreen(cal, 750, 400);
    const end = { x: root!.x + root!.width + 17 * cal.scale, y: root!.y + root!.height / 2 };
    await a.page.mouse.move(start.x, start.y); await a.page.mouse.down();
    await a.page.mouse.move(end.x, end.y, { steps: 12 }); await a.page.mouse.up();
    expect((await objJSON(a.page, "picture"))!.branchParent).toBe("root");
    await toggle(a.page).click();
    await expect(a.page.locator('.komu-image[data-id="picture"]')).toHaveCount(0);
    await a.page.keyboard.press("Control+z"); // unfold
    await a.page.keyboard.press("Control+z"); // undo the move and association together
    expect(await objJSON(a.page, "picture")).toMatchObject({ x: 650, y: 350 });
    expect((await objJSON(a.page, "picture"))!.branchParent).toBeUndefined();
  } finally { await a.close(); }
});

test("pasted shapes, notes, stamps and ink can be children without inserting clipboard JSON as text", async ({ browser }) => {
  const a = await connectPeer(browser, uniqueRoom("branch-elements"), { clipboard: true });
  try {
    await seed(a.page); await select(a.page); await a.page.keyboard.press("Control+Enter");
    await a.page.evaluate(async () => {
      const base = { type: "text", x: 0, y: 0, width: 180, height: 100, fontSize: 24, fontFamily: "Arial", align: "left", runs: [{ text: "Figura" }], authorId: "test" };
      await navigator.clipboard.writeText("komuboard/v1:" + JSON.stringify({ n: "elements", o: [
        { ...base, id: "shape", shape: "rectangle" },
        { ...base, id: "note", x: 200, bg: "#ffff00" },
        { id: "stamp", type: "stamp", x: 400, y: 50, size: 64, src: "emoji:1f600", authorId: "test" },
        { id: "ink", type: "stroke", points: [0, 200, 100, 230], width: 3, color: "#123456", opacity: 1, style: "solid", authorId: "test" },
      ] }));
    });
    await editor(a.page).press("Control+v");
    await expect.poll(async () => (await children(a.page)).length).toBe(4);
    expect((await children(a.page)).map((row) => row.type).sort()).toEqual(["stamp", "stroke", "text", "text"]);
    await expect(editor(a.page)).toHaveCount(0);
    await toggle(a.page).click();
    await expect(toggle(a.page)).toHaveText(">");
    for (const row of await children(a.page)) {
      const remaining = a.page.locator(`.text-layer [data-id="${row.id}"]`);
      for (const element of await remaining.all()) await expect(element).toBeHidden();
    }
  } finally { await a.close(); }
});

test("hover and focus are inert; click, Enter and Space toggle once without changing the camera", async ({ browser }) => {
  const a = await connectPeer(browser, uniqueRoom("branch-hover"));
  try {
    await seed(a.page, [{ id: "child", x: 390, y: 160, runs: [{ text: "Detalle" }], branchParent: "root" }]);
    await a.page.evaluate(() => (window as any).__komuboard.doc.getMap("objects").get("root").set("branchCollapsed", true));
    const camera = () => a.page.evaluate(() => {
      const stage = (window as any).__komuboard.canvas.stage;
      return { scale: stage.scaleX(), x: stage.x(), y: stage.y() };
    });
    const original = await camera();
    const before = await objJSON(a.page, "root");
    await toggle(a.page).hover();
    await a.page.waitForTimeout(850); // Exceed the removed 400 ms dwell timer.
    await expect(toggle(a.page)).toHaveText(">");
    await toggle(a.page).focus();
    await a.page.waitForTimeout(850);
    expect(await objJSON(a.page, "root")).toEqual(before);
    await expect(toggle(a.page)).toHaveText(">");
    await toggle(a.page).press("Enter");
    await expect(toggle(a.page)).toHaveText("<");
    await expect(toggle(a.page)).toBeFocused();
    await toggle(a.page).press("Space");
    await expect(toggle(a.page)).toHaveText(">");
    await toggle(a.page).click();
    await expect(toggle(a.page)).toHaveText("<");
    await a.page.waitForTimeout(850);
    await expect(toggle(a.page)).toHaveText("<");
    expect(await camera()).toEqual(original);
    await a.page.keyboard.press("Tab");
    await a.page.evaluate(() => {
      const objects = (window as any).__komuboard.doc.getMap("objects");
      objects.get("root").set("runs", [{ text: "Un tema muy extenso ".repeat(30) }]);
      objects.delete("child");
    });
    await select(a.page);
    const beforeEmpty = await camera();
    await a.page.keyboard.press("Control+Enter");
    await expect(editor(a.page)).toBeFocused();
    expect(await camera()).toEqual(beforeEmpty);
  } finally { await a.close(); }
});

test("editing an existing branch row preserves manual line breaks, punctuation, size and width after folding and reload", async ({ browser }) => {
  const a = await connectPeer(browser, uniqueRoom("branch-writing"));
  try {
    await seed(a.page, [{ id: "child", x: 390, y: 160, width: 380, runs: [{ text: "Texto inicial" }], branchParent: "root", branchEnabled: true }]);
    const row = (await a.page.locator('.komu-text[data-id="child"]').boundingBox())!;
    await a.page.mouse.dblclick(row.x + 20, row.y + 10);
    const text = "Para realizar el análisis.\nEs necesario contar con datos\nen períodos de tiempo regulares.";
    await editor(a.page).fill(text);
    await editor(a.page).press("Control+Enter");
    const saved = (await objJSON(a.page, "child"))!;
    expect((saved.runs as any[]).map((run) => run.text).join("")).toBe(text);
    expect(saved.width).toBe(380);
    expect(await children(a.page)).toHaveLength(1);
    await toggle(a.page).click(); await toggle(a.page).click();
    expect((await objJSON(a.page, "child"))!.runs).toEqual(saved.runs);
    await a.page.reload();
    await expect(a.page.locator('.komu-text[data-id="child"]')).toBeVisible();
    expect((await objJSON(a.page, "child"))!.runs).toEqual(saved.runs);
    expect((await objJSON(a.page, "child"))!.width).toBe(380);
  } finally { await a.close(); }
});

test("a dragged branch folds and can open nested destinations by dwelling over their controls before reparenting", async ({ browser }) => {
  const a = await connectPeer(browser, uniqueRoom("branch-drag-focus"), { viewport: { width: 2200, height: 1400 } });
  try {
    await seed(a.page, [
      { id: "target", x: 390, y: 160, runs: [{ text: "Destino profundo" }], branchParent: "root", branchCollapsed: true },
      { id: "detail", x: 700, y: 160, runs: [{ text: "Detalle destino" }], branchParent: "target" },
      { id: "moving", x: 100, y: 420, runs: [{ text: "Rama para mover" }], branchEnabled: true },
      { id: "rider", x: 390, y: 420, runs: [{ text: "Hijo que viaja" }], branchParent: "moving" },
    ]);
    await a.page.evaluate(() => (window as any).__komuboard.doc.getMap("objects").get("root").set("branchCollapsed", true));
    const source = (await a.page.locator('.komu-text[data-id="moving"]').boundingBox())!;
    const stageBefore = await a.page.evaluate(() => (window as any).__komuboard.canvas.stage.scaleX());
    await a.page.mouse.move(source.x + 20, source.y + 10); await a.page.mouse.down();
    const first = (await toggle(a.page).boundingBox())!;
    await a.page.mouse.move(first.x + first.width / 2, first.y + first.height / 2, { steps: 10 });
    await expect(a.page.locator('.komu-text[data-id="rider"]')).toHaveCount(0);
    await expect(toggle(a.page)).toHaveText("<");
    await expect(toggle(a.page, "target")).toBeVisible();
    const deeper = (await toggle(a.page, "target").boundingBox())!;
    await a.page.mouse.move(deeper.x + deeper.width / 2, deeper.y + deeper.height / 2, { steps: 10 });
    await expect(toggle(a.page, "target")).toHaveText("<");
    await expect(a.page.locator('.komu-text[data-id="detail"]')).toBeVisible();
    await a.page.mouse.up();
    expect((await objJSON(a.page, "moving"))!.branchParent).toBe("target");
    expect((await objJSON(a.page, "moving"))!.branchCollapsed).toBe(true);
    expect((await objJSON(a.page, "rider"))!.branchParent).toBe("moving");
    expect(await a.page.evaluate(() => (window as any).__komuboard.canvas.stage.scaleX())).toBe(stageBefore);
    await a.page.keyboard.press("Control+z");
    expect((await objJSON(a.page, "moving"))!.branchParent).toBeUndefined();
    await expect(a.page.locator('.komu-text[data-id="rider"]')).toBeVisible();
  } finally { await a.close(); }
});

test("HTML lists keep numbering, marks and links; empty draft and undo never leave phantom rows", async ({
  browser,
}) => {
  const a = await connectPeer(browser, uniqueRoom("branch-list"), { clipboard: true });
  await seed(a.page);
  await select(a.page);
  await a.page.keyboard.press("Control+Enter");
  await editor(a.page).press("Escape");
  expect(await children(a.page)).toHaveLength(0);
  await expect(toggle(a.page)).toHaveCount(1);
  await select(a.page);
  await a.page.keyboard.press("Control+Enter");
  await a.page.evaluate(async () => {
    await navigator.clipboard.write([
      new ClipboardItem({
        "text/html": new Blob(
          [
            '<ol start="3"><li><b>Primero</b></li><li><a href="https://example.org">Segundo</a></li></ol><ul><li><i>Tercero</i></li></ul>',
          ],
          { type: "text/html" },
        ),
        "text/plain": new Blob(["3. Primero\n4. Segundo\n• Tercero"], { type: "text/plain" }),
      }),
    ]);
  });
  await editor(a.page).press("Control+v");
  await expect(editor(a.page)).toContainText("Tercero");
  await editor(a.page).press("Control+Enter");
  const rows = await children(a.page);
  expect(rows.map((row) => row.runs.map((r: any) => r.text).join(""))).toEqual([
    "3. Primero",
    "4. Segundo",
    "• Tercero",
  ]);
  expect(rows[0].runs.some((r: any) => r.bold)).toBe(true);
  expect(
    rows[1].runs.some((r: any) => r.link && new URL(r.link).href === "https://example.org/"),
  ).toBe(true);
  await a.page.keyboard.press("Control+z");
  expect(await children(a.page)).toHaveLength(0);
  await a.page.keyboard.press("Control+y");
  expect(await children(a.page)).toHaveLength(3);
  await a.close();
});

test("folded copy remaps the subtree, isolated rows detach, edges delete and SVG exports only visible content", async ({
  browser,
}) => {
  const a = await connectPeer(browser, uniqueRoom("branch-copy"));
  await seed(a.page, [
    {
      id: "child",
      x: 390,
      y: 160,
      runs: [{ text: "ContenidoOculto" }],
      branchParent: "root",
      branchEnabled: true,
    },
  ]);
  await toggle(a.page).click();
  await select(a.page);
  const copy = await a.page.evaluate(() => {
    const c = (window as any).__komuboard.canvas;
    const source = c.copySelection();
    c.pasteExternal(source);
    return {
      source,
      objects: [...(window as any).__komuboard.doc.getMap("objects").values()].map((m: any) =>
        m.toJSON(),
      ),
    };
  });
  expect(copy.source).toHaveLength(2);
  const newRoot = copy.objects.find((o: any) => o.id !== "root" && o.runs?.[0]?.text === "Ejemplo");
  const newChild = copy.objects.find(
    (o: any) => o.id !== "child" && o.runs?.[0]?.text === "ContenidoOculto",
  );
  expect(newChild.branchParent).toBe(newRoot.id);
  const foldedSvg = await a.page.evaluate(
    async () => await (await (window as any).__komuboard.canvas.exportSvg()).text(),
  );
  expect(foldedSvg).not.toContain("ContenidoOculto");
  expect(foldedSvg).not.toContain('class="branch-toggle"');
  await toggle(a.page).click();
  await select(a.page, "child");
  const isolated = await a.page.evaluate(() => {
    const c = (window as any).__komuboard.canvas;
    c.pasteExternal(c.copySelection());
    const id = c.textLayer.selectedIds()[0];
    return (window as any).__komuboard.doc.getMap("objects").get(id).toJSON();
  });
  expect(isolated.branchParent).toBeUndefined();
  const expandedSvg = await a.page.evaluate(
    async () => await (await (window as any).__komuboard.canvas.exportSvg()).text(),
  );
  expect(expandedSvg).toContain("ContenidoOculto");
  expect(expandedSvg).toContain('data-branch-edge="root"');
  await a.page.locator('[data-branch-edge="root"]').dispatchEvent("pointerdown", { bubbles: true });
  await a.page.keyboard.press("Delete");
  expect((await objJSON(a.page, "child"))?.branchParent).toBeUndefined();
  await a.page.keyboard.press("Control+z");
  expect((await objJSON(a.page, "child"))?.branchParent).toBe("root");
  await a.close();
});

test("proximity to a sibling column leaves a loose subtree unattached at a different zoom", async ({
  browser,
}) => {
  const a = await connectPeer(browser, uniqueRoom("branch-snap"), {
    viewport: { width: 1800, height: 1100 },
  });
  await seed(a.page, [
    {
      id: "child",
      x: 390,
      y: 160,
      runs: [{ text: "Tema" }],
      branchParent: "root",
      branchEnabled: true,
    },
    { id: "loose", x: 420, y: 400, runs: [{ text: "Suelto" }], branchEnabled: true },
    {
      id: "detail",
      x: 680,
      y: 400,
      runs: [{ text: "Detalle" }],
      branchParent: "loose",
      branchEnabled: true,
    },
  ]);
  await a.page.evaluate(() => (window as any).__komuboard.canvas.zoomStep(-1));
  const cal = await calibrate(a.page),
    start = worldToScreen(cal, 440, 415),
    end = worldToScreen(cal, 410, 225);
  await a.page.mouse.move(start.x, start.y);
  await a.page.mouse.down();
  await a.page.mouse.move(end.x, end.y, { steps: 12 });
  await expect(a.page.locator(".branch-association-candidate")).toHaveCount(0);
  await a.page.mouse.up();
  expect((await objJSON(a.page, "loose"))?.branchParent).toBeUndefined();
  expect((await objJSON(a.page, "loose"))?.y).toBeCloseTo(210, 4);
  expect(
    Number((await objJSON(a.page, "detail"))?.x) - Number((await objJSON(a.page, "loose"))?.x),
  ).toBe(260);
  await a.page.keyboard.press("Control+z");
  expect((await objJSON(a.page, "loose"))?.branchParent).toBeUndefined();
  expect((await objJSON(a.page, "loose"))?.y).toBe(400);
  await a.close();
});

test("drag folds and carries descendants; far drop detaches; nearby T text stays independent", async ({
  browser,
}) => {
  const a = await connectPeer(browser, uniqueRoom("branch-move"), {
    viewport: { width: 2200, height: 1300 },
  });
  await seed(a.page, [
    {
      id: "child",
      x: 390,
      y: 160,
      runs: [{ text: "Tema" }],
      branchParent: "root",
      branchEnabled: true,
    },
    {
      id: "grandchild",
      x: 650,
      y: 160,
      runs: [{ text: "Detalle" }],
      branchParent: "child",
      branchEnabled: true,
    },
  ]);
  const cal = await calibrate(a.page),
    start = worldToScreen(cal, 410, 175),
    end = { x: start.x + 240, y: start.y + 170 };
  await a.page.mouse.move(start.x, start.y);
  await a.page.mouse.down();
  await a.page.mouse.move(end.x, end.y, { steps: 12 });
  await expect(a.page.locator('.komu-text[data-id="grandchild"]')).toHaveCount(0);
  await a.page.mouse.up();
  const child = await objJSON(a.page, "child"),
    grandchild = await objJSON(a.page, "grandchild");
  expect(child?.branchParent).toBeUndefined();
  expect(child?.branchCollapsed).toBe(true);
  expect(Number(grandchild?.x) - Number(child?.x)).toBe(260);
  expect(Number(grandchild?.y) - Number(child?.y)).toBe(0);
  await toggle(a.page, "child").click();
  await expect(a.page.locator('.komu-text[data-id="grandchild"]')).toBeVisible();
  await a.page.keyboard.press("t");
  const pos = worldToScreen(cal, Number(grandchild?.x), Number(grandchild?.y) + 50);
  await a.page.mouse.click(pos.x, pos.y);
  await expect(editor(a.page)).toBeFocused();
  await editor(a.page).fill("Nuevo cercano");
  await editor(a.page).press("Control+Enter");
  expect(
    (await children(a.page, "child")).map((r) => r.runs.map((v: any) => v.text).join("")),
  ).toEqual(["Detalle"]);
  const looseText = await a.page.evaluate(() => [...(window as any).__komuboard.doc.getMap("objects").values()]
    .map((map: any) => map.toJSON()).find((row: any) => row.runs?.some((run: any) => run.text === "Nuevo cercano")));
  expect(looseText.branchParent).toBeUndefined();
  await a.close();
});

test("two sessions share folds, branch modes and restored content after reload", async ({
  browser,
}) => {
  const room = uniqueRoom("branch-peers"),
    a = await connectPeer(browser, room),
    b = await connectPeer(browser, room);
  await seed(a.page);
  await select(a.page);
  await a.page.keyboard.press("Control+Enter");
  await pasteRows(a.page, "Uno.\nDos.");
  await editor(a.page).press("Control+Enter");
  await expect.poll(async () => (await children(b.page)).length).toBe(2);
  await toggle(a.page).click();
  await expect(toggle(b.page)).toHaveText(">");
  await expect(b.page.locator('.komu-text[data-id]:not([data-id="root"])')).toHaveCount(0);
  await b.page.reload();
  await expect(toggle(b.page)).toHaveText(">");
  await toggle(b.page).click();
  await expect(toggle(a.page)).toHaveText("<");
  expect(await children(b.page)).toHaveLength(2);
  await a.close();
  await b.close();
});

for (const scale of [.5, 1.5]) test(`the dragged rectangle reaches the arrow while the grabbed end stays outside at zoom ${scale}`, async ({ browser }) => {
  const a = await connectPeer(browser, uniqueRoom("branch-object-hit"), { viewport: { width: 2400, height: 1400 } });
  try {
    await seed(a.page, [
      { id: "target", x: 700, y: 180, runs: [{ text: "Destino" }], branchParent: "root" },
      { id: "moving", x: 100, y: 500, width: 450, runs: [{ text: "Un texto largo que se sostiene desde el extremo derecho" }] },
    ]);
    await a.page.evaluate(scale => {
      const { stage, viewport } = (window as any).__komuboard.canvas;
      stage.scale({ x: scale, y: scale }); stage.position({ x: 30, y: 30 }); viewport.scheduleSync(true);
    }, scale);
    await expect(a.page.locator(".text-layer")).not.toHaveAttribute("data-camera-motion");
    const source = (await a.page.locator('.komu-text[data-id="moving"]').boundingBox())!;
    const arrow = (await toggle(a.page, "target").boundingBox())!;
    const grab = source.width - 15 * scale;
    const destination = { x: arrow.x - 10 * scale + grab, y: arrow.y + arrow.height / 2 };
    expect(destination.x).toBeGreaterThan(arrow.x + arrow.width + 100 * scale);
    await a.page.mouse.move(source.x + grab, source.y + source.height / 2); await a.page.mouse.down();
    await a.page.mouse.move(destination.x, destination.y, { steps: 12 });
    await expect(a.page.locator('.komu-text[data-id="target"]')).toHaveClass(/branch-association-candidate/);
    await a.page.mouse.up();
    expect((await objJSON(a.page, "moving"))?.branchParent).toBe("target");
    await a.page.keyboard.press("Control+z");
    expect(await objJSON(a.page, "moving")).toMatchObject({ x: 100, y: 500 });
    expect((await objJSON(a.page, "moving"))?.branchParent).toBeUndefined();
    await a.page.keyboard.press("Control+Shift+z");
    expect((await objJSON(a.page, "moving"))?.branchParent).toBe("target");
  } finally { await a.close(); }
});

test("body overlap and the pointer alone cannot associate; competing arrows have one stable winner", async ({ browser }) => {
  const a = await connectPeer(browser, uniqueRoom("branch-arrow-only"));
  try {
    await seed(a.page, [
      { id: "target-a", x: 700, y: 180, width: 250, runs: [{ text: "Destino A" }], branchEnabled: true },
      { id: "target-b", x: 700, y: 180, width: 250, runs: [{ text: "Destino B" }], branchEnabled: true },
      { id: "moving", x: 100, y: 500, runs: [{ text: "Suelto" }] },
    ]);
    const candidates = await a.page.evaluate(() => {
      const { textLayer } = (window as any).__komuboard.canvas, branches = textLayer.branches;
      const r = textLayer.worldRectOf("target-a"), moving = new Set(["moving"]);
      const arrow = { x: r.x + r.width + 17, y: r.y + r.height / 2 };
      const hit = (pointer: any, rect: any) => {
        branches.dragOver(pointer, moving, rect, "moving"); branches.preview();
        return [...document.querySelectorAll<HTMLElement>(".branch-association-candidate")].map(el => el.dataset.id);
      };
      const body = hit(arrow, { x: r.x + 10, y: r.y, width: 30, height: r.height });
      const overlap = hit({ x: 100, y: 700 }, { x: arrow.x - 10, y: r.y, width: 30, height: r.height });
      branches.endDrag(); branches.preview();
      return { body, overlap };
    });
    expect(candidates.body).toEqual([]);
    expect(candidates.overlap).toEqual(["target-a"]);
    expect((await objJSON(a.page, "moving"))?.branchParent).toBeUndefined();
  } finally { await a.close(); }
});

for (const cancel of ["Escape", "pointercancel"] as const) test(`${cancel} restores hover-expanded destinations without document writes`, async ({ browser }) => {
  const a = await connectPeer(browser, uniqueRoom("branch-cancel"), { viewport: { width: 1800, height: 1100 } });
  try {
    await seed(a.page, [
      { id: "target", x: 700, y: 180, runs: [{ text: "Destino" }], branchParent: "root", branchCollapsed: true },
      { id: "detail", x: 1000, y: 180, runs: [{ text: "Oculto" }], branchParent: "target" },
      { id: "moving", x: 100, y: 500, runs: [{ text: "Suelto" }] },
    ]);
    await a.page.evaluate(() => {
      const { doc } = (window as any).__komuboard;
      (window as any).branchWrites = 0;
      doc.getMap("objects").observeDeep(() => (window as any).branchWrites++);
    });
    const source = (await a.page.locator('.komu-text[data-id="moving"]').boundingBox())!;
    const arrow = (await toggle(a.page, "target").boundingBox())!;
    await a.page.mouse.move(source.x + 10, source.y + source.height / 2); await a.page.mouse.down();
    await a.page.mouse.move(arrow.x + 12, arrow.y + arrow.height / 2, { steps: 10 });
    await expect(a.page.locator('.komu-text[data-id="detail"]')).toBeVisible();
    expect((await objJSON(a.page, "target"))?.branchCollapsed).toBe(true);
    if (cancel === "Escape") await a.page.keyboard.press("Escape");
    else await a.page.evaluate(() => window.dispatchEvent(new PointerEvent("pointercancel")));
    await a.page.mouse.up();
    await expect(a.page.locator('.komu-text[data-id="detail"]')).toHaveCount(0);
    await expect(a.page.locator(".branch-association-candidate")).toHaveCount(0);
    expect(await objJSON(a.page, "moving")).toMatchObject({ x: 100, y: 500 });
    expect((await objJSON(a.page, "moving"))?.branchParent).toBeUndefined();
    expect(await a.page.evaluate(() => (window as any).branchWrites)).toBe(0);
  } finally { await a.close(); }
});

test("expansion clears only real contours and remote rendering does not produce repair transactions", async ({ browser }) => {
  const room = uniqueRoom("branch-local-contours");
  const a = await connectPeer(browser, room, { viewport: { width: 2000, height: 1200 } });
  const b = await connectPeer(browser, room, { viewport: { width: 2000, height: 1200 } });
  try {
    await seed(a.page, [
      { id: "upper", x: 390, y: 100, runs: [{ text: "Guia PDF" }], branchParent: "root", branchCollapsed: true },
      { id: "new-detail", x: 700, y: 100, width: 250, runs: [{ text: "Calculo estacional\nSegunda linea\nTercera linea" }], branchParent: "upper" },
      { id: "lower", x: 390, y: 120, width: 650, runs: [{ text: "Formula multilinea\nSegunda linea\nTercera linea" }], branchParent: "root", branchCollapsed: true },
      { id: "hidden-far", x: 1000, y: 3000, runs: [{ text: "Descendiente plegado" }], branchParent: "lower" },
      { id: "blank-obstacle", x: 390, y: 100, width: 650, height: 200, runs: [{ text: "  " }], branchParent: "root" },
      { id: "unrelated", x: 1200, y: 100, runs: [{ text: "Otro arbol" }], branchEnabled: true },
    ]);
    await expect.poll(() => objJSON(b.page, "lower")).toEqual(await objJSON(a.page, "lower"));
    const before = await objJSON(a.page, "lower"), hidden = await objJSON(a.page, "hidden-far");
    const unrelated = await objJSON(a.page, "unrelated");
    await b.page.evaluate(() => {
      (window as any).localRepairs = 0;
      (window as any).__komuboard.doc.getMap("objects").observeDeep((_events: any, tx: any) => {
        if (tx.local) (window as any).localRepairs++;
      });
    });
    await toggle(a.page, "upper").click();
    const after = await objJSON(a.page, "lower");
    expect(Number(after!.y)).toBeGreaterThan(Number(before!.y));
    expect((await objJSON(a.page, "upper"))?.y).toBe(100);
    expect((await objJSON(a.page, "new-detail"))?.y).toBe(100);
    expect(await objJSON(a.page, "unrelated")).toEqual(unrelated);
    expect(await objJSON(a.page, "blank-obstacle")).toMatchObject({ x: 390, y: 100 });
    expect(Number((await objJSON(a.page, "hidden-far"))!.y) - Number(hidden!.y)).toBeCloseTo(Number(after!.y) - Number(before!.y), 8);
    await expect.poll(() => objJSON(b.page, "lower")).toEqual(after);
    await b.page.evaluate(() => (window as any).__komuboard.canvas.textLayer.render());
    expect(await b.page.evaluate(() => (window as any).localRepairs)).toBe(0);
    await a.page.keyboard.press("Control+z");
    expect(await objJSON(a.page, "lower")).toEqual(before);
    expect((await objJSON(a.page, "upper"))?.branchCollapsed).toBe(true);
    await a.page.keyboard.press("Control+Shift+z");
    expect(await objJSON(a.page, "lower")).toEqual(after);
    await a.page.reload();
    await expect(toggle(a.page, "upper")).toHaveText("<");
    expect(await objJSON(a.page, "lower")).toEqual(after);
  } finally { await a.close(); await b.close(); }
});


test("manual sibling placement keeps the exact drop and new rows ignore distant deep content", async ({ browser }) => {
  const a = await connectPeer(browser, uniqueRoom("branch-free-placement"), { viewport: { width: 1800, height: 1100 } });
  try {
    await seed(a.page, [
      { id: "first", x: 390, y: 160, runs: [{ text: "Ejercicio 1" }], branchParent: "root", branchCollapsed: true },
      { id: "second", x: 390, y: 230, branchAutoShift: 17, runs: [{ text: "Ejercicio 2" }], branchParent: "root" },
      { id: "far", x: 1000, y: 2800, runs: [{ text: "Detalle lejano" }], branchParent: "first" },
    ]);
    const root = await objJSON(a.page, "root"), first = await objJSON(a.page, "first");
    await select(a.page, "second");
    await a.page.evaluate(() => {
      const { textLayer } = (window as any).__komuboard.canvas;
      textLayer.beginMove({ x: 400, y: 240 });
      textLayer.moveTo({ x: 550, y: 260 });
      textLayer.endMove();
    });
    expect(await objJSON(a.page, "second")).toMatchObject({ x: 540, y: 250, branchParent: "root" });
    expect((await objJSON(a.page, "second"))?.branchAutoShift).toBeUndefined();
    expect(await objJSON(a.page, "root")).toEqual(root);
    expect(await objJSON(a.page, "first")).toEqual(first);
    await a.page.keyboard.press("Control+z");
    expect(await objJSON(a.page, "second")).toMatchObject({ x: 390, y: 230, branchParent: "root" });
    await toggle(a.page, "first").click(); // The deep content is now visible in the tree, far to the right.
    await select(a.page, "root");
    await a.page.keyboard.press("Control+Enter");
    await expect(editor(a.page)).toBeFocused();
    const draft = await a.page.evaluate(() => (window as any).__komuboard.canvas.textLayer.branches.draft);
    expect(draft.rect.y).toBeLessThan(350);
    await editor(a.page).press("Escape");
  } finally { await a.close(); }
});

test("tall image and wide exercise stay separated and the block follows their full height across zoom", async ({ browser }, testInfo) => {
  const a = await connectPeer(browser, uniqueRoom("branch-tall-image"), { viewport: { width: 2200, height: 1800 } });
  try {
    await a.page.route("**/img/missing.png", route => route.fulfill({
      contentType: "image/svg+xml",
      body: `<svg xmlns="http://www.w3.org/2000/svg" width="240" height="800"><rect x="1" y="1" width="238" height="798" rx="8" fill="#caffb9" stroke="#333"/><g font-family="Arial" font-size="22" fill="#333"><text x="25" y="32">año   ganancias</text>${Array.from({ length: 23 }, (_, i) => `<text x="25" y="${64 + i * 32}">${1980 + i}     ${(2 + i / 10).toFixed(2)}</text>`).join("")}</g></svg>`,
    }));
    await a.page.waitForFunction(() => (window as any).__komuboard.provider.synced);
    await a.page.evaluate(() => document.fonts.ready.then(() => undefined));
    // Imported geometry can already overlap; bypass local attachment layout for this fixture.
    await seed(a.page, [
      { id: "table", type: "image", x: 390, y: 100, width: 240, height: 800, src: "missing.png", branchParent: "root" },
      { id: "exercise", x: 390, y: 300, width: 850, height: 20,
        runs: [{ text: "Ganancias anuales por acción.\nSuavizar la serie y comparar los resultados.\nEstimar el año siguiente." }], branchParent: "root" },
      { id: "detail", x: 1400, y: 300, runs: [{ text: "Conclusión" }], branchParent: "exercise" },
    ], "legacy-fixture");
    await toggle(a.page).click();
    await toggle(a.page).click();
    expect((await objJSON(a.page, "table"))?.y).toBe(100);
    expect((await objJSON(a.page, "exercise"))?.y).toBe(916);
    expect((await objJSON(a.page, "detail"))?.y).toBe(916);
    const geometry = await Promise.all(["table", "exercise", "detail"].map(id => objJSON(a.page, id)));
    for (const scale of [1, .6, 1.4]) {
      await a.page.evaluate(scale => {
        const { stage, viewport } = (window as any).__komuboard.canvas;
        stage.scale({ x: scale, y: scale }); stage.position({ x: 20, y: 20 }); viewport.scheduleSync(true);
      }, scale);
      await expect(a.page.locator(".text-layer")).not.toHaveAttribute("data-camera-motion");
      const table = (await a.page.locator('.komu-image[data-id="table"]').boundingBox())!;
      const exercise = (await a.page.locator('.komu-text[data-id="exercise"]').boundingBox())!;
      expect(exercise.y - table.y - table.height).toBeCloseTo(16 * scale, 0);
      const edge = await a.page.locator('[data-branch-edge="root"]').evaluate(el => {
        const values = el.getAttribute("d")!.match(/-?\d+(?:\.\d+)?/g)!.map(Number);
        const svg = (el as SVGPathElement).ownerSVGElement!.getBoundingClientRect();
        return { x: svg.x + values[4]!, top: svg.y + values[5]!, bottom: svg.y + values[7]! };
      });
      expect(edge.x).toBeCloseTo(table.x - 10 * scale, 0);
      expect(edge.top).toBeCloseTo(table.y, 0);
      // The unscaled contour uses integer DOM layout measurements; allow one world pixel.
      expect(Math.abs(edge.bottom - exercise.y - exercise.height)).toBeLessThanOrEqual(scale + .5);
      expect(await Promise.all(["table", "exercise", "detail"].map(id => objJSON(a.page, id)))).toEqual(geometry);
    }
    await a.page.screenshot({ path: testInfo.outputPath("tall-image-block.png") });
    // Growing a fixed image pushes the following subtree, and belongs to the same undo step.
    await a.page.evaluate(() => (window as any).__komuboard.doc.getMap("objects").get("table").set("height", 1000));
    expect((await objJSON(a.page, "exercise"))?.y).toBe(1116);
    expect((await objJSON(a.page, "detail"))?.y).toBe(1116);
    await a.page.keyboard.press("Control+z");
    expect(await Promise.all(["table", "exercise", "detail"].map(id => objJSON(a.page, id)))).toEqual(geometry);
    await a.page.keyboard.press("Control+Shift+z");
    expect((await objJSON(a.page, "exercise"))?.y).toBe(1116);
  } finally { await a.close(); }
});

test("opening repairs legacy sibling overlaps once and remote rendering never repeats the repair", async ({ browser }) => {
  const room = uniqueRoom("branch-opening-repair");
  const a = await connectPeer(browser, room, { viewport: { width: 2200, height: 1500 } });
  let b: Awaited<ReturnType<typeof connectPeer>> | undefined;
  try {
    await a.page.waitForFunction(() => (window as any).__komuboard.provider.synced);
    await a.page.evaluate(() => document.fonts.ready.then(() => undefined));
    await seed(a.page, [
      { id: "table", type: "image", x: 390, y: 100, width: 240, height: 800, src: "missing.png", branchParent: "root" },
      { id: "exercise", x: 390, y: 300, width: 850, runs: [{ text: "Enunciado" }], branchParent: "root" },
      { id: "hidden", x: 1400, y: 300, runs: [{ text: "Detalle" }], branchParent: "exercise" },
      { id: "distant", x: 390, y: 2500, runs: [{ text: "Conservar espacio libre" }], branchParent: "root" },
      { id: "unrelated", x: 1800, y: 100, runs: [{ text: "Otra rama" }], branchEnabled: true },
    ], "legacy-fixture");
    await a.page.evaluate(() => {
      const { doc } = (window as any).__komuboard;
      doc.transact(() => doc.getMap("objects").get("exercise").set("branchCollapsed", true), "legacy-fixture");
      (window as any).openingLocalWrites = 0;
      doc.getMap("objects").observeDeep((_events: any, tx: any) => {
        if (tx.local) (window as any).openingLocalWrites++;
      });
    });
    b = await connectPeer(browser, room, { viewport: { width: 2200, height: 1500 } });
    await expect.poll(async () => (await objJSON(b!.page, "exercise"))?.y).toBe(916);
    await expect.poll(async () => (await objJSON(a.page, "exercise"))?.y).toBe(916);
    expect((await objJSON(a.page, "hidden"))?.y).toBe(916);
    expect((await objJSON(a.page, "distant"))?.y).toBe(2500);
    expect((await objJSON(a.page, "unrelated"))?.y).toBe(100);
    expect(await a.page.evaluate(() => (window as any).openingLocalWrites)).toBe(0);
    const stable = await a.page.evaluate(() => (window as any).__komuboard.doc.getMap("objects").toJSON());
    const extraWrites = await b.page.evaluate(() => {
      const { doc, canvas } = (window as any).__komuboard;
      let writes = 0;
      const observer = (_events: any, tx: any) => { if (tx.local) writes++; };
      doc.getMap("objects").observeDeep(observer);
      canvas.repairBranchOverlaps(); canvas.repairBranchOverlaps(); canvas.textLayer.render();
      doc.getMap("objects").unobserveDeep(observer);
      return writes;
    });
    expect(extraWrites).toBe(0);
    await b.page.keyboard.press("Control+z"); // Opening maintenance must not enter the undo stack.
    expect(await b.page.evaluate(() => (window as any).__komuboard.doc.getMap("objects").toJSON())).toEqual(stable);
    await b.page.reload();
    await b.page.waitForFunction(() => (window as any).__komuboard?.provider?.synced);
    await b.page.evaluate(() => document.fonts.ready.then(() => undefined));
    expect(await b.page.evaluate(() => (window as any).__komuboard.doc.getMap("objects").toJSON())).toEqual(stable);
  } finally { await b?.close(); await a.close(); }
});

test("locked sibling contours remain anchored when growing content needs clearance", async ({ browser }) => {
  const a = await connectPeer(browser, uniqueRoom("branch-locked-contour"));
  try {
    await seed(a.page, [
      { id: "growing", x: 390, y: 100, width: 250, runs: [{ text: "Breve" }], branchParent: "root" },
      { id: "locked", x: 390, y: 160, width: 250, runs: [{ text: "Anclado" }], branchParent: "root", locked: true },
    ]);
    const anchor = await objJSON(a.page, "locked");
    await a.page.evaluate(() => (window as any).__komuboard.doc.getMap("objects").get("growing")
      .set("runs", [{ text: "Una\nDos\nTres\nCuatro" }]));
    expect(await objJSON(a.page, "locked")).toEqual(anchor);
    expect(Number((await objJSON(a.page, "growing"))!.y)).toBeGreaterThan(Number(anchor!.y));
    await a.page.keyboard.press("Control+z");
    expect((await objJSON(a.page, "growing"))?.y).toBe(100);
    expect(await objJSON(a.page, "locked")).toEqual(anchor);
  } finally { await a.close(); }
});


test("a growing parent clears its own child without shifting unrelated rows", async ({ browser }) => {
  const a = await connectPeer(browser, uniqueRoom("branch-parent-growth"));
  try {
    await seed(a.page, [
      { id: "parent", x: 390, y: 100, runs: [{ text: "Tema" }], branchParent: "root" },
      { id: "child", x: 650, y: 100, runs: [{ text: "Detalle" }], branchParent: "parent", branchCollapsed: true },
      { id: "grandchild", x: 900, y: 100, runs: [{ text: "Oculto" }], branchParent: "child" },
      { id: "sibling", x: 390, y: 300, runs: [{ text: "Otra rama" }], branchParent: "root" },
    ]);
    const root = await objJSON(a.page, "root"), sibling = await objJSON(a.page, "sibling");
    await a.page.evaluate(() => (window as any).__komuboard.doc.getMap("objects").get("parent")
      .set("runs", [{ text: "El nombre de este tema ahora ocupa el espacio donde estaba ubicado su hijo" }]));
    const child = await objJSON(a.page, "child"), grandchild = await objJSON(a.page, "grandchild");
    expect(Number(child!.x)).toBeGreaterThan(650);
    expect(Number(grandchild!.x) - 900).toBeCloseTo(Number(child!.x) - 650, 8);
    expect(child!.y).toBe(100);
    expect(await objJSON(a.page, "root")).toEqual(root);
    expect(await objJSON(a.page, "sibling")).toEqual(sibling);
    await a.page.keyboard.press("Control+z");
    expect((await objJSON(a.page, "child"))?.x).toBe(650);
    expect((await objJSON(a.page, "grandchild"))?.x).toBe(900);
  } finally { await a.close(); }
});
