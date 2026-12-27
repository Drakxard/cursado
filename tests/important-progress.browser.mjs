import assert from "node:assert/strict"
import test from "node:test"
import { build } from "esbuild"
import { chromium } from "@playwright/test"
import { readFile, mkdir } from "node:fs/promises"
import postcss from "postcss"
import tailwindcss from "@tailwindcss/postcss"

async function importantUiBundle() {
  return build({
    stdin: { contents: `
      import React from "react";
      import { createRoot } from "react-dom/client";
      import { StudyImportantTasks } from "./components/study-important-tasks";
      const files = new Map(JSON.parse(sessionStorage.getItem("important-files") || "[]"));
      if (!files.has("importantes.json") && window.seedTasks) files.set("importantes.json", JSON.stringify({ version: 1, tasks: window.seedTasks }));
      const directory = {
        async getDirectoryHandle() { return directory },
        async getFileHandle(name, options) {
          if (!files.has(name) && !options?.create) throw new DOMException("Missing", "NotFoundError");
          return { async getFile() { return new File([files.get(name)], name) },
            async createWritable() { if (window.importantWriteError) throw new Error("No se pudo guardar el alias"); let text; return { async write(value) { text = value }, async close() { files.set(name, text); if (name === "importantes.json") window.saved = text; sessionStorage.setItem("important-files", JSON.stringify([...files])) } } } };
        }
      };
      window.workspace = { rootHandle: directory, isReady: true };
      createRoot(document.getElementById("root")).render(<StudyImportantTasks><h1>Estudio</h1></StudyImportantTasks>);
    `, resolveDir: process.cwd(), loader: "tsx" },
    bundle: true, write: false, format: "iife", jsx: "automatic", loader: { ".css": "empty" },
    plugins: [{ name: "workspace-fixture", setup(build) {
      build.onResolve({ filter: /^@\/components\/local-workspace-provider$/ }, () => ({ path: "workspace", namespace: "fixture" }))
      build.onLoad({ filter: /.*/, namespace: "fixture" }, () => ({ contents: "export const useLocalWorkspace = () => window.workspace", loader: "js" }))
    } }],
  })
}

test('topics move between rows and reorder while preserving their saved boards', { timeout: 60000 }, async t => {
  const bundle = await importantUiBundle()
  const browser = await chromium.launch({ channel: 'chrome', headless: true })
  t.after(() => browser.close())
  const page = await browser.newPage()
  await page.route('https://topic-move.test/**', route => route.fulfill({ contentType: 'text/html', body: '<div id="root"></div>' }))
  await page.goto('https://topic-move.test/')
  await page.clock.install({ time: new Date(2026, 10, 15, 12) })
  await page.evaluate(() => {
    window.seedTasks = [
      { id: 'prob', text: 'Prob. y Est.', startDate: '2026-11-01', dueDate: '2026-12-20', url: '', topics: ['Temas'], topicBoardIds: ['prob-board'] },
      { id: 'algebra', text: 'Algebra 2', startDate: '2026-11-01', dueDate: '2026-12-20', url: '', topics: ['A2'], topicBoardIds: ['algebra-board'] },
    ]
  })
  const open = async () => {
    await page.addScriptTag({ content: bundle.outputFiles[0].text })
    await page.getByRole('heading', { name: 'Estudio', exact: true }).waitFor()
    await page.keyboard.press('ArrowRight')
  }
  await open()
  const target = page.getByRole('group', { name: 'Fila Prob. y Est.', exact: true })
  const chip = page.locator('[data-topic-board-id="algebra-board"]')
  await chip.dragTo(target)
  await page.waitForFunction(() => {
    const tasks = JSON.parse(window.saved).tasks
    return tasks.find(task => task.id === 'prob').topicBoardIds.includes('algebra-board') && tasks.find(task => task.id === 'algebra').topics.length === 0
  })
  assert.equal(await target.locator('[data-topic-board-id="algebra-board"]').count(), 1)
  await chip.locator('span').dragTo(page.locator('[data-topic-board-id="prob-board"]'))
  await page.waitForFunction(() => JSON.parse(window.saved).tasks.find(task => task.id === 'prob').topicBoardIds[0] === 'algebra-board')
  await page.reload()
  await open()
  await target.waitFor()
  assert.deepEqual(await target.locator('[data-topic-board-id]').evaluateAll(elements => elements.map(element => element.dataset.topicBoardId)), ['algebra-board', 'prob-board'])
  const saved = await page.evaluate(() => JSON.parse(window.saved).tasks)
  assert.deepEqual(saved.find(task => task.id === 'prob').topics, ['A2', 'Temas'])
  assert.deepEqual(saved.find(task => task.id === 'algebra').topicBoardIds, [])
  assert.equal(await page.getByRole('alertdialog').count(), 0)
})

