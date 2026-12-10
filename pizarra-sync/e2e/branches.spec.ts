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
  await page.evaluate((id) => {
    (window as any).__komuboard.canvas.selectById(id);
    // Model selecting canvas content, rather than leaving keyboard focus on a previous control.
    const active = document.activeElement as HTMLElement | null;
    active?.blur();
  }, id);
}
const editor = (page: Page) => page.locator(".komu-text-editor[contenteditable=true]");
const toggle = (page: Page, id = "root") => page.locator(`[data-branch-toggle="${id}"]`);
const deletePrompt = (page: Page) => page.locator("[data-branch-delete] dialog");

test("Enter confirms deletion of a folded tree and all its hidden contents in one undo step", async ({ browser }) => {
  const a = await connectPeer(browser, uniqueRoom("branch-delete-all"));
  try {
    await seed(a.page, [
      { id: "child", x: 390, y: 160, branchParent: "root", runs: [{ text: "Hijo" }] },
      { id: "detail", x: 650, y: 160, branchParent: "child", runs: [{ text: "Oculto" }] },
      { id: "image", type: "image", x: 650, y: 300, width: 100, height: 100,
        src: "missing.png", branchParent: "child" },
      { id: "ink", type: "stroke", points: [420, 220, 460, 230], width: 3,
        opacity: 1, style: "solid", color: "#000000" },
      { id: "unrelated", x: 100, y: 700, runs: [{ text: "Conservar" }] },
    ]);
    await toggle(a.page).click();
    const before = await a.page.evaluate(() => (window as any).__komuboard.doc.getMap("objects").toJSON());
    await select(a.page);
    await a.page.keyboard.press("Delete");
    await expect(deletePrompt(a.page)).toBeVisible();
    await expect(deletePrompt(a.page).getByRole("button", { name: "Borrar todo", exact: true })).toBeFocused();
    expect(await objJSON(a.page, "root")).not.toBeNull();
    await a.page.keyboard.press("Enter");
    await expect(deletePrompt(a.page)).toBeHidden();
    for (const id of ["root", "child", "detail", "image", "ink"]) expect(await objJSON(a.page, id)).toBeNull();
    expect(await objJSON(a.page, "unrelated")).toEqual(before.unrelated);
    await a.page.keyboard.press("Control+z");
    expect(await a.page.evaluate(() => (window as any).__komuboard.doc.getMap("objects").toJSON())).toEqual(before);
    await a.page.keyboard.press("Control+Shift+z");
    for (const id of ["root", "child", "detail", "image", "ink"]) expect(await objJSON(a.page, id)).toBeNull();
  } finally { await a.close(); }
});

for (const key of ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"]) test(`deletion choice follows ${key} and Enter detaches contents`, async ({ browser }) => {
  const a = await connectPeer(browser, uniqueRoom("branch-delete-detach"));
  try {
    await seed(a.page, [
      { id: "child", x: 390, y: 160, branchParent: "root", runs: [{ text: "Hijo" }] },
      { id: "detail", x: 650, y: 160, branchParent: "child", runs: [{ text: "Detalle" }] },
    ]);
    const child = await objJSON(a.page, "child"), detail = await objJSON(a.page, "detail");
    await select(a.page);
    await a.page.keyboard.press("Backspace");
    await a.page.keyboard.press(key);
    await expect(deletePrompt(a.page).getByRole("button", { name: "Desvincular", exact: true })).toBeFocused();
    await a.page.keyboard.press("Enter");
    await expect(deletePrompt(a.page)).toBeHidden();
    expect(await objJSON(a.page, "root")).toBeNull();
    expect((await objJSON(a.page, "child"))?.branchParent).toBeUndefined();
    expect(await objJSON(a.page, "child")).toMatchObject({ x: child!.x, y: child!.y });
    expect(await objJSON(a.page, "detail")).toEqual(detail);
  } finally { await a.close(); }
});

for (const all of [false, true]) test(`subbranch deletion supports clicking either choice (all: ${all})`, async ({ browser }) => {
  const a = await connectPeer(browser, uniqueRoom("branch-delete-click"));
  try {
    await seed(a.page, [
      { id: "branch", x: 390, y: 160, branchParent: "root", runs: [{ text: "Subrama" }] },
      { id: "detail", x: 650, y: 160, branchParent: "branch", runs: [{ text: "Detalle" }] },
      { id: "sibling", x: 390, y: 500, branchParent: "root", runs: [{ text: "Otra rama" }] },
    ]);
    await select(a.page, "branch");
    await a.page.keyboard.press("Delete");
    await deletePrompt(a.page).getByRole("button", { name: all ? "Borrar todo" : "Desvincular", exact: true }).click();
    expect(await objJSON(a.page, "branch")).toBeNull();
    expect(await objJSON(a.page, "root")).not.toBeNull();
    expect((await objJSON(a.page, "sibling"))?.branchParent).toBe("root");
    if (all) expect(await objJSON(a.page, "detail")).toBeNull();
    else {
      expect(await objJSON(a.page, "detail")).not.toBeNull();
      expect((await objJSON(a.page, "detail"))?.branchParent).toBeUndefined();
    }
  } finally { await a.close(); }
});

test("cancel leaves a multiple deletion intact and ordinary elements need no confirmation", async ({ browser }) => {
  const a = await connectPeer(browser, uniqueRoom("branch-delete-cancel"));
  try {
    await seed(a.page, [
      { id: "child", x: 390, y: 160, branchParent: "root", runs: [{ text: "Hijo" }] },
      { id: "other", x: 100, y: 600, runs: [{ text: "Suelto" }] },
    ]);
    await select(a.page);
    await a.page.evaluate(() => (window as any).__komuboard.canvas.textLayer.selectText("other", true));
    const before = await a.page.evaluate(() => (window as any).__komuboard.doc.getMap("objects").toJSON());
    await a.page.keyboard.press("Delete");
    await expect(deletePrompt(a.page)).toBeVisible();
    await a.page.keyboard.press("Delete");
    await expect(deletePrompt(a.page)).toHaveCount(1);
    await a.page.keyboard.press("Escape");
    await expect(deletePrompt(a.page)).toBeHidden();
    expect(await a.page.evaluate(() => (window as any).__komuboard.doc.getMap("objects").toJSON())).toEqual(before);
    await a.page.keyboard.press("Delete");
    await deletePrompt(a.page).getByRole("button", { name: "Desvincular", exact: true }).click();
    expect(await objJSON(a.page, "root")).toBeNull();
    expect(await objJSON(a.page, "other")).toBeNull();
    expect((await objJSON(a.page, "child"))?.branchParent).toBeUndefined();
    await a.page.keyboard.press("Control+z");
    expect(await a.page.evaluate(() => (window as any).__komuboard.doc.getMap("objects").toJSON())).toEqual(before);
    await select(a.page, "other");
    await a.page.keyboard.press("Delete");
    expect(await objJSON(a.page, "other")).toBeNull();
    await expect(deletePrompt(a.page)).toBeHidden();
  } finally { await a.close(); }
});
async function pasteRows(page: Page, text: string) {
  await editor(page).evaluate((el, text) => {
    const clipboardData = new DataTransfer();
    clipboardData.setData("text/plain", text);
    el.dispatchEvent(new ClipboardEvent("paste", { bubbles: true, clipboardData }));
  }, text);
}

test("Ctrl+Enter creates an empty tree root with an indicator, while leaves stay unmarked", async ({ browser }) => {
  const a = await connectPeer(browser, uniqueRoom("branch-empty-root"));
  try {
    await seed(a.page);
    await select(a.page);
    await expect(toggle(a.page)).toHaveCount(0);
    await a.page.keyboard.press("Control+Enter");
    expect((await objJSON(a.page, "root"))?.branchEnabled).toBe(true);
    expect(await children(a.page)).toHaveLength(0);
    await expect(toggle(a.page)).toHaveText(">");
    await a.page.keyboard.press("Control+z");
    await expect(toggle(a.page)).toHaveCount(0);
    await a.page.keyboard.press("Control+Shift+z");
    await expect(toggle(a.page)).toHaveText(">");
    await toggle(a.page).click();
    await expect(editor(a.page)).toBeFocused();
    await editor(a.page).fill("Primera hoja");
    await editor(a.page).press("Control+Enter");
    const [leaf] = await children(a.page);
    await expect(toggle(a.page)).toHaveText("<");
    await expect(toggle(a.page, leaf.id)).toHaveCount(0);
    await select(a.page, leaf.id);
    await a.page.keyboard.press("Control+Enter");
    await expect(toggle(a.page, leaf.id)).toHaveText(">");
    await expect(toggle(a.page)).toHaveText(">");
    expect((await objJSON(a.page, leaf.id))?.branchParent).toBeUndefined();
  } finally { await a.close(); }
});

