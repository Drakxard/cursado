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

async function seed(page: Page, rows: Record<string, unknown>[] = []) {
  await page.evaluate((rows) => {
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
    });
  }, rows);
}
async function select(page: Page, id = "root") {
  await page.evaluate((id) => (window as any).__komuboard.canvas.selectById(id), id);
}
const editor = (page: Page) => page.locator(".komu-text-editor[contenteditable=true]");
const toggle = (page: Page, id = "root") => page.locator(`[data-branch-toggle="${id}"]`);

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
  await expect(toggle(a.page)).toHaveText("<");
  await expect(a.page.locator('[data-branch-edge="root"]')).toBeVisible();
  await a.page.screenshot({ path: testInfo.outputPath("initial-editor.png") });
  await editor(a.page).fill(
    "Unidad 1: Probabilidad.\nUnidad 2: Variables aleatorias.\n\nUnidad 3: Características.",
  );
  await editor(a.page).press("Control+Enter");
  await expect.poll(async () => (await children(a.page)).length).toBe(3);
  const rows = await children(a.page);
  for (const row of rows) await expect(toggle(a.page, row.id)).toHaveText(">");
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
  await toggle(a.page, rows[0].id).click();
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
  await a.page.keyboard.press("Control+Enter");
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
    await toggle(a.page).click();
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
      await toggle(a.page).click();
    }
    await editor(a.page).press("Escape");
  } finally { await a.close(); }
});

test("existing branches compact and stay centered as subtrees fold, grow and lose rows", async ({ browser }) => {
  const a = await connectPeer(browser, uniqueRoom("branch-pack"));
  try {
    await seed(a.page, [
      { id: "first", x: 390, y: 100, runs: [{ text: "Primero" }], branchParent: "root" },
      { id: "middle", x: 390, y: 600, runs: [{ text: "Segundo" }], branchParent: "root" },
      { id: "last", x: 390, y: 1600, runs: [{ text: "Tercero\nOtra línea" }], branchParent: "root" },
      { id: "detail1", x: 650, y: 600, runs: [{ text: "Detalle 1" }], branchParent: "middle" },
      { id: "detail2", x: 650, y: 1100, runs: [{ text: "Detalle 2" }], branchParent: "middle" },
    ]);
    const metrics = () => a.page.evaluate(() => {
      const root = document.querySelector('.komu-text[data-id="root"]')!.getBoundingClientRect();
      const rows = [...document.querySelectorAll<HTMLElement>('.komu-text[data-id]')]
        .filter((el) => el.dataset.id !== "root")
        .map((el) => ({ id: el.dataset.id, ...{ top: el.getBoundingClientRect().top, bottom: el.getBoundingClientRect().bottom } }));
      const top = Math.min(...rows.map((r) => r.top)), bottom = Math.max(...rows.map((r) => r.bottom));
      return { centerError: Math.abs((top + bottom - root.top - root.bottom) / 2), height: bottom - top, rows };
    });
    let packed = await metrics();
    expect(packed.centerError).toBeLessThan(4);
    expect(packed.height).toBeLessThan(250);
    expect((await objJSON(a.page, "root"))?.y).toBe(160);
    const first = packed.rows.find((r) => r.id === "first")!, last = packed.rows.find((r) => r.id === "last")!;
    const details = packed.rows.filter((r) => r.id?.startsWith("detail"));
    expect(first.bottom).toBeLessThan(Math.min(...details.map((r) => r.top)));
    expect(Math.max(...details.map((r) => r.bottom))).toBeLessThan(last.top);
    await toggle(a.page, "middle").click();
    await expect(a.page.locator('.komu-text[data-id="detail1"]')).toHaveCount(0);
    const folded = await metrics();
    expect(folded.centerError).toBeLessThan(4);
    expect(folded.height).toBeLessThan(packed.height);
    await toggle(a.page, "middle").click();
    await expect(a.page.locator('.komu-text[data-id="detail1"]')).toBeVisible();
    expect((await metrics()).height).toBeCloseTo(packed.height, 0);
    await a.page.evaluate(() => {
      const objects = (window as any).__komuboard.doc.getMap("objects");
      objects.get("last").set("runs", [{ text: "Una\nDos\nTres\nCuatro" }]);
    });
    packed = await metrics();
    expect(packed.centerError).toBeLessThan(4);
    expect(packed.height).toBeGreaterThan(folded.height);
    await a.page.evaluate(() => (window as any).__komuboard.doc.getMap("objects").delete("first"));
    expect((await metrics()).centerError).toBeLessThan(4);
    const beforeZoom = (await children(a.page)).map((r) => r.y);
    await a.page.evaluate(() => (window as any).__komuboard.canvas.viewport.zoomTo(.25));
    await expect(a.page.locator(".text-layer")).not.toHaveAttribute("data-camera-motion");
    expect((await children(a.page)).map((r) => r.y)).toEqual(beforeZoom);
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
  await expect(toggle(a.page)).toHaveText(">");
  await toggle(a.page).click();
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

test("proximity reattaches a detached subtree at a different zoom without changing layout", async ({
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
  await expect(a.page.locator(".branch-edges path.candidate")).toHaveCount(1);
  await a.page.mouse.up();
  expect((await objJSON(a.page, "loose"))?.branchParent).toBe("root");
  expect(
    Number((await objJSON(a.page, "detail"))?.x) - Number((await objJSON(a.page, "loose"))?.x),
  ).toBe(260);
  await a.page.keyboard.press("Control+z");
  expect((await objJSON(a.page, "loose"))?.branchParent).toBeUndefined();
  expect((await objJSON(a.page, "loose"))?.y).toBe(400);
  await a.close();
});

test("drag folds and carries descendants; far drop detaches; nearby T text joins and reorders", async ({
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
  ).toEqual(["Detalle", "Nuevo cercano"]);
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
  await editor(a.page).fill("Uno.\nDos.");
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