test('manual and automatic archives persist with original dates and topic boards', { timeout: 60000 }, async t => {
  const bundle = await importantUiBundle()
  const browser = await chromium.launch({ channel: 'chrome', headless: true })
  t.after(() => browser.close())
  const page = await browser.newPage()
  await page.route('https://archive.test/**', route => route.fulfill({ contentType: 'text/html', body: '<div id="root"></div>' }))
  await page.goto('https://archive.test/')
  await page.clock.install({ time: new Date(2026, 10, 15, 12) })
  await page.evaluate(() => {
    window.seedTasks = [
      { id: 'old', text: 'Vencido', startDate: '2026-11-01', dueDate: '2026-11-13', url: '', topics: ['Unidad 1'], topicBoardIds: ['board-one'] },
      { id: 'zero', text: 'Ayer', startDate: '2026-11-01', dueDate: '2026-11-14', url: '', topics: [] },
      { id: 'future', text: 'Futuro', startDate: '2026-11-01', dueDate: '2026-11-20', url: '', topics: [] },
    ]
  })
  const open = async () => {
    await page.addScriptTag({ content: bundle.outputFiles[0].text })
    await page.getByRole('heading', { name: 'Estudio', exact: true }).waitFor()
    await page.keyboard.press('ArrowRight')
  }
  await open()
  await page.getByRole('button', { name: 'Archivados (1)', exact: true }).waitFor()
  assert.equal(await page.getByRole('group', { name: 'Fila Vencido', exact: true }).count(), 0)
  await page.waitForFunction(() => JSON.parse(window.saved).tasks.find(task => task.id === 'zero').dueDate === '2026-11-14')
  assert.equal(await page.getByRole('button', { name: /Archivar/ }).count(), 0)
  const futureRow = page.getByRole('group', { name: 'Fila Futuro', exact: true })
  await futureRow.focus()
  await page.keyboard.down('Enter')
  await page.clock.runFor(700)
  await page.keyboard.up('Enter')
  await page.getByRole('alertdialog').getByRole('button', { name: 'Archivar', exact: true }).click()
  await page.getByRole('button', { name: 'Archivados (2)', exact: true }).click()
  await page.getByRole('group', { name: 'Fila Vencido', exact: true }).waitFor()
  await page.getByRole('group', { name: 'Fila Futuro', exact: true }).waitFor()
  await page.waitForFunction(() => JSON.parse(window.saved).tasks.find(task => task.id === 'future').archivedAt)
  await page.reload()
  await open()
  await page.getByRole('button', { name: 'Archivados (2)', exact: true }).waitFor()
  await page.clock.setSystemTime(new Date(2026, 10, 16, 12))
  await page.clock.runFor(30000)
  await page.getByRole('button', { name: 'Archivados (3)', exact: true }).click()
  await page.getByRole('group', { name: 'Fila Ayer', exact: true }).waitFor()
  await page.waitForFunction(() => JSON.parse(window.saved).tasks.find(task => task.id === 'zero').archivedAt)
  const saved = await page.evaluate(() => JSON.parse(window.saved).tasks)
  assert.equal(saved.find(task => task.id === 'old').dueDate, '2026-11-13')
  assert.deepEqual(saved.find(task => task.id === 'old').topicBoardIds, ['board-one'])
  assert.equal(saved.length, 3)
  const archivedRow = page.getByRole('group', { name: 'Fila Vencido', exact: true })
  await archivedRow.focus()
  await page.keyboard.down('Enter')
  await page.clock.runFor(700)
  await page.keyboard.up('Enter')
  await page.getByRole('alertdialog').getByRole('button', { name: 'Pasar a activo', exact: true }).click()
  await page.waitForFunction(() => {
    const task = JSON.parse(window.saved).tasks.find(task => task.id === 'old')
    return !task.archivedAt && task.autoArchive === false
  })
  await page.reload()
  await open()
  await page.clock.runFor(30000)
  await page.getByRole('group', { name: 'Fila Vencido', exact: true }).waitFor()
  const restored = await page.evaluate(() => JSON.parse(window.saved).tasks.find(task => task.id === 'old'))
  assert.equal(restored.dueDate, '2026-11-13')
  assert.deepEqual(restored.topicBoardIds, ['board-one'])
})