test("Ctrl+Enter toggles multiple roots and dissolves their trees in one undo step", async ({ browser }) => {
  const a = await connectPeer(browser, uniqueRoom("branch-multiple-toggle"));
  try {
    await seed(a.page, [
      { id: "root", x: 100, y: 160, branchEnabled: true, branchCollapsed: true, runs: [{ text: "Tree" }],
        branchArea: { x: 200, y: -50, width: 700, height: 200 } },
      { id: "child", x: 390, y: 160, branchParent: "root", branchEnabled: true, runs: [{ text: "Child" }] },
      { id: "detail", x: 650, y: 160, branchParent: "child", runs: [{ text: "Detail" }] },
      { id: "other", x: 100, y: 550, runs: [{ text: "Other" }] },
    ]);
    const selectBoth = async () => {
      await select(a.page);
      await a.page.evaluate(() => (window as any).__komuboard.canvas.textLayer.selectText("other", true));
    };
    await selectBoth();
    await a.page.keyboard.press("Control+Enter");
    for (const id of ["root", "child", "detail"]) {
      const object = await objJSON(a.page, id);
      expect(object?.branchParent).toBeUndefined();
      expect(object?.branchEnabled).toBeUndefined();
      await expect(toggle(a.page, id)).toHaveCount(0);
      await expect(a.page.locator(`.komu-text[data-id="${id}"]`)).toBeVisible();
    }
    await expect(toggle(a.page, "other")).toHaveText(">");
    expect((await objJSON(a.page, "detail"))?.x).toBe(650);
    await a.page.keyboard.press("Control+z");
    expect((await objJSON(a.page, "child"))?.branchParent).toBe("root");
    expect((await objJSON(a.page, "detail"))?.branchParent).toBe("child");
    await expect(toggle(a.page)).toHaveText(">");
    await expect(toggle(a.page, "other")).toHaveCount(0);
    // Toggle two existing roots off, then both ordinary elements on together.
    await select(a.page, "other");
    await a.page.keyboard.press("Control+Enter");
    await selectBoth();
    await a.page.keyboard.press("Control+Enter");
    await expect(toggle(a.page)).toHaveCount(0);
    await expect(toggle(a.page, "other")).toHaveCount(0);
    await a.page.keyboard.press("Control+Enter");
    await expect(toggle(a.page)).toHaveText(">");
    await expect(toggle(a.page, "other")).toHaveText(">");
  } finally { await a.close(); }
});

for (const tree of [false, true]) for (const [key, vx, vy] of [
  ["ArrowDown", 0, 1], ["ArrowUp", 0, -1], ["ArrowRight", 1, 0], ["ArrowLeft", -1, 0],
] as const) test(`spatial arrows select the closest element (${key}, tree root: ${tree})`, async ({ browser }) => {
  const a = await connectPeer(browser, uniqueRoom("branch-nearest-navigation"));
  try {
    const row = (id: string, forward: number, cross: number) => ({
      id, x: 1000 + vx * forward + (vy ? cross : 0),
      y: 1000 + vy * forward + (vx ? cross : 0),
      width: 100, height: 40, runs: [{ text: id }],
    });
    await seed(a.page, [
      { ...row("root", 0, 0), branchEnabled: tree },
      row("near", 100, 90),
      row("aligned", 200, 0),
      row("lateral", 10, 1400),
    ]);
    await select(a.page);
    await a.page.keyboard.press(key);
    expect(await a.page.evaluate(() => (window as any).__komuboard.canvas.textLayer.selectedIds())).toEqual(["near"]);
    expect((await objJSON(a.page, "root"))?.x).toBe(1000);
    expect((await objJSON(a.page, "root"))?.y).toBe(1000);
  } finally { await a.close(); }
});

for (const [key, vx, vy] of [
  ["ArrowDown", 0, 1], ["ArrowUp", 0, -1], ["ArrowRight", 1, 0], ["ArrowLeft", -1, 0],
] as const) test(`spatial arrows ignore closer elements outside the viewport (${key})`, async ({ browser }) => {
  const a = await connectPeer(browser, uniqueRoom("branch-visible-navigation"));
  try {
    await seed(a.page, [
      { id: "root", x: 100, y: 160, width: 40, height: 40, runs: [{ text: "A" }] },
      { id: "outside", x: 100, y: 160, width: 40, height: 40, runs: [{ text: "B" }] },
      { id: "inside", x: 100, y: 160, width: 40, height: 40, runs: [{ text: "C" }] },
    ]);
    await select(a.page);
    const view = await a.page.evaluate(async ({ vx, vy }) => {
      const { canvas, doc } = (window as any).__komuboard;
      const view = canvas.viewport.worldViewport();
      const cx = vx ? view.x + (vx > 0 ? view.width - 60 : 60) : view.x + view.width / 2;
      const cy = vy ? view.y + (vy > 0 ? view.height - 60 : 60) : view.y + view.height / 2;
      doc.transact(() => {
        for (const [id, forward, cross] of [["root", 0, 0], ["outside", 100, 0], ["inside", 20, 150]] as const) {
          const map = doc.getMap("objects").get(id);
          map.set("x", cx + vx * forward + (vy ? cross : 0) - 20);
          map.set("y", cy + vy * forward + (vx ? cross : 0) - 20);
        }
      });
      await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
      return view;
    }, { vx, vy });
    await a.page.keyboard.press(key);
    expect(await a.page.evaluate(() => (window as any).__komuboard.canvas.textLayer.selectedIds())).toEqual(["inside"]);
    expect(await a.page.evaluate(() => (window as any).__komuboard.canvas.viewport.worldViewport())).toEqual(view);
    // With no visible destination left, stay on the current element.
    await a.page.evaluate(() => (window as any).__komuboard.doc.getMap("objects").delete("inside"));
    await select(a.page);
    await a.page.keyboard.press(key);
    expect(await a.page.evaluate(() => (window as any).__komuboard.canvas.textLayer.selectedIds())).toEqual(["root"]);
  } finally { await a.close(); }
});

test("vertical arrows traverse mixed ordinary elements and tree roots in both directions", async ({ browser }) => {
  const a = await connectPeer(browser, uniqueRoom("branch-mixed-navigation"), {
    viewport: { width: 1800, height: 1100 },
  });
  try {
    await seed(a.page, [
      { id: "before", x: 100, y: 30, runs: [{ text: "Before" }] },
      { id: "child", x: 390, y: 160, branchParent: "root", runs: [{ text: "Child" }] },
      { id: "between", x: 100, y: 300, runs: [{ text: "Between" }] },
      { id: "second", x: 100, y: 440, branchEnabled: true, runs: [{ text: "Second tree" }] },
      { id: "after", x: 100, y: 580, runs: [{ text: "After" }] },
    ]);
    await a.page.evaluate(async () => {
      const { stage, viewport } = (window as any).__komuboard.canvas;
      stage.position({ x: 0, y: 0 });
      viewport.scheduleSync(true);
      await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
    });
    const selected = () => a.page.evaluate(() => (window as any).__komuboard.canvas.textLayer.selectedIds());
    await select(a.page, "before");
    for (const id of ["root", "between", "second", "after"]) {
      await a.page.keyboard.press("ArrowDown");
      expect(await selected()).toEqual([id]);
    }
    for (const id of ["second", "between", "root", "before"]) {
      await a.page.keyboard.press("ArrowUp");
      expect(await selected()).toEqual([id]);
    }
    await select(a.page);
    await a.page.keyboard.press("ArrowRight");
    expect(await selected()).toEqual(["child"]);
    await a.page.keyboard.press("ArrowDown");
    expect(await selected()).toEqual(["between"]);
    expect((await objJSON(a.page, "root"))?.branchCollapsed).not.toBe(true);
    expect((await objJSON(a.page, "between"))?.y).toBe(300);
  } finally { await a.close(); }
});

