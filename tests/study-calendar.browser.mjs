import assert from 'node:assert/strict'
import test from 'node:test'
import { build } from 'esbuild'
import { readFile } from 'node:fs/promises'
import { chromium, expect } from '@playwright/test'

test('calendar preview, drag distribution, undo, persistence, sync and uniform layout', { timeout: 90000 }, async t => {
  const bundle = await build({
    stdin: { resolveDir: process.cwd(), contents: `
      import * as Y from './pizarra-sync/packages/client-web/node_modules/yjs';
      import { Awareness } from './pizarra-sync/packages/client-web/node_modules/y-protocols/awareness';
      import { addObject, objectsMap, orderArray } from './pizarra-sync/packages/shared/src/schema';
      import { TextLayer } from './pizarra-sync/packages/client-web/src/text-layer';
      import { showCalendarCreator, commitCalendarDrop, ensureCalendarTextBlocks, reflowCalendarTextBlocks } from './pizarra-sync/packages/client-web/src/study-calendar';
      import { newStudyCalendar } from './lib/study-calendar';
      const doc = new Y.Doc(); window.doc = doc;
      const awareness = new Awareness(doc);
      window.camera = { x: 0, y: 0, scale: 1 };
      window.layer = new TextLayer({ container: document.querySelector('#board'), doc, awareness, camera: () => camera });
      window.openCreator = () => showCalendarCreator(calendar => window.created = calendar);
      window.seed = (text='Tema uno\\nTema dos\\nTema tres\\nTema cuatro') => {
        doc.transact(() => {
          for (const id of [...objectsMap(doc).keys()]) objectsMap(doc).delete(id);
          orderArray(doc).delete(0, orderArray(doc).length);
          addObject(doc, { id: 'calendar', type: 'text', x: 280, y: 30, width: 1031,
            runs: [{text:'Calendario'}], fontFamily:'Arial', fontSize:20, align:'center', authorId:'test',
            study: {kind:'calendar', calendar:{...newStudyCalendar('2026-12-01'), endDate:'2027-01-10'}} });
          addObject(doc, { id: 'source', type:'text', x:20, y:330, width:220,
            runs:[{text}], fontFamily:'Arial', fontSize:20, align:'left', authorId:'test' });
        });
      };
      window.undoManager = new Y.UndoManager([objectsMap(doc), orderArray(doc)], {captureTimeout:0});
      window.dragTo = date => {
        const cell = document.querySelector('[data-id=calendar] [data-calendar-date="'+date+'"]');
        const r = cell.getBoundingClientRect();
        layer.selectText('source'); layer.beginMove({x:30,y:340});
        layer.moveTo({x:(r.x+r.width/2-camera.x)/camera.scale,y:(r.y+70-camera.y)/camera.scale});
      };
      window.finishDrag = () => layer.endMove();
      window.drop = (date, duration) => commitCalendarDrop(doc, 'source', 'calendar', date, duration);
      window.roundtrip = () => {
        const saved = Y.encodeStateAsUpdate(doc), restored = new Y.Doc(); Y.applyUpdate(restored,saved);
        const same = JSON.stringify(objectsMap(restored).toJSON()) === JSON.stringify(objectsMap(doc).toJSON());
        restored.destroy(); return same;
      };
      window.sync = () => {
        const peer = new Y.Doc(); Y.applyUpdate(peer,Y.encodeStateAsUpdate(doc));
        const item = objectsMap(peer).get('calendar');
        const study = item.get('study'); item.set('study', {...study,calendar:{...study.calendar,weekdayColors:['#123456',...study.calendar.weekdayColors.slice(1)]}});
        Y.applyUpdate(doc,Y.encodeStateAsUpdate(peer)); peer.destroy();
      };
      window.upgradeLegacy = () => {
        doc.transact(() => {
          const map = objectsMap(doc).get('calendar'), study = map.get('study');
          for (const [id, block] of [...objectsMap(doc)]) if (block.get('study')?.kind === 'calendar-task') {
            objectsMap(doc).delete(id);
            const index = orderArray(doc).toArray().indexOf(id); if (index >= 0) orderArray(doc).delete(index,1);
          }
          map.set('study', {...study,calendar:{...study.calendar,tasks:[{id:'legacy',title:'Tarea guardada',color:'#aabbcc',startDate:'2027-01-08',duration:2}]}});
          ensureCalendarTextBlocks(doc); reflowCalendarTextBlocks(doc);
        }, 'study-migration');
      };
    ` }, bundle: true, format: 'esm', write: false, loader: { '.css': 'empty' }, define: { 'import.meta.env': '{}' },
  })
  const browser = await chromium.launch({ channel: process.env.CI ? undefined : 'chrome' }); t.after(() => browser.close())
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } })
  const errors = []; page.on('pageerror', error => errors.push(error.message))
  const css = (await Promise.all(['styles.css', 'study-calendar.css'].map(file => readFile(`pizarra-sync/packages/client-web/src/${file}`, 'utf8')))).join('\n')
  await page.clock.install({ time: new Date('2026-12-30T12:00:00-03:00') })
  await page.route('https://calendar.test/**', route => route.fulfill({
    contentType: route.request().url().endsWith('app.js') ? 'text/javascript' : 'text/html',
    body: route.request().url().endsWith('app.js') ? bundle.outputFiles[0].text :
      `<style>${css}body{margin:0}#board{position:relative;width:1440px;height:1000px}</style><div id="board"></div><script type="module" src="/app.js"></script>`,
  }))
  await page.goto('https://calendar.test/')
  await page.evaluate(() => openCreator())
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByLabel('Fecha hasta')).toHaveAttribute('min', '2026-12-31')
  await expect(dialog.locator('.study-calendar-completed.cross').first()).toHaveText('❌')
  await expect(dialog.getByRole('button', { name: 'Confirmar', exact: true })).toBeDisabled()
  await dialog.getByRole('button', { name: 'Cambiar color de Miércoles' }).click()
  await page.getByLabel('Color del día seleccionado').fill('#aabbcc')
  await page.getByLabel('Icono de completado').selectOption('check')
  await expect(dialog.locator('.study-calendar-completed.check')).toHaveCount(2)
  await page.getByLabel('Fecha hasta').fill('2027-01-10')
  await dialog.getByRole('button', { name: 'Confirmar', exact: true }).click()
  assert.equal(await page.evaluate(() => created.weekdayColors[2]), '#aabbcc')
  assert.equal(await page.evaluate(() => created.endDate), '2027-01-10')
  assert.equal(await page.evaluate(() => created.startDate), '2026-12-31')
  await page.evaluate(() => openCreator())
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)

  await page.evaluate(() => seed())
  const calendar = page.locator('[data-id="calendar"]')
  await expect(calendar.locator('.study-calendar-week')).toHaveCount(2)
  await expect(calendar.locator('[data-calendar-date="2026-12-28"] .study-calendar-completed')).toHaveCount(1)
  await expect(calendar.locator('[data-calendar-date="2026-12-30"] .study-calendar-completed')).toHaveCount(0)
  await page.evaluate(() => { undoManager.clear(); dragTo('2027-01-03') })
  await expect(calendar.locator('.calendar-drop-target')).toHaveCount(1)
  await page.evaluate(() => finishDrag())
  await page.getByRole('button', { name: 'Cancelar', exact: true }).click()
  assert.equal(await page.evaluate(() => doc.getMap('objects').get('source').get('x')), 20)
  assert.equal(await page.evaluate(() => undoManager.undoStack.length), 0)

  await page.evaluate(() => { dragTo('2027-01-03'); finishDrag() })
  await page.getByRole('button', { name: '3d', exact: true }).click()
  assert.deepEqual(errors, [])
  assert.equal(await page.evaluate(() => doc.getMap('objects').get('calendar').get('study').calendar.tasks.length), 3)
  await expect(page.getByRole('alert')).toContainText('Queda 1 línea')
  assert.equal(await page.evaluate(() => doc.getMap('objects').get('source').get('runs')[0].text), 'Tema cuatro')
  assert.equal(await page.locator('.komu-text[data-calendar-task]').count(), 4) // first task has two native segments
  await expect(calendar.locator('[data-task-id]')).toHaveCount(0)
  assert.equal(await page.evaluate(() => undoManager.undoStack.length), 1)
  assert.equal(await page.evaluate(() => roundtrip()), true)
  await page.evaluate(() => undoManager.undo())
  await expect(page.locator('.komu-text[data-calendar-task]')).toHaveCount(0)
  assert.equal(await page.evaluate(() => doc.getMap('objects').get('source').get('runs')[0].text.split('\n').length), 4)
  await page.evaluate(() => undoManager.redo())
  await expect(page.locator('.komu-text[data-calendar-task]')).toHaveCount(4)

  // Long content sets a common day size throughout the calendar, including split segments.
  await page.evaluate(() => {
    seed('Ortogonalidad y espacios vectoriales asociados a una matriz: '.repeat(12));
    drop('2027-01-03', 2);
  })
  assert.equal(await page.evaluate(() => doc.getMap('objects').has('source')), false)
  await page.evaluate(() => undoManager.undo())
  assert.equal(await page.evaluate(() => doc.getMap('objects').has('source')), true)
  await page.evaluate(() => undoManager.redo())
  const sizes = await calendar.locator('.study-calendar-day').evaluateAll(cells => cells.map(cell => ({ w: cell.getBoundingClientRect().width, h: cell.getBoundingClientRect().height })))
  assert.ok(sizes.every(size => size.w === sizes[0].w && size.h === sizes[0].h))
  assert.ok(sizes[0].h > 156)
  assert.equal(await page.locator('.komu-text[data-calendar-task]').evaluateAll(tasks => tasks.every(task => task.scrollHeight <= task.clientHeight)), true)
  const height = await calendar.evaluate(el => el.getBoundingClientRect().height)
  await page.evaluate(() => { camera.scale = .5; camera.x = 70; layer.render() })
  assert.ok(Math.abs(await calendar.evaluate(el => el.getBoundingClientRect().height) - height / 2) < 1)
  await page.evaluate(() => sync())
  await expect(calendar.locator('.study-calendar-heading > :first-child')).toHaveCSS('background-color', 'rgb(18, 52, 86)')
  // Repaint at a day boundary changes marks without changing the stored calendar or history.
  await page.evaluate(() => { camera.scale = 1; camera.x = 0; layer.render() })
  await page.clock.fastForward(7 * 86400000)
  await expect(calendar.locator('.study-calendar-week')).toHaveCount(1)
  assert.equal(await page.evaluate(() => doc.getMap('objects').get('calendar').get('study').calendar.startDate), '2026-12-01')
  await page.evaluate(() => upgradeLegacy())
  await expect(page.locator('.komu-text[data-calendar-task="legacy"]')).toHaveText('Tarea guardada')
  assert.equal(await page.evaluate(() => roundtrip()), true)
  assert.deepEqual(errors, [])
})