test('timeline groups dates, shows interval durations, keeps the view toggle in place and persists aliases', { timeout: 60000 }, async t => {
  const bundle = await importantUiBundle()
  const stylesheet = await postcss([tailwindcss()]).process(await readFile('app/globals.css', 'utf8'), { from: 'app/globals.css' })
  const theme = await readFile('components/progress-original/theme.css', 'utf8')
  const browser = await chromium.launch({ channel: 'chrome', headless: true })
  t.after(() => browser.close())
  const page = await browser.newPage({ viewport: { width: 1366, height: 768 }, hasTouch: true })
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.route('https://timeline.test/**', route => route.fulfill({ contentType: 'text/html', body: '<div id="root"></div>' }))
  const enter = async () => {
    await page.goto('https://timeline.test/')
    await page.clock.install({ time: new Date(2026, 10, 12, 12) })
    await page.evaluate(() => {
      window.seedTasks = [1, 5, 5, 17, 24].map((days, index) => ({ id: `event-${index}`, text: `Evento original ${index}`, startDate: '2026-11-01', dueDate: `2026-${days === 24 ? '12-06' : `11-${12 + days}`}`, url: '', topics: [] }))
    })
    await page.addStyleTag({ content: stylesheet.css + theme })
    await page.addScriptTag({ content: bundle.outputFiles[0].text })
    await page.getByRole('heading', { name: 'Estudio', exact: true }).waitFor()
    await page.keyboard.press('ArrowRight')
    await page.getByRole('button', { name: 'Evento original 0', exact: true }).waitFor()
    const toggle = page.getByRole('button', { name: 'Ver líneas de eventos importantes' })
    const toggleBounds = await toggle.boundingBox()
    await toggle.click()
    const returnToggle = page.getByRole('button', { name: 'Volver a las tarjetas' })
    assert.deepEqual(await returnToggle.boundingBox(), toggleBounds)
    assert.equal(await returnToggle.textContent(), '')
    assert.equal(await returnToggle.getAttribute('aria-pressed'), 'true')
    assert.equal(await returnToggle.locator('svg.lucide-calendar-days').count(), 1)
  }
  await enter()
  assert.equal(await page.locator('[data-timeline-group="5"] button').count(), 2)
  assert.equal(await page.locator('[data-timeline-label="0"]').textContent(), 'Hoy')
  assert.equal(await page.locator('[data-timeline-label="1"]').textContent(), 'Mañana')
  const track = page.locator('[data-timeline-track]'), bounds = await track.boundingBox()
  await page.mouse.move(bounds.x + bounds.width * 0.625, bounds.y + 15)
  assert.equal(await page.locator('[data-timeline-day]').textContent(), '12 días')
  await page.mouse.move(bounds.x + bounds.width * 0.51, bounds.y + 15)
  assert.equal(await page.locator('[data-timeline-day]').textContent(), '12 días')
  await page.mouse.move(bounds.x + bounds.width * 0.74, bounds.y + 15)
  assert.equal(await page.locator('[data-timeline-day]').textContent(), '12 días')
  assert.equal(await page.locator('[data-timeline-label="1"]').evaluate(el => el.style.opacity), '0.3')
  assert.equal(await page.locator('[data-timeline-group="5"]').evaluate(el => getComputedStyle(el).opacity), '1')
  assert.equal(await page.locator('[data-timeline-highlight]').evaluate(el => el.style.left), '50%')
  await page.mouse.move(0, 0)
  assert.equal(await page.locator('[data-timeline-highlight]').count(), 0)
  await page.getByRole('button', { name: 'Evento original 1', exact: true }).click()
  const alias = page.getByRole('textbox', { name: 'Alias de Evento original 1' })
  await alias.fill('Cancelado')
  await alias.press('Escape')
  assert.equal(await page.getByRole('textbox').count(), 0)
  await page.getByRole('button', { name: 'Evento original 1', exact: true }).click()
  await alias.fill('P1')
  await alias.press('Enter')
  await page.waitForFunction(() => JSON.parse(window.saved).tasks.some(task => task.alias === 'P1' && task.text === 'Evento original 1'))
  await page.getByRole('button', { name: 'Volver a las tarjetas' }).click()
  await page.getByRole('button', { name: 'Evento original 1', exact: true }).waitFor()
  await enter()
  await page.getByRole('button', { name: 'P1', exact: true }).waitFor()
  const reloadedTrack = await track.boundingBox()
  await page.touchscreen.tap(reloadedTrack.x + reloadedTrack.width * 0.625, reloadedTrack.y + 15)
  assert.equal(await page.locator('[data-timeline-day]').textContent(), '12 días')
  await mkdir('test-results', { recursive: true })
  await page.screenshot({ path: 'test-results/important-timeline-wide.png' })
  await page.setViewportSize({ width: 390, height: 844 })
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
  assert.equal(await page.locator('[data-important-timeline]').evaluate(el => el.scrollWidth > el.clientWidth), true)
  await track.dispatchEvent('pointerdown', { pointerId: 1, pointerType: 'mouse', clientX: (await track.boundingBox()).x, clientY: (await track.boundingBox()).y + 15 })
  assert.equal(await page.locator('[data-timeline-day]').textContent(), '1 día')
  await page.getByRole('button', { name: 'P1', exact: true }).click()
  await alias.fill('')
  await page.getByRole('button', { name: 'Guardar', exact: true }).click()
  await page.waitForFunction(() => JSON.parse(window.saved).tasks.every(task => !task.alias))
  await page.getByRole('button', { name: 'Evento original 1', exact: true }).waitFor()
  await page.evaluate(() => { window.importantWriteError = true })
  await page.getByRole('button', { name: 'Evento original 1', exact: true }).click()
  await alias.fill('Error de guardado')
  await alias.press('Enter')
  await page.getByRole('alert').filter({ hasText: 'No se pudo guardar el alias' }).waitFor()
  await page.keyboard.press('Escape')
  assert.equal(await page.locator('[data-important-timeline]').count(), 0)
  await page.evaluate(() => { window.CursadoNative = {} })
  await page.getByRole('button', { name: 'Ver líneas de eventos importantes' }).click()
  assert.equal(await page.getByRole('button', { name: 'Error de guardado', exact: true }).isDisabled(), true)
  assert.deepEqual(errors, [])
})

