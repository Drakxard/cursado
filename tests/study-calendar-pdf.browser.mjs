import assert from 'node:assert/strict'
import test from 'node:test'
import { build } from 'esbuild'
import { chromium } from '@playwright/test'
import { readFile } from 'node:fs/promises'

test('calendar PDFs attach to days and tasks, survive sync, and undo independently', { timeout: 60000 }, async t => {
  const bundle = await build({ stdin: { resolveDir: process.cwd(), contents: `
    import * as Y from './pizarra-sync/packages/client-web/node_modules/yjs';
    import { addObject, objectsMap } from './pizarra-sync/packages/shared/src/schema';
    import { paintCalendar, ensureCalendarTextBlocks, reflowCalendarTextBlocks } from './pizarra-sync/packages/client-web/src/study-calendar';
    import { attachCalendarPdf, calendarPdfReference, calendarPdfTargetAt, installCalendarPdfClicks } from './pizarra-sync/packages/client-web/src/study-calendar-pdf';
    import { newStudyCalendar, retimeCalendarTask } from './lib/study-calendar';
    window.run = () => {
      const doc = new Y.Doc();
      addObject(doc, {id:'calendar',type:'text',x:0,y:0,width:1031,runs:[{text:'Calendario'}],fontFamily:'Arial',fontSize:20,align:'center',authorId:'test',
        study:{kind:'calendar',calendar:{...newStudyCalendar('2027-01-01'),endDate:'2027-01-31',tasks:[{id:'task',title:'Tema',startDate:'2027-01-04',duration:2,color:'#fff'}]}}});
      ensureCalendarTextBlocks(doc);
      const map = objectsMap(doc).get('calendar');
      const undo = new Y.UndoManager(objectsMap(doc), {captureTimeout:0});
      const pdf = {materialId:1,subjectId:'subject',fileName:'Teoria.pdf',workspaceFileId:null};
      const day = {calendarId:'calendar',date:'2027-01-05'}, task = {calendarId:'calendar',taskId:'task'};
      const results = [];
      results.push(attachCalendarPdf(doc,day,pdf));
      results.push(attachCalendarPdf(doc,task,{...pdf,materialId:2,fileName:'Practica.pdf'}));
      undo.undo(); results.push(calendarPdfReference(doc,task) === null && calendarPdfReference(doc,day)?.materialId === 1);
      undo.redo(); results.push(calendarPdfReference(doc,task)?.materialId === 2);
      const study = map.get('study'); map.set('study',{...study,calendar:retimeCalendarTask(study.calendar,'task',5)});
      reflowCalendarTextBlocks(doc);
      const peer = new Y.Doc(); Y.applyUpdate(peer,Y.encodeStateAsUpdate(doc));
      results.push(calendarPdfReference(peer,task)?.materialId === 2 && calendarPdfReference(peer,day)?.materialId === 1);
      const taskId = map.get('study').calendar.tasks[0].blockIds[0];
      results.push(objectsMap(doc).get(taskId).get('study').reference.materialId === 2);
      const host = document.getElementById('calendar'); host.dataset.study = 'calendar'; host.dataset.id = 'calendar';
      paintCalendar(host,map.get('study').calendar,1031,'2027-01-01');
      const cell = host.querySelector('[data-calendar-date="2027-01-05"]'), rect = cell.getBoundingClientRect();
      results.push(calendarPdfTargetAt(doc,'calendar',rect.x+10,rect.y+10)?.date === day.date);
      results.push(calendarPdfTargetAt(doc,taskId,rect.x+10,rect.y+10)?.taskId === 'task');
      results.push(cell.title.includes('Teoria.pdf') && cell.textContent.includes('Teoria.pdf'));
      results.push(!attachCalendarPdf(doc,{...day,date:'2027-01-99'},pdf));
      results.push(!attachCalendarPdf(doc,{...day,date:'2026-12-01'},pdf));
      map.set('locked',true); results.push(!attachCalendarPdf(doc,task,pdf));
      map.set('locked',false); objectsMap(doc).get(taskId).set('locked',true); results.push(!attachCalendarPdf(doc,task,pdf));
      window.opens = []; window.hit = 'calendar'; window.taskId = taskId;
      window.dispose = installCalendarPdfClicks(doc, () => window.hit, reference => opens.push(reference.materialId));
      return results;
    };
  ` }, bundle: true, format: 'esm', write: false, loader: { '.css': 'empty' }, define: { 'import.meta.env': '{}' } })
  const browser = await chromium.launch({ channel: process.env.CI ? undefined : 'chrome' })
  t.after(() => browser.close())
  const page = await browser.newPage()
  await page.setContent('<div id="calendar"></div>')
  await page.addStyleTag({ content: await readFile('pizarra-sync/packages/client-web/src/study-calendar.css', 'utf8') })
  await page.addScriptTag({ type: 'module', content: bundle.outputFiles[0].text })
  await page.waitForFunction(() => !!window.run)
  const results = await page.evaluate(() => run())
  assert.deepEqual(results, Array(13).fill(true))
  const cell = page.locator('[data-calendar-date="2027-01-05"]')
  await cell.click()
  assert.deepEqual(await page.evaluate(() => opens), [1])
  await page.evaluate(() => { hit = taskId })
  await cell.click()
  assert.deepEqual(await page.evaluate(() => opens), [1, 2])
  const rect = await cell.boundingBox(), x = rect.x + 15, y = rect.y + 15
  await page.mouse.move(x, y); await page.mouse.down()
  await page.mouse.move(x + 25, y); await page.mouse.move(x, y); await page.mouse.up()
  assert.deepEqual(await page.evaluate(() => opens), [1, 2], 'dragging must not open a PDF')
  await page.evaluate(() => { hit = null })
  await cell.click()
  assert.deepEqual(await page.evaluate(() => opens), [1, 2], 'drawing and panning must not open a PDF')
  await page.evaluate(() => { hit = taskId })
  await page.evaluate(() => dispose())
  await cell.click()
  assert.deepEqual(await page.evaluate(() => opens), [1, 2], 'disposed boards must release their listeners')
})