for (const pasted of [false, true]) test(`new branch writing preserves paragraphs, blank lines and draft geometry on the first commit (pasted: ${pasted})`, async ({ browser }) => {
  const a = await connectPeer(browser, uniqueRoom("branch-first-writing"));
  try {
    await seed(a.page); await select(a.page);
    await a.page.keyboard.press("Tab");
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

for (const collapsed of [false, true]) test(`new overlapping nodes preserve existing spatial ownership (collapsed: ${collapsed})`, async ({ browser }) => {
  const a = await connectPeer(browser, uniqueRoom("branch-preserve-contents"));
  try {
    await seed(a.page, [
      { id: "existing", x: 100, y: 160, runs: [{ text: "Existing branch" }], branchEnabled: true,
        branchArea: { x: 200, y: -60, width: 700, height: 500 } },
      { id: "note", x: 420, y: 200, runs: [{ text: "Existing content" }] },
    ]);
    await a.page.evaluate(() => (window as any).__komuboard.canvas.textLayer.branches.saveAreas());
    expect((await objJSON(a.page, "existing"))?.branchAreaContents).toContain("note");
    if (collapsed) await toggle(a.page, "existing").click();
    await select(a.page);
    await a.page.keyboard.press("Tab");
    await editor(a.page).fill("New node");
    await editor(a.page).press("Control+Enter");
    const node = (await children(a.page))[0];
    await a.page.evaluate(id => {
      const { doc, canvas } = (window as any).__komuboard;
      const map = doc.getMap("objects").get(id);
      // Expand the new node's area across the existing content.
      map.set("branchArea", { x: 400 - map.get("x"), y: 180 - map.get("y"), width: 200, height: 150 });
      canvas.textLayer.branches.sync();
    }, node.id);
    expect(await a.page.evaluate(() => (window as any).__komuboard.canvas.textLayer.branches.index.parents.get("note"))).toBe("existing");
    if (collapsed) await expect(a.page.locator('.komu-text[data-id="note"]')).toBeHidden();
    else await expect(a.page.locator('.komu-text[data-id="note"]')).toBeVisible();
  } finally { await a.close(); }
});

test("invisible branch areas own freely arranged images through folding, overlap and reload", async ({ browser }) => {
  const a = await connectPeer(browser, uniqueRoom("branch-area-ownership"), {
    viewport: { width: 2200, height: 1800 },
  });
  try {
    await seed(a.page, [
      { id: "partial", x: 400, y: 160, branchParent: "root", runs: [{ text: "Parcial 1" }],
        branchArea: { x: 150, y: -80, width: 900, height: 1000 } },
      ...["first", "second", "third", "fourth"].map((id, i) => ({
        id, type: "image", x: 600 + (i % 2) * 270, y: 100 + Math.floor(i / 2) * 350,
        width: 240, height: 300, src: "missing.png", branchEnabled: true,
        ...(i === 0 ? { branchParent: "partial" } : {}),
      })),
      { id: "independent", x: 600, y: 800, branchCollapsed: true, runs: [{ text: "Otro arbol" }] },
      { id: "independent-child", x: 850, y: 800, branchParent: "independent", runs: [{ text: "Propio" }] },
      { id: "overlap", x: 1600, y: 1000, branchEnabled: true, runs: [{ text: "Otra area" }],
        branchArea: { x: 0, y: 0, width: 600, height: 600 } },
    ]);
    const owner = (id: string) => a.page.evaluate(id =>
      (window as any).__komuboard.canvas.textLayer.branches.index.parents.get(id), id);
    for (const id of ["first", "second", "third", "fourth"]) expect(await owner(id)).toBe("partial");
    expect(await owner("independent")).toBeUndefined();
    expect(await owner("independent-child")).toBe("independent");
    await expect(a.page.locator(".branch-area")).toHaveCount(0);
    expect((await objJSON(a.page, "partial"))?.branchArea).toEqual({ x: 152, y: -108, width: 606, height: 746 });
    // A legacy oversized rectangle must not acquire a distant, unrelated image.
    await a.page.evaluate(() => {
      const doc = (window as any).__komuboard.doc, objects = doc.getMap("objects");
      doc.transact(() => {
        objects.get("partial").set("branchArea", { x: 0, y: 0, width: 3000, height: 2500 });
        const far = objects.get("first").clone();
        far.set("id", "far"); far.set("x", 1350); far.set("y", 900); far.delete("branchParent");
        objects.set("far", far); doc.getArray("order").push(["far"]);
      });
    });
    expect(await owner("far")).toBeUndefined();
    // Ownership persists even if a member is resized or placed in another saved area.
    await a.page.evaluate(() => {
      const objects = (window as any).__komuboard.doc.getMap("objects");
      objects.get("fourth").set("x", 1800);
      objects.get("fourth").set("y", 1200);
      objects.get("second").set("width", 300);
    });
    expect(await owner("fourth")).toBe("partial");
    const positions = async () => Promise.all(["first", "second", "third", "fourth"].map(async id => {
      const item = (await objJSON(a.page, id))!;
      return { id, x: item.x, y: item.y, width: item.width, height: item.height };
    }));
    const before = await positions();
    await select(a.page, "partial");
    await toggle(a.page, "partial").click();
    for (const id of ["first", "second", "third", "fourth"]) {
      await expect(a.page.locator(`.komu-image[data-id="${id}"]`)).toBeHidden();
    }
    await expect(a.page.locator('.komu-text[data-id="independent"]')).toBeVisible();
    expect((await objJSON(a.page, "partial"))?.branchAreaContents).toEqual(expect.arrayContaining(["first", "second", "third", "fourth"]));
    await a.page.reload();
    await a.page.waitForFunction(() => (window as any).__komuboard?.provider?.synced);
    expect(await owner("fourth")).toBe("partial");
    await expect(a.page.locator('.komu-image[data-id="fourth"]')).toBeHidden();
    await toggle(a.page, "partial").click();
    expect(await positions()).toEqual(before);
    // Explicit detachment must not immediately capture the image in the overlapping area.
    await select(a.page, "fourth");
    await a.page.keyboard.press("Control+Enter");
    expect(await owner("fourth")).toBeUndefined();
    await a.page.evaluate(() => {
      const { textLayer } = (window as any).__komuboard.canvas;
      const from = textLayer.branchBounds("fourth", true), to = textLayer.branchBounds("overlap", true);
      textLayer.beginMove({ x: from.x + 50, y: from.y + 50 });
      textLayer.moveTo({ x: to.x + to.width + 40, y: to.y + to.height / 2 });
    });
    await expect(a.page.locator('.komu-text[data-id="overlap"]')).toHaveClass(/branch-association-candidate/);
    await a.page.evaluate(() => (window as any).__komuboard.canvas.textLayer.endMove());
    expect(await owner("fourth")).toBe("overlap");
  } finally { await a.close(); }
});

for (const state of ["open", "collapsed", "leaf"] as const) {
  test(`cursor chooses nearby titles rather than saved branch areas (${state})`, async ({ browser }) => {
    for (const scale of [.6, 1.4]) {
      const a = await connectPeer(browser, uniqueRoom(`branch-associate-${state}`));
      try {
        await seed(a.page, [
          { id: "target", x: 390, y: 180, runs: [{ text: "Destination" }], branchEnabled: true,
            branchArea: { x: 200, y: -60, width: 500, height: 400 }, branchCollapsed: state === "collapsed" },
          ...(state === "leaf" ? [] : [{ id: "existing", x: 700, y: 180,
            runs: [{ text: "Existing" }], branchParent: "target" }]),
          { id: "moving", x: 100, y: 500, runs: [{ text: "Moving" }], branchEnabled: true },
        ]);
        const candidates = await a.page.evaluate(scale => {
          const { stage, viewport, textLayer } = (window as any).__komuboard.canvas;
          stage.scale({ x: scale, y: scale }); viewport.scheduleSync(true);
          const branches = textLayer.branches;
          branches.dragOver({ x: 800, y: 220 }, new Set(["moving"]),
            { x: 780, y: 200, width: 40, height: 40 });
          branches.preview();
          return [...document.querySelectorAll<HTMLElement>(".branch-association-candidate")].map(el => el.dataset.id);
        }, scale);
        expect(candidates).toEqual(state === "open" ? ["existing"] : []);
        expect((await objJSON(a.page, "target"))?.branchCollapsed).toBe(state === "collapsed");
        await a.page.evaluate(() => (window as any).__komuboard.canvas.textLayer.branches.endDrag());
      } finally { await a.close(); }
    }
  });
}


for (const scale of [.43, 1.1]) for (const destination of ["theory", "subtopic"]) test(`Ctrl+Enter frees an overlapping image for cursor association to ${destination} (scale: ${scale})`, async ({ browser }) => {
  const a = await connectPeer(browser, uniqueRoom("branch-detached-image"), {
    viewport: { width: 2200, height: 1400 },
  });
  try {
    await seed(a.page, [
      { id: "theory", x: 400, y: 250, branchParent: "root", runs: [{ text: "Teoria" }] },
      { id: "subtopic", x: 600, y: 350, branchParent: "theory", runs: [{ text: "Ejercicios" }] },
      { id: "exam", x: 100, y: 500, runs: [{ text: "Examenes" }] },
      { id: "partial", x: 400, y: 500, branchParent: "exam", runs: [{ text: "Parcial 1" }] },
      { id: "image", type: "image", x: 700, y: 500, width: 500, height: 700,
        src: "missing.png", branchParent: "partial" },
      { id: "neighbor", type: "image", x: 600, y: 200, width: 600, height: 600,
        src: "missing.png", branchParent: "partial" },
    ]);
    await select(a.page, "image");
    await a.page.keyboard.press("Control+Enter");
    expect((await objJSON(a.page, "image"))?.branchParent).toBeUndefined();
    const placement = await a.page.evaluate(({ scale, destination }) => {
      const { stage, viewport, textLayer } = (window as any).__komuboard.canvas;
      stage.scale({ x: scale, y: scale }); viewport.scheduleSync(true);
      const from = textLayer.branchBounds("image", true), target = textLayer.branchBounds(destination, true);
      const point = { x: target.x + target.width + 40, y: target.y + target.height / 2 };
      // Grab deep inside the image: its left/top edge must not determine the target.
      textLayer.beginMove({ x: from.x + 350, y: from.y + 350 });
      textLayer.moveTo(point);
      return { x: point.x - 350, y: point.y - 350 };
    }, { scale, destination });
    await expect(a.page.locator(`.komu-text[data-id="${destination}"]`)).toHaveClass(/branch-association-candidate/);
    await expect(a.page.locator(".branch-association-candidate")).toHaveCount(1);
    await a.page.evaluate(() => (window as any).__komuboard.canvas.textLayer.endMove());
    expect(await objJSON(a.page, "image")).toMatchObject({ ...placement, branchParent: destination });
    // It stays in the new subbranch until explicitly detached again.
    await a.page.evaluate(() => {
      const { textLayer } = (window as any).__komuboard.canvas;
      const from = textLayer.branchBounds("image", true), target = textLayer.branchBounds("partial", true);
      textLayer.beginMove({ x: from.x + 350, y: from.y + 350 });
      textLayer.moveTo({ x: target.x + target.width + 40, y: target.y });
    });
    await expect(a.page.locator(".branch-association-candidate")).toHaveCount(0);
    await a.page.evaluate(() => (window as any).__komuboard.canvas.textLayer.endMove());
    expect((await objJSON(a.page, "image"))?.branchParent).toBe(destination);
  } finally { await a.close(); }
});

for (const scale of [.6, 1.4]) test(`cursor aims a tall image at any of three nearby trees (scale: ${scale})`, async ({ browser }) => {
  const a = await connectPeer(browser, uniqueRoom("branch-cursor-target"), {
    viewport: { width: 2200, height: 1400 },
  });
  try {
    await seed(a.page, [
      { id: "first", x: 300, y: 200, width: 160, runs: [{ text: "Unidad 7" }], branchEnabled: true },
      { id: "second", x: 330, y: 350, width: 160, runs: [{ text: "Unidad 8" }], branchEnabled: true },
      { id: "third", x: 350, y: 500, width: 160, runs: [{ text: "Unidad 9" }], branchEnabled: true },
      { id: "image", type: "image", x: 1200, y: 80, width: 600, height: 1200, src: "missing.png" },
    ]);
    for (const target of ["third", "second", "first"]) {
      await select(a.page, "image");
      await a.page.evaluate(({ target, scale }) => {
        const { stage, viewport, textLayer } = (window as any).__komuboard.canvas;
        stage.scale({ x: scale, y: scale });
        viewport.scheduleSync(true);
        const from = textLayer.branchBounds("image", true), to = textLayer.branchBounds(target, true);
        textLayer.beginMove({ x: from.x + 50, y: from.y + 500 });
        textLayer.moveTo({ x: 580, y: to.y + to.height / 2 });
      }, { target, scale });
      await expect(a.page.locator(".branch-association-candidate")).toHaveCount(1);
      await expect(a.page.locator(`.komu-text[data-id="${target}"]`)).toHaveClass(/branch-association-candidate/);
      await a.page.evaluate(() => (window as any).__komuboard.canvas.textLayer.endMove());
      expect((await objJSON(a.page, "image"))?.branchParent).toBe(target);
      await a.page.keyboard.press("Control+z");
      expect((await objJSON(a.page, "image"))?.branchParent).toBeUndefined();
      expect((await objJSON(a.page, "image"))?.x).toBe(1200);
    }
  } finally { await a.close(); }
});

for (const movingTree of [false, true]) test(`a tall image attaches beside an existing tree leaf (moving tree: ${movingTree})`, async ({ browser }) => {
  const a = await connectPeer(browser, uniqueRoom("branch-image-association"), {
    viewport: { width: 2200, height: 1400 },
  });
  try {
    await seed(a.page, [
      { id: "root", x: 100, y: 350, runs: [{ text: "Examenes" }] },
      { id: "partial", x: 400, y: 350, branchParent: "root", runs: [{ text: "Parcial 1" }] },
      { id: "image", type: "image", x: 1200, y: 100, width: 600, height: 900,
        src: "missing.png", branchEnabled: movingTree },
    ]);
    await select(a.page, "image");
    await a.page.evaluate(() => {
      const { textLayer } = (window as any).__komuboard.canvas;
      const from = textLayer.branchBounds("image", true), to = textLayer.branchBounds("partial", true);
      textLayer.beginMove({ x: from.x, y: from.y + 250 });
      textLayer.moveTo({ x: to.x + to.width + 15, y: to.y + to.height / 2 });
    });
    await expect(a.page.locator('.komu-text[data-id="partial"]')).toHaveClass(/branch-association-candidate/);
    await a.page.evaluate(() => (window as any).__komuboard.canvas.textLayer.endMove());
    expect((await objJSON(a.page, "image"))?.branchParent).toBe("partial");
    expect((await objJSON(a.page, "image"))?.branchEnabled).toBe(true);
    await a.page.keyboard.press("Control+z");
    expect((await objJSON(a.page, "image"))?.branchParent).toBeUndefined();
    expect((await objJSON(a.page, "image"))?.x).toBe(1200);
  } finally { await a.close(); }
});

for (const enabled of [false, true]) for (const movingEnabled of [false, true]) test(`horizontal proximity requires a tree destination (target: ${enabled}, moving: ${movingEnabled})`, async ({ browser }) => {
  for (const scale of [.6, 1.4]) {
    const a = await connectPeer(browser, uniqueRoom("branch-horizontal"));
    try {
      await seed(a.page, [
        { id: "target", x: 700, y: 300, runs: [{ text: "Primera l\u00ednea\nSegunda l\u00ednea\nTercera l\u00ednea\nCuarta l\u00ednea\nQuinta l\u00ednea" }], branchEnabled: enabled },
        { id: "moving", x: 100, y: 650, runs: [{ text: "Detalle" }], branchEnabled: movingEnabled },
      ]);
      await a.page.evaluate(scale => {
        const { stage, viewport, textLayer } = (window as any).__komuboard.canvas;
        stage.scale({ x: scale, y: scale }); viewport.scheduleSync(true);
        textLayer.selectText("moving");
        const from = textLayer.worldRectOf("moving", true), to = textLayer.worldRectOf("target", true);
        textLayer.beginMove({ x: from.x, y: from.y });
        textLayer.moveTo({ x: to.x + to.width + 6, y: to.y + (to.height - from.height) / 2 });
      }, scale);
      const target = a.page.locator('.komu-text[data-id="target"]');
      if (enabled) await expect(target).toHaveClass(/branch-association-candidate/);
      else await expect(target).not.toHaveClass(/branch-association-candidate/);
      await a.page.evaluate(() => (window as any).__komuboard.canvas.textLayer.endMove());
      expect((await objJSON(a.page, "moving"))?.branchParent).toBe(enabled ? "target" : undefined);
      await a.page.keyboard.press("Control+z");
      expect((await objJSON(a.page, "moving"))?.branchParent).toBeUndefined();
      expect((await objJSON(a.page, "moving"))?.x).toBe(100);
    } finally { await a.close(); }
  }
});

test("bound subtrees keep their branch until Ctrl+Enter, then can attach to a nearby sibling", async ({ browser }) => {
  for (const [scale, gap] of [[.6, 2], [1.17, 90], [1.4, 0]]) {
    const a = await connectPeer(browser, uniqueRoom("branch-horizontal-closed"));
    try {
      await seed(a.page, [
        { id: "target", x: 390, y: 300, runs: [{ text: "Teoria" }], branchParent: "root", branchCollapsed: true },
        { id: "existing", x: 700, y: 300, runs: [{ text: "Existente" }], branchParent: "target" },
        { id: "moving", x: 900, y: 550, width: 160, runs: [{ text: "Longitud del\nmensaje" }], branchParent: "root", branchCollapsed: true },
        { id: "detail", x: 1200, y: 550, runs: [{ text: "Detalle oculto" }], branchParent: "moving" },
      ]);
      const before = await objJSON(a.page, "moving");
      await a.page.evaluate(scale => {
        const { stage, viewport, textLayer } = (window as any).__komuboard.canvas;
        stage.scale({ x: scale, y: scale }); viewport.scheduleSync(true);
        textLayer.selectText("moving");
        const from = textLayer.branchBounds("moving"), to = textLayer.branchBounds("target");
        textLayer.beginMove({ x: from.x, y: from.y });
        textLayer.moveTo({ x: to.x + to.width + 240, y: to.y });
      }, scale);
      await expect(a.page.locator('.komu-text[data-id="target"]')).not.toHaveClass(/branch-association-candidate/);
      const placement = await a.page.evaluate(gap => {
        const { textLayer } = (window as any).__komuboard.canvas;
        const to = textLayer.branchBounds("target");
        textLayer.moveTo({ x: to.x + to.width + gap, y: to.y });
        return { x: to.x + to.width + gap, y: to.y };
      }, gap);
      await expect(a.page.locator(".branch-association-candidate")).toHaveCount(0);
      expect((await objJSON(a.page, "target"))?.branchCollapsed).toBe(true);
      await a.page.evaluate(() => (window as any).__komuboard.canvas.textLayer.endMove());
      expect(await objJSON(a.page, "moving")).toMatchObject({ ...placement, branchParent: "root" });
      expect((await objJSON(a.page, "target"))?.branchCollapsed).toBe(true);
      expect((await objJSON(a.page, "moving"))?.branchCollapsed).toBe(true);
      expect((await objJSON(a.page, "detail"))?.branchParent).toBe("moving");
      await expect(a.page.locator('.komu-text[data-id="moving"]')).toBeVisible();
      await expect(a.page.locator('.komu-text[data-id="detail"]')).toBeHidden();
      await a.page.keyboard.press("Control+z");
      expect((await objJSON(a.page, "target"))?.branchCollapsed).toBe(true);
      expect(await objJSON(a.page, "moving")).toMatchObject({ x: before!.x, y: before!.y, branchParent: "root", branchCollapsed: true });
      await select(a.page, "moving");
      await a.page.keyboard.press("Control+Enter");
      expect((await objJSON(a.page, "moving"))?.branchParent).toBeUndefined();
      await a.page.evaluate(placement => {
        const { textLayer } = (window as any).__komuboard.canvas;
        const from = textLayer.branchBounds("moving");
        textLayer.beginMove({ x: from.x, y: from.y });
        textLayer.moveTo(placement);
      }, placement);
      await expect(a.page.locator('.komu-text[data-id="target"]')).toHaveClass(/branch-association-candidate/);
      await a.page.evaluate(() => (window as any).__komuboard.canvas.textLayer.endMove());
      expect(await objJSON(a.page, "moving")).toMatchObject({ ...placement, branchParent: "target" });
      expect((await objJSON(a.page, "target"))?.branchCollapsed).toBe(false);
      expect((await objJSON(a.page, "detail"))?.branchParent).toBe("moving");
    } finally { await a.close(); }
  }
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
    expect(await handled("Enter")).toBe(false);
    expect(await handled("Tab")).toBe(true);
    await editor(a.page).press("Escape");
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
  test(`arranging ${direction} retains the branch until Ctrl+Enter explicitly detaches it`, async ({ browser }) => {
    const a = await connectPeer(browser, uniqueRoom(`branch-retain-${direction}`), { viewport: { width: 1800, height: 1100 } });
    try {
      await seed(a.page, [
        { id: "child", x: 390, y: 160, runs: [{ text: "Topic" }], branchParent: "root" },
        { id: "sibling", x: 390, y: 230, runs: [{ text: "Sibling" }], branchParent: "root" },
      ]);
      const before = (await objJSON(a.page, "child"))!;
      await select(a.page, "child");
      await a.page.evaluate(({ dx, dy }) => {
        const layer = (window as any).__komuboard.canvas.textLayer;
        layer.beginMove({ x: 400, y: 170 }); layer.moveTo({ x: 400 + dx, y: 170 + dy }); layer.endMove();
      }, { dx, dy });
      expect(await objJSON(a.page, "child")).toMatchObject({ x: Number(before.x) + dx, y: Number(before.y) + dy, branchParent: "root" });
      await a.page.keyboard.press("Control+Enter");
      expect((await objJSON(a.page, "child"))?.branchParent).toBeUndefined();
      await a.page.keyboard.press("Control+z");
      expect((await objJSON(a.page, "child"))?.branchParent).toBe("root");
      await a.page.keyboard.press("Control+z");
      expect(await objJSON(a.page, "child")).toMatchObject({ x: before.x, y: before.y, branchParent: "root" });
    } finally { await a.close(); }
  });
}


test("Tab appends children to existing folded branches and leaves the editor arrow keys intact", async ({ browser }) => {
  const a = await connectPeer(browser, uniqueRoom("branch-append"));
  try {
    await seed(a.page, [
      { id: "first", x: 390, y: 160, runs: [{ text: "First" }], branchParent: "root" },
      { id: "detail", x: 650, y: 250, runs: [{ text: "Detail" }], branchParent: "first" },
    ]);
    await a.page.evaluate(() => (window as any).__komuboard.doc.getMap("objects").get("root").set("branchCollapsed", true));
    await select(a.page);
    await a.page.keyboard.press("Tab");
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
    await expect(toggle(a.page, rows[1].id)).toHaveCount(0);
    await a.page.keyboard.press("Tab");
    await expect(editor(a.page)).toBeFocused();
    await editor(a.page).press("Escape");
    await expect(toggle(a.page, rows[1].id)).toHaveCount(0);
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

test("branch controls follow content zoom and the text toolbar keeps its screen size", async ({ browser }) => {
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
      await expect(a.page.locator(".text-layer")).not.toHaveAttribute("data-camera-motion");
      expect((await textBar.boundingBox())!.width).toBeCloseTo(textWidth, 1);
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
  await a.page.keyboard.press("Tab");
  await expect(editor(a.page)).toBeFocused();
  await expect(toggle(a.page)).toHaveText("<");
  await expect(a.page.locator('[data-branch-edge="root"]')).toBeVisible();
  await a.page.screenshot({ path: testInfo.outputPath("initial-editor.png") });
  await pasteRows(a.page,
    "Unidad 1: Probabilidad.\nUnidad 2: Variables aleatorias.\n\nUnidad 3: Características.",
  );
  await editor(a.page).press("Control+Enter");
  await expect.poll(async () => (await children(a.page)).length).toBe(3);
  const rows = await children(a.page);
  for (const row of rows) await expect(toggle(a.page, row.id)).toHaveCount(0);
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
  await a.page.keyboard.press("Tab");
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
  await deletePrompt(a.page).getByRole("button", { name: "Desvincular", exact: true }).click();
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
    await a.page.keyboard.press("Tab");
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
    await expect(toggle(a.page)).toHaveText(">");
    await select(a.page);
    await a.page.keyboard.press("Tab");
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
    await a.page.keyboard.press("Tab");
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
      await expect(toggle(a.page)).toHaveText(">");
      await select(a.page);
      await a.page.keyboard.press("Tab");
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
    await a.page.keyboard.press("Tab");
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


test("pasted shapes, notes, stamps and ink can be children without inserting clipboard JSON as text", async ({ browser }) => {
  const a = await connectPeer(browser, uniqueRoom("branch-elements"), { clipboard: true });
  try {
    await seed(a.page); await select(a.page); await a.page.keyboard.press("Tab");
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
    await a.page.keyboard.press("Tab");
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


test("HTML lists keep numbering, marks and links; empty draft and undo never leave phantom rows", async ({
  browser,
}) => {
  const a = await connectPeer(browser, uniqueRoom("branch-list"), { clipboard: true });
  await seed(a.page);
  await select(a.page);
  await a.page.keyboard.press("Tab");
  await editor(a.page).press("Escape");
  expect(await children(a.page)).toHaveLength(0);
  await expect(toggle(a.page)).toHaveText(">");
  await select(a.page);
  await a.page.keyboard.press("Tab");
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

test("aiming the cursor beside a title attaches a loose subtree at a different zoom", async ({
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
    end = worldToScreen(cal, 250, 175);
  await a.page.mouse.move(start.x, start.y);
  await a.page.mouse.down();
  await a.page.mouse.move(end.x, end.y, { steps: 12 });
  await expect(a.page.locator('.komu-text[data-id="root"]')).toHaveClass(/branch-association-candidate/);
  await a.page.mouse.up();
  expect((await objJSON(a.page, "loose"))?.branchParent).toBe("root");
  expect((await objJSON(a.page, "loose"))?.y).toBeCloseTo(160, 4);
  expect(
    Number((await objJSON(a.page, "detail"))?.x) - Number((await objJSON(a.page, "loose"))?.x),
  ).toBe(260);
  await a.page.keyboard.press("Control+z");
  expect((await objJSON(a.page, "loose"))?.branchParent).toBeUndefined();
  expect((await objJSON(a.page, "loose"))?.y).toBe(400);
  await a.close();
});

test("drag folds and carries descendants; far placement keeps membership; new text joins spatially", async ({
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
    end = { x: start.x + 900, y: start.y + 650 };
  await a.page.mouse.move(start.x, start.y);
  await a.page.mouse.down();
  await a.page.mouse.move(end.x, end.y, { steps: 12 });
  await expect(a.page.locator('.komu-text[data-id="grandchild"]')).toHaveCount(0);
  await a.page.mouse.up();
  const child = await objJSON(a.page, "child"),
    grandchild = await objJSON(a.page, "grandchild");
  expect(child?.branchParent).toBe("root");
  expect(child?.branchCollapsed).toBe(true);
  expect(Number(grandchild?.x) - Number(child?.x)).toBe(260);
  expect(Number(grandchild?.y) - Number(child?.y)).toBe(0);
  await toggle(a.page, "child").click();
  await expect(a.page.locator('.komu-text[data-id="grandchild"]')).toBeVisible();
  // Place text in world coordinates; the far drag can move the viewport while expanding.
  await a.page.evaluate(point => {
    (window as any).__komuboard.canvas.textLayer.editOrCreate(point);
  }, { x: Number(grandchild?.x), y: Number(grandchild?.y) + 50 });
  await expect(editor(a.page)).toBeFocused();
  await editor(a.page).fill("Nuevo cercano");
  await editor(a.page).press("Control+Enter");
  expect(
    (await children(a.page, "child")).map((r) => r.runs.map((v: any) => v.text).join("")),
  ).toEqual(["Detalle"]);
  const looseText = await a.page.evaluate(() => [...(window as any).__komuboard.doc.getMap("objects").values()]
    .map((map: any) => map.toJSON()).find((row: any) => row.runs?.some((run: any) => run.text === "Nuevo cercano")));
  expect(looseText.branchParent).toBeUndefined();
  expect(await a.page.evaluate(id => (window as any).__komuboard.canvas.textLayer.branches.index.parents.get(id), looseText.id)).toBe("child");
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
  await a.page.keyboard.press("Tab");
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
    const { branchArea: oldArea, ...rootContent } = root!;
    const { branchArea: newArea, ...afterContent } = (await objJSON(a.page, "root"))!;
    expect(afterContent).toEqual(rootContent);
    expect((newArea as any).width).toBeGreaterThanOrEqual((oldArea as any).width);
    expect((newArea as any).height).toBeGreaterThanOrEqual((oldArea as any).height);
    expect(await objJSON(a.page, "first")).toEqual(first);
    await a.page.keyboard.press("Control+z");
    expect(await objJSON(a.page, "root")).toEqual(root);
    expect(await objJSON(a.page, "second")).toMatchObject({ x: 390, y: 230, branchParent: "root" });
    await toggle(a.page, "first").click(); // The deep content is now visible in the tree, far to the right.
    await select(a.page, "root");
    await a.page.keyboard.press("Tab");
    await expect(editor(a.page)).toBeFocused();
    const draft = await a.page.evaluate(() => (window as any).__komuboard.canvas.textLayer.branches.draft);
    expect(draft.rect.y).toBeLessThan(350);
    await editor(a.page).press("Escape");
  } finally { await a.close(); }
});

test("tall image and wide exercise keep manual overlaps and the block follows their full height across zoom", async ({ browser }, testInfo) => {
  const a = await connectPeer(browser, uniqueRoom("branch-tall-image"), { viewport: { width: 2200, height: 1800 } });
  try {
    await a.page.route("**/img/missing.png", route => route.fulfill({
      contentType: "image/svg+xml",
      body: `<svg xmlns="http://www.w3.org/2000/svg" width="240" height="800"><rect x="1" y="1" width="238" height="798" rx="8" fill="#caffb9" stroke="#333"/><g font-family="Arial" font-size="22" fill="#333"><text x="25" y="32">año   ganancias</text>${Array.from({ length: 23 }, (_, i) => `<text x="25" y="${64 + i * 32}">${1980 + i}     ${(2 + i / 10).toFixed(2)}</text>`).join("")}</g></svg>`,
    }));
    await a.page.waitForFunction(() => (window as any).__komuboard.provider.synced);
    await a.page.evaluate(() => document.fonts.ready.then(() => undefined));
    // Imported overlaps are intentional placements.
    await seed(a.page, [
      { id: "table", type: "image", x: 390, y: 100, width: 240, height: 800, src: "missing.png", branchParent: "root" },
      { id: "exercise", x: 390, y: 300, width: 850, height: 20,
        runs: [{ text: "Ganancias anuales por acción.\nSuavizar la serie y comparar los resultados.\nEstimar el año siguiente." }], branchParent: "root" },
      { id: "detail", x: 1400, y: 300, runs: [{ text: "Conclusión" }], branchParent: "exercise" },
    ], "legacy-fixture");
    await toggle(a.page).click();
    await toggle(a.page).click();
    expect((await objJSON(a.page, "table"))?.y).toBe(100);
    expect((await objJSON(a.page, "exercise"))?.y).toBe(300);
    expect((await objJSON(a.page, "detail"))?.y).toBe(300);
    const geometry = await Promise.all(["table", "exercise", "detail"].map(id => objJSON(a.page, id)));
    for (const scale of [1, .6, 1.4]) {
      await a.page.evaluate(scale => {
        const { stage, viewport } = (window as any).__komuboard.canvas;
        stage.scale({ x: scale, y: scale }); stage.position({ x: 20, y: 20 }); viewport.scheduleSync(true);
      }, scale);
      await expect(a.page.locator(".text-layer")).not.toHaveAttribute("data-camera-motion");
      // scheduleSync queues a frame; the motion attribute may still be absent
      // before that frame starts. Wait for the requested image scale as well.
      await expect.poll(async () => (await a.page.locator('.komu-image[data-id="table"]').boundingBox())?.height)
        .toBeCloseTo(800 * scale, 0);
      const table = (await a.page.locator('.komu-image[data-id="table"]').boundingBox())!;
      const exercise = (await a.page.locator('.komu-text[data-id="exercise"]').boundingBox())!;
      expect(exercise.y - table.y).toBeCloseTo(200 * scale, 0);
      const edge = await a.page.locator('[data-branch-edge="root"]').evaluate(el => {
        const values = el.getAttribute("d")!.match(/-?\d+(?:\.\d+)?/g)!.map(Number);
        const svg = (el as SVGPathElement).ownerSVGElement!.getBoundingClientRect();
        return { x: svg.x + values[4]!, top: svg.y + values[5]!, bottom: svg.y + values[7]! };
      });
      expect(edge.x).toBeCloseTo(table.x - 10 * scale, 0);
      expect(edge.top).toBeCloseTo(table.y, 0);
      // The unscaled contour uses integer DOM layout measurements; allow one world pixel.
      expect(Math.abs(edge.bottom - Math.max(table.y + table.height, exercise.y + exercise.height))).toBeLessThanOrEqual(scale + .5);
      expect(await Promise.all(["table", "exercise", "detail"].map(id => objJSON(a.page, id)))).toEqual(geometry);
    }
    await a.page.screenshot({ path: testInfo.outputPath("tall-image-block.png") });
    // Growing an image leaves all surrounding content where the user placed it.
    await a.page.evaluate(() => (window as any).__komuboard.doc.getMap("objects").get("table").set("height", 1000));
    expect((await objJSON(a.page, "exercise"))?.y).toBe(300);
    expect((await objJSON(a.page, "detail"))?.y).toBe(300);
    await a.page.keyboard.press("Control+z");
    expect(await Promise.all(["table", "exercise", "detail"].map(id => objJSON(a.page, id)))).toEqual(geometry);
    await a.page.keyboard.press("Control+Shift+z");
    expect((await objJSON(a.page, "exercise"))?.y).toBe(300);
  } finally { await a.close(); }
});

test("opening and remote rendering preserve existing overlaps without layout writes", async ({ browser }) => {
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
    await expect.poll(async () => (await objJSON(b!.page, "exercise"))?.y).toBe(300);
    await expect.poll(async () => (await objJSON(a.page, "exercise"))?.y).toBe(300);
    expect((await objJSON(a.page, "hidden"))?.y).toBe(300);
    expect((await objJSON(a.page, "distant"))?.y).toBe(2500);
    expect((await objJSON(a.page, "unrelated"))?.y).toBe(100);
    expect(await a.page.evaluate(() => (window as any).openingLocalWrites)).toBe(0);
    const stable = await a.page.evaluate(() => (window as any).__komuboard.doc.getMap("objects").toJSON());
    const extraWrites = await b.page.evaluate(() => {
      const { doc, canvas } = (window as any).__komuboard;
      let writes = 0;
      const observer = (_events: any, tx: any) => { if (tx.local) writes++; };
      doc.getMap("objects").observeDeep(observer);
      canvas.textLayer.render(); canvas.textLayer.render();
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

test("leaf contents keep their placement during growth, drafts, folding and reload", async ({ browser }) => {
  const a = await connectPeer(browser, uniqueRoom("branch-free-contents"), {
    viewport: { width: 1800, height: 1200 },
  });
  try {
    await seed(a.page, [
      { id: "branch", x: 390, y: 100, branchParent: "root", runs: [{ text: "Subrama" }] },
      { id: "image", type: "image", x: 600, y: 100, width: 240, height: 400,
        src: "missing.png", branchParent: "branch" },
      { id: "note", x: 620, y: 150, branchParent: "branch", runs: [{ text: "Nota" }],
        branchLayoutShifts: { branch: { dx: 0, dy: 50 } } },
    ], "legacy-fixture");
    const placement = async () => Promise.all(["branch", "image", "note"].map(async id => {
      const object = (await objJSON(a.page, id))!;
      return { id, x: object.x, y: object.y, parent: object.branchParent };
    }));
    const before = await placement();
    await a.page.evaluate(() => {
      const objects = (window as any).__komuboard.doc.getMap("objects");
      objects.get("image").set("height", 800);
      objects.get("note").set("runs", [{ text: "Una\nDos\nTres\nCuatro\nCinco" }]);
    });
    expect(await placement()).toEqual(before);
    await select(a.page, "branch");
    await a.page.keyboard.press("Tab");
    await editor(a.page).fill("Texto de prueba\n".repeat(15));
    expect(await placement()).toEqual(before);
    await editor(a.page).press("Escape");
    expect(await placement()).toEqual(before);
    await toggle(a.page, "branch").click();
    await toggle(a.page, "branch").click();
    expect(await placement()).toEqual(before);
    await a.page.reload();
    await a.page.waitForFunction(() => (window as any).__komuboard?.provider?.synced);
    expect(await placement()).toEqual(before);
  } finally { await a.close(); }
});

test("growing content keeps both locked and unlocked positions unchanged", async ({ browser }) => {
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
    expect((await objJSON(a.page, "growing"))!.y).toBe(100);
    await a.page.keyboard.press("Control+z");
    expect((await objJSON(a.page, "growing"))?.y).toBe(100);
    expect(await objJSON(a.page, "locked")).toEqual(anchor);
  } finally { await a.close(); }
});


test("a growing parent leaves its children and unrelated rows in place", async ({ browser }) => {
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
    expect(Number(child!.x)).toBe(650);
    expect(Number(grandchild!.x) - 900).toBeCloseTo(Number(child!.x) - 650, 8);
    expect(child!.y).toBe(100);
    const rootAfter = (await objJSON(a.page, "root"))!;
    expect(rootAfter).toMatchObject({ x: root!.x, y: root!.y, runs: root!.runs });
    expect((rootAfter.branchArea as any).width).toBeGreaterThanOrEqual((root!.branchArea as any).width);
    expect(await objJSON(a.page, "sibling")).toEqual(sibling);
    await a.page.keyboard.press("Control+z");
    expect((await objJSON(a.page, "child"))?.x).toBe(650);
    expect((await objJSON(a.page, "grandchild"))?.x).toBe(900);
  } finally { await a.close(); }
});


test("areas: closed siblings never nest; open space accepts a multiple selection and Ctrl+Enter releases it", async ({ browser }) => {
  const a = await connectPeer(browser, uniqueRoom("branch-areas"), { viewport: { width: 1800, height: 1100 } });
  try {
    await seed(a.page, [
      { id: "target", x: 700, y: 180, branchEnabled: true, branchCollapsed: true,
        branchArea: { x: 200, y: -60, width: 500, height: 400 }, runs: [{ text: "Area" }] },
      { id: "detail", x: 1000, y: 180, branchParent: "target", runs: [{ text: "Inside" }] },
      { id: "moving-a", x: 100, y: 500, runs: [{ text: "A" }] },
      { id: "moving-b", x: 100, y: 570, runs: [{ text: "B" }] },
    ]);
    await a.page.evaluate(() => {
      const { canvas } = (window as any).__komuboard, branches = canvas.textLayer.branches;
      branches.dragOver({ x: 1000, y: 220 }, new Set(["moving-a", "moving-b"]),
        { x: 1000, y: 200, width: 80, height: 100 });
      branches.preview();
    });
    await expect(a.page.locator(".branch-association-candidate")).toHaveCount(0);
    expect((await objJSON(a.page, "target"))?.branchCollapsed).toBe(true);
    await a.page.evaluate(() => (window as any).__komuboard.canvas.textLayer.branches.endDrag());
    await toggle(a.page, "target").click();
    await expect(toggle(a.page, "target")).toHaveAttribute("aria-expanded", "true");
    await expect(a.page.locator(".branch-area")).toHaveCount(0);
    await a.page.evaluate(() => {
      const { textLayer } = (window as any).__komuboard.canvas;
      textLayer.selectText("moving-a"); textLayer.selectText("moving-b", true);
      textLayer.beginMove({ x: 100, y: 500 });
      textLayer.moveTo({ x: 850, y: 195 });
      textLayer.endMove();
    });
    expect(await a.page.evaluate(() => (window as any).__komuboard.canvas.textLayer.branches.index.parents.get("moving-a"))).toBe("target");
    expect(await a.page.evaluate(() => (window as any).__komuboard.canvas.textLayer.branches.index.parents.get("moving-b"))).toBe("target");
    await a.page.keyboard.press("Control+Enter");
    expect((await objJSON(a.page, "moving-a"))?.branchParent).toBeUndefined();
    expect((await objJSON(a.page, "moving-b"))?.branchParent).toBeUndefined();
    expect(await a.page.evaluate(() => {
      const index = (window as any).__komuboard.canvas.textLayer.branches.index;
      return [index.parents.has("moving-a"), index.parents.has("moving-b")];
    })).toEqual([false, false]);
    await a.page.keyboard.press("Control+z");
    expect(await a.page.evaluate(() => (window as any).__komuboard.canvas.textLayer.branches.index.parents.get("moving-a"))).toBe("target");
    expect(await a.page.evaluate(() => (window as any).__komuboard.canvas.textLayer.branches.index.parents.get("moving-b"))).toBe("target");
  } finally { await a.close(); }
});


test("invisible branch areas include detected ink in block and implication connections", async ({ browser }) => {
  const a = await connectPeer(browser, uniqueRoom("branch-area-edges"));
  try {
    await seed(a.page, [
      { id: "root", x: 100, y: 160, runs: [{ text: "Root" }], branchEnabled: true,
        branchArea: { x: 200, y: -60, width: 600, height: 600 } },
      { id: "ink", type: "stroke", points: [720, 420, 1480, 940], color: "#000000", width: 3,
        opacity: 1, style: "solid" },
    ]);
    await expect(a.page.locator(".branch-area, [data-branch-area]")).toHaveCount(0);
    for (const mode of ["block", "implication"]) {
      const expected = await a.page.evaluate((mode) => {
        const { doc, canvas } = (window as any).__komuboard;
        doc.getMap("objects").get("root").set("branchMode", mode);
        const layer = canvas.textLayer.branches;
        layer.sync(); layer.layout();
        const rect = layer.host.bounds("ink"), camera = layer.host.camera();
        const x = mode === "block" ? rect.x - 10 : rect.x - 8;
        const y = mode === "block" ? rect.y + rect.height : rect.y + rect.height / 2;
        return `${x * camera.scale + camera.x} ${y * camera.scale + camera.y}`;
      }, mode);
      await expect(a.page.locator('[data-branch-edge="root"]')).toHaveAttribute("d", new RegExp(`L ${expected.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`));
    }
    await toggle(a.page).click();
    await expect(a.page.locator('[data-branch-edge="root"]')).toHaveCount(0);
    await toggle(a.page).click();
    await expect(a.page.locator('[data-branch-edge="root"]')).toHaveCount(1);
  } finally { await a.close(); }
});

test("areas: ink follows folding and reload while border adjustments retain membership and area size", async ({ browser }) => {
  const a = await connectPeer(browser, uniqueRoom("branch-area-ink"), { viewport: { width: 1800, height: 1100 } });
  try {
    await seed(a.page, [
      { id: "topic", x: 650, y: 160, branchParent: "root", runs: [{ text: "Topic" }] },
      { id: "ink", type: "stroke", points: [720, 220, 780, 240], color: "#000000", width: 3,
        opacity: 1, style: "solid" },
    ]);
    const savedArea = (await objJSON(a.page, "root"))!.branchArea;
    const parent = () => a.page.evaluate(() => (window as any).__komuboard.canvas.textLayer.branches.index.parents.get("ink"));
    expect(await parent()).toBe("root");
    expect((await objJSON(a.page, "ink"))?.branchParent).toBeUndefined();
    await a.page.evaluate(() => {
      const layer = (window as any).__komuboard.canvas.textLayer;
      layer.selectText("ink"); layer.beginMove({ x: 750, y: 230 });
      layer.moveTo({ x: 780, y: 240 }); layer.endMove();
    });
    expect(await parent()).toBe("root");
    await toggle(a.page).click();
    expect(await a.page.evaluate(() => (window as any).__komuboard.canvas.textLayer.branches.index.hidden.has("ink"))).toBe(true);
    await a.page.reload();
    await expect(toggle(a.page)).toHaveAttribute("aria-expanded", "false");
    expect(await a.page.evaluate(() => (window as any).__komuboard.canvas.textLayer.branches.index.hidden.has("ink"))).toBe(true);
    await toggle(a.page).click();
    expect(await parent()).toBe("root");
    const area = (await objJSON(a.page, "root"))!.branchArea as any;
    expect(area.width).toBeGreaterThanOrEqual((savedArea as any).width);
    expect(area.height).toBeGreaterThanOrEqual((savedArea as any).height);
    await a.page.evaluate(() => (window as any).__komuboard.canvas.textLayer.selectText("ink"));
    await a.page.keyboard.press("Control+Enter");
    expect(await parent()).toBeUndefined();
    await toggle(a.page).click();
    expect(await a.page.evaluate(() => (window as any).__komuboard.canvas.textLayer.branches.index.hidden.has("ink"))).toBe(false);
  } finally { await a.close(); }
});


for (const kind of ["pdf", "board", "shortcut", "text"] as const) {
  test(`shortcut selection frame matches the displayed ${kind} through zoom, rotation and movement`, async ({ browser }) => {
    const a = await connectPeer(browser, uniqueRoom(`shortcut-frame-${kind}`));
    try {
      await seed(a.page, [{
        id: "access", x: 400, y: 300, width: 320, height: 62, shape: "rounded",
        runs: [{ text: "Access" }], bg: "#eff6ff",
        ...(kind === "text" ? {} : { study: { kind, reference: { fileName: "Access.pdf", boardId: "target", name: "Access" } } }),
      }]);
      await select(a.page, "access");
      const assertFrame = async () => {
        await expect.poll(async () => a.page.evaluate(() => {
          const object = document.querySelector<HTMLElement>('.komu-text[data-id="access"]')!;
          const frame = document.querySelector<HTMLElement>('.komu-text-resize[data-id="access"]')!;
          const actual = object.getBoundingClientRect(), chrome = frame.getBoundingClientRect();
          return Math.max(...(["x", "y", "width", "height"] as const).map(key => Math.abs(actual[key] - chrome[key])));
        })).toBeLessThan(1);
      };
      for (const scale of [1, .1, .5, 2]) {
        await a.page.evaluate(scale => {
          const { stage, viewport } = (window as any).__komuboard.canvas;
          stage.scale({ x: scale, y: scale }); stage.position({ x: 80, y: 80 }); viewport.scheduleSync(true);
        }, scale);
        await expect(a.page.locator(".text-layer")).not.toHaveAttribute("data-camera-motion");
        await assertFrame();
        await a.page.evaluate(() => (window as any).__komuboard.doc.getMap("objects").get("access").set("rotation", 30));
        await assertFrame();
        await a.page.evaluate(() => {
          const layer = (window as any).__komuboard.canvas.textLayer;
          layer.beginMove({ x: 400, y: 300 }); layer.moveTo({ x: 430, y: 320 });
        });
        await assertFrame();
        await a.page.evaluate(() => (window as any).__komuboard.canvas.textLayer.cancelMove());
        await assertFrame();
        await a.page.evaluate(() => (window as any).__komuboard.doc.getMap("objects").get("access").set("rotation", 0));
      }
      if (kind === "pdf" || kind === "text") {
        await a.page.evaluate(() => (window as any).__komuboard.canvas.textLayer.editOrCreate({ x: 410, y: 310 }));
        await expect(a.page.locator('.komu-text-editor [contenteditable="true"]')).toBeFocused();
        await expect.poll(async () => a.page.evaluate(() => {
          const editable = document.querySelector<HTMLElement>('.komu-text-editor')!.getBoundingClientRect();
          const frame = document.querySelector<HTMLElement>('.komu-text-resize[data-id="access"]')!.getBoundingClientRect();
          return Math.max(...(["x", "y", "width", "height"] as const).map(key => Math.abs(editable[key] - frame[key])));
        })).toBeLessThan(1);
      }
    } finally { await a.close(); }
  });
}


test("folding restores expansion spacing across reload and preserves a later manual placement", async ({ browser }) => {
  const a = await connectPeer(browser, uniqueRoom("branch-spacing-restore"));
  try {
    await seed(a.page, [
      { id: "upper", x: 390, y: 100, runs: [{ text: "Upper" }], branchParent: "root", branchCollapsed: true },
      { id: "detail", x: 700, y: 100, width: 300, runs: [{ text: "One\nTwo\nThree\nFour" }], branchParent: "upper" },
      { id: "lower", x: 390, y: 160, width: 650, runs: [{ text: "Lower" }], branchParent: "root" },
      { id: "nested", x: 1100, y: 160, runs: [{ text: "Nested" }], branchParent: "lower" },
    ], "legacy-fixture");
    await toggle(a.page, "upper").click();
    const displaced = Number((await objJSON(a.page, "lower"))!.y);
    expect(displaced).toBeGreaterThan(160);
    await a.page.reload();
    await expect(toggle(a.page, "upper")).toHaveText("<");
    await toggle(a.page, "upper").click();
    expect((await objJSON(a.page, "lower"))!.y).toBe(160);
    expect((await objJSON(a.page, "nested"))!.y).toBe(160);
    await a.page.keyboard.press("Control+z");
    expect((await objJSON(a.page, "lower"))!.y).toBe(displaced);
    await a.page.keyboard.press("Control+Shift+z");
    expect((await objJSON(a.page, "lower"))!.y).toBe(160);
    await toggle(a.page, "upper").click();
    await toggle(a.page).click(); // Fold the ancestor, then restore its open descendants.
    expect((await objJSON(a.page, "lower"))!.y).toBe(160);
    await toggle(a.page).click();
    expect(Number((await objJSON(a.page, "lower"))!.y)).toBeGreaterThan(160);
    await toggle(a.page, "upper").click();
    expect((await objJSON(a.page, "lower"))!.y).toBe(160);
    await toggle(a.page, "upper").click();
    await select(a.page, "lower");
    await a.page.evaluate(() => {
      const layer = (window as any).__komuboard.canvas.textLayer;
      layer.beginMove({ x: 400, y: 150 }); layer.moveTo({ x: 450, y: 450 }); layer.endMove();
    });
    const manual = await objJSON(a.page, "lower");
    await toggle(a.page, "upper").click();
    expect(await objJSON(a.page, "lower")).toMatchObject({ x: manual!.x, y: manual!.y, branchParent: "root" });
  } finally { await a.close(); }
});

test("only nodes with descendants expose folding arrows", async ({ browser }) => {
  const a = await connectPeer(browser, uniqueRoom("branch-parent-arrows"));
  try {
    await seed(a.page, [{ id: "leaf", x: 390, y: 160, branchParent: "root", branchEnabled: true, runs: [{ text: "Leaf" }] }]);
    await expect(toggle(a.page)).toHaveCount(1);
    await expect(toggle(a.page, "leaf")).toHaveCount(0);
    await select(a.page, "leaf"); await a.page.keyboard.press("Tab");
    await editor(a.page).fill("Child"); await editor(a.page).press("Control+Enter");
    await expect(toggle(a.page, "leaf")).toHaveText("<");
    const child = (await children(a.page, "leaf"))[0];
    await expect(toggle(a.page, child.id)).toHaveCount(0);
    await select(a.page, child.id); await a.page.keyboard.press("Delete");
    await expect(toggle(a.page, "leaf")).toHaveCount(0);
  } finally { await a.close(); }
});

test("moving spatial ink beyond the old area border retains it until explicit detach", async ({ browser }) => {
  const a = await connectPeer(browser, uniqueRoom("branch-spatial-retain"));
  try {
    await seed(a.page, [
      { id: "topic", x: 390, y: 160, branchParent: "root", runs: [{ text: "Topic" }] },
      { id: "ink", type: "stroke", points: [400, 220, 450, 230], width: 3, opacity: 1, style: "solid", color: "#000000" },
    ]);
    await a.page.evaluate(() => {
      const layer = (window as any).__komuboard.canvas.textLayer;
      layer.selectText("ink"); layer.beginMove({ x: 420, y: 220 }); layer.moveTo({ x: 900, y: 600 }); layer.endMove();
    });
    expect(await a.page.evaluate(() => (window as any).__komuboard.canvas.textLayer.branches.index.parents.get("ink"))).toBe("root");
    expect((await objJSON(a.page, "ink"))?.branchParent).toBeUndefined();
    await a.page.keyboard.press("Control+Enter");
    expect(await a.page.evaluate(() => (window as any).__komuboard.canvas.textLayer.branches.index.parents.has("ink"))).toBe(false);
  } finally { await a.close(); }
});

test("eraser removes only ink beneath other objects and preserves text, shapes, images, stamps and connectors", async ({ browser }) => {
  const a = await connectPeer(browser, uniqueRoom("ink-only-eraser"), { viewport: { width: 1500, height: 1000 } });
  try {
    await seed(a.page, [
      { id: "ink", type: "stroke", points: [250, 400, 1050, 400], width: 3, opacity: 1, style: "solid", color: "#000000" },
      { id: "text", x: 300, y: 380, runs: [{ text: "Keep text" }] },
      { id: "shape", x: 450, y: 380, width: 100, height: 60, shape: "rectangle", bg: "#ffffff", runs: [] },
      { id: "image", type: "image", x: 600, y: 380, width: 100, height: 60, src: "missing.png" },
      { id: "stamp", type: "stamp", x: 780, y: 400, size: 40, src: "emoji:2705" },
      { id: "wire", type: "connector", kind: "line", from: { x: 250, y: 400 }, to: { x: 1050, y: 400 }, color: "#000000", width: 3, style: "solid", startCap: "none", endCap: "none" },
    ]);
    const cal = await calibrate(a.page);
    await a.page.evaluate(() => (window as any).__komuboard.canvas.setTool("eraser"));
    const start = worldToScreen(cal, 240, 400), end = worldToScreen(cal, 1060, 400);
    await a.page.mouse.move(start.x, start.y); await a.page.mouse.down();
    await a.page.mouse.move(end.x, end.y, { steps: 20 }); await a.page.mouse.up();
    expect(await objJSON(a.page, "ink")).toBeNull();
    for (const id of ["text", "shape", "image", "stamp", "wire"]) expect(await objJSON(a.page, id)).not.toBeNull();
    await a.page.keyboard.press("Control+z");
    expect(await objJSON(a.page, "ink")).not.toBeNull();
  } finally { await a.close(); }
});