test('timeline handles no events and a single today group without an intermediate interval', { timeout: 60000 }, async t => {
  const bundle = await build({
    stdin: { contents: `
      import React from "react";
      import { createRoot } from "react-dom/client";
      import { ImportantTimeline } from "./components/important-timeline";
      const root = createRoot(document.getElementById("root"));
      window.renderTimeline = tasks => root.render(<ImportantTimeline tasks={tasks} readOnly={true} onAlias={() => { throw new Error("Read only") }} />);
      window.renderTimeline([]);
    `, resolveDir: process.cwd(), loader: 'tsx' }, bundle: true, write: false, format: 'iife', jsx: 'automatic',
  })
  const browser = await chromium.launch({ channel: 'chrome', headless: true })
  t.after(() => browser.close())
  const page = await browser.newPage()
  await page.setContent('<div id="root"></div>')
  await page.addScriptTag({ content: bundle.outputFiles[0].text })
  await page.getByRole('status').filter({ hasText: 'No hay eventos importantes' }).waitFor()
  const name = 'Nombre original completo de un evento importante para hoy'
  await page.evaluate(name => window.renderTimeline([{ id: 'today', text: name, days: 0, numerator: 1, denominator: 1 }]), name)
  assert.equal(await page.getByRole('button', { name, exact: true }).isDisabled(), true)
  assert.equal(await page.locator('[data-timeline-label]').textContent(), 'Hoy')
  await page.locator('[data-timeline-track]').dispatchEvent('pointermove', { clientX: 100 })
  assert.equal(await page.locator('[data-timeline-day]').count(), 0)
})

test('calendar day hold opens a compact name field, Enter marks the day and the hover label survives reopening', { timeout: 60000 }, async t => {
  const result = await importantUiBundle()
  const stylesheet = await postcss([tailwindcss()]).process(await readFile('app/globals.css', 'utf8'), { from: 'app/globals.css' })
  const theme = await readFile('components/progress-original/theme.css', 'utf8')
  const browser = await chromium.launch({ channel: 'chrome', headless: true })
  t.after(() => browser.close())
  const page = await browser.newPage(), errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.route('https://marks.test/**', route => route.fulfill({ contentType: 'text/html', body: '<div id="root"></div>' }))
  await page.clock.install({ time: new Date(2026, 10, 15, 12) })
  const enter = async () => {
    await page.goto('https://marks.test/')
    await page.addStyleTag({ content: stylesheet.css + theme })
    await page.evaluate(() => { window.seedTasks = [{ id: 'calendar-task', text: 'Parcial', startDate: '2026-10-01', dueDate: '2026-11-20', url: '', topics: [] }] })
    await page.addScriptTag({ content: result.outputFiles[0].text })
    await page.getByRole('heading', { name: 'Estudio', exact: true }).waitFor()
    await page.keyboard.press('ArrowRight')
    await page.getByRole('button', { name: 'Parcial', exact: true }).waitFor()
    await page.getByText(/^\d+d$/, { exact: true }).first().click()
    await page.locator('[data-calendar-date]').first().waitFor()
  }
  await enter()
  const day = page.locator('[data-calendar-date]').nth(3), date = await day.getAttribute('data-calendar-date')
  const hold = async target => {
    const box = await target.boundingBox()
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
    await page.mouse.down(); await page.clock.runFor(700); await page.mouse.up()
  }
  await hold(day)
  const input = page.getByRole('textbox', { name: 'Nombre de la marca', exact: true })
  await input.waitFor()
  const fieldBox = await input.boundingBox(), dayBox = await day.boundingBox()
  assert.ok(fieldBox.width < dayBox.width && fieldBox.height < 30, 'the field stays compact inside the day')
  assert.equal(await page.locator('[data-calendar-gestures]').count(), 1, 'holding does not select a deadline or close the calendar')
  await input.fill('Repaso de índices')
  await input.press('ArrowLeft')
  assert.equal(await page.locator('[data-calendar-gestures]').count(), 1)
  await input.press('Enter')
  await page.locator(`[data-calendar-mark="${date}"]`).waitFor()
  assert.equal(await day.getAttribute('title'), 'Repaso de índices')
  assert.equal(await input.count(), 0)
  const unmarked = page.locator('[data-calendar-date]').nth(4)
  await hold(unmarked)
  await input.fill('No guardar')
  await input.press('Escape')
  assert.equal(await unmarked.locator('[data-calendar-mark]').count(), 0)
  assert.equal(await page.locator('[data-calendar-gestures]').count(), 1)
  await enter()
  const restored = page.locator(`[data-calendar-date="${date}"]`)
  await restored.locator('[data-calendar-mark]').waitFor()
  assert.equal(await restored.getAttribute('title'), 'Repaso de índices')
  assert.deepEqual(errors, [])
})

test("Important UI saves tasks and deletes topics only after a hold, without link prompts", async t => {
  const result = await importantUiBundle()
  const browser = await chromium.launch({ channel: "chrome", headless: true })
  t.after(() => browser.close())
  const page = await browser.newPage()
  const errors = []
  page.on("pageerror", error => errors.push(error.message))
  await page.route("https://study.test/**", route => route.fulfill({ contentType: "text/html", body: '<div id="root"></div>' }))
  await page.goto("https://study.test/")
  await page.addScriptTag({ content: result.outputFiles[0].text })
  await page.getByRole("heading", { name: "Estudio", exact: true }).waitFor()
  await page.keyboard.press("ArrowRight")
  await page.getByRole("heading", { name: "Importantes", exact: true }).waitFor()
  assert.equal(await page.getByRole("button", { name: "IMP", exact: true }).count(), 0)
  assert.equal(await page.getByRole("button", { name: /Plus \+.*0%/ }).count(), 0)
  await page.getByRole("button", { name: "Agregar", exact: true }).click()
  await page.getByRole("button", { name: "Haz clic para escribir...", exact: true }).click()
  await page.getByPlaceholder("Escribe tu tarea...").fill("Parcial")
  await page.keyboard.press("Enter")
  assert.equal(await page.getByPlaceholder("Agregar tema...").count(), 0)
  await page.getByRole("button", { name: "Agregar tema", exact: true }).click()
  await page.getByPlaceholder("Agregar tema...").fill("Unidad 1")
  await page.keyboard.press("Enter")
  assert.equal(await page.getByRole("dialog", { name: "Agregar link" }).count(), 0)
  await page.getByRole("button", { name: "Agregar tema", exact: true }).click()
  await page.getByPlaceholder("Agregar tema...").fill("Unidad")
  await page.keyboard.press("Space")
  assert.equal(await page.getByPlaceholder("Agregar tema...").inputValue(), "Unidad ")
  await page.locator("h1").filter({ hasText: "Importantes" }).click()
  await page.getByText("7d", { exact: true }).click()
  await page.getByRole("button", { name: "Mes siguiente", exact: true }).waitFor()
  const calendar = page.locator("[data-calendar-gestures]")
  const monthBefore = await calendar.locator("h2").innerText()
  await calendar.dispatchEvent("wheel", { deltaY: 100 })
  assert.notEqual(await calendar.locator("h2").innerText(), monthBefore)
  // A burst of wheel events must not skip many months.
  const monthAfter = await calendar.locator("h2").innerText()
  await calendar.dispatchEvent("wheel", { deltaY: 100 })
  assert.equal(await calendar.locator("h2").innerText(), monthAfter)
  await calendar.dispatchEvent("touchstart", { touches: [{ identifier: 1, clientX: 100, clientY: 100 }] })
  await calendar.dispatchEvent("touchend", { touches: [], changedTouches: [{ identifier: 1, clientX: 200, clientY: 100 }] })
  assert.equal(await calendar.locator("h2").innerText(), monthBefore)
  await page.getByRole("heading", { name: "Estudio", exact: true }).isHidden().then(value => assert.equal(value, true))
  // Touching again clears click suppression from the synthetic swipe.
  await calendar.dispatchEvent("touchstart", { touches: [{ identifier: 2, clientX: 100, clientY: 100 }] })
  await calendar.dispatchEvent("touchend", { touches: [], changedTouches: [{ identifier: 2, clientX: 100, clientY: 100 }] })
  await page.getByRole("button", { name: "Cerrar calendario", exact: true }).click()
  await page.locator(".relative.overflow-hidden.bg-card.border.rounded-lg").first().dispatchEvent("click")
  assert.equal(await page.getByRole("dialog", { name: "Agregar link" }).count(), 0)
  const chip = page.getByRole("button", { name: "Tema Unidad 1. Abrir pizarra. Mantener presionado para borrar", exact: true, includeHidden: true })
  await chip.click()
  await page.getByRole("dialog", { name: "Pizarra de Parcial · Unidad 1" }).waitFor()
  await page.getByRole("button", { name: "Volver a Estudio", exact: true }).and(page.getByTitle("Volver a Estudio", { exact: true })).click()
  assert.equal(await chip.count(), 1)
  await page.waitForFunction(() => JSON.parse(window.saved || '{}').tasks?.[0]?.topics?.length === 1)
  assert.equal(await page.getByText("Plus +", {exact:true}).count(), 0)
  const saved = await page.evaluate(() => JSON.parse(window.saved).tasks[0])
  assert.equal(saved.text, "Parcial")
  assert.deepEqual(saved.topics, ["Unidad 1"])
  await page.clock.install()
  const bounds = await chip.boundingBox()
  await page.mouse.move(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2)
  await page.mouse.down()
  await page.clock.runFor(700)
  await page.mouse.up()
  await page.getByRole("alertdialog", { name: "¿Borrar este tema?" }).waitFor()
  assert.equal(await chip.count(), 1)
  await page.getByRole("button", { name: "Cancelar", exact: true }).click()
  assert.equal(await chip.count(), 1)
  await chip.hover()
  await page.mouse.down()
  await page.clock.runFor(700)
  await page.mouse.up()
  await page.getByRole("alertdialog", { name: "¿Borrar este tema?" }).waitFor()
  await page.getByRole("button", { name: "Confirmar", exact: true }).click()
  assert.equal(await chip.count(), 0)
  assert.equal(await page.getByRole("dialog").count(), 0)
  await page.waitForFunction(() => JSON.parse(window.saved).tasks[0].topics.length === 0)
  const row = page.getByRole("group", { name: "Fila Parcial", exact: true })
  const holdRow = async () => {
    const bounds = await row.boundingBox()
    await page.mouse.move(bounds.x + bounds.width - 3, bounds.y + bounds.height - 3)
    await page.mouse.down()
    await page.clock.runFor(700)
    await page.mouse.up()
  }
  await row.dispatchEvent("click")
  assert.equal(await page.getByRole("alertdialog").count(), 0)
  await page.getByRole("button", { name: "Parcial", exact: true }).focus()
  await holdRow()
  await page.getByRole("alertdialog", { name: "¿Borrar esta fila?" }).waitFor()
  await page.getByRole("button", { name: "Cancelar", exact: true }).click()
  assert.equal(await row.count(), 1)
  await holdRow()
  await page.getByRole("alertdialog", { name: "¿Borrar esta fila?" }).waitFor()
  await page.getByRole("button", { name: "Confirmar", exact: true }).click()
  assert.equal(await row.count(), 0)
  await page.waitForFunction(() => JSON.parse(window.saved).tasks.length === 0)
  await page.keyboard.press("ArrowLeft")
  await page.getByRole("heading", { name: "Estudio", exact: true }).waitFor()
  assert.deepEqual(errors, [])
})

test("Important rows stay in place until leaving and reentering, including after date edits", async t => {
  const bundle = await importantUiBundle()
  const browser = await chromium.launch({ channel: "chrome", headless: true })
  t.after(() => browser.close())
  const page = await browser.newPage()
  await page.route("https://study.test/**", route => route.fulfill({ contentType: "text/html", body: '<div id="root"></div>' }))
  await page.goto("https://study.test/")
  await page.clock.install({ time: new Date(2026, 10, 1, 12) })
  await page.evaluate(() => {
    const key = date => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`
    window.seedTasks = [["P3", 23], ["EO", 21], ["BD", 19], ["Igual", 21]].map(([text, days]) => {
      const today = new Date()
      const due = new Date(today)
      due.setDate(due.getDate() + days)
      return { id: text, text, startDate: key(today), dueDate: key(due), url: "", topics: ["Tema"] }
    })
  })
  const enter = async () => {
    await page.keyboard.press("ArrowRight")
    await page.getByRole("heading", { name: "Importantes", exact: true }).waitFor()
    await page.getByRole("button", { name: "BD", exact: true }).waitFor()
  }
  const rows = page.locator(".relative.overflow-hidden.bg-card.border.rounded-lg")
  const order = () => rows.evaluateAll(elements => elements.map(element => element.querySelector("button:not([aria-label])")?.textContent))
  await page.addScriptTag({ content: bundle.outputFiles[0].text })
  await page.getByRole("heading", { name: "Estudio", exact: true }).waitFor()
  await enter()
  assert.deepEqual(await order(), ["BD", "EO", "Igual", "P3"])
  await page.getByRole("button", { name: "Agregar", exact: true }).click()
  assert.equal(await rows.last().getByText("7d", { exact: true }).count(), 1)
  await rows.last().getByRole("button", { name: "Haz clic para escribir...", exact: true }).click()
  await page.getByPlaceholder("Escribe tu tarea...").fill("Nueva")
  await page.keyboard.press("Enter")
  assert.deepEqual(await order(), ["BD", "EO", "Igual", "P3", "Nueva"])
  // Change the new task to a short deadline without moving its row.
  await rows.last().getByText("7d", { exact: true }).click()
  const calendar = page.locator("[data-calendar-gestures]")
  // The day may already contain an event (e.g. seven days from Oct 25 is Nov 1).
  await calendar.locator("button.border.h-24").filter({ has: page.getByText("1", { exact: true }) }).click()
  assert.deepEqual(await order(), ["BD", "EO", "Igual", "P3", "Nueva"])
  // A board overlay is still part of this visit to Important tasks.
  await rows.first().getByRole("button", { name: /Tema Tema\. Abrir pizarra/ }).click()
  await page.getByRole("dialog").waitFor()
  await page.getByRole("button", { name: "Volver a Estudio", exact: true }).and(page.getByTitle("Volver a Estudio", { exact: true })).click()
  assert.deepEqual(await order(), ["BD", "EO", "Igual", "P3", "Nueva"])
  await page.locator("h1").filter({ hasText: "Importantes" }).click()
  await page.keyboard.press("ArrowLeft")
  await page.getByRole("heading", { name: "Estudio", exact: true }).waitFor()
  await enter()
  assert.deepEqual(await order(), ["Nueva", "BD", "EO", "Igual", "P3"])
  await page.waitForFunction(() => JSON.parse(window.saved || '{}').tasks?.[0]?.text === "Nueva")
  await page.reload()
  await page.addScriptTag({ content: bundle.outputFiles[0].text })
  await page.getByRole("heading", { name: "Estudio", exact: true }).waitFor()
  await enter()
  assert.deepEqual(await order(), ["Nueva", "BD", "EO", "Igual", "P3"])
  // A later date stays in place until reentry through touch gestures as well.
  await rows.first().getByText(/\d+d/, { exact: true }).click()
  await page.getByRole("button", { name: "Mes siguiente", exact: true }).click()
  await calendar.locator("button.border.h-24").filter({ hasText: /^28$/ }).click()
  assert.deepEqual(await order(), ["Nueva", "BD", "EO", "Igual", "P3"])
  const swipe = async (from, to) => {
    await page.locator("h1").filter({ hasText: "Importantes" }).dispatchEvent("touchstart", { touches: [{ clientX: from, clientY: 100, identifier: 1 }] })
    await page.locator("h1").filter({ hasText: "Importantes" }).dispatchEvent("touchend", { changedTouches: [{ clientX: to, clientY: 100, identifier: 1 }], touches: [] })
  }
  await swipe(50, 200)
  await page.getByRole("heading", { name: "Estudio", exact: true }).waitFor()
  await page.getByRole("heading", { name: "Estudio", exact: true }).dispatchEvent("touchstart", { touches: [{ clientX: 200, clientY: 100, identifier: 1 }] })
  await page.getByRole("heading", { name: "Estudio", exact: true }).dispatchEvent("touchend", { changedTouches: [{ clientX: 50, clientY: 100, identifier: 1 }], touches: [] })
  await page.getByRole("heading", { name: "Importantes", exact: true }).waitFor()
  assert.deepEqual(await order(), ["BD", "EO", "Igual", "P3", "Nueva"])
})

test("Important topic buttons match the wide layout and wrap without overflow on touch screens", async t => {
  const bundle = await importantUiBundle()
  const stylesheet = await postcss([tailwindcss()]).process(await readFile("app/globals.css", "utf8"), { from: "app/globals.css" })
  const theme = await readFile("components/progress-original/theme.css", "utf8")
  const browser = await chromium.launch({ channel: "chrome", headless: true })
  t.after(() => browser.close())
  const page = await browser.newPage({ viewport: { width: 1366, height: 768 } })
  await page.route("https://study.test/**", route => route.fulfill({ contentType: "text/html", body: '<div id="root"></div>' }))
  await page.goto("https://study.test/")
  await page.clock.install({ time: new Date(2026, 10, 5, 12) })
  await page.evaluate(() => {
    window.seedTasks = [{ id: "bd", text: "Base de Datos", startDate: "2026-10-17", dueDate: "2026-11-05", url: "", topics: ["u4", "u5", "u6"] }]
  })
  await page.addStyleTag({ content: stylesheet.css + theme })
  await page.addScriptTag({ content: bundle.outputFiles[0].text })
  await page.getByRole("heading", { name: "Estudio", exact: true }).waitFor()
  await page.keyboard.press("ArrowRight")
  const row = page.getByRole("group", { name: "Fila Base de Datos", exact: true })
  await row.waitFor()
  const topics = row.getByRole("button", { name: /^Tema / })
  const boxes = await topics.evaluateAll(elements => elements.map(element => { const { x, y, width, height } = element.getBoundingClientRect(); return { x, y, width, height } }))
  assert.equal(boxes.length, 3)
  assert.ok(boxes.every(box => box.height >= 72 && box.width > 100))
  assert.ok(boxes.every(box => Math.abs(box.y - boxes[0].y) < 1))
  const name = await row.getByRole("button", { name: "Base de Datos", exact: true }).boundingBox()
  assert.ok(boxes[0].x > name.x + name.width)
  assert.equal(await row.getByText("0%", { exact: true }).count(), 0)
  await mkdir("test-results", { recursive: true })
  await page.screenshot({ path: "test-results/important-topics-wide.png" })
  await page.setViewportSize({ width: 390, height: 844 })
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
  const mobile = await topics.evaluateAll(elements => elements.map(element => { const { y, height } = element.getBoundingClientRect(); return { y, height } }))
  assert.ok(mobile[2].y > mobile[0].y)
  assert.ok(mobile.every(box => box.height >= 72))
  await page.screenshot({ path: "test-results/important-topics-mobile.png" })
})
