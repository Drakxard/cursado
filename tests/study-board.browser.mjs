import assert from 'node:assert/strict'
import test from 'node:test'
import { build } from 'esbuild'
import { chromium, expect } from '@playwright/test'
import { mkdir, readFile } from 'node:fs/promises'
import path from 'node:path'

// Uses the existing local Vite + Worker stack; no Next production build is needed.
const origin = process.env.STUDY_TEST_ORIGIN || 'http://127.0.0.1:5173'
const bundle = await build({ stdin: { resolveDir: process.cwd(), contents: `
  import {createRoot} from 'react-dom/client';
  import {TopicBoardOverlay} from './components/topic-board-overlay';
  import {StudyBoardNavigationContext} from './components/study-board-navigation';
  import {StudyImportantTasks} from './components/study-important-tasks';
  import {ImportantBoardAssignment} from './components/important-board-assignment';
  import ImportantProgressView from './components/important-progress-view';
  import {NativeWorkspaceProvider} from './components/local-workspace-provider';
  import {HomeChoices} from './components/home-choices';
  import {persistWorkspaceHandle} from './lib/local-workspace-client';
  import {cooperationState} from './lib/client/cooperation';
  const fs=await navigator.storage.getDirectory();
  const dir=await(await fs.getDirectoryHandle('progreso',{create:true})).getDirectoryHandle('pizarras',{create:true});
  const root=createRoot(document.getElementById('root'));
  window.assignmentFixture=()=>root.render(<NativeWorkspaceProvider rootHandle={fs}><StudyBoardNavigationContext.Provider value={reference=>{window.delegatedBoard=reference}}><button onClick={()=>{window.containerOpened=true}}><ImportantBoardAssignment board={{boardId:'local:important-container-existing',name:'SYN Contenedor',topic:{cooperationSubjectId:'syn',cooperationWeekNumber:12}}}><span>Pizarra contenedor</span></ImportantBoardAssignment></button><ImportantProgressView active onBack={()=>{}} /></StudyBoardNavigationContext.Provider></NativeWorkspaceProvider>);
  const persistentStudy=children=><NativeWorkspaceProvider rootHandle={fs}><StudyImportantTasks>{children}</StudyImportantTasks></NativeWorkspaceProvider>;
  window.openNamedBoard=(id,week)=>root.render(persistentStudy(<TopicBoardOverlay key={id} boardId={id} name="Base de Datos · temas" cooperationWeekNumber={week} rootHandle={fs} onClose={()=>root.render(persistentStudy(<button onClick={()=>window.openPersistentBoard()}>Abrir pizarra</button>))}/>));
  window.openPersistentBoard=()=>window.openNamedBoard('route-first',4);
  window.rememberFolder=()=>persistWorkspaceHandle(fs);
  window.openLauncher=()=>root.render(<HomeChoices/>);
  window.openPagesBoard=()=>root.render(<TopicBoardOverlay boardId="pages-regression" name="Pages regression" rootHandle={fs} onClose={()=>root.render(null)} />);
  window.delegateBoard=()=>root.render(<StudyBoardNavigationContext.Provider value={reference=>{window.delegatedBoard=reference}}><TopicBoardOverlay boardId="target" name="Destino" rootHandle={fs} onClose={()=>{}} /></StudyBoardNavigationContext.Provider>);
  window.read=async path=>{let directory=fs;const parts=path.split('/');for(const part of parts.slice(0,-1))directory=await directory.getDirectoryHandle(part);return JSON.parse(await(await(await directory.getFileHandle(parts.at(-1))).getFile()).text())};
  window.openBoard=id=>root.render(<TopicBoardOverlay key={id} boardId={id} name={id} rootHandle={fs} pdfReferences={[{materialId:1,subjectId:'subject',fileName:'Uno.pdf',workspaceFileId:'workspace://teoria/uno.pdf'},{materialId:2,subjectId:'subject',fileName:'Dos.pdf',workspaceFileId:'workspace://teoria/dos.pdf'}]} onClose={()=>{window.boardClosed=true;root.render(<button onClick={()=>window.openBoard(id)}>Reabrir</button>)}}/>);
  window.openCooperativeBoard=({sphereId,owner})=>{
    const subjectId=owner?'algebra':'coop-'+sphereId;
    cooperationState().mirrors[sphereId]={binding:{id:sphereId,groupId:'group',subjectId,storageKey:owner?'Algebra':'Cooperativo',sourceId:'algebra',sourceKey:'Algebra',name:'Álgebra',color:'#123456',owner},baseline:{seq:0,resources:{},conflicts:[]}};
    const id='study-cooperative'+(owner?'':'-'+sphereId.slice(0,8));
    root.render(<TopicBoardOverlay key={id} boardId={id} cooperationSubjectId={subjectId} name="Contenedor cooperativo" rootHandle={fs} onClose={()=>root.render(null)} />);
  };
  const taskWriter=await(await(await fs.getDirectoryHandle('progreso')).getFileHandle('importantes.json',{create:true})).createWritable();await taskWriter.write(JSON.stringify({version:1,tasks:[{id:'task',text:'Examen',startDate:'2026-01-01',dueDate:'2099-12-31',url:'',topics:[]}]}));await taskWriter.close();
  for(const id of ['first','second','image','target','upload-failure','review']){
    let present=false;try{await dir.getFileHandle(id+'.json');present=true}catch{}
    if(present)continue;
    const content={camera:{x:0,y:0,zoom:1},strokes:[{id:'s',points:[{x:80,y:90},{x:260,y:90}],width:3,color:'#ff0000'}],texts:[{id:'t',x:90,y:140,text:'Texto '+id,color:'#000000',fontSize:24}],media:[],shapes:[],tables:[],graphs:[],videos:[]};
    const assets={};
    if(id==='review')content.shapes.push(
      {id:'marker',kind:'circle',visualType:'review-marker',x:100,y:200,width:56,height:56,color:'#202020',strokeWidth:3.5,reviewView:{center:{x:500,y:400},zoom:1}},
      {id:'countdown',kind:'rectangle',visualType:'important-countdown',x:400,y:200,width:140,height:64,importantTaskId:'task',label:'Examen'},
      {id:'shape',kind:'rectangle',x:600,y:200,width:120,height:80,color:'#000',strokeWidth:2,label:'Figura'}
    );
    if(id==='image'){content.media.push({id:'i',kind:'image',assetId:'asset',x:90,y:210,width:100,height:100});assets.asset='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='}
    if(id==='upload-failure'){for(let i=0;i<3;i++){content.media.push({id:'image-'+i,kind:'image',assetId:'asset-'+i,x:90+i*120,y:210,width:100,height:100});assets['asset-'+i]='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='}}
    const writer=await(await dir.getFileHandle(id+'.json',{create:true})).createWritable();await writer.write(JSON.stringify({version:1,boardId:id,name:id,content,assets}));await writer.close();
  }
  if(location.pathname==='/')window.openLauncher();
  else if(new URLSearchParams(location.search).has('persist')||location.pathname==='/estudio'||location.pathname==='/imp'||location.pathname.startsWith('/pizarra/'))root.render(persistentStudy(<button onClick={()=>window.openPersistentBoard()}>Abrir pizarra</button>));
  else if(!new URLSearchParams(location.search).has('defer'))window.openBoard(new URLSearchParams(location.search).get('board')||'first');
`, loader: 'tsx' }, loader: { '.css': 'empty', '.module.css': 'empty' }, jsx: 'automatic', bundle: true, format: 'esm', write: false })

async function fixture(context) {
  await context.grantPermissions(['local-network-access'])
  await context.addInitScript(() => { localStorage.setItem('komuboard-identity-nudged', '1'); window.__komuboardAutoFit = false; window.debugEvents=[];addEventListener('message',event=>{if(event.data?.type)window.debugEvents.push(event.data.type)});addEventListener('keydown',event=>window.debugEvents.push('key:'+event.key),true) })
  await context.addInitScript(() => {
    window.YT = { Player: class {
      constructor(element, options) { this.position = 0; this.state = 2; this.options = options; this.frame = document.createElement('iframe'); this.frame.dataset.youtubeTest = 'true'; element.append(this.frame); queueMicrotask(() => options.events.onReady()) }
      playVideo() { this.state = 1; this.options.events.onStateChange({ data: 1 }) }
      pauseVideo() { this.state = 2; this.options.events.onStateChange({ data: 2 }) }
      seekTo(value) { this.position = value }
      getCurrentTime() { return this.position }
      getPlayerState() { return this.state }
      destroy() { this.frame.remove() }
    } }
  })
  await context.route('**/study-fixture**', route => route.fulfill({ contentType: 'text/html', body: `<style>body{margin:0}.fixed{position:fixed}.inset-0{inset:0}.inset-8{inset:32px}.flex-1{flex:1}.overflow-auto{overflow:auto}.absolute{position:absolute}.relative{position:relative}.flex{display:flex}.h-full{height:100%}.w-full{width:100%}.w-1\\/2{width:50%}.top-3{top:12px}.left-0{left:0}.left-3{left:12px}.left-12{left:48px}.h-11{height:44px}.w-11{width:44px}.right-4{right:16px}.bottom-4{bottom:16px}.bottom-3{bottom:12px}.bottom-16{bottom:64px}.left-16{left:64px}.z-20{z-index:20}.z-30{z-index:30}.z-40{z-index:40}.z-50{z-index:50}.flex-col{flex-direction:column}.bg-white{background:white}iframe{border:0}button{cursor:pointer} [inert]{pointer-events:none}</style><div id="root"></div><script type="module" src="/study-parent.js"></script>` }))
  await context.route('**/study-parent.js', route => route.fulfill({ contentType: 'text/javascript', body: bundle.outputFiles[0].text }))
  await context.route('**/pizarra/api/excel/import', route => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ sheets: [{ name: 'Hoja importada', cells: [[{ input: '=2+3' }]], truncated: false }] }) }))
  await context.route('**/study-board/index.html?**', async route => {
    if (process.env.STUDY_TEST_BUILT === '1') {
      await route.fulfill({ contentType: 'text/html', body: await readFile('public/study-board/index.html', 'utf8') }); return
    }
    const response = await route.fetch({ url: origin + '/' }); await route.fulfill({ response })
  })
  if (process.env.STUDY_TEST_BUILT === '1') await context.route('**/study-board/assets/**', async route => {
    const root = path.resolve('public/study-board/assets'), file = path.resolve(root, path.basename(new URL(route.request().url()).pathname))
    await route.fulfill({ path: file })
  })
  await context.route('**/biblioteca/pizarra?**', route => {
    const url = new URL(route.request().url()), reader = url.searchParams.get('mode') === 'reader'
    return route.fulfill({ contentType: 'text/html', body: `<p>${reader ? 'PDF de prueba' : 'Inicio de Estudio'}</p><script>
      window.visibility=[];const params=new URLSearchParams(location.search),session=params.get('session'),boardId=params.get('boardId');
      const send=(type,data={})=>parent.postMessage({type,session,boardId,...data},location.origin);
      window.pinAt=(hash,anchor)=>send('board-library:pin-position',{nodeId:window.context.nodeId,pdfId:window.context.pdfId,hash,anchor});
      addEventListener('message',event=>{if(event.source!==parent||event.origin!==location.origin)return;
        if(['board-library:init','board-library:reader-open'].includes(event.data.type)){window.context=event.data;window.reference=event.data.reference||window.reference;if(event.data.readingPosition)window.restoreHidden=frameElement.parentElement.getAttribute('aria-hidden');if(window.reference)setTimeout(()=>send('board-library:reader-rendered',{requestId:event.data.requestId}),200);}
        if(event.data.type==='board-library:reader-context')window.context=event.data;
        if(event.data.type==='board-library:reader-visibility')window.visibility.push(event.data.visible)});
      addEventListener('keydown',event=>{if(['Escape','<'].includes(event.key))send('board-library:reader-closed')});send('board-library:ready');
      </script>` })
  })
}
function onePagePdf() {
  const objects = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>', '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 120 160] /Contents 4 0 R >>', '<< /Length 0 >>\nstream\n\nendstream']
  let pdf = '%PDF-1.4\n'; const offsets = [0]
  objects.forEach((object, index) => { offsets.push(Buffer.byteLength(pdf)); pdf += `${index + 1} 0 obj\n${object}\nendobj\n` })
  const xref = Buffer.byteLength(pdf); pdf += `xref\n0 5\n0000000000 65535 f \n${offsets.slice(1).map(offset => String(offset).padStart(10, '0') + ' 00000 n \n').join('')}trailer\n<< /Size 5 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`
  return Buffer.from(pdf)
}
const engine = page => page.frames().find(frame => frame.url().includes('/study-board/index.html'))

test('calendar add menu creates a preview and real pointer scheduling supports Ctrl+Z and reopening', { timeout: 90000 }, async t => {
  const browser = await chromium.launch({ channel: process.env.CI ? undefined : 'chrome' }); t.after(() => browser.close())
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } }); await fixture(context)
  const page = await context.newPage(), errors = []; page.on('pageerror', error => errors.push(error.message))
  await page.clock.install({ time: new Date('2026-12-30T15:00:00Z') })
  await page.goto(origin + '/study-fixture?board=calendar-flow'); await loaded(page)
  let frame = engine(page)
  await frame.locator('.study-plus').click()
  await page.getByRole('button', { name: 'Calendario', exact: true }).click()
  await expect(frame.getByRole('dialog', { name: 'Toca para editar' })).toBeVisible()
  await frame.getByLabel('Fecha hasta').fill('2027-01-10')
  await mkdir('test-results/study-calendar', { recursive: true })
  await page.screenshot({ path: 'test-results/study-calendar/preview.png' })
  await frame.getByRole('button', { name: 'Confirmar', exact: true }).click()
  const calendarId = await frame.evaluate(() => [...window.__komuboard.doc.getMap('objects')].find(([, map]) => map.get('study')?.kind === 'calendar')[0])
  await frame.evaluate(calendarId => {
    const { doc, canvas } = window.__komuboard, objects = doc.getMap('objects'), source = new objects.constructor()
    canvas.setTool('select'); canvas.restoreStudyView({ x: 0, y: 0, zoom: 1 })
    doc.transact(() => {
      objects.get(calendarId).set('x', 280); objects.get(calendarId).set('y', 90)
      for (const [key, value] of Object.entries({ id: 'calendar-source', type: 'text', x: 25, y: 400, width: 220,
        runs: [{ text: 'Repaso de bases\nEspacios vectoriales\nOrtogonalidad\nTransformación lineal' }], fontFamily: 'Arial', fontSize: 20, align: 'left', authorId: 'test' })) source.set(key, value)
      objects.set('calendar-source', source); doc.getArray('order').push(['calendar-source'])
    })
    canvas.clearSelection(); canvas.undoManager.clear()
  }, calendarId)
  const source = frame.locator('.komu-text[data-id="calendar-source"]'), cell = frame.locator(`[data-id="${calendarId}"] [data-calendar-date="2027-01-03"]`)
  const from = await source.boundingBox(), to = await cell.boundingBox()
  await page.mouse.move(from.x + 25, from.y + 15); await page.mouse.down()
  await page.mouse.move(to.x + to.width / 2, to.y + 65, { steps: 10 })
  await expect(frame.locator('.calendar-drop-target')).toHaveCount(1)
  await expect(frame.locator('.study-calendar-day.calendar-drop-target')).toHaveCount(0)
  await page.mouse.up()
  await expect(frame.getByRole('toolbar', { name: 'Distribuir temas' })).toBeVisible()
  await expect(frame.locator('.study-calendar-backdrop')).toHaveCount(0)
  await frame.getByRole('button', { name: '3d', exact: true }).click()
  assert.ok((await frame.getByRole('toolbar',{name:'Distribuir temas'}).boundingBox()).height<80)
  await page.screenshot({path:'test-results/study-calendar/scheduling-compact.png'})
  await frame.getByRole('button', { name: 'Empezar el 2027-01-03', exact: true }).click()
  await expect(frame.getByRole('alert')).toContainText('Queda 1 línea')
  const tasks = () => frame.evaluate(id => window.__komuboard.doc.getMap('objects').get(id).get('study').calendar.tasks, calendarId)
  assert.equal((await tasks()).length, 3)
  const insertion = await tasks(), insertionId = insertion[0].insertionId
  assert.ok(insertionId && insertion.every(task => task.insertionId === insertionId && task.color === insertion[0].color))
  await expect(source).toHaveText('Transformación lineal')
  await frame.locator('body').press('Control+z')
  assert.equal((await tasks()).length, 0)
  await expect(source).toContainText('Repaso de bases')
  assert.equal(await frame.evaluate(() => window.__komuboard.doc.getMap('objects').get('calendar-source').get('x')), 25)
  await frame.locator('body').press('Control+Shift+z')
  assert.equal((await tasks()).length, 3)
  await frame.getByRole('button', { name: 'Cerrar', exact: true }).click()
  const firstTask = (await tasks())[0], firstId = firstTask.blockIds[0]
  const native = () => frame.locator(`.komu-text[data-id="${firstId}"]`)
  await expect(native()).toHaveAttribute('data-study', 'calendar-task')
  await expect(frame.locator(`[data-id="${calendarId}"] .study-calendar-task`)).toHaveCount(0)
  let bounds = await native().boundingBox()
  await page.mouse.dblclick(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2)
  const editable = frame.locator('.komu-text-editor [contenteditable="true"]')
  await expect(editable).toBeVisible()
  await editable.fill('Repaso corregido')
  await editable.press('Control+Enter')
  const blockValues = () => frame.evaluate(ids => ids.map(id => window.__komuboard.doc.getMap('objects').get(id)?.toJSON()), firstTask.blockIds)
  assert.ok((await blockValues()).every(block => block.runs.map(run => run.text).join('') === 'Repaso corregido'))
  assert.equal((await tasks())[0].title, 'Repaso corregido')
  assert.ok((await tasks()).every(task => task.insertionId === insertionId && task.color === insertion[0].color))
  await frame.locator('body').press('Control+z')
  assert.equal((await tasks())[0].title, 'Repaso de bases')
  assert.ok((await blockValues()).every(block => block.runs.map(run => run.text).join('') === 'Repaso de bases'))
  await frame.locator('body').press('Control+Shift+z')
  assert.equal((await tasks())[0].title, 'Repaso corregido')
  // Formatting is the native text style and remains one undo step, including reflow.
  await frame.evaluate(id => window.__komuboard.doc.getMap('objects').get(id).set('fontSize', 32), firstId)
  assert.ok((await blockValues()).every(block => block.fontSize === 32))
  await frame.locator('body').press('Control+z')
  assert.ok((await blockValues()).every(block => block.fontSize === 20))
  // Deleting one representation removes the logical task; undo restores every segment.
  await frame.evaluate(id => window.__komuboard.canvas.selectById(id), firstId)
  await frame.locator('body').press('Delete')
  assert.equal((await tasks()).length, 2)
  assert.ok((await blockValues()).every(block => !block))
  await frame.locator('body').press('Control+z')
  assert.equal((await tasks()).length, 3)
  assert.ok((await blockValues()).every(Boolean))
  const beforeMove = await blockValues()
  await frame.evaluate(id => {
    const { canvas } = window.__komuboard
    canvas.selectById(id); canvas.textLayer.beginMove({ x: 280, y: 90 });
    canvas.textLayer.moveTo({ x: 310, y: 105 }); canvas.textLayer.endMove()
  }, calendarId)
  assert.ok((await blockValues()).every((block, index) => Math.abs(block.x - beforeMove[index].x - 30) < .01 && Math.abs(block.y - beforeMove[index].y - 15) < .01))
  await frame.locator('body').press('Control+z')
  assert.ok((await blockValues()).every((block, index) => Math.abs(block.x - beforeMove[index].x) < .01))
  const initialWidth = beforeMove[0].width
  await frame.evaluate(({ id, width }) => window.__komuboard.doc.getMap('objects').get(id).set('width', width + 24), { id: firstId, width: initialWidth })
  assert.ok(Math.abs((await blockValues())[0].width - initialWidth - 24) < .01)
  const dayWidths = await frame.locator(`[data-id="${calendarId}"] .study-calendar-day`).evaluateAll(days => days.map(day => day.getBoundingClientRect().width))
  assert.ok(dayWidths.every(width => Math.abs(width - dayWidths[0]) < .01))
  await frame.locator('body').press('Control+z')
  assert.ok(Math.abs((await blockValues())[0].width - initialWidth) < .01)
  await frame.evaluate(id => window.__komuboard.canvas.selectById(id), calendarId)
  await frame.locator('body').press('Delete')
  assert.ok((await blockValues()).every(block => !block))
  await frame.locator('body').press('Control+z')
  assert.ok((await blockValues()).every(Boolean))
  const divider = frame.getByRole('separator', { name: 'Ancho de Lunes', exact: true })
  const handle = await divider.boundingBox()
  const originalColumns = await frame.evaluate(id => window.__komuboard.doc.getMap('objects').get(id).get('study').calendar.weekdayWidths, calendarId)
  await page.mouse.move(handle.x + handle.width / 2, handle.y + 20); await page.mouse.down()
  await page.mouse.move(handle.x + handle.width / 2 + 50, handle.y + 20, { steps: 8 }); await page.mouse.up()
  const savedColumns = await frame.evaluate(id => window.__komuboard.doc.getMap('objects').get(id).get('study').calendar.weekdayWidths, calendarId)
  assert.ok(savedColumns.every(width => width === savedColumns[0]))
  await frame.locator('body').press('Control+z')
  assert.deepEqual(await frame.evaluate(id => window.__komuboard.doc.getMap('objects').get(id).get('study').calendar.weekdayWidths, calendarId), originalColumns)
  await frame.locator('body').press('Control+Shift+z')
  assert.deepEqual(await frame.evaluate(id => window.__komuboard.doc.getMap('objects').get(id).get('study').calendar.weekdayWidths, calendarId), savedColumns)
  await page.screenshot({ path: 'test-results/study-calendar/calendar.png' })
  await page.getByRole('button', { name: 'Volver a Estudio', exact: true }).click()
  await expect(page.locator('iframe')).toHaveCount(0)
  await page.evaluate(() => window.openBoard('calendar-flow')); await loaded(page)
  frame = engine(page)
  assert.equal((await tasks()).length, 3)
  assert.equal((await tasks())[0].title, 'Repaso corregido')
  assert.ok((await blockValues()).every(block => block.runs.map(run => run.text).join('') === 'Repaso corregido'))
  await expect(frame.locator(`[data-id="${calendarId}"] .study-calendar-week`)).toHaveCount(2)
  assert.deepEqual(await frame.evaluate(id => window.__komuboard.doc.getMap('objects').get(id).get('study').calendar.weekdayWidths, calendarId), savedColumns)
  assert.deepEqual(errors, [])
})

test('calendar groups retime live, share colors, and keep deletion on the shifted task', { timeout: 90000 }, async t => {
  const { page, errors } = await pageRegression(t, 'calendar-group-edit')
  await page.clock.install({ time: new Date('2026-12-30T15:00:00Z') })
  await page.goto(origin + '/study-fixture?board=calendar-group-edit'); await loaded(page)
  let frame = engine(page)
  await frame.evaluate(() => {
    const {doc,canvas}=window.__komuboard, objects=doc.getMap('objects'), map=new objects.constructor()
    const calendar={startDate:'2026-12-31',endDate:'2027-01-20',weekdayColors:['#61d36b','#dfccfc','#f9bfeb','#ffe1c5','#fac6c2','#b3b3b3','#747474'],completionIcon:'cross',tasks:[
      {id:'a',title:'Primer tema',startDate:'2027-01-03',duration:2,color:'#deebff',insertionId:'group-one'},
      {id:'b',title:'Segundo tema',startDate:'2027-01-05',duration:2,color:'#deebff',insertionId:'group-one'},
      {id:'c',title:'Tercer tema',startDate:'2027-01-07',duration:1,color:'#deebff',insertionId:'group-one'},
      {id:'other',title:'Otro grupo',startDate:'2027-01-05',duration:1,color:'#d5f1df',insertionId:'group-two'},
    ]}
    doc.transact(()=>{
      for(const [key,value] of Object.entries({id:'calendar-group',type:'text',x:280,y:90,width:1031,runs:[{text:'Calendario'}],fontFamily:'Arial',fontSize:20,align:'center',authorId:'test',study:{kind:'calendar',calendar}}))map.set(key,value)
      objects.set('calendar-group',map);doc.getArray('order').push(['calendar-group'])
    })
    canvas.setTool('select');canvas.restoreStudyView({x:0,y:0,zoom:1});canvas.undoManager.clear()
  })
  const tasks = () => frame.evaluate(() => window.__komuboard.doc.getMap('objects').get('calendar-group').get('study').calendar.tasks)
  const select = id => frame.evaluate(id => { const {doc,canvas}=window.__komuboard;canvas.selectById(doc.getMap('objects').get('calendar-group').get('study').calendar.tasks.find(task=>task.id===id).blockIds[0]) }, id)
  const selectedTask = () => frame.evaluate(() => { const {doc,canvas}=window.__komuboard;return canvas.textLayer.selectedIds().map(id=>doc.getMap('objects').get(id)?.get('study')?.taskId) })
  await select('a')
  await frame.getByRole('button',{name:'Extender un día',exact:true}).click()
  assert.deepEqual((await tasks()).map(task=>[task.id,task.startDate,task.duration]), [['a','2027-01-03',3],['b','2027-01-06',2],['c','2027-01-08',1],['other','2027-01-05',1]])
  const slider=frame.getByRole('slider',{name:'Duración en días'}), from=await slider.boundingBox()
  const target=await frame.locator('[data-calendar-date="2027-01-08"]').boundingBox()
  await page.mouse.move(from.x+from.width/2,from.y+from.height/2);await page.mouse.down()
  await page.mouse.move(target.x+target.width-3,target.y+70,{steps:8})
  await expect(frame.locator('.study-calendar-task-duration span')).toHaveText('6 días')
  assert.equal((await tasks())[0].duration,3)
  await expect(frame.locator('.study-calendar-task[data-task-id="b"]')).toHaveCount(1)
  await page.keyboard.press('Escape');await page.mouse.up()
  assert.equal((await tasks())[0].duration,3)
  await expect(frame.locator('.study-calendar-task-duration span')).toHaveText('3 días')
  const retry=await slider.boundingBox()
  await page.mouse.move(retry.x+retry.width/2,retry.y+retry.height/2);await page.mouse.down()
  await page.mouse.move(target.x+target.width-3,target.y+70,{steps:8})
  await page.mouse.up()
  assert.deepEqual((await tasks()).map(task=>[task.id,task.startDate,task.duration]), [['a','2027-01-03',6],['b','2027-01-09',2],['c','2027-01-11',1],['other','2027-01-05',1]])
  assert.ok((await tasks())[2].blockIds.some(id=>id.endsWith('2027-01-11')))
  await frame.locator('body').press('Control+z');assert.equal((await tasks())[0].duration,3)
  await frame.locator('body').press('Control+Shift+z');assert.equal((await tasks())[0].duration,6)

  await select('b')
  await frame.locator('.ctb-fill').click()
  await frame.locator('.ctb-color-pop button[data-color="#facc15"]').click()
  assert.ok((await tasks()).filter(task=>task.insertionId==='group-one').every(task=>task.color==='#facc15'))
  assert.equal((await tasks()).find(task=>task.id==='other').color,'#d5f1df')
  assert.equal(await frame.evaluate(()=>{const objects=window.__komuboard.doc.getMap('objects');return objects.get('calendar-group').get('study').calendar.tasks.every(task=>task.blockIds.every(id=>objects.get(id).get('bg')===task.color))}),true)
  await frame.locator('body').press('Control+z')
  assert.ok((await tasks()).filter(task=>task.insertionId==='group-one').every(task=>task.color==='#deebff'))
  await frame.locator('body').press('Control+Shift+z')

  // Reopened calendars from before insertion IDs still recolor as one group,
  // including a member that was previously recolored on its own.
  await frame.evaluate(()=>{
    const {doc,canvas}=window.__komuboard,objects=doc.getMap('objects'),host=objects.get('calendar-group'),study=host.get('study')
    doc.transact(()=>{
      const tasks=study.calendar.tasks.map(task=>{
        if(task.id==='other')return task
        const {insertionId,...legacy}=task
        if(task.id==='b'){
          for(const id of task.blockIds)objects.get(id).set('bg','#2563eb')
          return {...legacy,color:'#2563eb'}
        }
        return legacy
      })
      host.set('study',{...study,calendar:{...study.calendar,tasks}})
    },'legacy-fixture')
    canvas.undoManager.clear()
  })
  await select('b');await frame.locator('.ctb-fill').click()
  await frame.locator('.ctb-color-pop button[data-color="#facc15"]').click()
  const recovered=(await tasks()).filter(task=>task.id!=='other')
  assert.ok(recovered.every(task=>task.insertionId===recovered[0].insertionId&&task.color==='#facc15'))
  assert.ok(recovered[0].insertionId)
  assert.equal((await tasks()).find(task=>task.id==='other').color,'#d5f1df')
  assert.equal(await frame.evaluate(()=>{const objects=window.__komuboard.doc.getMap('objects');return objects.get('calendar-group').get('study').calendar.tasks.every(task=>task.blockIds.every(id=>objects.get(id).get('bg')===task.color))}),true)
  await frame.locator('body').press('Control+z')
  assert.equal((await tasks()).find(task=>task.id==='b').color,'#2563eb')
  assert.ok((await tasks()).filter(task=>task.id!=='other').every(task=>!task.insertionId))
  await frame.locator('body').press('Control+Shift+z')

  await select('a');await frame.locator('body').focus();await page.keyboard.down('Delete')
  assert.deepEqual((await tasks()).map(task=>[task.id,task.startDate]),[['b','2027-01-03'],['c','2027-01-05'],['other','2027-01-05']])
  assert.deepEqual(await selectedTask(),['b'])
  await page.keyboard.down('Delete')
  assert.deepEqual(await selectedTask(),['c']);assert.equal((await tasks())[0].startDate,'2027-01-03')
  await page.keyboard.down('Delete');await page.keyboard.down('Delete');await page.keyboard.up('Delete')
  assert.deepEqual((await tasks()).map(task=>task.id),['other']);assert.deepEqual(await selectedTask(),[])
  await frame.locator('body').press('Control+z');await frame.locator('body').press('Control+z');await frame.locator('body').press('Control+z')
  assert.equal((await tasks()).length,4);assert.equal((await tasks())[0].duration,6)

  const monday=frame.locator('[data-id="calendar-group"] .study-calendar-heading [data-weekday="0"]')
  let rect=await monday.boundingBox();await page.mouse.dblclick(rect.x+rect.width/2,rect.y+15)
  const colors=frame.getByRole('dialog',{name:'Color de Lunes',exact:true})
  await expect(colors).toBeVisible();await expect(frame.getByRole('dialog',{name:'Toca para editar'})).toHaveCount(0)
  await colors.getByRole('button',{name:'Usar #cff1ef',exact:true}).click()
  await expect(monday).toHaveCSS('background-color','rgb(207, 241, 239)')
  rect=await frame.locator('[data-calendar-date="2027-01-18"]').boundingBox()
  await page.mouse.dblclick(rect.x+rect.width/2,rect.y+110)
  await expect(colors).toBeVisible();await colors.getByLabel('Color personalizado del día').fill('#123456')
  await expect(monday).toHaveCSS('background-color','rgb(18, 52, 86)')
  await page.keyboard.press('Escape');await expect(colors).toHaveCount(0)
  const saved=await tasks()
  await page.getByRole('button',{name:'Volver a Estudio',exact:true}).click();await expect(page.locator('iframe')).toHaveCount(0)
  await page.evaluate(()=>window.openBoard('calendar-group-edit'));await loaded(page);frame=engine(page)
  assert.deepEqual(await tasks(),saved)
  await expect(frame.locator('[data-id="calendar-group"] .study-calendar-heading [data-weekday="0"]')).toHaveCSS('background-color','rgb(18, 52, 86)')
  assert.deepEqual(errors,[])
})

test('calendar dragging a task reschedules its entire group live with cancel, undo and persistence', { timeout: 90000 }, async t => {
  const {page,errors}=await pageRegression(t,'calendar-group-move')
  await page.clock.install({time:new Date('2026-12-30T15:00:00Z')})
  await page.goto(origin+'/study-fixture?board=calendar-group-move');await loaded(page)
  let frame=engine(page)
  await frame.evaluate(()=>{
    const {doc,canvas}=window.__komuboard,objects=doc.getMap('objects'),map=new objects.constructor()
    doc.transact(()=>{
      const calendar={startDate:'2026-12-31',endDate:'2027-01-31',weekdayColors:['#61d36b','#dfccfc','#f9bfeb','#ffe1c5','#fac6c2','#b3b3b3','#747474'],completionIcon:'cross',tasks:[
        {id:'a',title:'Primero',startDate:'2027-01-04',duration:1,color:'#deebff',insertionId:'one'},
        {id:'b',title:'Segundo',startDate:'2027-01-05',duration:1,color:'#deebff',insertionId:'one'},
        {id:'c',title:'Tercero',startDate:'2027-01-10',duration:2,color:'#deebff',insertionId:'one'},
        {id:'other',title:'Otro grupo',startDate:'2027-01-08',duration:1,color:'#d5f1df',insertionId:'two'},
      ]}
      for(const [key,value]of Object.entries({id:'move-calendar',type:'text',x:280,y:90,width:1031,runs:[{text:'Calendario'}],fontFamily:'Arial',fontSize:20,align:'center',authorId:'test',study:{kind:'calendar',calendar}}))map.set(key,value)
      objects.set('move-calendar',map);doc.getArray('order').push(['move-calendar'])
    })
    canvas.setTool('select');canvas.restoreStudyView({x:0,y:0,zoom:1});canvas.undoManager.clear()
  })
  const tasks=()=>frame.evaluate(()=>window.__komuboard.doc.getMap('objects').get('move-calendar').get('study').calendar.tasks)
  const original=await tasks(),id=original.find(task=>task.id==='b').blockIds[0]
  const drag=async date=>{
    await frame.evaluate(id=>window.__komuboard.canvas.selectById(id),id)
    const from=await frame.locator(`.komu-text[data-id="${id}"]`).boundingBox(),to=await frame.locator(`[data-id="move-calendar"] [data-calendar-date="${date}"]`).boundingBox()
    await page.mouse.move(from.x+from.width/2,from.y+from.height/2);await page.mouse.down()
    await page.mouse.move(to.x+to.width/2,to.y+to.height/2,{steps:8})
  }
  await drag('2027-01-07')
  assert.deepEqual(await tasks(),original)
  const preview=await frame.locator('.study-calendar-task[data-task-id="a"]').boundingBox(),wednesday=await frame.locator('[data-calendar-date="2027-01-06"]').boundingBox()
  assert.ok(Math.abs(preview.x-wednesday.x)<1)
  await expect(frame.locator('.komu-connector-dot:visible')).toHaveCount(0)
  await mkdir('test-results/study-calendar',{recursive:true});await page.screenshot({path:'test-results/study-calendar/group-move-live.png'})
  await page.keyboard.press('Escape');await page.mouse.up()
  assert.deepEqual(await tasks(),original)
  await expect(frame.locator('.study-calendar-task[data-task-id]')).toHaveCount(0)
  await drag('2027-01-07');await page.mouse.up()
  assert.deepEqual((await tasks()).map(task=>[task.id,task.startDate]),[['a','2027-01-06'],['b','2027-01-07'],['c','2027-01-12'],['other','2027-01-08']])
  assert.equal((await tasks()).find(task=>task.id==='c').blockIds.length,1)
  assert.equal(await frame.evaluate(()=>window.__komuboard.canvas.undoManager.undoStack.length),1)
  await frame.locator('body').press('Control+z');assert.deepEqual(await tasks(),original)
  await frame.locator('body').press('Control+Shift+z')
  const saved=await tasks()
  await page.getByRole('button',{name:'Volver a Estudio',exact:true}).click();await expect(page.locator('iframe')).toHaveCount(0)
  await page.evaluate(()=>window.openBoard('calendar-group-move'));await loaded(page);frame=engine(page)
  assert.deepEqual(await tasks(),saved);assert.deepEqual(errors,[])
})

test('calendar keeps freely resized tasks and a reusable inline entry below each date', { timeout: 90000 }, async t => {
  const { page, errors } = await pageRegression(t, 'calendar-manual-entry')
  await page.clock.install({ time:new Date('2026-12-30T15:00:00Z') })
  await page.goto(origin+'/study-fixture?board=calendar-manual-entry');await loaded(page)
  let frame=engine(page)
  await frame.evaluate(()=>{
    const {doc,canvas}=window.__komuboard,objects=doc.getMap('objects'),map=new objects.constructor()
    doc.transact(()=>{
      const calendar={startDate:'2026-12-31',endDate:'2027-01-20',weekdayColors:['#61d36b','#dfccfc','#f9bfeb','#ffe1c5','#fac6c2','#b3b3b3','#747474'],completionIcon:'cross',tasks:[
        {id:'free',title:'Geometría libre',startDate:'2027-01-04',duration:1,color:'#deebff',insertionId:'group',minimumHeight:180},
        {id:'tall',title:'Otra tarea',startDate:'2027-01-05',duration:1,color:'#deebff',insertionId:'group',minimumHeight:220},
      ]}
      for(const [key,value]of Object.entries({id:'manual-calendar',type:'text',x:280,y:90,width:1031,runs:[{text:'Calendario'}],fontFamily:'Arial',fontSize:20,align:'center',authorId:'test',study:{kind:'calendar',calendar}}))map.set(key,value)
      objects.set('manual-calendar',map);doc.getArray('order').push(['manual-calendar'])
    })
    canvas.setTool('select');canvas.restoreStudyView({x:0,y:0,zoom:1});canvas.undoManager.clear()
  })
  const tasks=()=>frame.evaluate(()=>window.__komuboard.doc.getMap('objects').get('manual-calendar').get('study').calendar.tasks)
  const blockId=(await tasks())[0].blockIds[0]
  const value=()=>frame.evaluate(id=>window.__komuboard.doc.getMap('objects').get(id).toJSON(),blockId)
  await frame.evaluate(id=>window.__komuboard.canvas.selectById(id),blockId)
  const before=await value(),resize=frame.locator(`.komu-text-resize[data-id="${blockId}"]`)
  let handle=await resize.locator('.h-s').boundingBox()
  await page.mouse.move(handle.x+handle.width/2,handle.y+handle.height/2);await page.mouse.down()
  await page.mouse.move(handle.x+handle.width/2,handle.y+handle.height/2-100,{steps:8});await page.mouse.up()
  assert.ok(Math.abs((await value()).height-before.height+100)<1)
  assert.ok(Math.abs((await value()).study.manualHeight-(before.height-100))<1)
  handle=await resize.locator('.h-e').boundingBox()
  await page.mouse.move(handle.x+handle.width/2,handle.y+handle.height/2);await page.mouse.down()
  await page.mouse.move(handle.x+handle.width/2+40,handle.y+handle.height/2,{steps:8});await page.mouse.up()
  assert.ok(Math.abs((await value()).width-before.width-40)<1)
  assert.equal((await tasks())[0].duration,1)
  assert.equal(await frame.evaluate(()=>window.__komuboard.doc.getMap('objects').get('manual-calendar').get('width')),1031)
  await frame.evaluate(id=>{
    const {doc,canvas}=window.__komuboard,block=doc.getMap('objects').get(id),x=block.get('x')+10,y=block.get('y')+10
    canvas.textLayer.beginMove({x,y});canvas.textLayer.moveTo({x:x+25,y:y+18});canvas.textLayer.endMove()
  },blockId)
  const placed=await value()
  await frame.evaluate(()=>{
    const map=window.__komuboard.doc.getMap('objects').get('manual-calendar'),study=map.get('study')
    map.set('study',{...study,calendar:{...study.calendar,weekdayColors:['#cdf1df',...study.calendar.weekdayColors.slice(1)]}})
  })
  assert.deepEqual(await value(),placed)

  const entry=()=>frame.getByRole('button',{name:'Agregar tarea el 2027-01-04',exact:true})
  const input=()=>frame.getByRole('textbox',{name:'Nueva tarea el 2027-01-04',exact:true})
  const earlierWeekHeight=(await frame.locator('.study-calendar-week').first().boundingBox()).height
  await entry().dblclick();await input().fill('Final de Álgebra');await input().press('Enter')
  assert.equal((await tasks()).filter(task=>task.manual).length,1)
  const manual=(await tasks()).find(task=>task.manual)
  assert.equal(manual.title,'Final de Álgebra');assert.equal(manual.startDate,'2027-01-04')
  await expect(input()).toHaveCount(0);await expect(entry()).toBeVisible()
  const gap=await entry().boundingBox(),manualBox=await frame.locator(`[data-id="${manual.blockIds[0]}"]`).boundingBox()
  assert.ok(manualBox.y>=gap.y+gap.height)
  assert.ok((await value()).y>manualBox.y)
  assert.equal((await value()).height,placed.height);assert.equal((await value()).width,placed.width)
  await entry().dblclick();await input().fill('Entrega final');await input().press('Enter')
  assert.equal((await tasks()).filter(task=>task.manual).length,2)
  await expect(entry()).toHaveCount(1)
  await entry().dblclick();await input().fill('No guardar');await input().press('Escape')
  assert.equal((await tasks()).filter(task=>task.manual).length,2)
  await entry().dblclick();await input().press('Enter')
  assert.equal((await tasks()).filter(task=>task.manual).length,2)
  await entry().dblclick();await input().fill('Consulta');await page.mouse.click(100,700)
  assert.equal((await tasks()).filter(task=>task.manual).length,3)
  assert.equal((await frame.locator('.study-calendar-week').first().boundingBox()).height,earlierWeekHeight)
  await frame.locator('body').press('Control+z')
  assert.equal((await tasks()).filter(task=>task.manual).length,2)
  await frame.locator('body').press('Control+Shift+z')
  assert.equal((await tasks()).filter(task=>task.manual).length,3)
  await expect(frame.getByRole('dialog',{name:'Toca para editar'})).toHaveCount(0)
  const saved=await value(),savedTasks=await tasks()
  await mkdir('test-results/study-calendar',{recursive:true});await page.screenshot({path:'test-results/study-calendar/manual-entry.png'})
  await page.getByRole('button',{name:'Volver a Estudio',exact:true}).click();await expect(page.locator('iframe')).toHaveCount(0)
  await page.evaluate(()=>window.openBoard('calendar-manual-entry'));await loaded(page);frame=engine(page)
  assert.deepEqual(await value(),saved);assert.deepEqual(await tasks(),savedTasks)
  await expect(entry()).toBeVisible();assert.deepEqual(errors,[])
})

test('PDF theory creates editable native branches once and restores preparation through undo and redo', { timeout:60000 }, async t => {
  const browser=await chromium.launch({channel:process.env.CI?undefined:'chrome'});t.after(()=>browser.close())
  const context=await browser.newContext({viewport:{width:1440,height:1000}});await fixture(context)
  const page=await context.newPage();await page.goto(origin+'/study-fixture?board=theory-native');await loaded(page)
  const frame=engine(page), rootId='pdf:theory-native:1'
  await page.evaluate(async rootId=>{
    const root=await navigator.storage.getDirectory(),segment=id=>encodeURIComponent(id).replace(/\./g,'%2E')
    const prefix='progreso/pizarra-sync/teoria/theory-native/'+segment(rootId)
    const put=async(name,value)=>{let dir=root;const parts=(prefix+'/'+name).split('/');for(const p of parts.slice(0,-1))dir=await dir.getDirectoryHandle(p,{create:true});const writer=await(await dir.getFileHandle(parts.at(-1),{create:true})).createWritable();await writer.write(JSON.stringify(value));await writer.close()}
    await put('source.json',{version:1,hash:'fixture',fileName:'Uno.pdf',blocks:[{id:'block',text:'Contenido del documento',page:1,bbox:[0,0,100,100],region:null}],batches:[]})
    await put('tree.json',{version:1,nodes:[{id:'a',parentId:null,title:'Tema A',blockIds:['block']},{id:'b',parentId:null,title:'Tema B',blockIds:['block']},{id:'a1',parentId:'a',title:'Subtema A1',blockIds:['block']}]})
  },rootId)
  await page.locator('iframe').first().focus();await frame.evaluate(id=>window.__komuboard.canvas.selectById(id),rootId)
  await frame.locator('body').press('Control+Enter')
  await expect(frame.getByRole('switch',{name:'+Teoría',exact:true})).toBeVisible()
  assert.equal(await frame.evaluate(id=>window.__komuboard.canvas.textLayer.branches.index.parents.get(id+':theory:a1'),rootId),rootId+':theory:a')
  await frame.evaluate(id=>window.__komuboard.doc.getMap('objects').get(id+':theory:a').set('runs',[{text:'Tema corregido'}]),rootId)
  const count=await frame.evaluate(()=>window.__komuboard.doc.getMap('objects').size)
  await frame.locator('body').press('Control+Enter')
  assert.equal(await frame.evaluate(()=>window.__komuboard.doc.getMap('objects').size),count)
  assert.equal(await frame.evaluate(id=>window.__komuboard.doc.getMap('objects').get(id+':theory:a').get('runs')[0].text,rootId),'Tema corregido')
  await frame.evaluate(()=>window.__komuboard.canvas.undo()) // title edit
  await frame.evaluate(()=>window.__komuboard.canvas.undo()) // generated tree and its preparation marker
  await expect(frame.getByRole('switch',{name:'+Teoría',exact:true})).toHaveCount(0)
  assert.equal(await frame.evaluate(id=>window.__komuboard.doc.getMap('objects').has(id+':theory:a'),rootId),false)
  await frame.evaluate(()=>window.__komuboard.canvas.redo())
  await expect(frame.getByRole('switch',{name:'+Teoría',exact:true})).toBeVisible()
  assert.equal(await frame.evaluate(id=>window.__komuboard.doc.getMap('objects').get(id+':theory:a').get('runs')[0].text,rootId),'Tema A')
})

test('PDF questions follow native tree selection, preserve X on return and keep the microphone off until requested', {timeout:60000},async t=>{
  const browser=await chromium.launch({channel:process.env.CI?undefined:'chrome'});t.after(()=>browser.close())
  const context=await browser.newContext({viewport:{width:1440,height:1000}});await fixture(context)
  let requests=0
  await context.route('**/api/study-theory/questions',route=>{requests++;return route.fulfill({contentType:'text/plain',body:'¿Qué precisión corresponde a '+route.request().postDataJSON().fragment+'?'})})
  await context.addInitScript(()=>{window.microphoneRequests=0;Object.defineProperty(navigator,'mediaDevices',{value:{getUserMedia:async()=>{window.microphoneRequests++;throw new Error('El micrófono no debe activarse al navegar')}}})})
  const page=await context.newPage();await page.goto(origin+'/study-fixture?board=question-native');await loaded(page)
  const frame=engine(page),rootId='pdf:question-native:1',nodes=[rootId,rootId+':theory:a',rootId+':theory:b',rootId+':theory:a1']
  await send(page,'theory-prepared',{rootId,tree:{version:1,nodes:[{id:'a',parentId:null,title:'Tema A',blockIds:['b0']},{id:'b',parentId:null,title:'Tema B',blockIds:['b1']},{id:'a1',parentId:'a',title:'Subtema A1',blockIds:['b2']}]}})
  await expect(frame.getByRole('switch',{name:'+Preguntas',exact:true})).toBeVisible()
  await page.evaluate(async({rootId,nodes})=>{
    const root=await navigator.storage.getDirectory(),prefix='progreso/pizarra-sync/teoria/question-native/'+encodeURIComponent(rootId)
    const put=async(name,value)=>{let dir=root;const parts=(prefix+'/'+name).split('/');for(const p of parts.slice(0,-1))dir=await dir.getDirectoryHandle(p,{create:true});const writer=await(await dir.getFileHandle(parts.at(-1),{create:true})).createWritable();await writer.write(JSON.stringify(value));await writer.close()}
    await put('source.json',{version:1,hash:'source',fileName:'Uno.pdf',batches:[],blocks:Array.from({length:4},(_,i)=>({id:'b'+i,text:'Libro '+i,page:1,bbox:null,region:{page:1,rotation:0,x1:0,y1:i*.2,x2:1,y2:i*.2+.15}}))})
    await put('takes.json',{version:1,drafts:{},takes:Object.fromEntries(nodes.map((nodeId,i)=>[nodeId,{version:1,id:'explanation-'+i,nodeId,state:'confirmed',transcript:'Explicación de '+nodeId,mimeType:'audio/webm',chunks:[],transcriptionComplete:true,createdAt:'now',updatedAt:'now'}]))})
  },{rootId,nodes})
  await frame.evaluate(({rootId,nodes})=>window.__komuboard.doc.transact(()=>nodes.forEach((id,i)=>{const y=[.05,.25,.65,.45][i];window.__komuboard.doc.getMap('objects').get(id).set('branchPdfPosition',{pdfId:rootId,hash:'#page=1&zoom=100,0,'+(800*(1-y)),anchor:{version:1,page:1,x:.1,y}})})),{rootId,nodes})
  await frame.getByRole('switch',{name:'+Preguntas',exact:true}).click()
  const subtitle=page.getByRole('status',{name:'Pregunta del imitador',exact:true})
  await expect(subtitle).toContainText('Libro 0');assert.equal(requests,4)
  await frame.evaluate(id=>window.__komuboard.canvas.selectById(id),nodes[3])
  await expect(subtitle).toContainText('Libro 2')
  await page.getByRole('button',{name:'No sé — ocultar pregunta',exact:true}).click();await expect(subtitle).toHaveCount(0)
  await frame.evaluate(id=>window.__komuboard.canvas.selectById(id),rootId);await expect(subtitle).toContainText('Libro 0')
  await frame.evaluate(id=>window.__komuboard.canvas.selectById(id),nodes[3]);await expect(subtitle).toHaveCount(0)
  assert.equal(await page.evaluate(()=>window.microphoneRequests),0)
  await frame.locator('body').press('Escape');await frame.locator('body').press('Escape')
  await expect(page.getByRole('toolbar',{name:'Responder pregunta'})).toHaveCount(0)
})
async function loaded(page, board) {
  try { await expect.poll(async () => { try { const frame=engine(page); if(board && !frame?.url().includes('topicBoard='+board))return false; return Boolean(await frame?.evaluate(() => window.__komuboard?.doc.getMap('study-migration').get('complete'))) } catch { return false } }, { timeout: 20000 }).toBe(true) }
  catch (error) { console.error('Study startup:', await page.locator('body').innerText(), await engine(page)?.locator('body').innerText()); throw error }
}
async function send(page, type, data = {}) {
  await page.evaluate(({ type, data }) => {
    const iframe = document.querySelector('iframe'), url = new URL(iframe.src)
    iframe.contentWindow.postMessage({ type: 'study-board:' + type, session: url.searchParams.get('session'), boardId: url.searchParams.get('topicBoard'), ...data }, location.origin)
  }, { type, data })
}

test('new subbranches reserve space before typing, grow live and release empty draft spacing', { timeout:60000 }, async t => {
  const browser = await chromium.launch({channel:process.env.CI?undefined:'chrome'}); t.after(()=>browser.close())
  const context = await browser.newContext({viewport:{width:1440,height:1000}}); await fixture(context)
  const page = await context.newPage(); await page.goto(origin+'/study-fixture?board=draft-spacing'); await loaded(page)
  const frame = engine(page), errors=[]; page.on('pageerror',error=>errors.push(error.message))
  await frame.evaluate(()=>{
    const {doc,canvas}=window.__komuboard, objects=doc.getMap('objects'), MapType=objects.constructor
    canvas.setTool('select'); canvas.restoreStudyView({x:0,y:0,zoom:1})
    doc.transact(()=>{
      for (const value of [
        {id:'unit',x:80,y:100,runs:[{text:'Unit 9'}],branchEnabled:true},
        {id:'entropy',x:350,y:100,runs:[{text:'Entropy'}],branchParent:'unit'},
        {id:'description',x:670,y:100,width:350,height:300,shape:'rounded',bg:'#fff',runs:[{text:'Existing definition'}],branchParent:'entropy'},
        {id:'length',x:350,y:180,width:150,runs:[{text:'Message length'}],branchParent:'unit'},
        {id:'lower',x:350,y:500,runs:[{text:'Next topic'}],branchParent:'unit'},
        {id:'lower-detail',x:670,y:500,width:300,height:80,shape:'rounded',bg:'#fff',runs:[{text:'Existing lower branch'}],branchParent:'lower'},
      ]) {
        const map=new MapType()
        for (const [key,item] of Object.entries({type:'text',fontSize:24,fontFamily:'Arial',align:'left',authorId:'test',...value}))map.set(key,item)
        objects.set(value.id,map); doc.getArray('order').push([value.id])
      }
    })
  })
  const positions=()=>frame.evaluate(()=>{
    const {canvas,doc}=window.__komuboard, objects=doc.getMap('objects')
    return {length:objects.get('length').get('y'),lower:objects.get('lower').get('y'),definition:objects.get('description').get('y'),draft:canvas.textLayer.branches.draft}
  })
  const before=await positions()
  const open=async()=>{
    await page.locator('iframe').first().focus()
    await frame.evaluate(()=>window.__komuboard.canvas.selectById('length'))
    await frame.locator('body').press('Tab')
    await expect(frame.locator('.komu-text-editor')).toBeVisible()
  }
  await open()
  await expect.poll(async()=>(await positions()).length).toBeGreaterThan(before.length)
  let state=await positions()
  assert.ok(state.draft.rect.y>=state.definition+300+16)
  await frame.locator('.komu-text-editor').press('Escape')
  await expect.poll(async()=>(await positions()).length).toBe(before.length)
  assert.equal((await positions()).lower,before.lower)
  await open()
  const editor=frame.locator('.komu-text-editor')
  await editor.fill(Array.from({length:8},(_,i)=>'New detail '+i).join('\n'))
  await expect(editor).toBeFocused()
  await expect.poll(async()=>(await positions()).lower).toBeGreaterThan(before.lower)
  state=await positions()
  assert.ok(state.lower>=state.draft.rect.y+state.draft.rect.height+16)
  assert.equal(state.definition,before.definition)
  const arranged=await frame.evaluate(()=>JSON.stringify(window.__komuboard.doc.getMap('objects').toJSON()))
  await frame.evaluate(()=>window.__komuboard.canvas.restoreStudyView({x:0,y:0,zoom:.5}))
  await frame.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))))
  assert.equal(await frame.evaluate(()=>JSON.stringify(window.__komuboard.doc.getMap('objects').toJSON())),arranged)
  await editor.press('Control+Enter')
  await expect(editor).toHaveCount(0)
  const child=await frame.evaluate(()=>[...window.__komuboard.doc.getMap('objects').values()].find(map=>map.get('branchParent')==='length')?.toJSON())
  assert.ok(child); assert.ok(child.y>=before.definition+300+16)
  for (let cycle=0;cycle<2;cycle++) {
    await frame.evaluate(()=>window.__komuboard.canvas.textLayer.toggleBranch('length'))
    await expect.poll(async()=>(await positions()).length).toBe(before.length)
    await frame.evaluate(()=>window.__komuboard.canvas.textLayer.toggleBranch('length'))
    await expect.poll(()=>frame.evaluate(id=>window.__komuboard.doc.getMap('objects').get(id).get('y'),child.id)).toBe(child.y)
  }
  assert.deepEqual(errors,[])
})

test('mixed groups navigate with all four arrows and show only their outer frame', { timeout: 60000 }, async t => {
  const browser = await chromium.launch({channel:process.env.CI?undefined:'chrome'}); t.after(()=>browser.close())
  const context = await browser.newContext({viewport:{width:1440,height:1000}}); await fixture(context)
  const page = await context.newPage(); await page.goto(origin+'/study-fixture?board=mixed-group-navigation'); await loaded(page)
  const frame = engine(page)
  await frame.evaluate(()=>{
    const {doc,canvas} = window.__komuboard, objects = doc.getMap('objects'), MapType = objects.constructor
    canvas.setTool('select'); canvas.restoreStudyView({x:0,y:0,zoom:1})
    for (const item of [
      {id:'tree',x:100,y:150,runs:[{text:'Tree'}],branchEnabled:true},
      {id:'g-label',x:400,y:150,runs:[{text:'Calculate entropy'}],branchParent:'tree',groupId:'mixed'},
      {id:'g-ink',type:'stroke',points:[650,160,700,160,690,150,700,160,690,170],color:'#8b5cf6',width:5,style:'solid',opacity:1,groupId:'mixed'},
      {id:'child',x:900,y:150,runs:[{text:'Formula detail'}],branchParent:'g-label'},
      {id:'sibling',x:400,y:400,runs:[{text:'Next row'}],branchParent:'tree'},
    ]) {
      const map = new MapType()
      for (const [key,value] of Object.entries({type:'text',fontSize:24,fontFamily:'Arial',align:'left',authorId:'test',...item})) map.set(key,value)
      objects.set(item.id,map); doc.getArray('order').push([item.id])
    }
    canvas.selectById('tree')
  })
  const selection = () => frame.evaluate(()=>window.__komuboard.canvas.textLayer.selectedIds().sort())
  await expect.poll(()=>frame.evaluate(()=>window.__komuboard.canvas.textLayer.branches.index.children.get('tree'))).toContain('g-ink')
  await frame.locator('.komu-text[data-id="tree"]').click({force:true})
  await frame.locator('body').press('ArrowRight')
  await expect.poll(selection).toEqual(['g-ink','g-label'])
  await expect(frame.locator('.komu-group-box.is-group')).toBeVisible()
  await expect(frame.locator('.komu-group-ungroup')).toHaveCount(0)
  assert.equal(await frame.locator('[data-id="g-label"]').evaluate(el=>getComputedStyle(el).boxShadow),'none')
  await frame.locator('body').press('ArrowRight'); await expect.poll(selection).toEqual(['child'])
  await frame.locator('body').press('ArrowLeft'); await expect.poll(selection).toEqual(['g-ink','g-label'])
  await frame.locator('body').press('ArrowDown'); await expect.poll(selection).toEqual(['sibling'])
  await frame.locator('body').press('ArrowUp'); await expect.poll(selection).toEqual(['g-ink','g-label'])
  await frame.locator('body').press('ArrowLeft'); await expect.poll(selection).toEqual(['tree'])
  await expect(frame.locator('[data-id="g-label"]')).toHaveCount(0)
  await frame.locator('body').press('ArrowRight'); await expect.poll(selection).toEqual(['g-ink','g-label'])
  await expect(frame.locator('[data-id="g-label"]')).toBeVisible()
  await frame.locator('body').press('Control+Shift+g')
  await expect.poll(()=>frame.evaluate(()=>window.__komuboard.doc.getMap('objects').get('g-label').get('groupId')??null)).toBeNull()
})

test('arrows pan an unselected board smoothly, preserve zoom and stop for release, focus and selection', { timeout: 90000 }, async t => {
  const {page,errors}=await pageRegression(t,'arrow-camera')
  await page.goto(origin+'/study-fixture?board=arrow-camera');await loaded(page)
  await expect(page.locator('iframe').first()).not.toHaveAttribute('inert','')
  const frame=engine(page),view=()=>frame.evaluate(()=>window.__komuboard.canvas.worldViewport())
  const frames=async()=>frame.evaluate(()=>new Promise(resolve=>{let n=8;const step=()=>--n?requestAnimationFrame(step):resolve();requestAnimationFrame(step)}))
  await frame.evaluate(()=>{window.__komuboard.canvas.clearSelection();window.arrowObjects=JSON.stringify(window.__komuboard.doc.getMap('objects').toJSON())})
  await page.locator('iframe').first().focus()
  for(const zoom of [.5,2]){
    await frame.evaluate(zoom=>window.__komuboard.canvas.restoreStudyView({x:0,y:0,zoom}),zoom)
    for(const[key,axis,sign]of [['ArrowRight','x',1],['ArrowDown','y',1],['ArrowLeft','x',-1],['ArrowUp','y',-1]]){
      const before=await view();await frame.locator('body').press(key)
      const after=await view();assert.ok((after[axis]-before[axis])*zoom*sign>=31,`${key} at ${zoom}: ${JSON.stringify({before,after})}`)
      assert.equal(after[axis==='x'?'y':'x'],before[axis==='x'?'y':'x'])
      assert.equal(after.width,before.width)
    }
  }
  await frame.evaluate(()=>window.__komuboard.canvas.restoreStudyView({x:0,y:0,zoom:1}))
  await page.locator('iframe').first().focus()
  await page.keyboard.down('ArrowRight')
  const first=await view();await expect.poll(async()=>(await view()).x-first.x).toBeGreaterThan(70)
  await page.keyboard.down('ArrowDown');const diagonal=await view()
  await expect.poll(async()=>{const current=await view();return Math.min(current.x-diagonal.x,current.y-diagonal.y)}).toBeGreaterThan(45)
  await page.keyboard.up('ArrowRight');await page.keyboard.up('ArrowDown')
  await frames();const stopped=await view();await frames();assert.deepEqual(await view(),stopped)
  assert.equal(await frame.evaluate(()=>JSON.stringify(window.__komuboard.doc.getMap('objects').toJSON())===window.arrowObjects),true)

  // Controls retain their own arrow-key behavior and stop a held camera gesture.
  await page.keyboard.down('ArrowLeft')
  await frame.evaluate(()=>{const input=document.createElement('input');input.id='arrow-input';input.value='texto';document.body.append(input);input.focus()})
  await frames();const focused=await view();await frames();assert.deepEqual(await view(),focused)
  await page.keyboard.up('ArrowLeft');await frame.locator('#arrow-input').press('ArrowRight')
  assert.deepEqual(await view(),focused)
  await frame.evaluate(()=>{document.getElementById('arrow-input').remove();const select=document.createElement('select');select.id='arrow-select';select.innerHTML='<option>Uno</option><option>Dos</option>';document.body.append(select);select.focus()})
  await frame.locator('#arrow-select').press('ArrowDown');assert.deepEqual(await view(),focused)
  await frame.evaluate(()=>document.getElementById('arrow-select').remove())
  await page.locator('iframe').first().focus();await page.keyboard.down('ArrowDown')
  await frame.evaluate(()=>window.dispatchEvent(new Event('blur')))
  await frames();const blurred=await view();await frames();assert.deepEqual(await view(),blurred)
  await page.keyboard.up('ArrowDown')
  await page.locator('iframe').first().focus();await page.keyboard.down('ArrowRight')
  assert.equal(await frame.evaluate(()=>{const {canvas,doc}=window.__komuboard;canvas.selectById([...doc.getMap('objects').keys()][0]);return canvas.hasSelection()}),true)
  await frames();const selectedView=await view();await frames();assert.deepEqual(await view(),selectedView)
  await page.keyboard.up('ArrowRight')
  assert.deepEqual(errors,[])
})

test('Shift arrows keep navigating and accumulating complete groups, including offscreen objects', { timeout: 90000 }, async t => {
  const {page,errors}=await pageRegression(t,'shift-arrow-groups')
  await page.goto(origin+'/study-fixture?board=shift-arrow-groups');await loaded(page)
  const frame=engine(page)
  await expect(page.locator('iframe').first()).not.toHaveAttribute('inert','')
  await frame.evaluate(()=>{
    const {doc,canvas}=window.__komuboard,objects=doc.getMap('objects'),MapType=objects.constructor
    doc.transact(()=>{objects.clear();doc.getArray('order').delete(0,doc.getArray('order').length)})
    canvas.setTool('select');canvas.restoreStudyView({x:0,y:0,zoom:1})
    for(const item of [
      {id:'a',x:150,y:140,groupId:'existing'},
      {id:'ink',type:'stroke',points:[350,150,400,150],color:'#8b5cf6',width:5,style:'solid',opacity:1,groupId:'existing'},
      {id:'b',x:150,y:400},{id:'c',x:150,y:650},{id:'d',x:150,y:1500},
    ]){
      const map=new MapType()
      for(const [key,value]of Object.entries({type:'text',fontSize:24,fontFamily:'Arial',align:'left',authorId:'test',width:180,height:50,runs:[{text:item.id}],...item}))map.set(key,value)
      objects.set(item.id,map);doc.getArray('order').push([item.id])
    }
    canvas.selectById('a')
  })
  const selection=()=>frame.evaluate(()=>window.__komuboard.canvas.studySelectionIds().sort())
  await expect.poll(selection).toEqual(['a','ink'])
  await frame.locator('.komu-text[data-id="a"]').click({force:true})
  await frame.locator('body').press('Shift+ArrowDown');await expect.poll(selection).toEqual(['a','b','ink'])
  await frame.locator('body').press('Shift+ArrowDown');await expect.poll(selection).toEqual(['a','b','c','ink'])
  await frame.locator('body').press('Shift+ArrowDown');await expect.poll(selection).toEqual(['a','b','c','d','ink'])
  await expect(frame.locator('[data-id="d"]')).toBeInViewport()
  await frame.locator('body').press('Shift+ArrowUp');await expect.poll(selection).toEqual(['a','b','c','d','ink'])
  await frame.locator('body').press('Control+g')
  const groups=await frame.evaluate(()=>['a','b','c','d','ink'].map(id=>window.__komuboard.doc.getMap('objects').get(id).get('groupId')))
  assert.ok(groups[0]);assert.equal(new Set(groups).size,1)
  await frame.locator('body').press('Control+z')
  await expect.poll(()=>frame.evaluate(()=>window.__komuboard.doc.getMap('objects').get('b').get('groupId')??null)).toBeNull()
  await frame.evaluate(()=>{const {canvas}=window.__komuboard;canvas.selectById('c')})
  await frame.locator('body').press('Shift+ArrowUp');await expect.poll(selection).toEqual(['b','c'])
  await frame.evaluate(()=>window.__komuboard.canvas.restoreStudyView({x:0,y:0,zoom:1}))
  await frame.locator('body').press('ArrowUp');await expect.poll(selection).toEqual(['a','ink'])
  await frame.evaluate(()=>{
    const {doc,canvas}=window.__komuboard,objects=doc.getMap('objects'),MapType=objects.constructor
    for(const [id,x,parent] of [['root',1600,null],['child',1950,'root'],['leaf',2300,'child']]){
      const map=new MapType()
      for(const [key,value]of Object.entries({id,type:'text',x,y:200,width:180,height:50,fontSize:24,fontFamily:'Arial',align:'left',authorId:'test',runs:[{text:id}],branchEnabled:true,...(parent?{branchParent:parent}:{})}))map.set(key,value)
      objects.set(id,map);doc.getArray('order').push([id])
    }
    canvas.selectById('root')
  })
  await frame.locator('body').press('Shift+ArrowRight');await expect.poll(selection).toEqual(['child','root'])
  await frame.locator('body').press('Shift+ArrowRight');await expect.poll(selection).toEqual(['child','leaf','root'])
  await frame.locator('body').press('Shift+ArrowLeft');await expect.poll(selection).toEqual(['child','leaf','root'])
  await expect(frame.locator('[data-id="leaf"]')).toBeVisible()
  await frame.locator('body').press('Shift+ArrowRight');await expect.poll(selection).toEqual(['child','leaf','root'])
  assert.deepEqual(errors,[])
})

test('selected strokes share one color change and undo while preserving marker style and mixed objects', { timeout: 90000 }, async t => {
  const browser = await chromium.launch({ channel: process.env.CI ? undefined : 'chrome' }); t.after(() => browser.close())
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } }); await fixture(context)
  const page = await context.newPage(); await page.goto(origin + '/study-fixture?board=stroke-color'); await loaded(page)
  const frame = engine(page)
  await frame.evaluate(() => {
    const { doc, canvas } = window.__komuboard, objects = doc.getMap('objects'), MapType = objects.constructor
    doc.transact(() => {
      for (const row of [
        { id: 'line', type: 'stroke', points: [400, 350, 600, 350], color: '#111111', width: 4, opacity: 1, style: 'solid' },
        { id: 'marker', type: 'stroke', points: [400, 400, 600, 400], color: '#88ff00', width: 20, opacity: .4, style: 'highlight' },
        { id: 'locked', type: 'stroke', points: [400, 450, 600, 450], color: '#123456', width: 3, opacity: 1, style: 'dashed', locked: true },
        { id: 'image', type: 'image', x: 750, y: 350, width: 100, height: 100, src: 'missing.png' },
      ]) {
        const map = new MapType()
        for (const [key, value] of Object.entries({ ...row, authorId: 'test' })) map.set(key, value)
        objects.set(row.id, map); doc.getArray('order').push([row.id])
      }
    })
    canvas.selectById('line'); canvas.textLayer.selectText('marker', true); canvas.textLayer.selectText('image', true)
    canvas.groupSelection(); canvas.textLayer.selectText('locked', true)
  })
  const snapshot = () => frame.evaluate(() => window.__komuboard.doc.getMap('objects').toJSON())
  const before = await snapshot()
  const input = frame.locator('.selection-actions input[data-act=stroke-color]')
  await expect(input).toBeEnabled()
  await input.fill('#ff3366'); await input.dispatchEvent('change')
  const after = await snapshot()
  assert.deepEqual(after.line, { ...before.line, color: '#ff3366' })
  assert.deepEqual(after.marker, { ...before.marker, color: '#ff3366' })
  assert.deepEqual(after.locked, before.locked)
  assert.deepEqual(after.image, before.image)
  await frame.locator('body').click({ position: { x: 1100, y: 200 } })
  await frame.locator('body').press('Control+z')
  assert.deepEqual(await snapshot(), before)
  await frame.locator('body').press('Control+Shift+z')
  assert.deepEqual(await snapshot(), after)
  await frame.evaluate(() => window.__komuboard.canvas.selectById('image'))
  // A single ungrouped image has no stroke-color control.
  await frame.evaluate(() => { window.__komuboard.canvas.ungroupSelection(); window.__komuboard.canvas.selectById('image') })
  await expect(input).toBeDisabled()
})

test('grouped image and highlighter keep their relative position during and after dragging', { timeout: 90000 }, async t => {
  const browser = await chromium.launch({ channel: process.env.CI ? undefined : 'chrome' }); t.after(() => browser.close())
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } }); await fixture(context)
  const page = await context.newPage(); await page.goto(origin + '/study-fixture?board=marker-move'); await loaded(page)
  const frame = engine(page)
  await frame.evaluate(() => {
    const { doc, canvas } = window.__komuboard, objects = doc.getMap('objects'), MapType = objects.constructor
    doc.transact(() => {
      for (const row of [
        { id: 'image', type: 'image', x: 400, y: 350, width: 300, height: 180, src: 'missing.png' },
        { id: 'marker', type: 'stroke', points: [430, 470, 650, 470], color: '#88ff00', width: 20, opacity: 1, style: 'highlight' },
      ]) {
        const map = new MapType()
        for (const [key, value] of Object.entries({ ...row, authorId: 'test' })) map.set(key, value)
        objects.set(row.id, map); doc.getArray('order').push([row.id])
      }
    })
    canvas.selectById('image'); canvas.textLayer.selectText('marker', true); canvas.groupSelection()
    canvas.selectById('image')
  })
  const image = frame.locator('.komu-image[data-id=image]'), marker = frame.locator('svg[data-id=marker]')
  const before = await image.boundingBox(), inkBefore = await marker.boundingBox()
  await page.mouse.move(before.x + 80, before.y + 50); await page.mouse.down()
  await page.mouse.move(before.x + 180, before.y + 130, { steps: 8 })
  // Document updates and camera changes can repaint the board during a drag.
  await frame.evaluate(() => window.__komuboard.canvas.textLayer.render())
  const during = await image.boundingBox(), inkDuring = await marker.boundingBox()
  assert.ok(Math.abs((inkDuring.x - during.x) - (inkBefore.x - before.x)) < 1)
  assert.ok(Math.abs((inkDuring.y - during.y) - (inkBefore.y - before.y)) < 1)
  await page.mouse.up()
  const geometry = await frame.evaluate(() => window.__komuboard.doc.getMap('objects').toJSON())
  assert.equal(geometry.marker.points[0] - geometry.image.x, 30)
  assert.equal(geometry.marker.points[1] - geometry.image.y, 120)
  assert.equal(geometry.image.x, 500)
  assert.equal(geometry.image.y, 430)
  const after = await image.boundingBox(), inkAfter = await marker.boundingBox()
  assert.ok(Math.abs((inkAfter.y - after.y) - (inkBefore.y - before.y)) < 1)
})

test('image rows avoid collisions after resizing and moving with their grouped annotations', { timeout: 90000 }, async t => {
  const browser = await chromium.launch({ channel: process.env.CI ? undefined : 'chrome' }); t.after(() => browser.close())
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } }); await fixture(context)
  const page = await context.newPage(); await page.goto(origin + '/study-fixture?board=image-clearance'); await loaded(page)
  const frame = engine(page)
  await frame.evaluate(() => {
    const { doc } = window.__komuboard, objects = doc.getMap('objects'), MapType = objects.constructor
    doc.transact(() => {
      for (const row of [
        { id: 'root', type: 'text', x: 100, y: 200, runs: [{ text: 'Momentos' }], fontSize: 24, fontFamily: 'Arial', align: 'left', branchEnabled: true },
        { id: 'image-a', type: 'image', x: 400, y: 200, width: 300, height: 100, src: 'missing.png', branchParent: 'root' },
        { id: 'image-b', type: 'image', x: 400, y: 350, width: 300, height: 100, src: 'missing.png', branchParent: 'root', groupId: 'annotated' },
        { id: 'marker', type: 'stroke', points: [430, 410, 650, 410], color: '#88ff00', width: 20, opacity: 1, style: 'highlight', groupId: 'annotated' },
      ]) {
        const map = new MapType()
        for (const [key, value] of Object.entries({ ...row, authorId: 'test' })) map.set(key, value)
        objects.set(row.id, map); doc.getArray('order').push([row.id])
      }
    }, 'fixture')
    objects.get('image-a').set('height', 250)
  })
  const snapshot = () => frame.evaluate(() => window.__komuboard.doc.getMap('objects').toJSON())
  await expect.poll(async () => (await snapshot())['image-b'].y).toBe(466)
  let rows = await snapshot()
  assert.equal(rows.marker.points[1] - rows['image-b'].y, 60)
  // Moving an image into its sibling also resolves the overlap.
  await frame.evaluate(() => {
    const { canvas } = window.__komuboard
    canvas.selectById('image-a'); canvas.textLayer.beginMove({ x: 400, y: 200 })
    canvas.textLayer.moveTo({ x: 400, y: 430 }); canvas.textLayer.endMove()
  })
  await expect.poll(async () => {
    const rows = await snapshot()
    return rows['image-b'].y - rows['image-a'].y - rows['image-a'].height
  }).toBeGreaterThanOrEqual(16)
  rows = await snapshot()
  assert.equal(rows.marker.points[1] - rows['image-b'].y, 60)
})

test('dragging objects and mixed groups pans at every edge, keeps the grab point and stops on release or cancel', { timeout: 120000 }, async t => {
  const {page,errors}=await pageRegression(t,'drag-edge-pan')
  await page.goto(origin+'/study-fixture?board=drag-edge-pan');await loaded(page)
  await expect(page.locator('iframe').first()).not.toHaveAttribute('inert','')
  const frame=engine(page),frameBox=await page.locator('iframe').first().boundingBox()
  const view=()=>frame.evaluate(()=>window.__komuboard.canvas.worldViewport())
  const rows=()=>frame.evaluate(()=>['drag-a','drag-b','drag-ink'].map(id=>window.__komuboard.doc.getMap('objects').get(id).toJSON()))
  const frames=async(count=8)=>frame.evaluate(count=>new Promise(resolve=>{const step=()=>--count?requestAnimationFrame(step):resolve();requestAnimationFrame(step)}),count)
  for(const [direction,zoom,group,end]of [['right',1,true,'up'],['left',.5,true,'up'],['down',1.5,true,'up'],['up',1,true,'cancel'],['right',1,false,'up'],['right',1,false,'blur']]){
    await frame.evaluate(({zoom,group})=>{
      const {doc,canvas}=window.__komuboard,objects=doc.getMap('objects'),MapType=objects.constructor
      canvas.clearSelection();doc.transact(()=>{
        objects.clear();doc.getArray('order').delete(0,doc.getArray('order').length)
        for(const item of [
          {id:'drag-a',type:'image',x:400/zoom,y:300/zoom,width:140/zoom,height:100/zoom,src:'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='},
          {id:'drag-b',type:'text',x:580/zoom,y:300/zoom,width:140/zoom,runs:[{text:'Grupo'}],fontSize:20/zoom,fontFamily:'Arial',align:'left'},
          {id:'drag-ink',type:'stroke',points:[420/zoom,420/zoom,650/zoom,420/zoom],width:5/zoom,color:'#8b5cf6',style:'solid',opacity:1},
        ]){
          const map=new MapType();for(const[key,value]of Object.entries({authorId:'test',...(group?{groupId:'drag-group'}:{}),...item}))map.set(key,value)
          objects.set(item.id,map);doc.getArray('order').push([item.id])
        }
      });canvas.setTool('select');canvas.restoreStudyView({x:0,y:0,zoom});canvas.selectById('drag-a');canvas.undoManager.clear()
    },{zoom,group})
    const before=await rows(),initialView=await view(),box=await frame.locator('.komu-image[data-id="drag-a"]').boundingBox(),inkBefore=await frame.locator('svg[data-id="drag-ink"]').boundingBox()
    const start={x:box.x+35,y:box.y+35},target={x:start.x,y:start.y}
    if(direction==='right')target.x=frameBox.x+frameBox.width-4
    if(direction==='left')target.x=frameBox.x+4
    if(direction==='down')target.y=frameBox.y+frameBox.height-4
    if(direction==='up')target.y=frameBox.y+4
    await page.mouse.move(start.x,start.y);await page.mouse.down();await page.mouse.move(target.x,target.y,{steps:8})
    const axis=direction==='left'||direction==='right'?'x':'y',sign=direction==='left'||direction==='up'?-1:1
    const atEdge=await view()
    await expect.poll(async()=>((await view())[axis]-atEdge[axis])*sign*zoom).toBeGreaterThan(65)
    const live=await frame.locator('.komu-image[data-id="drag-a"]').boundingBox()
    assert.ok(Math.abs(live.x-(target.x-35))<2,`${direction}: horizontal grab point`)
    assert.ok(Math.abs(live.y-(target.y-35))<2,`${direction}: vertical grab point`)
    if(group){
      const ink=await frame.locator('[data-id="drag-ink"]').boundingBox()
      assert.ok(Math.abs((ink.x-live.x)-(inkBefore.x-box.x))<3,`${direction}: grouped ink stays aligned (${ink.x-live.x} vs ${inkBefore.x-box.x})`)
      assert.ok(Math.abs((ink.y-live.y)-(inkBefore.y-box.y))<3,`${direction}: grouped ink stays vertically aligned`)
    }
    if(end==='cancel')await frame.evaluate(()=>window.dispatchEvent(new PointerEvent('pointercancel')))
    else if(end==='blur')await frame.evaluate(()=>window.dispatchEvent(new Event('blur')))
    await page.mouse.up();await frames()
    const settled=await view(),after=await rows();await frames()
    assert.deepEqual(await view(),settled,`${end}: camera stopped`)
    if(end==='up'){
      const dx=(target.x-start.x)/zoom+settled.x-initialView.x,dy=(target.y-start.y)/zoom+settled.y-initialView.y
      for(let i=0;i<2;i++){
        assert.ok(Math.abs(after[i].x-before[i].x-(group||i===0?dx:0))<2/zoom)
        assert.ok(Math.abs(after[i].y-before[i].y-(group||i===0?dy:0))<2/zoom)
      }
      assert.ok(Math.abs(after[2].points[0]-before[2].points[0]-(group?dx:0))<2/zoom)
      await frame.locator('body').press('Control+z');await expect.poll(rows).toEqual(before)
    }else assert.deepEqual(after,before,'cancelled drag preserves the original objects')
  }
  assert.deepEqual(errors,[])
})

test('study controls group and center images, attach the group to a tree and keep dragging across the dock', { timeout: 90000 }, async t => {
  const browser = await chromium.launch({ channel: process.env.CI ? undefined : 'chrome' }); t.after(() => browser.close())
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } }); await fixture(context)
  await context.route('**/img/group-controls.png', route => route.fulfill({ contentType:'image/png', body:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==','base64') }))
  const page = await context.newPage(); await page.goto(origin + '/study-fixture?board=target'); await loaded(page)
  if (await page.getByRole('button', { name: 'Aceptar', exact: true }).isVisible()) await page.getByRole('button', { name: 'Aceptar', exact: true }).click()
  const frame = engine(page)
  await frame.evaluate(() => {
    const { doc, canvas } = window.__komuboard, objects = doc.getMap('objects'), MapType = objects.constructor
    doc.transact(() => {
      for (const [id, x, y, width] of [['image-a',400,350,100],['image-b',460,500,160]]) {
        const map = new MapType()
        for (const [key, value] of Object.entries({ id, type:'image', x, y, width, height:80, authorId:'test', src:'group-controls.png' })) map.set(key, value)
        objects.set(id, map); doc.getArray('order').push([id])
      }
    })
    canvas.selectById('image-a'); canvas.textLayer.selectText('image-b',true)
  })
  const actions = frame.locator('.selection-actions')
  await actions.locator('[data-act=group]').click()
  const snapshot = () => frame.evaluate(() => ['image-a','image-b'].map(id => window.__komuboard.doc.getMap('objects').get(id).toJSON()))
  let rows = await snapshot(); assert.ok(rows[0].groupId); assert.equal(rows[0].groupId, rows[1].groupId)
  await actions.getByRole('button', { name: 'Centrar horizontalmente', exact: true }).click()
  rows = await snapshot(); assert.equal(rows[0].x+rows[0].width/2,rows[1].x+rows[1].width/2)
  // A group has one attachment, and its bounds cover both original images.
  await frame.evaluate(() => {
    const { doc, canvas } = window.__komuboard, objects = doc.getMap('objects'), MapType = objects.constructor
    const root = new MapType()
    for (const [key,value] of Object.entries({ id:'root',type:'text',x:100,y:350,runs:[{text:'Árbol'}],fontSize:24,fontFamily:'Arial',align:'left',authorId:'test',branchEnabled:true })) root.set(key,value)
    objects.set('root',root); doc.getArray('order').push(['root'])
  })
  const originalImage = await frame.locator('.komu-image[data-id=image-a]').boundingBox()
  const arrow = await frame.locator('[data-branch-toggle=root]').boundingBox()
  rows = await snapshot()
  const grabX = 30 + rows[0].x - Math.min(...rows.map(row => row.x))
  await page.mouse.move(originalImage.x+30,originalImage.y+30); await page.mouse.down()
  await page.mouse.move(arrow.x+arrow.width/2+grabX,arrow.y+arrow.height/2+30,{steps:12}); await page.mouse.up()
  await expect.poll(() => frame.evaluate(() => window.__komuboard.doc.getMap('objects').get('image-a').get('branchParent'))).toBe('root')
  await expect(frame.locator('[data-branch-edge=root]')).toBeVisible()
  assert.deepEqual(await frame.evaluate(() => window.__komuboard.canvas.textLayer.branches.index.children.get('root')),['image-a'])
  await frame.locator('[data-branch-toggle=root]').click()
  await expect(frame.locator('.komu-image[data-id=image-a]')).toHaveCount(0)
  await expect(frame.locator('.komu-image[data-id=image-b]')).toHaveCount(0)
  await frame.locator('[data-branch-toggle=root]').click()
  await frame.evaluate(() => window.__komuboard.canvas.selectById('image-a'))
  const source = await frame.locator('.komu-image[data-id=image-a]').boundingBox(), dock = await frame.locator('komu-tool-dock').boundingBox()
  const start = { x:source.x+30, y:source.y+30 }, end = { x:dock.x+dock.width/2, y:dock.y+dock.height/2 }
  rows = await snapshot()
  await page.mouse.move(start.x,start.y); await page.mouse.down(); await page.mouse.move(end.x,end.y,{steps:12})
  // Moving along the toolbar still updates the captured canvas gesture.
  await page.mouse.move(end.x+45,end.y,{steps:6}); await page.mouse.up()
  const moved = await snapshot()
  assert.ok(Math.abs(moved[0].x-rows[0].x-(end.x+45-start.x))<1)
  assert.equal(moved[1].x-moved[0].x,rows[1].x-rows[0].x)
  await actions.locator('[data-act=ungroup]').click()
  assert.ok((await snapshot()).every(row => !row.groupId))
})

test('board find includes collapsed trees, highlights occurrences and leaves saved folding and undo unchanged', { timeout: 90000 }, async t => {
  const browser=await chromium.launch({channel:process.env.CI?undefined:'chrome'});t.after(()=>browser.close())
  const context=await browser.newContext({viewport:{width:1440,height:1000}});await fixture(context)
  const page=await context.newPage();await page.goto(origin+'/study-fixture?board=find-folded');await loaded(page)
  const frame=engine(page)
  await frame.evaluate(()=>{
    const {doc}=window.__komuboard,objects=doc.getMap('objects'),MapType=objects.constructor
    doc.transact(()=>{for(const row of [
      {id:'find-root',x:100,y:180,runs:[{text:'Fuentes'}],branchCollapsed:true,locked:true},
      {id:'find-branch',x:400,y:180,runs:[{text:'Capítulo'}],branchParent:'find-root',branchCollapsed:true},
      {id:'find-hidden',x:2100,y:1400,runs:[{text:'Mes 2000 2001 2002\nAbril ',bold:true,color:'#16866b'},{text:'nube'},{text:' 14.052 20.429\nJulio nube 12.502 16.398\nDiciembre 15.379 28.167'}],branchParent:'find-branch'},
      {id:'find-other',x:2350,y:1670,runs:[{text:'NÚBE'}]},
      {id:'find-context',x:2000,y:1720,runs:[{text:'Otros elementos de la pizarra\nEjercicio 5\nUna comisión está designada para la región.'}]},
    ]){const map=new MapType();for(const [key,value] of Object.entries({type:'text',fontSize:24,fontFamily:'Arial',align:'left',authorId:'test',branchEnabled:true,...row}))map.set(key,value);objects.set(row.id,map);doc.getArray('order').push([row.id])}})
  })
  const snapshot=()=>frame.evaluate(()=>({objects:window.__komuboard.doc.getMap('objects').toJSON(),undo:window.__komuboard.canvas.undoManager.undoStack.length}))
  const before=await snapshot()
  await expect(frame.locator('.komu-text[data-id=find-hidden]')).toHaveCount(0)
  await frame.locator('body').press('Control+f')
  const input=frame.getByRole('searchbox',{name:'Buscar en la pizarra'}),counter=frame.locator('.board-find-count')
  await expect(input).toBeFocused();await input.fill('nube')
  await expect(counter).toHaveText('1 de 3')
  await expect(frame.locator('.komu-text[data-id=find-hidden]')).toBeVisible()
  await expect(frame.locator('.board-find-veil')).toBeVisible()
  await expect(frame.locator('.board-find-veil path')).toHaveAttribute('fill-opacity','.62')
  assert.equal(await frame.locator('.board-find-veil').evaluate(el=>getComputedStyle(el).pointerEvents),'none')
  await expect.poll(()=>frame.evaluate(()=>[...CSS.highlights.get('board-find-current')||[]].map(range=>range.toString()))).toEqual(['nube'])
  await mkdir('test-results/board-find',{recursive:true});await page.screenshot({path:'test-results/board-find/white-focus.png'})
  await input.press('Enter');await expect(counter).toHaveText('2 de 3')
  await expect.poll(()=>frame.evaluate(()=>[...CSS.highlights.get('board-find-current')||[]][0]?.startContainer.textContent)).toContain('Julio')
  await input.press('Enter');await expect(counter).toHaveText('3 de 3')
  await expect(frame.locator('.komu-text[data-id=find-hidden]')).toHaveCount(0)
  await expect.poll(()=>frame.evaluate(()=>[...CSS.highlights.get('board-find-current')||[]].map(range=>range.toString()))).toEqual(['NÚBE'])
  await input.press('Shift+Enter');await expect(counter).toHaveText('2 de 3')
  await frame.getByRole('button',{name:'Opciones de búsqueda',exact:true}).click()
  await frame.getByLabel('Distinguir tildes', {exact:true}).check();await expect(counter).toHaveText('1 de 2')
  await frame.getByLabel('Palabras completas',{exact:true}).check();await input.fill('nub');await expect(counter).toHaveText('0 de 0')
  await expect(frame.locator('.board-find-veil')).toBeHidden()
  await input.fill('nube');await expect(counter).toHaveText('1 de 2')
  await input.press('Escape');await expect(input).toBeHidden()
  await expect(frame.locator('.komu-text[data-id=find-hidden]')).toHaveCount(0)
  assert.deepEqual(await snapshot(),before)
  assert.equal(await frame.evaluate(()=>CSS.highlights.has('board-find-current')||CSS.highlights.has('board-find-matches')),false)
})

test('board find searches live text and table values, updates after edits and accepts the parent shortcut', { timeout:90000 }, async t=>{
  const browser=await chromium.launch({channel:process.env.CI?undefined:'chrome'});t.after(()=>browser.close())
  const context=await browser.newContext({viewport:{width:1440,height:1000}});await fixture(context)
  const page=await context.newPage();await page.goto(origin+'/study-fixture?board=find-live');await loaded(page)
  const frame=engine(page)
  await frame.evaluate(()=>window.__komuboard.canvas.textLayer.editOrCreate({x:400,y:250}))
  const editor=frame.locator('.komu-text-editor[contenteditable=true]');await editor.fill('Texto nube')
  const editingView=await frame.evaluate(()=>{
    const {doc,canvas}=window.__komuboard,objects=doc.getMap('objects'),map=new objects.constructor()
    for(const [key,value] of Object.entries({id:'find-remote',type:'text',x:4000,y:4000,runs:[{text:'remoto'}],fontSize:24,fontFamily:'Arial',align:'left',authorId:'test'}))map.set(key,value)
    objects.set('find-remote',map);doc.getArray('order').push(['find-remote']);return canvas.captureStudyReviewView()
  })
  await editor.press('Control+f')
  const input=frame.getByRole('searchbox',{name:'Buscar en la pizarra'}),counter=frame.locator('.board-find-count')
  await expect(editor).toHaveCount(0);await input.fill('remoto');await expect(counter).toHaveText('1 de 1')
  await input.press('Escape');await expect(editor).toBeFocused();await expect(editor).toHaveText('Texto nube')
  assert.deepEqual(await frame.evaluate(()=>window.__komuboard.canvas.captureStudyReviewView()),editingView)
  await editor.press('Escape')
  await page.getByRole('switch',{name:'Modo noche',exact:true}).focus();await page.keyboard.press('Control+f')
  await expect(input).toBeFocused();await input.fill('nube');await expect(counter).toHaveText('1 de 1')
  await frame.evaluate(()=>{
    const {doc}=window.__komuboard,objects=doc.getMap('objects'),row=[...objects.values()].find(map=>map.get('runs')?.some(run=>run.text==='Texto nube'))
    row.set('runs',[{text:'nube nube'}])
  })
  await expect(counter).toHaveText('1 de 2')
  await input.fill('desconocido');await expect(counter).toHaveText('0 de 0');await expect(frame.locator('.board-find-veil')).toBeHidden()
  await input.press('Escape')
  await frame.locator('.study-plus').click();await page.getByRole('button',{name:'Tabla',exact:true}).click()
  await frame.getByRole('button',{name:'Editar tabla',exact:true}).click()
  const formula=page.getByRole('textbox',{name:'Fórmula o valor de A1',exact:true});await formula.fill('=120+3');await formula.press('Enter')
  await page.getByRole('button',{name:'Guardar tabla',exact:true}).click()
  await frame.locator('body').press('Control+f');await input.fill('123');await expect(counter).toHaveText('1 de 1')
  await expect.poll(()=>frame.evaluate(()=>[...CSS.highlights.get('board-find-current')||[]].map(range=>range.toString()))).toEqual(['123'])
  await frame.getByRole('button',{name:'Cerrar búsqueda',exact:true}).click();await expect(input).toBeHidden()
})

test('board find releases its page state when switching pages inside the retained iframe', {timeout:90000}, async t=>{
  const browser=await chromium.launch({channel:process.env.CI?undefined:'chrome'});t.after(()=>browser.close())
  const context=await browser.newContext({viewport:{width:1440,height:1000}});await fixture(context)
  const page=await context.newPage();await page.goto(origin+'/study-fixture?defer=1')
  await page.waitForFunction(()=>typeof window.openPagesBoard==='function');await page.evaluate(()=>window.openPagesBoard());await loaded(page,'pages-regression')
  const frame=engine(page)
  await frame.evaluate(()=>{
    const {doc}=window.__komuboard,objects=doc.getMap('objects'),map=new objects.constructor()
    for(const [key,value] of Object.entries({id:'find-archived',type:'text',x:400,y:300,runs:[{text:'archivado'}],fontSize:24,fontFamily:'Arial',align:'left',authorId:'test'}))map.set(key,value)
    objects.set('find-archived',map);doc.getArray('order').push(['find-archived']);window.oldFindDocument=doc
  })
  await frame.locator('body').press('Control+f');const input=frame.getByRole('searchbox',{name:'Buscar en la pizarra'})
  await input.fill('archivado');await expect(frame.locator('.board-find-count')).toHaveText('1 de 1')
  await page.getByRole('button',{name:'Páginas · Page 1',exact:true}).click();await page.getByRole('button',{name:'Crear página',exact:true}).click()
  await expect.poll(()=>frame.evaluate(()=>window.oldFindDocument!==window.__komuboard.doc&&window.__komuboard.doc.getMap('study-migration').get('complete'))).toBe(true)
  await expect(frame.locator('.board-find')).toHaveCount(1);await expect(input).toBeHidden()
  assert.equal(await frame.evaluate(()=>CSS.highlights.has('board-find-current')),false)
  await frame.locator('body').press('Control+f');await expect(input).toBeFocused();await input.fill('archivado')
  await expect(frame.locator('.board-find-count')).toHaveText('0 de 0');await expect(frame.locator('.board-find-veil')).toBeHidden()
})

test('selected shapes expose only compact appearance controls and expand the toolbar for writing', { timeout: 90000 }, async t => {
  const browser = await chromium.launch({ channel: process.env.CI ? undefined : 'chrome' }); t.after(() => browser.close())
  const context = await browser.newContext({viewport:{width:1440,height:1000}}); await fixture(context)
  const page = await context.newPage(); await page.goto(origin+'/study-fixture?board=compact-appearance'); await loaded(page)
  const frame = engine(page)
  await frame.evaluate(() => {
    const {doc}=window.__komuboard, objects=doc.getMap('objects'), map=new objects.constructor()
    for (const [key,value] of Object.entries({id:'appearance',type:'text',x:450,y:300,width:340,height:200,shape:'rectangle',bg:'#00aa55',borderColor:'#202020',borderStyle:'solid',runs:[{text:'Texto conservado\n2005 293 246'}],fontSize:24,fontFamily:'Arial',align:'left',authorId:'test'})) map.set(key,value)
    objects.set('appearance',map);doc.getArray('order').push(['appearance'])
  })
  const shape=frame.locator('.komu-text[data-id=appearance]'), bar=frame.locator('.komu-text-bar')
  const snapshot=()=>frame.evaluate(()=>window.__komuboard.doc.getMap('objects').get('appearance').toJSON())
  const original=await snapshot(), box=await shape.boundingBox()
  await page.mouse.click(box.x+20,box.y+20)
  await expect(bar).toHaveClass(/compact-mode/)
  await expect(bar.locator('button:visible')).toHaveCount(3)
  await expect(frame.locator('.komu-text-editor')).toHaveCount(0)
  await bar.locator('[data-act=fill]').click()
  const swatch=frame.locator('.ctb-color-pop [data-color]:not([data-color=""])').last(), color=await swatch.getAttribute('data-color')
  await swatch.click(); assert.equal((await snapshot()).bg.toLowerCase(),color.toLowerCase())
  await bar.locator('[data-act=border]').click(); await frame.locator('.ctb-border-pop [data-style=dashed]').click()
  assert.equal((await snapshot()).borderStyle,'dashed')
  await bar.locator('[data-act=shape-kind]').click(); await frame.locator('.ctb-shape-pop [data-kind=ellipse]').click()
  assert.equal((await snapshot()).shape,'ellipse'); assert.deepEqual((await snapshot()).runs,original.runs)
  await expect(frame.locator('.komu-text-editor')).toHaveCount(0)
  let width
  for (const zoom of [.55,1,2]) {
    await frame.evaluate(zoom=>window.__komuboard.canvas.restoreStudyView({x:0,y:0,zoom}),zoom)
    const bounds=await bar.boundingBox(); assert.ok(bounds.width<200)
    if(width)assert.ok(Math.abs(bounds.width-width)<1)
    width=bounds.width
  }
  await frame.evaluate(()=>window.__komuboard.canvas.restoreStudyView({x:0,y:0,zoom:1}))
  const current=await shape.boundingBox()
  await page.mouse.dblclick(current.x+current.width/2,current.y+current.height/2)
  await expect(bar).not.toHaveClass(/compact-mode/)
  await expect(bar.locator('[data-act=font]')).toBeVisible()
  await expect(bar.locator('[data-act=size]')).toBeVisible()
  const editor=frame.locator('.komu-text-editor [contenteditable=true]'); await expect(editor).toBeFocused()
  await editor.fill('Texto editado normalmente'); await editor.press('Control+Enter')
  assert.equal((await snapshot()).runs.map(run=>run.text).join(''),'Texto editado normalmente')
  assert.equal((await snapshot()).shape,'ellipse')
})

test('study shape typing leaves the palette, keeps toolbar controls readable across zoom and resizes directly from editing', { timeout: 90000 }, async t => {
  const browser = await chromium.launch({ channel: process.env.CI ? undefined : 'chrome' }); t.after(() => browser.close())
  const context = await browser.newContext({ viewport:{width:1440,height:1000} }); await fixture(context)
  const page = await context.newPage(); await page.goto(origin+'/study-fixture?board=shape-typing'); await loaded(page)
  const frame = engine(page), dock = frame.locator('komu-tool-dock')
  await frame.evaluate(() => window.__komuboard.canvas.restoreStudyView({x:0,y:0,zoom:.55}))
  await dock.locator('[data-tool=shapes]').click()
  await page.mouse.move(650,300); await page.mouse.down(); await page.mouse.move(900,600,{steps:8}); await page.mouse.up()
  const editor = frame.locator('.komu-text-editor [contenteditable=true]'), bar = frame.locator('.komu-text-bar')
  await editor.fill('Año / Estación\n2005 293 246\n2006 301 252')
  await expect(editor).toBeFocused()
  await expect(dock.locator('[data-tool=select]')).toHaveClass(/active/)
  await expect(frame.locator('komu-shape-menu')).toBeHidden()
  await expect(bar).toBeVisible()
  let buttonWidth, barWidth
  for (const zoom of [.25,.55,1,2]) {
    await frame.evaluate(zoom => window.__komuboard.canvas.restoreStudyView({x:0,y:0,zoom}),zoom)
    const button = await bar.locator('[data-act=align]').boundingBox(), bounds = await bar.boundingBox()
    assert.ok(button.width>=34); assert.ok(button.height>=34)
    if (buttonWidth) assert.ok(Math.abs(button.width-buttonWidth)<1)
    if (barWidth) assert.ok(Math.abs(bounds.width-barWidth)<1)
    buttonWidth=button.width
    barWidth=bounds.width
    assert.ok(bounds.x>=0 && bounds.x+bounds.width<=1440 && bounds.y>=0 && bounds.y+bounds.height<=1000)
  }
  await frame.evaluate(() => window.__komuboard.canvas.restoreStudyView({x:0,y:0,zoom:.55}))
  const shape = await frame.locator('.komu-text-editor').boundingBox()
  const handle = frame.locator('.komu-text-resize .h-se'); await expect(handle).toBeVisible()
  const grip = await handle.boundingBox()
  await page.mouse.move(grip.x+grip.width/2,grip.y+grip.height/2); await page.mouse.down()
  await page.mouse.move(grip.x+grip.width/2+110,grip.y+grip.height/2+55,{steps:8}); await page.mouse.up()
  await expect(editor).toHaveCount(0)
  const saved = await frame.evaluate(() => [...window.__komuboard.doc.getMap('objects').values()].find(map => map.get('shape') && map.get('runs')?.some(run => run.text.includes('2005'))).toJSON())
  assert.ok(Math.abs(saved.width*.55-shape.width-110)<2)
  assert.ok(Math.abs(saved.height*.55-shape.height-55)<2)
  assert.match(saved.runs.map(run=>run.text).join(''),/2006/)
  await expect(dock.locator('[data-tool=select]')).toHaveClass(/active/)
})

test('study plain text can be centered and a blank table can be created and edited from plus', { timeout: 90000 }, async t => {
  const browser = await chromium.launch({ channel: process.env.CI ? undefined : 'chrome' }); t.after(() => browser.close())
  const context = await browser.newContext({ viewport: { width:1440,height:1000 } }); await fixture(context)
  const page = await context.newPage(); await page.goto(origin+'/study-fixture?board=target'); await loaded(page)
  if (await page.getByRole('button',{name:'Aceptar',exact:true}).isVisible()) await page.getByRole('button',{name:'Aceptar',exact:true}).click()
  const frame = engine(page)
  await frame.evaluate(() => window.__komuboard.canvas.textLayer.editOrCreate({x:450,y:350}))
  const editor = frame.locator('.komu-text-editor[contenteditable=true]'); await editor.fill('Unidad 8\nSeries cronológicas')
  await frame.locator('.ctb-align').click(); await frame.locator('[data-align=center]').click()
  assert.equal(await editor.evaluate(el => getComputedStyle(el).textAlign),'center')
  await editor.press('Control+Enter')
  await frame.locator('.study-plus').click(); await page.getByRole('button',{name:'Tabla',exact:true}).click()
  await frame.getByRole('button',{name:'Editar tabla',exact:true}).click()
  const formula = page.getByRole('textbox',{name:'Fórmula o valor de A1',exact:true})
  await formula.fill('=2+3'); await formula.press('Enter')
  await page.getByRole('button',{name:'Agregar fila',exact:true}).click()
  await page.getByRole('button',{name:'Agregar columna',exact:true}).click()
  await page.getByRole('button',{name:'Guardar tabla',exact:true}).click()
  await expect(frame.locator('.study-sheet td').first()).toHaveText('5')
  const table = await frame.evaluate(() => [...window.__komuboard.doc.getMap('objects').values()].find(map => map.get('study')?.kind==='table').toJSON())
  assert.equal(table.study.table.cells.length,5); assert.equal(table.study.table.cells[0].length,4)
  assert.equal(table.width,38+4*114); assert.equal(table.height,59+5*33)
  await page.getByRole('button',{name:'Volver a Estudio',exact:true}).click()
  await page.getByRole('button',{name:'Reabrir',exact:true}).click(); await loaded(page)
  await expect(engine(page).locator('.study-sheet td').first()).toHaveText('5')
})

test('tree nodes retain independent PDF source positions and restore them before revealing the retained reader', { timeout: 90000 }, async t => {
  const browser = await chromium.launch({ channel: process.env.CI ? undefined : 'chrome' }); t.after(() => browser.close())
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } }); await fixture(context)
  const page = await context.newPage(); await page.goto(origin + '/study-fixture?board=first'); await loaded(page)
  if (await page.getByRole('button', { name: 'Aceptar', exact: true }).isVisible()) await page.getByRole('button', { name: 'Aceptar', exact: true }).click()
  const pdfId = await engine(page).evaluate(() => {
    const { doc } = window.__komuboard, objects = doc.getMap('objects'), MapType = objects.constructor
    const pdf = [...objects.values()].find(map => map.get('study')?.reference?.materialId === 1), pdfId = pdf.get('id')
    doc.transact(() => {
      for (const [id, y] of [['topic-a',300],['topic-b',400]]) {
        const map = new MapType()
        for (const [key,value] of Object.entries({id,type:'text',x:400,y,runs:[{text:id}],fontSize:24,fontFamily:'Arial',align:'left',authorId:'test',branchParent:pdfId}))map.set(key,value)
        objects.set(id,map);doc.getArray('order').push([id])
      }
    })
    return pdfId
  })
  const open = async id => { await engine(page).evaluate(id => window.__komuboard.canvas.selectById(id), id); await engine(page).locator('body').press('<') }
  const pdf = page.getByTitle('Lector de PDF de la pizarra')
  await engine(page).evaluate(id => window.__komuboard.canvas.selectById(id),pdfId)
  await engine(page).locator(`[data-study="pdf"][data-id="${pdfId}"] a`).dblclick({force:true})
  await expect(pdf).toBeVisible()
  const reader = page.frames().find(frame => frame.url().includes('mode=reader'))
  await expect.poll(() => reader.evaluate(() => window.context.nodeId)).toBe(pdfId)
  assert.equal(await reader.evaluate(() => window.context.canPin),true)
  await reader.locator('body').press('<')
  await expect(pdf).not.toBeVisible()
  await engine(page).evaluate(() => window.__komuboard.canvas.textLayer.beginEdit('topic-a'))
  const topicEditor = engine(page).locator('.komu-text-editor [contenteditable=true],.komu-text-editor[contenteditable=true]')
  await topicEditor.fill('Tema editado ')
  await topicEditor.press('Control+<')
  await expect(topicEditor).toHaveText('Tema editado <')
  await expect(pdf).not.toBeVisible()
  await topicEditor.press('Home')
  await topicEditor.press('Shift+ArrowRight')
  await topicEditor.press('Shift+ArrowRight')
  await topicEditor.press('Shift+ArrowRight')
  await topicEditor.press('Shift+ArrowRight')
  await topicEditor.press('<')
  await expect(pdf).toBeVisible()
  await expect(engine(page).locator('.komu-text-editor')).toHaveCount(0)
  assert.equal(await engine(page).evaluate(() => window.__komuboard.doc.getMap('objects').get('topic-a').get('runs').map(run => run.text).join('')), 'Tema editado <')
  await expect.poll(() => engine(page).evaluate(id => window.__komuboard.doc.getMap('objects').get(id).get('study').pinned, pdfId)).toBe(true)
  await reader.evaluate(() => { window.retainedSource = 'same PDF';window.pinAt('#page=2&zoom=125,0,420',{version:1,page:2,x:0,y:.4}) })
  const position = id => engine(page).evaluate(id => window.__komuboard.doc.getMap('objects').get(id).get('branchPdfPosition'), id)
  await expect.poll(() => position('topic-a')).toEqual({pdfId,hash:'#page=2&zoom=125,0,420',anchor:{version:1,page:2,x:0,y:.4}})
  await reader.locator('body').press('<')
  await expect(topicEditor).toBeFocused()
  assert.equal(await engine(page).evaluate(() => window.getSelection().toString()), 'Tema')
  await page.keyboard.insertText('Nuevo')
  await expect(topicEditor).toHaveText('Nuevo editado <')
  await topicEditor.press('Escape')
  await open('topic-b'); await expect(pdf).toBeVisible()
  await expect.poll(() => reader.evaluate(() => window.context.positionPinned)).toBe(false)
  await reader.evaluate(() => window.pinAt('#page=5&zoom=100,0,180'))
  await expect.poll(() => position('topic-b')).toEqual({pdfId,hash:'#page=5&zoom=100,0,180'})
  await reader.locator('body').press('<')
  await expect(pdf).not.toBeVisible()
  await open('topic-a')
  await expect(pdf).toBeVisible()
  assert.equal(await reader.evaluate(() => window.restoreHidden),'true')
  assert.equal(await reader.evaluate(() => window.context.readingPosition),'#page=2&zoom=125,0,420')
  assert.equal(await reader.evaluate(() => window.retainedSource),'same PDF')
  await reader.evaluate(() => window.pinAt('#page=8&zoom=150,0,100')) // toggle off
  await expect.poll(() => position('topic-a')).toBeUndefined()
  await reader.evaluate(() => window.pinAt('#page=8&zoom=150,0,100')) // set another source position
  await expect.poll(() => position('topic-a')).toEqual({pdfId,hash:'#page=8&zoom=150,0,100'})
  await expect.poll(() => position('topic-b')).toEqual({pdfId,hash:'#page=5&zoom=100,0,180'})
  await reader.locator('body').press('<')
  await page.getByRole('button', {name:'Volver a Estudio',exact:true}).click()
  await expect(page.getByRole('button', {name:'Reabrir',exact:true})).toBeVisible()
  await page.getByRole('button', {name:'Reabrir',exact:true}).click(); await loaded(page)
  await expect.poll(() => position('topic-a')).toEqual({pdfId,hash:'#page=8&zoom=150,0,100'})
  await expect.poll(() => position('topic-b')).toEqual({pdfId,hash:'#page=5&zoom=100,0,180'})
})

test('PDF context follows the selected branch even when another PDF is pinned', { timeout: 60000 }, async t => {
  const browser = await chromium.launch({ channel: process.env.CI ? undefined : 'chrome' }); t.after(() => browser.close())
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } }); await fixture(context)
  const page = await context.newPage(); await page.goto(origin + '/study-fixture?board=first'); await loaded(page)
  if (await page.getByRole('button', { name: 'Aceptar', exact: true }).isVisible()) await page.getByRole('button', { name: 'Aceptar', exact: true }).click()
  await engine(page).evaluate(() => {
    const { doc } = window.__komuboard, objects = doc.getMap('objects'), MapType = objects.constructor
    doc.transact(() => {
      const pdfs = [...objects.values()].filter(map => map.get('study')?.kind === 'pdf')
      for (const [i, pdf] of pdfs.entries()) {
        pdf.set('branchParent', 'root'); pdf.set('study', { ...pdf.get('study'), pinned: i === 1 })
      }
      for (const row of [
        { id: 'root', branchEnabled: true },
        { id: 'topic', branchParent: 'local-branch' },
        { id: 'local-branch', branchParent: 'root' },
        { id: 'unrelated', branchEnabled: true, x:3000, y:2000 },
      ]) {
        const map = new MapType()
        for (const [key, value] of Object.entries({ type: 'text', x: 400, y: 300, runs: [{ text: row.id }], fontSize: 24, fontFamily: 'Arial', align: 'left', authorId: 'test', ...row })) map.set(key, value)
        objects.set(row.id, map); doc.getArray('order').push([row.id])
      }
      pdfs[0].set('branchParent', 'local-branch')
    })
    window.__komuboard.canvas.selectById('topic')
  })
  await engine(page).locator('body').press('<')
  const pdf = page.getByTitle('Lector de PDF de la pizarra'); await expect(pdf).toBeVisible()
  const reader = page.frames().find(frame => frame.url().includes('mode=reader'))
  assert.equal(await reader.evaluate(() => window.reference.materialId), 1)
  assert.equal(await reader.evaluate(() => window.context.nodeId), 'topic')
  await reader.locator('body').press('<')
  await expect(pdf).not.toBeVisible()
  await engine(page).evaluate(() => window.__komuboard.canvas.selectById('unrelated'))
  assert.equal(await engine(page).evaluate(()=>window.__komuboard.canvas.studyBranchContext().index.parents.get('unrelated')),undefined)
  await engine(page).locator('body').press('<')
  await expect(pdf).not.toBeVisible()
})

test('study pages keep unsaved edits protected until the local checkpoint finishes', { timeout: 60000 }, async t => {
  const browser = await chromium.launch({ channel: process.env.CI ? undefined : 'chrome' }); t.after(() => browser.close())
  const context = await browser.newContext(); await fixture(context)
  const page = await context.newPage()
  await page.goto(origin + '/study-fixture?board=target'); await loaded(page)
  await expect.poll(() => page.evaluate(() => window.debugEvents.includes('study-board:ready'))).toBe(true)
  if (await page.getByRole('button', { name: 'Aceptar', exact: true }).isVisible()) await page.getByRole('button', { name: 'Aceptar', exact: true }).click()
  await page.evaluate(() => {
    const original = FileSystemFileHandle.prototype.createWritable
    const blocked = new Promise(resolve => { window.releaseCheckpoint = resolve })
    FileSystemFileHandle.prototype.createWritable = async function (...args) {
      const writer = await original.apply(this, args)
      if (this.name === 'target.json') {
        const close = writer.close.bind(writer)
        writer.close = async () => { window.checkpointBlocked = true; await blocked; return close() }
      }
      return writer
    }
  })
  await engine(page).evaluate(() => window.__komuboard.doc.getMap('metadata').set('save-regression', 'keep this edit'))
  await page.waitForFunction(() => window.checkpointBlocked)
  const unloadAllowed = () => page.evaluate(() => window.dispatchEvent(new Event('beforeunload', { cancelable: true })))
  assert.equal(await unloadAllowed(), false, 'the parent prevents leaving while the file is being written')
  assert.equal(await engine(page).evaluate(() => window.dispatchEvent(new Event('beforeunload', { cancelable: true }))), false, 'the editor waits for the persistence acknowledgment')
  await page.getByRole('button', { name: 'Volver a Estudio', exact: true }).click()
  assert.ok(engine(page), 'closing keeps the editor mounted until saving completes')
  await page.evaluate(() => window.releaseCheckpoint())
  await expect(page.getByRole('button', { name: 'Reabrir', exact: true })).toBeVisible()
  assert.equal(await unloadAllowed(), true)
  await page.getByRole('button', { name: 'Reabrir', exact: true }).click(); await loaded(page)
  assert.equal(await engine(page).evaluate(() => window.__komuboard.doc.getMap('metadata').get('save-regression')), 'keep this edit')
})

test('Study integration: review by type, retained PDF, imports, links, two-client sync and cancellation', { timeout: 150000 }, async t => {
  const browser = await chromium.launch({ channel: process.env.CI ? undefined : 'chrome' }); t.after(() => browser.close())
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } }); await fixture(context)
  const page = await context.newPage(), errors = []
  page.on('pageerror', error => { errors.push(error.message); console.error('Browser error:', error.message) })
  page.on('requestfailed', request => { if (request.url().includes('/rooms/')) console.error('Room request:', request.url(), request.failure()) })
  page.on('console', message => { if (message.type() === 'error') console.error('Browser console:', message.text()) })
  await page.goto(origin + '/study-fixture?board=first'); await loaded(page)
  await expect(page.getByText('¿Confirmás la migración?')).toBeVisible()
  assert.equal(await engine(page).evaluate(() => window.__komuboard.doc.getMap('objects').size), 4)
  await page.getByRole('button', { name: 'Aceptar', exact: true }).click()
  await expect(page.getByText('¿Confirmás la migración?')).toHaveCount(0)
  const firstRoom = await page.evaluate(async () => (await window.read('progreso/pizarra-sync/first.json')).roomId)

  const peer = await context.newPage(); await peer.goto(origin + '/study-fixture?board=first'); await loaded(peer)
  assert.equal(await peer.evaluate(async () => (await window.read('progreso/pizarra-sync/first.json')).roomId), firstRoom)
  assert.equal(await engine(peer).evaluate(() => new Set(window.__komuboard.doc.getArray('order').toArray()).size), 4)
  const pdfId = await engine(page).evaluate(() => [...window.__komuboard.doc.getMap('objects').values()].find(map => map.get('study')?.reference?.materialId === 1).get('id'))
  const card = engine(page).locator(`[data-study="pdf"][data-id="${pdfId}"]`)
  await engine(page).evaluate(() => window.__komuboard.canvas.zoomTo(1))
  const normalHeight = (await card.boundingBox()).height
  await engine(page).evaluate(() => window.__komuboard.canvas.zoomTo(0.25))
  await expect(card.locator('button')).toHaveCount(0)
  await expect.poll(async () => (await card.boundingBox()).height).toBeLessThan(normalHeight * 0.4)
  await expect(card.locator('a')).toHaveText('Uno.pdf')
  await engine(page).evaluate(() => window.__komuboard.canvas.zoomTo(1))
  await expect.poll(async () => Math.abs((await card.boundingBox()).height - normalHeight)).toBeLessThan(1)
  const holdBox = await card.boundingBox()
  await page.bringToFront()
  await page.mouse.move(holdBox.x + holdBox.width / 2, holdBox.y + holdBox.height / 2); await page.mouse.down()
  await expect.poll(() => engine(page).evaluate(id => window.__komuboard.doc.getMap('objects').get(id).get('study').pinned, pdfId)).toBe(true)
  await page.mouse.up()
  await expect.poll(() => engine(peer).evaluate(id => window.__komuboard.doc.getMap('objects').get(id).get('study').pinned, pdfId)).toBe(true)
  await expect(engine(page).getByRole('button', { name: 'PDF fijado', exact: true })).toHaveCount(0)
  await expect(page.getByRole('navigation', { name: 'PDF fijado' })).toHaveCount(0)
  assert.equal(await engine(page).locator('komu-tool-dock button').last().getAttribute('aria-label'), 'Agregar a la pizarra')
  await expect(engine(page).getByRole('button', { name: 'Agregar a la pizarra', exact: true })).toHaveCount(1)
  await card.locator('a').dblclick({ force: true })
  const pdf = page.getByTitle('Lector de PDF de la pizarra'); await expect(pdf).toBeVisible()
  const reader = page.frames().find(frame => frame.url().includes('mode=reader'))
  await reader.evaluate(() => { window.retentionSentinel = 'retained' })
  await reader.locator('body').press('Escape')
  await expect(pdf.locator('..')).toHaveAttribute('aria-hidden', 'true')
  await expect(pdf).toHaveCount(1)
  await engine(page).locator('body').press('<')
  await expect(pdf.locator('..')).toHaveAttribute('aria-hidden', 'false')
  assert.equal(await reader.evaluate(() => window.retentionSentinel), 'retained')
  await reader.locator('body').press('<')
  await expect(pdf.locator('..')).toHaveAttribute('aria-hidden', 'true')
  await send(page, 'pin', { id: pdfId })
  await expect.poll(() => engine(page).evaluate(id => window.__komuboard.doc.getMap('objects').get(id).get('study').pinned, pdfId)).toBe(false)
  try { await expect(pdf).toHaveCount(0) } catch(error) { console.error('Reader events',await page.evaluate(()=>window.debugEvents),await reader.evaluate(()=>window.debugEvents),await engine(page).evaluate(()=>window.debugEvents)); throw error }

  await engine(page).getByRole('button', { name: 'Agregar a la pizarra' }).click()
  await page.getByRole('button', { name: 'Biblioteca', exact: true }).click()
  await expect(page.getByTitle('Biblioteca de Estudio')).toHaveCount(1)
  const widths = await page.locator('iframe').evaluateAll(frames => frames.map(frame => frame.getBoundingClientRect().width))
  assert.ok(Math.abs(widths[0] - widths[1]) < 2)
  await page.getByRole('button', { name: 'Cerrar biblioteca' }).click()
  await engine(page).evaluate(() => {
    const transfer = new DataTransfer()
    transfer.setData('application/x-cursado-shortcut', JSON.stringify({ name: 'NLM semana 3', url: 'https://notebooklm.google.com/notebook/semana-3' }))
    document.getElementById('board').dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: transfer, clientX: 1000, clientY: 250 }))
  })
  const shortcut = engine(page).locator('.komu-text a[href="https://notebooklm.google.com/notebook/semana-3"]')
  await expect(shortcut).toHaveText('NLM semana 3')
  await expect.poll(() => engine(peer).locator('.komu-text a[href="https://notebooklm.google.com/notebook/semana-3"]').count()).toBe(1)
  await context.route('https://notebooklm.google.com/**', route => route.fulfill({ body: 'NotebookLM' }))
  await shortcut.hover({ force: true })
  const popupPromise = page.waitForEvent('popup', {timeout:10000})
  await shortcut.click({ force: true })
  const popup = await popupPromise
  await popup.waitForURL('https://notebooklm.google.com/notebook/semana-3')
  await popup.close()

  await page.locator('input[type=file]').setInputFiles([{ name: 'datos.csv', mimeType: 'text/csv', buffer: Buffer.from('Nombre;Cantidad\nEjemplo;=1+2') }, { name: 'dibujo.svg', mimeType: 'image/svg+xml', buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 10"><rect width="20" height="10" fill="red"/></svg>') }])
  await expect.poll(() => engine(peer).evaluate(() => [...window.__komuboard.doc.getMap('objects').values()].filter(map => map.get('study')?.kind === 'file').length)).toBe(1)
  await expect.poll(() => engine(peer).evaluate(() => [...window.__komuboard.doc.getMap('objects').values()].filter(map => map.get('type') === 'image').length)).toBe(1)
  await engine(page).getByRole('button', { name: 'Agregar a la pizarra' }).click()
  await page.getByRole('button', { name: 'Tabla', exact: true }).click()
  await engine(page).getByRole('button', { name: 'Editar tabla', exact: true }).click()
  await page.getByRole('textbox', { name: 'Fórmula o valor de A1', exact: true }).fill('Editado')
  await page.getByRole('textbox', { name: 'Fórmula o valor de A1', exact: true }).press('Enter')
  await page.getByRole('button', { name: 'Guardar tabla', exact: true }).click()
  await expect.poll(() => engine(peer).evaluate(() => [...window.__komuboard.doc.getMap('objects').values()].find(map => map.get('study')?.kind === 'table').get('study').table.cells[0][0].input)).toBe('Editado')
  await page.locator('input[type=file]').setInputFiles([{ name: 'pagina.pdf', mimeType: 'application/pdf', buffer: onePagePdf() }, { name: 'hoja.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: Buffer.from('service-fixture') }])
  await expect.poll(() => engine(peer).evaluate(() => [...window.__komuboard.doc.getMap('objects').values()].filter(map => map.get('type') === 'image').length), { timeout: 20000 }).toBe(2)
  await expect.poll(() => engine(peer).evaluate(() => [...window.__komuboard.doc.getMap('objects').values()].filter(map => map.get('study')?.kind === 'file').length)).toBe(2)
  await engine(page).evaluate(() => {
    const transfer = new DataTransfer(); transfer.setData('application/x-cursado-important', JSON.stringify({ taskId: 'task' }))
    document.getElementById('board').dispatchEvent(new DragEvent('drop', { bubbles: true, dataTransfer: transfer, clientX: 600, clientY: 600 }))
  })
  await expect(engine(page).locator('[data-study=important] .study-card-label')).toHaveText(/^\d+d$/)
  await engine(page).getByRole('button', { name: 'Agregar a la pizarra' }).click()
  await page.getByRole('button', { name: 'Link Youtube', exact: true }).click()
  await page.getByRole('textbox', { name: 'Link YouTube' }).fill('https://www.youtube.com/watch?v=dQw4w9WgXcQ')
  await page.getByRole('button', { name: 'Agregar', exact: true }).click()
  await expect.poll(() => engine(peer).evaluate(() => [...window.__komuboard.doc.getMap('objects').values()].filter(map => map.get('study')?.kind === 'youtube').length)).toBe(1)
  await engine(page).locator('.board-video-toolbar input').nth(0).fill('0:10')
  await engine(page).locator('.board-video-toolbar input').nth(1).fill('0:20')
  await engine(page).getByRole('button', { name: 'Aplicar', exact: true }).click()
  await expect.poll(() => engine(peer).evaluate(() => [...window.__komuboard.doc.getMap('objects').values()].find(map => map.get('study')?.kind === 'youtube').get('study').start)).toBe(10)
  assert.ok((await engine(page).locator('iframe[data-youtube-test]').boundingBox()).height > 100)
  const video = engine(page).locator('[data-study=youtube]')
  await engine(page).evaluate(() => {
    window.__komuboard.canvas.setTool('select')
    window.__komuboard.canvas.restoreStudyView({ x: 0, y: 0, zoom: 1 })
    const map = [...window.__komuboard.doc.getMap('objects').values()].find(map => map.get('study')?.kind === 'youtube')
    map.set('x', 100); map.set('y', 100)
  })
  const toolbarWidth = await video.locator('.board-video-toolbar').evaluate(el => el.offsetWidth)
  const header = await video.locator('.study-video-drag').boundingBox()
  await page.mouse.move(header.x + 80, header.y + 10)
  await page.mouse.down(); await page.mouse.move(header.x + 160, header.y + 50, { steps: 8 }); await page.mouse.up()
  await expect.poll(() => engine(page).evaluate(() => [...window.__komuboard.doc.getMap('objects').values()].find(map => map.get('study')?.kind === 'youtube').get('x'))).toBeGreaterThan(150)
  await engine(page).evaluate(() => window.__komuboard.canvas.zoomTo(0.25))
  assert.equal(await video.locator('.board-video-toolbar').evaluate(el => el.offsetWidth), toolbarWidth)
  await expect.poll(() => video.locator('.study-video-body').evaluate(el => getComputedStyle(el).transform)).toBe('matrix(0.25, 0, 0, 0.25, 0, 0)')
  await engine(page).evaluate(() => window.__komuboard.canvas.zoomTo(1))
  await send(page, 'insert', { object: { id: '', type: 'text', authorId: 'test', x: 100, y: 400, width: 320, height: 62, runs: [{ text: 'Destino' }], fontFamily: 'system-ui', fontSize: 18, align: 'left', study: { kind: 'board', reference: { boardId: 'local:important-target', name: 'Destino' } } } })
  const boardCard = engine(page).locator('[data-study=board]')
  await expect(boardCard).toBeVisible()
  const boardBox = await boardCard.boundingBox()
  await page.mouse.dblclick(boardBox.x + boardBox.width / 2, boardBox.y + boardBox.height / 2)
  await expect.poll(() => engine(page)?.url().includes('topicBoard=target')).toBe(true); await loaded(page)
  await page.getByRole('button', { name: 'Volver a la pizarra anterior' }).click(); await loaded(page, 'first')
  await peer.close()

  await page.evaluate(() => window.openBoard('second')); await loaded(page, 'second')
  await expect(page.getByText('¿Confirmás la migración?')).toHaveCount(0)
  await page.evaluate(() => window.openBoard('image')); await loaded(page, 'image')
  await expect(page.getByText('¿Confirmás la migración?')).toBeVisible()
  await page.getByRole('button', { name: 'Cancelar', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Reabrir' })).toBeVisible()
  const cancelled = await page.evaluate(async () => ({ record: await window.read('progreso/pizarra-sync/image.json'), approved: await window.read('progreso/pizarra-sync/migration-approvals.json'), original: await window.read('progreso/pizarras/image.json') }))
  assert.equal(cancelled.record.status, 'cancelled'); assert.ok(cancelled.record.draft); assert.equal(cancelled.approved.images, undefined); assert.equal(cancelled.original.content.media.length, 1)
  await page.getByRole('button', { name: 'Reabrir' }).click(); await loaded(page)
  await page.getByRole('button', { name: 'Aceptar', exact: true }).click()
  const converterVersion=await engine(page).evaluate(()=>window.__komuboard.doc.getMap('study-migration').get('report').version)
  await expect.poll(() => page.evaluate(async () => (await window.read('progreso/pizarra-sync/migration-approvals.json')).images)).toBe(converterVersion)
  assert.deepEqual(errors, [])
})

test('diagram chooser previews PlantUML, handles errors, cancels and imports into the board', { timeout: 90000 }, async t => {
  const browser = await chromium.launch({ channel: process.env.CI ? undefined : 'chrome' }); t.after(() => browser.close())
  const context = await browser.newContext({ viewport: { width: 1366, height: 900 } }); await fixture(context)
  const page = await context.newPage()
  await page.goto(origin + '/study-fixture?board=first'); await loaded(page)
  // Simulate an update removing the old lazy importer after the board has opened.
  let lateImporterRequests = 0
  await context.route(/\/(?:assets\/study-imports-[^/]+\.js|src\/study-imports\.ts)(?:\?.*)?$/, route => {
    lateImporterRequests++; return route.abort('failed')
  })
  await page.addStyleTag({ path: 'components/study-diagrams.css' })
  await page.getByRole('button', { name: 'Aceptar', exact: true }).click()
  const dock = engine(page).locator('komu-tool-dock')
  await expect(dock.locator('[data-tool="image"]')).toHaveCount(0)
  await expect(dock.getByRole('button', { name: 'PDF fijado', exact: true })).toHaveCount(0)
  const png = await page.evaluate(() => {
    const canvas = document.createElement('canvas'); canvas.width = 480; canvas.height = 180
    const ctx = canvas.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, 480, 180)
    ctx.strokeStyle = '#3b6bff'; ctx.lineWidth = 3; ctx.strokeRect(30, 60, 140, 60); ctx.strokeRect(300, 60, 140, 60)
    ctx.beginPath(); ctx.moveTo(170, 90); ctx.lineTo(300, 90); ctx.stroke()
    ctx.fillStyle = '#172033'; ctx.font = '20px sans-serif'; ctx.fillText('Alice', 65, 97); ctx.fillText('Bob', 350, 97)
    return canvas.toDataURL('image/png').split(',')[1]
  })
  let renderCalls = 0
  await context.route('**/api/diagrams/plantuml', async route => {
    renderCalls++
    const { source } = route.request().postDataJSON()
    if (source.includes('invalid')) return route.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ error: 'Syntax Error: line 2' }) })
    if (source.includes('slow')) await new Promise(resolve => setTimeout(resolve, 1800))
    return route.fulfill({ contentType: 'image/png', body: Buffer.from(png, 'base64') })
  })
  const initialObjects = await engine(page).evaluate(() => window.__komuboard.doc.getMap('objects').size)
  await dock.getByRole('button', { name: 'Diagramas', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Diagramas', exact: true })
  await expect(dialog.getByRole('button', { name: /Venn/ })).toBeDisabled()
  await dialog.getByRole('button', { name: /PlantUML/ }).click()
  const code = page.getByRole('textbox', { name: 'Código PlantUML' })
  const insert = page.getByRole('button', { name: 'Insertar', exact: true })
  await expect(insert).toBeDisabled(); assert.equal(renderCalls, 0)
  await code.fill('@startuml\nAlice -> Bob: Hola\n@enduml')
  await expect(insert).toBeEnabled()
  const preview = page.getByRole('img', { name: 'Vista previa de PlantUML' })
  await expect.poll(() => preview.evaluate(el => el.naturalWidth)).toBe(480)
  const codeBounds = await code.boundingBox(), previewBounds = await preview.boundingBox()
  assert.ok(codeBounds.x + codeBounds.width < previewBounds.x)
  await page.screenshot({ path: 'test-results/study-diagrams-preview.png' })
  const slowRequest = page.waitForRequest(request => request.url().includes('/api/diagrams/plantuml') && request.postDataJSON().source.includes('slow'))
  await code.fill('@startuml\nAlice -> Bob: slow\n@enduml'); await slowRequest
  await code.fill('@startuml\nAlice -> Bob: latest\n@enduml')
  await expect(insert).toBeEnabled()
  const latestPreview = await preview.getAttribute('src')
  await page.waitForTimeout(1500) // the superseded render finishes after the latest preview
  await expect(preview).toHaveAttribute('src', latestPreview)
  await code.fill('invalid')
  await expect(insert).toBeDisabled()
  await expect(page.getByRole('alert')).toContainText('Syntax Error: line 2')
  await page.getByRole('button', { name: 'Cancelar', exact: true }).click()
  assert.equal(await engine(page).evaluate(() => window.__komuboard.doc.getMap('objects').size), initialObjects)
  await dock.getByRole('button', { name: 'Diagramas', exact: true }).click()
  await page.getByRole('button', { name: /PlantUML/ }).click()
  await code.fill('@startuml\nAlice -> Bob: Listo\n@enduml')
  await expect(insert).toBeEnabled()
  await insert.click()
  await expect(page.getByRole('dialog', { name: 'PlantUML', exact: true })).toHaveCount(0)
  await expect.poll(() => engine(page).evaluate(() => [...window.__komuboard.doc.getMap('objects').values()].filter(map => map.get('type') === 'image').length)).toBe(1)
  await page.getByRole('button', { name: 'Volver a Estudio', exact: true }).click()
  await page.getByRole('button', { name: 'Reabrir', exact: true }).click(); await loaded(page)
  await expect.poll(() => engine(page).evaluate(() => [...window.__komuboard.doc.getMap('objects').values()].filter(map => map.get('type') === 'image').length)).toBe(1)
  const diagramId = await engine(page).evaluate(() => {
    window.__komuboard.canvas.setTool('select')
    window.__komuboard.canvas.restoreStudyView({ x: 0, y: 0, zoom: 1 })
    const image = [...window.__komuboard.doc.getMap('objects').values()].find(map => map.get('type') === 'image')
    image.set('x',200); image.set('y',300)
    return image.get('id')
  })
  const savedSource = '@startuml\nAlice -> Bob: Listo\n@enduml'
  assert.equal(await engine(page).evaluate(id => window.__komuboard.doc.getMap('objects').get(id).get('plantumlSource'), diagramId), savedSource)
  const imageBox = await engine(page).locator(`.komu-image[data-id="${diagramId}"]`).boundingBox()
  await page.mouse.move(imageBox.x + imageBox.width / 2, imageBox.y + imageBox.height / 2)
  await page.mouse.down()
  await expect(code).toHaveValue(savedSource)
  await page.mouse.up()
  await code.fill('@startuml\nAlice -> Bob: Editado\n@enduml')
  const replace = page.getByRole('button', { name: 'Reinsertar', exact: true })
  await expect(replace).toBeEnabled()
  await replace.click()
  await expect(page.getByRole('dialog', { name: 'PlantUML', exact: true })).toHaveCount(0)
  const updated = await engine(page).evaluate(id => {
    const images = [...window.__komuboard.doc.getMap('objects').values()].filter(map => map.get('type') === 'image')
    return { count:images.length, image:window.__komuboard.doc.getMap('objects').get(id).toJSON() }
  }, diagramId)
  assert.equal(updated.count,1)
  assert.equal(updated.image.plantumlSource,'@startuml\nAlice -> Bob: Editado\n@enduml')
  assert.equal(updated.image.x,200); assert.equal(updated.image.y,300)
  await page.setViewportSize({ width: 390, height: 844 })
  await engine(page).locator('komu-tool-dock').getByRole('button', { name: 'Diagramas', exact: true }).click()
  await page.getByRole('button', { name: /PlantUML/ }).click()
  await expect(code).toBeVisible()
  const mobileCode = await code.boundingBox(), mobilePreview = await page.getByRole('region', { name: 'Vista previa del diagrama' }).boundingBox()
  assert.ok(mobileCode.y + mobileCode.height <= mobilePreview.y)
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog', { name: 'PlantUML', exact: true })).toHaveCount(0)
  assert.equal(lateImporterRequests, 0, 'inserting and editing diagrams must not fetch a lazy importer')
})

test('PDF access selects outside its name and edits only a tap on the text', { timeout: 60000 }, async t => {
  const browser = await chromium.launch({ channel: process.env.CI ? undefined : 'chrome' }); t.after(() => browser.close())
  const context = await browser.newContext(); await fixture(context)
  const page = await context.newPage(); await page.goto(origin + '/study-fixture?board=first'); await loaded(page)
  await page.getByRole('button', { name: 'Aceptar', exact: true }).click()
  const frame = engine(page)
  const id = await frame.evaluate(() => {
    const { doc, canvas } = window.__komuboard
    const pdf = [...doc.getMap('objects').values()].find(m => m.get('study')?.kind === 'pdf')
    doc.transact(() => { pdf.set('x', 200); pdf.set('y', 250); pdf.set('width', 400); pdf.set('height', 100) })
    canvas.restoreStudyView({ x: 0, y: 0, zoom: 1 }); canvas.setTool('select'); return pdf.get('id')
  })
  const card = frame.locator(`[data-id="${id}"][data-study="pdf"]`)
  await card.click({ position: { x: 390, y: 90 }, force: true })
  await page.waitForTimeout(600)
  await expect(frame.locator('.komu-text-editor')).toHaveCount(0)
  assert.deepEqual(await frame.evaluate(() => window.__komuboard.canvas.studySelectionIds()), [id])
  const point = await card.evaluate(el => {
    const text = document.createTreeWalker(el, NodeFilter.SHOW_TEXT).nextNode()
    const range = document.createRange(); range.selectNodeContents(text)
    const rect = range.getClientRects()[0], box = el.getBoundingClientRect()
    return { x: rect.left - box.left + 5, y: rect.top - box.top + rect.height / 2 }
  })
  await card.click({ position: point, force: true })
  await expect(frame.locator('.komu-text-editor')).toBeVisible()
})

test('manual tool settings survive reload and long typing pans vertically without changing zoom', { timeout: 90000 }, async t => {
  const browser = await chromium.launch({ channel: process.env.CI ? undefined : 'chrome' }); t.after(() => browser.close())
  const context = await browser.newContext(); await fixture(context)
  const page = await context.newPage(); await page.goto(origin + '/study-fixture?board=first'); await loaded(page)
  await page.getByRole('button', { name: 'Aceptar', exact: true }).click()
  let frame = engine(page)
  await frame.locator('[data-tool="pen"]').click()
  await frame.locator('komu-draw-bar [data-color="#f24822"]').click()
  await frame.locator('komu-draw-bar [data-pop="width"]').click()
  await frame.locator('[data-width]').evaluate(input => { input.value = '13'; input.dispatchEvent(new Event('input', { bubbles: true })) })
  await page.keyboard.press('Escape')
  await frame.evaluate(() => { const {canvas}=window.__komuboard; canvas.setTool('select'); canvas.restoreStudyView({x:0,y:0,zoom:1}); canvas.textLayer.editOrCreate({x:600,y:300}) })
  await frame.locator('.komu-text-bar [data-act="size"]').click()
  await frame.locator('.ctb-pop-size .ctb-pop-item').nth(2).click()
  await page.keyboard.insertText('Preferencias')
  await page.keyboard.press('Escape')
  await page.reload(); await loaded(page)
  frame = engine(page)
  assert.deepEqual(await frame.evaluate(() => { const p=window.__komuboard.canvas.studyToolPreferences(); return [p.color,p.width] }), ['#f24822',13])
  const before = await frame.evaluate(() => {
    const {canvas}=window.__komuboard; canvas.setTool('select'); canvas.restoreStudyView({x:0,y:0,zoom:1})
    canvas.textLayer.editOrCreate({x:650,y:300}); return canvas.captureStudyReviewView()
  })
  await expect(frame.locator('.komu-text-editor')).toHaveCSS('font-size','40px')
  await page.keyboard.insertText(Array.from({length:35},(_,i)=>'Línea '+i).join('\n'))
  await expect.poll(() => frame.evaluate(() => window.__komuboard.canvas.captureStudyReviewView().center.y)).toBeGreaterThan(before.center.y)
  const after = await frame.evaluate(() => {
    const {canvas}=window.__komuboard
    return {view:canvas.captureStudyReviewView(),scroll:[document.querySelector('.text-layer').scrollTop,document.getElementById('board').scrollTop,document.getElementById('app').scrollTop]}
  })
  assert.equal(after.view.zoom,before.zoom); assert.equal(after.view.center.x,before.center.x)
  assert.deepEqual(after.scroll,[0,0,0])
  await frame.evaluate(() => { window.__komuboard.canvas.zoomTo(.5); window.__komuboard.canvas.zoomTo(1) })
  const restored = await frame.evaluate(() => window.__komuboard.canvas.captureStudyReviewView())
  assert.ok(Math.abs(restored.center.x-after.view.center.x)<.01); assert.ok(Math.abs(restored.center.y-after.view.center.y)<.01)
})

test('shortcut typography keeps its line breaks and proportions across zoom levels', { timeout: 60000 }, async t => {
  const browser = await chromium.launch({ channel: process.env.CI ? undefined : 'chrome' }); t.after(() => browser.close())
  const context = await browser.newContext(); await fixture(context)
  const page = await context.newPage()
  await page.goto(origin + '/study-fixture?board=first'); await loaded(page)
  await page.getByRole('button', { name: 'Aceptar', exact: true }).click()
  const ids = await engine(page).evaluate(() => {
    const doc = window.__komuboard.doc, objects = doc.getMap('objects')
    const pdf = [...objects.values()].find(map => map.get('study')?.kind === 'pdf')
    const board = new pdf.constructor()
    for (const [key, value] of pdf.entries()) board.set(key, structuredClone(value))
    board.set('id', 'zoom-board'); board.set('study', { kind: 'board', reference: { boardId: 'target', name: 'Destino' } })
    objects.set('zoom-board', board); doc.getArray('order').push(['zoom-board'])
    for (const item of [pdf, board]) {
      item.set('runs', [{ text: 'U8-Series-cronol_gicas.pdf' }]); item.set('width', 310)
      item.set('x', 30); item.set('y', item === pdf ? 30 : 140)
    }
    return [pdf.get('id'), 'zoom-board']
  })
  const measurements = []
  for (const zoom of [1, .56, .39, .17, 1.37]) {
    await engine(page).evaluate(zoom => window.__komuboard.canvas.restoreStudyView({ x: 100, y: 100, zoom }), zoom)
    await engine(page).evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
    measurements.push(await engine(page).evaluate(({ ids, zoom }) => ids.map(id => {
      const el = document.querySelector(`.komu-text[data-id="${id}"]:not(.komu-text-editor)`)
      const range = document.createRange(); range.selectNodeContents(el)
      const rects = [...range.getClientRects()].filter(rect => rect.width > 0)
      return { lines: new Set(rects.map(rect => Math.round(rect.top * 100) / 100)).size,
        font: getComputedStyle(el).fontSize, width: el.getBoundingClientRect().width / zoom,
        height: el.getBoundingClientRect().height / zoom }
    }), { ids, zoom }))
  }
  for (const sample of measurements.slice(1)) sample.forEach((item, index) => {
    assert.equal(item.lines, measurements[0][index].lines)
    assert.equal(item.font, measurements[0][index].font)
    assert.ok(Math.abs(item.width - measurements[0][index].width) < .1)
    assert.ok(Math.abs(item.height - measurements[0][index].height) < .1)
  })
})

test('PDF names edit on one click, open on double click and retain their destination', { timeout: 60000 }, async t => {
  const browser = await chromium.launch({ channel: process.env.CI ? undefined : 'chrome' }); t.after(() => browser.close())
  const context = await browser.newContext(); await fixture(context)
  const page = await context.newPage()
  await page.goto(origin + '/study-fixture?board=first'); await loaded(page)
  await page.getByRole('button', { name: 'Aceptar', exact: true }).click()
  const pdf = () => engine(page).locator('[data-study="pdf"]').filter({ hasText: 'Uno.pdf' })
  const id = await pdf().getAttribute('data-id')
  const card = () => engine(page).locator(`.komu-text[data-id="${id}"]:not(.komu-text-editor)`)
  const originalHref = await card().locator('a').getAttribute('href')
  await send(page, 'toggle-theme')
  await expect(card()).toHaveCSS('background-color', 'rgb(30, 41, 59)')
  await expect(card().locator('a')).toHaveCSS('color', 'rgb(147, 197, 253)')
  // Only the rendered name enters the engine's ordinary text editor.
  await card().locator('a').click({ force: true })
  const editor = engine(page).locator('.komu-text-editor [contenteditable=true],.komu-text-editor[contenteditable=true]')
  await expect(editor).toBeVisible()
  await expect(engine(page).locator('.komu-text-editor')).toHaveCSS('background-color', 'rgb(30, 41, 59)')
  await editor.fill('Mi resumen de ecuaciones')
  // Open from the active editor before focus can leave the iframe. It must
  // synchronously finish editing so no enlarged duplicate survives the reader.
  await editor.press('<')
  assert.equal(await engine(page).evaluate(() => window.__komuboard.canvas.textLayer.isEditing()), false)
  await expect(page.getByTitle('Lector de PDF de la pizarra')).toBeVisible()
  await expect(engine(page).locator('.komu-text-editor')).toHaveCount(0)
  const firstReader = page.frames().find(frame => frame.url().includes('mode=reader'))
  await firstReader.locator('body').press('Escape')
  await expect(page.getByTitle('Lector de PDF de la pizarra')).toHaveCount(0)
  await expect(editor).toBeFocused()
  await expect(editor).toHaveText('Mi resumen de ecuaciones')
  await page.keyboard.insertText('!')
  await expect(editor).toHaveText('Mi resumen de ecuaciones!')
  await editor.press('Backspace')
  await editor.press('Escape')
  const widths = []
  for (const zoom of [.17, .7]) {
    await engine(page).evaluate(zoom => window.__komuboard.canvas.restoreStudyView({ x: 200, y: 200, zoom }), zoom)
    await expect.poll(() => card().evaluate(el => parseFloat(el.style.width))).toBeGreaterThan(0)
    await engine(page).evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
    widths.push(await card().evaluate(el => el.getBoundingClientRect().width))
  }
  assert.ok(Math.abs(widths[1] / widths[0] - .7 / .17) < .05)
  await expect(engine(page).locator('.komu-text-editor')).toHaveCount(0)
  await expect(card().locator('a')).toHaveText('Mi resumen de ecuaciones')
  await expect(card().locator('a')).toHaveAttribute('href', originalHref)
  await card().locator('a').dblclick({ force: true })
  await expect(page.getByTitle('Lector de PDF de la pizarra')).toBeVisible()
  const reader = page.frames().find(frame => frame.url().includes('mode=reader'))
  assert.equal(await reader.evaluate(() => window.reference.materialId), 1)
  await expect(card()).not.toHaveClass(/study-opening/)
  await reader.locator('body').press('Escape')
  await expect(page.getByTitle('Lector de PDF de la pizarra')).toHaveCount(0)
  await page.getByRole('button', { name: 'Volver a Estudio', exact: true }).click()
  await page.getByRole('button', { name: 'Reabrir', exact: true }).click(); await loaded(page)
  await expect(card().locator('a')).toHaveText('Mi resumen de ecuaciones')
  await expect(card().locator('a')).toHaveAttribute('href', originalHref)
})

test('dragged shortcuts use native text links and repair existing saved cards', { timeout: 60000 }, async t => {
  const browser = await chromium.launch({ channel: process.env.CI ? undefined : 'chrome' }); t.after(() => browser.close())
  const context = await browser.newContext(); await fixture(context)
  const page = await context.newPage()
  await page.goto(origin + '/study-fixture?board=first'); await loaded(page)
  await page.getByRole('button', { name: 'Aceptar', exact: true }).click()
  await engine(page).evaluate(() => {
    const transfer = new DataTransfer()
    transfer.setData('application/x-cursado-shortcut', JSON.stringify({ name: 'nlm', url: 'https://notebooklm.google.com/notebook/native-link' }))
    document.getElementById('board').dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: transfer, clientX: 500, clientY: 300 }))
  })
  const link = () => engine(page).locator('.komu-text a[href="https://notebooklm.google.com/notebook/native-link"]')
  await expect(link()).toHaveText('nlm')
  const id = await link().evaluate(el => el.closest('[data-id]').dataset.id)
  const box = await link().boundingBox()
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2); await page.mouse.down()
  await page.mouse.move(box.x + 120, box.y + 80, { steps: 10 }); await page.mouse.up()
  assert.equal(context.pages().length, 1)
  // Simulate an already saved shortcut from the previous implementation.
  await engine(page).evaluate(id => {
    const map = window.__komuboard.doc.getMap('objects').get(id)
    map.set('study', { kind: 'shortcut', reference: { name: 'nlm', url: 'https://notebooklm.google.com/notebook/native-link' } })
    map.set('runs', [{ text: 'nlm' }])
  }, id)
  await page.getByRole('button', { name: 'Volver a Estudio', exact: true }).click()
  await page.getByRole('button', { name: 'Reabrir', exact: true }).click(); await loaded(page)
  await expect(link()).toHaveText('nlm')
  await context.route('https://notebooklm.google.com/**', route => route.fulfill({ body: 'NotebookLM' }))
  await link().hover({ force: true })
  const [popup] = await Promise.all([
    page.waitForEvent('popup'),
    link().click({ force: true }),
  ])
  await popup.waitForURL('https://notebooklm.google.com/notebook/native-link')
})

test('library navigation replaces board sessions instead of accumulating embedded boards', { timeout: 90000 }, async t => {
  const browser = await chromium.launch({ channel: process.env.CI ? undefined : 'chrome' }); t.after(() => browser.close())
  const context = await browser.newContext(); await fixture(context)
  const page = await context.newPage()
  await page.goto(origin + '/study-fixture?board=first'); await loaded(page)
  for (const boardId of ['second', 'target', 'first']) {
    const accept = page.getByRole('button', { name: 'Aceptar', exact: true })
    if (await accept.isVisible()) await accept.click()
    await engine(page).getByRole('button', { name: 'Agregar a la pizarra' }).click()
    await page.getByRole('button', { name: 'Biblioteca', exact: true }).click()
    const previous = page.frames().find(frame => frame.url().includes('/study-board/index.html'))
    const libraryFrame = page.frames().find(frame => frame.url().includes('/biblioteca/pizarra'))
    await libraryFrame.evaluate(boardId => {
      const params = new URLSearchParams(location.search)
      parent.postMessage({ type: 'board-library:open-board', session: params.get('session'), boardId: params.get('boardId'), reference: { boardId: `local:important-${boardId}`, name: boardId } }, location.origin)
    }, boardId)
    await loaded(page, boardId)
    await expect(page.locator('iframe')).toHaveCount(1)
    await expect.poll(() => previous.isDetached()).toBe(true)
    assert.ok(await page.evaluate(async id => (await window.read(`progreso/pizarra-sync/${id}.json`)).draft, new URL(previous.url()).searchParams.get('topicBoard')))
  }
  await page.getByRole('button', { name: 'Volver a la pizarra anterior' }).click(); await loaded(page, 'target')
  await expect(page.locator('iframe')).toHaveCount(1)
  // The same adapter used by subjects and Important tasks delegates before
  // creating a session when it runs inside the library's React context.
  await page.evaluate(() => window.delegateBoard())
  await expect(page.locator('iframe')).toHaveCount(0)
  await expect.poll(() => page.evaluate(() => window.delegatedBoard?.boardId)).toBe('local:important-target')
})

test('Shapes stay active for repeated arrows and figures until Escape or a tool change', { timeout: 60000 }, async t => {
  const browser = await chromium.launch({ channel: process.env.CI ? undefined : 'chrome' }); t.after(() => browser.close())
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } })
  await context.addInitScript(() => localStorage.setItem('komuboard-identity-nudged', '1'))
  const page = await context.newPage(), errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.goto((process.env.STUDY_ENGINE_URL || origin + '/') + '?room=repeat-shapes-' + crypto.randomUUID())
  await page.waitForFunction(() => window.__komuboard?.provider.synced && window.__komuboard?.canvas)
  const tool = () => page.evaluate(() => window.__komuboard.canvas.tool)
  const objects = () => page.evaluate(() => [...window.__komuboard.doc.getMap('objects').values()].map(map => map.toJSON()))
  const drag = async (y) => { await page.mouse.move(700, y); await page.mouse.down(); await page.mouse.move(850, y + 40, { steps: 5 }); await page.mouse.up() }
  await page.locator('[data-tool="shapes"]').click()
  await page.locator('komu-shape-menu [data-kind="arrow"]').click()
  await drag(250); await drag(350)
  assert.equal((await objects()).filter(object => object.type === 'connector' && object.kind === 'arrow').length, 2)
  assert.equal(await tool(), 'shapes')
  await page.locator('komu-shape-menu [data-kind="rectangle"]').click()
  await page.mouse.click(700, 500); await page.keyboard.type('Uno'); await page.keyboard.press('Control+Enter')
  assert.equal(await tool(), 'shapes')
  await page.mouse.click(950, 500); await page.keyboard.type('Dos'); await page.keyboard.press('Control+Enter')
  assert.equal((await objects()).filter(object => object.shape === 'rectangle').length, 2)
  assert.equal(await tool(), 'shapes')
  await page.mouse.click(700, 700); await page.keyboard.press('Escape')
  assert.equal(await tool(), 'select')
  await page.locator('[data-tool="shapes"]').click()
  await page.locator('komu-shape-menu [data-kind="ellipse"]').click()
  await page.mouse.click(950, 700); await page.keyboard.type('Oval'); await page.locator('[data-tool="pen"]').click()
  assert.equal(await tool(), 'pen'); assert.ok((await objects()).some(object => object.shape === 'ellipse'))
  await page.locator('[data-tool="shapes"]').click()
  await page.locator('komu-shape-menu .sm-more').click()
  await page.locator('komu-shape-panel .sp-search input').fill('rect')
  await page.keyboard.press('Escape')
  assert.equal(await tool(), 'select'); await expect(page.locator('komu-shape-panel')).toBeHidden()
  await page.locator('[data-tool="shapes"]').click()
  await page.locator('komu-shape-menu [data-kind="arrow"]').click()
  const count = (await objects()).length
  await page.mouse.move(500, 850); await page.mouse.down(); await page.mouse.move(650, 900, { steps: 5 }); await page.keyboard.press('Escape'); await page.mouse.up()
  assert.equal(await tool(), 'select'); assert.equal((await objects()).length, count)
  assert.deepEqual(errors, [])
})

test('simultaneous first migration converges without duplicate objects or z-order entries', { timeout: 60000 }, async t => {
  const browser = await chromium.launch({ channel: process.env.CI ? undefined : 'chrome' }); t.after(() => browser.close())
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } }); await fixture(context)
  const a = await context.newPage(), b = await context.newPage()
  await a.goto(origin + '/study-fixture?defer=1'); await a.waitForFunction(() => window.openBoard)
  await b.goto(origin + '/study-fixture?defer=1'); await b.waitForFunction(() => window.openBoard)
  await Promise.all([a.evaluate(() => window.openBoard('target')), b.evaluate(() => window.openBoard('target'))])
  await Promise.all([loaded(a, 'target'), loaded(b, 'target')])
  const snapshot = page => engine(page).evaluate(() => ({ order: window.__komuboard.doc.getArray('order').toArray(), objects: window.__komuboard.doc.getMap('objects').toJSON() }))
  await expect.poll(() => snapshot(a)).toEqual(await snapshot(b))
  const result = await snapshot(a)
  assert.equal(result.order.length, 4); assert.equal(new Set(result.order).size, 4); assert.equal(Object.keys(result.objects).length, 4)
})

test('the saved Pizarra profile persists through board changes, reloads and edits in another tab', { timeout: 60000 }, async t => {
  const browser = await chromium.launch({ channel: process.env.CI ? undefined : 'chrome' }); t.after(() => browser.close())
  const context = await browser.newContext(); await fixture(context)
  await context.addInitScript(() => {
    if (!localStorage.getItem('pizarra-perfil-copia')) {
      localStorage.setItem('pizarra-perfil-copia', JSON.stringify({id:'previous-account',display_name:'Rafa',color:'#123456'}))
      localStorage.setItem('komuboard-name','Auburn Gecko')
      localStorage.setItem('komuboard-grid','lines')
    }
  })
  const page = await context.newPage()
  await page.goto(origin + '/study-fixture?defer=1'); await page.waitForFunction(() => window.openBoard)
  await page.evaluate(() => window.openBoard('profile-first')); await loaded(page)
  const openProfile = async page => {
    await engine(page).locator('#nav-toggle').click()
    await engine(page).locator('.app-menu [data-act=profile]').click()
    await expect(engine(page).locator('#profile-name')).toBeVisible()
  }
  await openProfile(page)
  await expect(engine(page).locator('#profile-name')).toHaveValue('Rafa')
  await engine(page).locator('#profile-name').fill('Rafael')
  const selectedColor = await engine(page).locator('#profile-swatches button').first().getAttribute('data-color')
  await engine(page).locator('#profile-swatches button').first().click()
  await engine(page).locator('#profile-save').click()
  await page.evaluate(() => window.openBoard('profile-second')); await loaded(page, 'profile-second')
  await openProfile(page)
  await expect(engine(page).locator('#profile-name')).toHaveValue('Rafael')
  assert.equal(await engine(page).evaluate(() => document.getElementById('board').dataset.grid), 'lines')
  await engine(page).locator('#profile-save').click()
  await page.reload(); await page.waitForFunction(() => window.openBoard)
  await page.evaluate(() => window.openBoard('profile-second')); await loaded(page)
  await openProfile(page)
  await expect(engine(page).locator('#profile-name')).toHaveValue('Rafael')
  assert.equal(await engine(page).locator('#profile-swatches button.on').getAttribute('data-color'),selectedColor)
  await engine(page).locator('#profile-save').click()
  const peer = await context.newPage()
  await peer.goto(origin + '/study-fixture?defer=1'); await peer.waitForFunction(() => window.openBoard)
  await peer.evaluate(() => window.openBoard('profile-peer')); await loaded(peer)
  await engine(peer).locator('#nav-toggle').click()
  await openProfile(page)
  await engine(page).locator('#profile-name').fill('Rafa persistente')
  await engine(page).locator('#profile-save').click()
  await expect(engine(peer).locator('.app-menu [data-profile-name]')).toHaveText('Rafa persistente')
})

test('cooperative container opens the same live room across independent devices', { timeout: 60000 }, async t => {
  const browser = await chromium.launch({ channel: process.env.CI ? undefined : 'chrome' }); t.after(() => browser.close())
  const ownerContext = await browser.newContext(), receiverContext = await browser.newContext()
  await fixture(ownerContext); await fixture(receiverContext)
  const a = await ownerContext.newPage(), b = await receiverContext.newPage(), sphereId = crypto.randomUUID()
  for (const page of [a,b]) { await page.goto(origin + '/study-fixture?defer=1'); await page.waitForFunction(() => window.openCooperativeBoard) }
  await b.evaluate(sphereId => window.openCooperativeBoard({sphereId,owner:false}), sphereId)
  await loaded(b)
  await a.evaluate(sphereId => window.openCooperativeBoard({sphereId,owner:true}), sphereId)
  await loaded(a)
  assert.equal(new URL(engine(a).url()).searchParams.get('room'), new URL(engine(b).url()).searchParams.get('room'))
  await send(a, 'insert', {object:{type:'text',runs:[{text:'Trabajo compartido'}],width:200,height:50,x:100,y:100}})
  await expect.poll(() => engine(b).evaluate(() => window.__komuboard.doc.getMap('objects').size)).toBe(1)
  const objectId = await engine(b).evaluate(() => [...window.__komuboard.doc.getMap('objects').keys()][0])
  await engine(b).evaluate(id => window.__komuboard.doc.getMap('objects').get(id).set('x',450), objectId)
  await expect.poll(() => engine(a).evaluate(id => window.__komuboard.doc.getMap('objects').get(id).get('x'),objectId)).toBe(450)
  await b.reload(); await b.waitForFunction(() => window.openCooperativeBoard)
  await b.evaluate(sphereId => window.openCooperativeBoard({sphereId,owner:false}), sphereId)
  await loaded(b)
  await expect.poll(() => engine(b).evaluate(id => window.__komuboard.doc.getMap('objects').get(id)?.get('x'),objectId)).toBe(450)
})

test('study URL reload restores the current nested board and closing clears its location', { timeout: 60000 }, async t => {
  const browser = await chromium.launch({ channel: process.env.CI ? undefined : 'chrome' }); t.after(() => browser.close())
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } }); await fixture(context)
  await context.route(/\/(?:estudio|imp|pizarra\/[^/]+\/[^/]+\/[^/?]+)(?:\?|$)/, route => route.fulfill({ contentType: 'text/html', body: '<style>body{margin:0}.fixed{position:fixed}.absolute{position:absolute}.top-3{top:12px}.left-0{left:0}.left-3{left:12px}.left-12{left:48px}.h-11{height:44px}.w-11{width:44px}.inset-0{inset:0}.h-full{height:100%}.w-full{width:100%}.flex{display:flex}iframe{border:0}</style><div id="root"></div><script type="module" src="/study-parent.js"></script>' }))
  const page = await context.newPage(), errors = []; page.on('pageerror', error => errors.push(error.message))
  await page.goto(origin + '/estudio?persist=1&untouched=yes#anchor')
  await page.getByRole('button', { name: 'Abrir pizarra', exact: true }).click(); await loaded(page, 'route-first')
  await expect.poll(() => new URL(page.url()).pathname).toBe('/pizarra/base-de-datos/4/temas')
  assert.equal(new URL(page.url()).searchParams.has('pizarra'), false)
  await send(page, 'insert', { object: { type: 'text', authorId: 'test', x: 100, y: 400, width: 320, height: 62, runs: [{ text: 'Destino' }], fontFamily: 'system-ui', fontSize: 18, align: 'left', study: { kind: 'board', reference: { boardId: 'local:important-route-second', name: 'Base de Datos · temas', topic: { cooperationWeekNumber: 5 } } } } })
  await engine(page).evaluate(() => { window.__komuboard.canvas.setTool('select'); window.__komuboard.canvas.restoreStudyView({ x: 0, y: 0, zoom: 1 }) })
  const box = await engine(page).locator('[data-study=board]').boundingBox()
  await page.mouse.dblclick(box.x + box.width / 2, box.y + box.height / 2); await loaded(page, 'route-second')
  await expect.poll(() => new URL(page.url()).pathname).toBe('/pizarra/base-de-datos/5/temas')
  await expect.poll(async () => page.evaluate(async () => { try { return (await window.read('progreso/rutas-estudio.json')).routes['/pizarra/base-de-datos/5/temas']?.key } catch { return null } })).toBe('board:route-second')
  await page.evaluate(() => { sessionStorage.clear(); history.replaceState(null, '') })
  await page.reload(); await loaded(page, 'route-second')
  await expect(page.getByRole('dialog', { name: 'Pizarra de Base de Datos · temas', exact: true })).toHaveCount(1)
  const direct = await context.newPage(); await direct.goto(page.url()); await loaded(direct, 'route-second'); await direct.close()
  assert.equal(new URL(page.url()).searchParams.get('untouched'), 'yes'); assert.equal(new URL(page.url()).hash, '#anchor')
  await page.getByRole('button', { name: 'Volver a Estudio', exact: true }).click()
  await expect.poll(() => new URL(page.url()).pathname).toBe('/estudio')
  await page.evaluate(() => window.openNamedBoard('route-third', 5)); await loaded(page, 'route-third')
  await expect.poll(() => new URL(page.url()).pathname).toBe('/pizarra/base-de-datos/5/temas-2')
  await page.reload(); await loaded(page, 'route-third')
  await page.getByRole('button', { name: 'Volver a Estudio', exact: true }).click()
  await expect.poll(() => new URL(page.url()).pathname).toBe('/estudio')
  await page.reload(); await expect(page.getByRole('button', { name: 'Abrir pizarra', exact: true })).toBeVisible()
  assert.equal(engine(page), undefined)
  await page.keyboard.press('ArrowRight')
  await expect.poll(() => new URL(page.url()).pathname).toBe('/imp')
  await expect(page.getByRole('heading', { name: 'Importantes', exact: true })).toBeVisible()
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Importantes', exact: true })).toBeVisible()
  assert.deepEqual(errors, [])
})

test('workspace resumes the last board and camera from the launcher without browser view caches', { timeout: 90000 }, async t => {
  const browser=await chromium.launch({channel:process.env.CI?undefined:'chrome'});t.after(()=>browser.close())
  const context=await browser.newContext({viewport:{width:1440,height:1000}});await fixture(context)
  await context.addInitScript(()=>{window.__komuboardAutoFit=true})
  await context.route(new RegExp('^'+origin+'/(?:estudio|imp|pizarra/[^/]+/[^/]+/[^/?]+)?(?:\\?|$)'),route=>route.fulfill({contentType:'text/html',body:'<style>body{margin:0}.fixed{position:fixed}.absolute{position:absolute}.inset-0{inset:0}.flex{display:flex}.h-full{height:100%}.w-full{width:100%}iframe{border:0}</style><div id="root"></div><script type="module" src="/study-parent.js"></script>'}))
  let page=await context.newPage();const errors=[]
  page.on('pageerror',error=>errors.push(error.message))
  await page.goto(origin+'/estudio?persist=1')
  await page.getByRole('button',{name:'Abrir pizarra',exact:true}).click();await loaded(page,'route-first')
  await page.evaluate(()=>window.rememberFolder())
  const camera={x:-1425,y:318,zoom:.33}
  await engine(page).evaluate(camera=>window.__komuboard.canvas.restoreStudyView(camera),camera)
  await expect.poll(()=>page.evaluate(async()=>{try{return(await window.read('progreso/pizarra-sync/route-first.json')).view?.x}catch{return null}})).toBe(camera.x)
  await expect.poll(()=>page.evaluate(async()=>{try{return(await window.read('progreso/rutas-estudio.json')).lastLocation?.key}catch{return null}})).toBe('board:route-first')
  await page.evaluate(()=>{localStorage.clear();sessionStorage.clear()})
  await page.close()
  page=await context.newPage();page.on('pageerror',error=>errors.push(error.message))
  await page.goto(origin+'/study-fixture?defer=1');await page.evaluate(()=>localStorage.clear())
  await page.goto(origin+'/');await loaded(page,'route-first')
  await expect.poll(()=>engine(page).evaluate(()=>window.__komuboard.canvas.captureStudyView())).toEqual(camera)
  assert.equal(new URL(page.url()).pathname,'/pizarra/base-de-datos/4/temas')
  // Closing during the final debounce retains the exact camera synchronously.
  const finalView={x:-812,y:-400,zoom:.75}
  await engine(page).evaluate(view=>window.__komuboard.canvas.restoreStudyView(view),finalView)
  await page.evaluate(()=>window.dispatchEvent(new Event('beforeunload')))
  await page.close()
  page=await context.newPage();page.on('pageerror',error=>errors.push(error.message))
  await page.goto(origin+'/estudio');await loaded(page,'route-first')
  await expect.poll(()=>engine(page).evaluate(()=>window.__komuboard.canvas.captureStudyView())).toEqual(finalView)
  // Explicit Home navigation stays at the launcher once, without erasing the saved board.
  await page.evaluate(()=>sessionStorage.setItem('study-show-home-once','1'))
  await page.goto(origin+'/');await expect(page.getByRole('navigation',{name:'Elegir aplicación'})).toBeVisible()
  assert.equal(new URL(page.url()).pathname,'/')
  assert.deepEqual(errors,[])
})

test('dense Study board composites zoom and pan frames, then restores crisp geometry and editing', { timeout: 60000 }, async t => {
  const browser = await chromium.launch({ channel: process.env.CI ? undefined : 'chrome' }); t.after(() => browser.close())
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } }); await fixture(context)
  await context.route('**/img/zoom-diagram.svg', route => route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="4096" height="8192"><rect width="4096" height="8192" fill="white"/><path d="M0 0L4096 8192" stroke="black"/></svg>' }))
  const page = await context.newPage(), errors = []; page.on('pageerror', error => errors.push(error.message))
  await page.goto(origin + '/study-fixture?defer=1'); await page.waitForFunction(() => window.openBoard)
  await page.evaluate(() => window.openBoard('dense-zoom')); await loaded(page)
  const frame = engine(page)
  await frame.evaluate(() => {
    const { doc, canvas } = window.__komuboard, objects = doc.getMap('objects')
    doc.transact(() => {
      const order = []
      for (let index = 0; index < 240; index++) {
        const id = 'dense-' + index, map = new objects.constructor()
        objects.set(id, map)
        const value = { id, type: 'text', authorId: 'test', x: 80 + index % 20 * 60, y: 130 + Math.floor(index / 20) * 48, width: 58, height: 30, fontSize: 12, fontFamily: 'system-ui', align: 'left', runs: [{ text: 'Elemento ' + index }] }
        for (const [key, entry] of Object.entries(value)) map.set(key, entry)
        order.push(id)
      }
      for (let index = 0; index < 4; index++) {
        const id = 'zoom-image-' + index, map = new objects.constructor()
        objects.set(id, map)
        for (const [key, value] of Object.entries({ id, type: 'image', authorId: 'test', src: 'zoom-diagram.svg', x: 1800 + index * 250, y: 200, width: 200, height: 400 })) map.set(key, value)
        order.push(id)
      }
      doc.getArray('order').push(order)
    })
    canvas.setTool('select'); canvas.restoreStudyView({ x: 0, y: 0, zoom: 1 })
  })
  const element = frame.locator('[data-id="dense-100"]'), layer = frame.locator('.text-layer')
  await expect(element).toBeVisible()
  const original = await element.getAttribute('style')
  await frame.evaluate(() => {
    window.childCameraWrites = 0
    window.cameraObserver = new MutationObserver(records => { window.childCameraWrites += records.filter(record => record.target !== document.querySelector('.text-layer') && record.attributeName === 'style').length })
    window.cameraObserver.observe(document.querySelector('.text-layer'), { subtree: true, attributes: true, attributeFilter: ['style'] })
  })
  const iframeBox = await page.locator('iframe').first().boundingBox()
  await page.mouse.move(iframeBox.x + 700, iframeBox.y + 500)
  const during = await frame.evaluate(async () => {
    const target = document.querySelector('.konvajs-content canvas')
    for (let step = 0; step < 5; step++) {
      target.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, clientX: 700, clientY: 500, deltaY: -30 }))
      await new Promise(resolve => requestAnimationFrame(resolve))
    }
    return { writes: window.childCameraWrites, style: document.querySelector('[data-id="dense-100"]').getAttribute('style'), transform: document.querySelector('.text-layer').style.transform, moving: document.querySelector('.text-layer').dataset.cameraMotion }
  })
  assert.equal(during.moving, 'true')
  assert.equal(during.style, original)
  assert.equal(during.writes, 0)
  assert.notEqual(during.transform, '')
  await expect(layer).not.toHaveAttribute('data-camera-motion', 'true')
  const geometry = await frame.evaluate(() => {
    const { canvas, doc } = window.__komuboard, view = canvas.captureStudyReviewView(), el = document.querySelector('[data-id="dense-100"]'), rect = el.getBoundingClientRect()
    return { zoom: view.zoom, width: rect.width, styleWidth: parseFloat(el.style.width), sourceWidth: doc.getMap('objects').get('dense-100').get('width') }
  })
  assert.ok(Math.abs(geometry.width - geometry.sourceWidth * geometry.zoom) < 1)
  assert.ok(Math.abs(geometry.styleWidth - geometry.sourceWidth * geometry.zoom) < .01)
  // Large camera changes must mount newly visible images rather than leave holes.
  await frame.evaluate(() => window.__komuboard.canvas.restoreStudyView({ x: 0, y: 0, zoom: .4 }))
  await expect(frame.locator('.komu-image')).toHaveCount(4)
  await frame.evaluate(() => { window.cameraObserver.disconnect(); window.__komuboard.canvas.setTool('hand') })
  await page.mouse.move(iframeBox.x + 700, iframeBox.y + 700); await page.mouse.down()
  await page.mouse.move(iframeBox.x + 800, iframeBox.y + 750, { steps: 5 })
  await expect(layer).toHaveAttribute('data-camera-motion', 'true')
  await page.mouse.up(); await expect(layer).not.toHaveAttribute('data-camera-motion', 'true')
  // A new pointer action immediately flushes the preview before selection/hit testing.
  await page.mouse.wheel(0, -30); await expect(layer).toHaveAttribute('data-camera-motion', 'true')
  await frame.evaluate(() => window.__komuboard.canvas.setTool('select'))
  await expect(layer).not.toHaveAttribute('data-camera-motion', 'true')
  await page.mouse.wheel(0, -30); await expect(layer).toHaveAttribute('data-camera-motion', 'true')
  // Document changes stay deferred during the composited gesture; verify fresh geometry after it settles.
  await frame.evaluate(() => window.__komuboard.doc.getMap('objects').get('dense-100').set('x', 130))
  await expect(layer).not.toHaveAttribute('data-camera-motion', 'true')
  const updated = await frame.evaluate(() => {
    const { canvas } = window.__komuboard
    const view = canvas.worldViewport(), zoom = canvas.captureStudyReviewView().zoom
    return { left: parseFloat(document.querySelector('[data-id="dense-100"]').style.left), expected: (130 - view.x) * zoom }
  })
  assert.ok(Math.abs(updated.left - updated.expected) < .01, JSON.stringify(updated))
  assert.deepEqual(errors, [])
})

test('diagram roots open the complete image on a tap, while dragging keeps the board editable', { timeout: 60000 }, async t => {
  const browser = await chromium.launch({ channel: process.env.CI ? undefined : 'chrome' }); t.after(() => browser.close())
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } }); await fixture(context)
  const requested = []
  await context.route('**/img/tap-diagram-*', route => {
    const name = route.request().url().split('/').at(-1)
    if (route.request().frame().parentFrame() === null) requested.push(name)
    return route.fulfill({ contentType: 'image/svg+xml', headers: { 'Access-Control-Allow-Origin': '*' }, body: `<svg xmlns="http://www.w3.org/2000/svg" width="${name.includes('full') ? 1000 : 100}" height="${name.includes('full') ? 600 : 60}"><rect width="100%" height="100%" fill="blue"/></svg>` })
  })
  const page = await context.newPage()
  await page.goto(origin + '/study-fixture?defer=1'); await page.waitForFunction(() => window.openBoard)
  await page.evaluate(() => window.openBoard('diagram-tap')); await loaded(page)
  const frame = engine(page)
  await send(page, 'insert', { object: { id: 'diagram-root', type: 'image', src: 'tap-diagram-root.svg', plantumlFullSrc: 'tap-diagram-full.svg', plantumlSource: 'mindmap\n  root((Root))\n    Child', x: 300, y: 300, width: 100, height: 60 } })
  await frame.evaluate(() => { window.__komuboard.canvas.setTool('select'); window.__komuboard.canvas.restoreStudyView({ x: 0, y: 0, zoom: 1 }) })
  const root = frame.locator('.komu-image:has(img[src*="tap-diagram-root.svg"])')
  await expect(root).toBeVisible()
  const reader = page.getByRole('dialog', { name: 'Visor de imágenes de la pizarra', exact: true })
  const box = await root.boundingBox()
  await page.mouse.move(box.x + 30, box.y + 25); await page.mouse.down()
  await page.mouse.move(box.x + 80, box.y + 70, { steps: 5 }); await page.mouse.up()
  await expect(reader).toHaveCount(0)
  const moved = await root.boundingBox()
  await page.mouse.click(moved.x + moved.width / 2, moved.y + moved.height / 2)
  await expect(reader).toBeVisible()
  await expect.poll(() => requested).toEqual(['tap-diagram-full.svg'])
  await page.getByRole('button', { name: 'Volver a la pizarra', exact: true }).click()
  await expect(reader).toHaveCount(0)
  await expect(root).toBeVisible()
  assert.ok((await root.locator('img').getAttribute('src')).includes('tap-diagram-root.svg'))
})

test('image reader opens on double click, loads one image at a time and returns without editing the board', { timeout: 60000 }, async t => {
  const browser = await chromium.launch({ channel: process.env.CI ? undefined : 'chrome' }); t.after(() => browser.close())
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } }); await fixture(context)
  const requests = [], errors = []
  await context.route('**/img/reader-*', route => {
    if (route.request().frame().parentFrame() === null) {
      const name = route.request().url().split('/').at(-1)
      requests.push(name)
      if (name === 'reader-third.svg') return route.fulfill({ status: 404, body: '' })
    }
    return route.fulfill({ contentType: 'image/svg+xml', headers: { 'Access-Control-Allow-Origin': '*' }, body: '<svg xmlns="http://www.w3.org/2000/svg" width="4096" height="8192"><rect width="4096" height="8192" fill="white"/><rect x="100" y="800" width="1500" height="6500" fill="#a0d0ff"/><text x="500" y="500" font-size="100">Diagrama grande</text></svg>' })
  })
  const page = await context.newPage(); page.on('pageerror', error => errors.push(error.message))
  await page.goto(origin + '/study-fixture?defer=1'); await page.waitForFunction(() => window.openBoard)
  await page.evaluate(() => window.openBoard('image-reader')); await loaded(page)
  for (const [index, src] of ['reader-first.svg', 'reader-second.svg', 'reader-third.svg'].entries()) {
    await send(page, 'insert', { object: { type: 'image', src, x: 200 + index * 500, y: 300, width: 300, height: 150, rotation: 0, ...(index === 0 ? { plantumlSource: '@startuml\nA -> B\n@enduml' } : {}) } })
  }
  const frame = engine(page)
  await expect(frame.locator('.komu-image')).toHaveCount(3)
  await frame.evaluate(() => { window.__komuboard.canvas.setTool('select'); window.__komuboard.canvas.restoreStudyView({ x: 0, y: 0, zoom: 1 }) })
  const before = await frame.evaluate(() => JSON.stringify([...window.__komuboard.doc.getMap('objects').values()].map(map => map.toJSON())))
  const image = frame.locator('.komu-image').first(), box = await image.boundingBox()
  await page.mouse.dblclick(box.x + box.width / 2, box.y + box.height / 2)
  const reader = page.getByRole('dialog', { name: 'Visor de imágenes de la pizarra', exact: true })
  await expect(reader).toBeVisible()
  assert.deepEqual(await reader.boundingBox(), { x: 0, y: 0, width: 1440, height: 1000 })
  await expect(reader.getByText('Imagen 1 de 3', { exact: true })).toBeVisible()
  await expect.poll(() => requests).toEqual(['reader-first.svg'])
  await expect(reader.getByText('Cargando imagen…')).toHaveCount(0)
  const painted = () => reader.locator('[data-study-image-viewer] canvas').evaluateAll(canvases => canvases.some(canvas => {
    const context = canvas.getContext('2d')
    if (!context || !canvas.width || !canvas.height) return false
    const pixel = context.getImageData(Math.floor(canvas.width / 2), Math.floor(canvas.height / 2), 1, 1).data
    return pixel[0] > 240 && pixel[1] > 240 && pixel[2] > 240 && pixel[3] > 240
  }))
  await expect.poll(painted).toBe(true)
  await expect(reader.getByRole('button')).toHaveCount(1)
  assert.equal(await reader.evaluate(element => getComputedStyle(element).backgroundColor), 'rgb(255, 255, 255)')
  await send(page, 'toggle-theme')
  await expect(reader).toHaveCSS('background-color', 'rgb(16, 20, 27)')
  await expect(frame.locator('.komu-image img').first()).toHaveAttribute('data-night-diagram', 'true')
  await expect(reader.locator('[data-study-image-detail]')).toHaveCSS('filter', 'invert(0.9) hue-rotate(180deg)')
  await send(page, 'night-images', { mode: 'original' })
  await expect(reader.locator('[data-study-image-detail]')).toHaveCSS('filter', 'none')
  await send(page, 'night-images', { mode: 'auto' })
  await expect(reader.locator('[data-study-image-detail]')).toHaveCSS('filter', 'invert(0.9) hue-rotate(180deg)')
  await send(page, 'toggle-theme')
  await expect(reader).toHaveCSS('background-color', 'rgb(255, 255, 255)')
  assert.deepEqual(requests, ['reader-first.svg'])
  const surface = reader.locator('[data-study-image-viewer]')
  await expect(surface).toHaveAttribute('data-render-mode', 'detail')
  const initialTransform = await reader.locator('[data-study-image-preview]').evaluate(canvas => canvas.style.transform)
  await page.evaluate(() => {
    window.readerDetailDraws = 0
    const original = CanvasRenderingContext2D.prototype.drawImage
    window.restoreReaderDraw = () => { CanvasRenderingContext2D.prototype.drawImage = original }
    CanvasRenderingContext2D.prototype.drawImage = function (...args) {
      if (document.querySelector('[data-study-image-viewer]')?.contains(this.canvas)) window.readerDetailDraws++
      return Reflect.apply(original, this, args)
    }
  })
  await page.mouse.move(700, 500); await page.mouse.wheel(0, -300)
  await expect(surface).toHaveAttribute('data-render-mode', 'preview')
  for (let step = 0; step < 6; step++) await page.mouse.wheel(0, -40)
  assert.equal(await page.evaluate(() => window.readerDetailDraws), 0)
  assert.notEqual(await reader.locator('[data-study-image-preview]').evaluate(canvas => canvas.style.transform), initialTransform)
  assert.ok(await reader.locator('[data-study-image-preview]').evaluate(canvas => Math.max(canvas.width, canvas.height) <= 2048))
  await expect(surface).toHaveAttribute('data-render-mode', 'detail')
  assert.ok(await page.evaluate(() => window.readerDetailDraws) > 0)
  await page.evaluate(() => { window.readerDetailDraws = 0 })
  await page.mouse.move(700, 500); await page.mouse.down()
  const projection = () => reader.locator('[data-study-image-preview]').evaluate(canvas => {
    const matrix = new DOMMatrix(canvas.style.transform)
    return { x: matrix.m41, y: matrix.m42, scale: matrix.m11 }
  })
  // A single pixel must be presented in full, with no spring following behind the pointer.
  const dragStart = await projection()
  await page.mouse.move(701, 501)
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  const firstPixel = await projection()
  assert.ok(Math.abs(firstPixel.x - dragStart.x - 1) < .05)
  assert.ok(Math.abs(firstPixel.y - dragStart.y - 1) < .05)
  await page.mouse.move(699, 499)
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  const reversed = await projection()
  assert.ok(Math.abs(reversed.x - firstPixel.x + 2) < .05)
  assert.ok(Math.abs(reversed.y - firstPixel.y + 2) < .05)
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  assert.deepEqual(await projection(), reversed, 'the viewer must not continue interpolating between inputs')
  await page.mouse.move(900, 600, { steps: 10 })
  await expect(surface).toHaveAttribute('data-render-mode', 'preview')
  assert.equal(await page.evaluate(() => window.readerDetailDraws), 0)
  await page.mouse.up()
  await expect(surface).toHaveAttribute('data-render-mode', 'detail')
  assert.ok(await page.evaluate(() => window.readerDetailDraws) > 0)
  await page.evaluate(() => window.restoreReaderDraw())
  assert.deepEqual(requests, ['reader-first.svg'])
  await page.keyboard.press('ArrowRight')
  await expect(reader.getByText('Imagen 2 de 3', { exact: true })).toBeVisible()
  await expect.poll(() => requests).toEqual(['reader-first.svg', 'reader-second.svg'])
  await page.keyboard.press('ArrowRight')
  await expect.poll(() => requests).toEqual(['reader-first.svg', 'reader-second.svg', 'reader-third.svg'])
  await expect(reader.getByRole('status')).toContainText('No se pudo cargar la imagen')
  await page.keyboard.press('ArrowRight')
  await expect(reader.getByText('Imagen 3 de 3', { exact: true })).toHaveCount(1)
  await page.keyboard.press('ArrowLeft')
  await expect(reader.getByText('Imagen 2 de 3', { exact: true })).toBeVisible()
  await expect(reader.getByRole('status')).toHaveCount(0)
  await page.keyboard.press('Tab')
  assert.equal(await reader.evaluate(element => element.contains(document.activeElement)), true)
  await page.keyboard.press('Escape'); await expect(reader).toHaveCount(0)
  await expect.poll(() => frame.evaluate(() => document.hasFocus())).toBe(true)
  assert.equal(await frame.evaluate(() => JSON.stringify([...window.__komuboard.doc.getMap('objects').values()].map(map => map.toJSON()))), before)
  await page.mouse.dblclick(box.x + box.width / 2, box.y + box.height / 2)
  await expect(reader).toBeVisible()
  await page.setViewportSize({ width: 390, height: 844 })
  assert.deepEqual(await reader.boundingBox(), { x: 0, y: 0, width: 390, height: 844 })
  await expect(reader.getByRole('status')).toHaveCount(0)
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  await expect.poll(painted).toBe(true)
  await page.screenshot({ path: 'test-results/study-image-reader-mobile.png' })
  await reader.getByRole('button', { name: 'Volver a la pizarra', exact: true }).click()
  await expect(reader).toHaveCount(0)
  assert.deepEqual(errors, [])
})

test('a mixed file batch imports later PDFs and releases the importer after reporting failures', { timeout: 60000 }, async t => {
  const browser = await chromium.launch({ channel: process.env.CI ? undefined : 'chrome' }); t.after(() => browser.close())
  const context = await browser.newContext(); await fixture(context)
  const page = await context.newPage()
  await page.goto(origin + '/study-fixture?defer=1'); await page.waitForFunction(() => window.openBoard)
  await page.evaluate(() => window.openBoard('mixed-import')); await loaded(page)
  await page.locator('input[type=file]').setInputFiles([
    {name:'before.pdf',mimeType:'application/pdf',buffer:onePagePdf()},
    {name:'unsupported.txt',mimeType:'text/plain',buffer:Buffer.from('no compatible')},
    {name:'broken.pdf',mimeType:'application/pdf',buffer:Buffer.from('dañado')},
    {name:'after.pdf',mimeType:'application/pdf',buffer:onePagePdf()},
  ])
  await expect.poll(() => engine(page).evaluate(() => [...window.__komuboard.doc.getMap('objects').values()].filter(map=>map.get('type')==='image').length),{timeout:30000}).toBe(2)
  await expect(page.getByText(/broken\.pdf:/)).toBeVisible()
  await page.locator('input[type=file]').setInputFiles({name:'next.csv',mimeType:'text/csv',buffer:Buffer.from('a,b\n1,2')})
  await expect.poll(() => engine(page).evaluate(() => [...window.__komuboard.doc.getMap('objects').values()].filter(map=>map.get('study')?.kind==='file').length)).toBe(2)
})

test('failed migration has one compact notice and retries uploads without losing successes; 429 recovers automatically', { timeout: 60000 }, async t => {
  const browser = await chromium.launch({ channel: process.env.CI ? undefined : 'chrome' }); t.after(() => browser.close())
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } }); await fixture(context)
  let blocked = true, throttled = false, posts = 0
  await context.route('**/img/*', route => route.request().method() === 'HEAD' ? route.fulfill({ status: 404, headers: { 'Access-Control-Allow-Origin': '*' } }) : route.continue())
  await context.route('**/upload', route => {
    if (route.request().method() !== 'POST') return route.continue()
    posts++
    const headers = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Expose-Headers': 'Retry-After', 'Retry-After': '0' }
    if (blocked && posts > 1) return route.fulfill({ status: 415, headers, body: '{}' })
    if (!blocked && !throttled) { throttled = true; return route.fulfill({ status: 429, headers, body: '{}' }) }
    return route.continue()
  })
  const page = await context.newPage(); await page.goto(origin + '/study-fixture?board=upload-failure')
  const notice = page.getByRole('alert')
  await expect(notice).toHaveCount(1)
  await expect(notice).toContainText('2 elementos')
  assert.ok((await notice.boundingBox()).height <= 240)
  assert.ok((await notice.innerText()).length < 500)
  await expect(page.getByText('¿Confirmás la migración?')).toHaveCount(0)
  assert.equal(posts, 3)
  blocked = false
  await page.getByRole('button', { name: 'Reintentar migración' }).click()
  await loaded(page, 'upload-failure')
  await expect(notice).toHaveCount(0)
  await expect(page.getByText('¿Confirmás la migración?')).toBeVisible()
  assert.equal(posts, 6); assert.equal(throttled, true)
  const result = await engine(page).evaluate(() => ({ count: window.__komuboard.doc.getMap('objects').size, order: window.__komuboard.doc.getArray('order').toArray() }))
  assert.equal(result.count, 7); assert.equal(new Set(result.order).size, 7)
})


test('calendar counters preserve source details through missing tasks, reopening and source updates', { timeout: 120000 }, async t => {
  const browser=await chromium.launch({channel:process.env.CI?undefined:'chrome'});t.after(()=>browser.close())
  const context=await browser.newContext({viewport:{width:1440,height:1000}});await fixture(context)
  const page=await context.newPage();await page.goto(origin+'/study-fixture?board=review');await loaded(page)
  await page.getByRole('button',{name:'Aceptar',exact:true}).click()
  let frame=engine(page), counter=frame.locator('[data-study=important]')
  await expect(counter).toHaveAttribute('title',/Examen · 2099-12-31/)
  const readStudy=()=>engine(page).evaluate(()=>[...window.__komuboard.doc.getMap('objects').values()].find(map=>map.get('study')?.kind==='important').get('study'))
  await expect.poll(async()=>(await readStudy()).taskSnapshot?.dueDate).toBe('2099-12-31')
  const writeTasks=async tasks=>page.evaluate(async tasks=>{
    const root=await navigator.storage.getDirectory(),dir=await root.getDirectoryHandle('progreso')
    const writer=await(await dir.getFileHandle('importantes.json')).createWritable()
    await writer.write(JSON.stringify({version:1,tasks}));await writer.close()
    dispatchEvent(new Event('cursado-workspace-saved'))
  },tasks)
  await writeTasks([])
  await expect(counter).toHaveAttribute('data-task-missing','true')
  await expect(counter.locator('.study-card-label')).toHaveText(/^\d+d$/)
  await expect(counter).toHaveAttribute('title',/Examen · 2099-12-31.*Referencia conservada: task/)
  await page.getByRole('button',{name:/Volver a Estudio/}).click()
  await page.getByRole('button',{name:'Reabrir',exact:true}).click();await loaded(page)
  frame=engine(page);counter=frame.locator('[data-study=important]')
  await expect(counter).toHaveAttribute('data-task-missing','true')
  assert.equal((await readStudy()).taskSnapshot.text,'Examen')
  const calendarBundle=await build({stdin:{resolveDir:process.cwd(),contents:`
    import {createRoot} from 'react-dom/client';
    import ImportantProgressView from './components/important-progress-view';
    import {NativeWorkspaceProvider} from './components/local-workspace-provider';
    import {importantTaskSnapshot} from './lib/important-task-link';
    const root=await navigator.storage.getDirectory(),params=new URLSearchParams(location.search);
    createRoot(document.getElementById('root')).render(<NativeWorkspaceProvider rootHandle={root}><ImportantProgressView active onBack={()=>{}} initialCalendarTaskId={params.get('taskId')} initialCalendarTaskSnapshot={importantTaskSnapshot(JSON.parse(params.get('taskSnapshot')||'null'))}/></NativeWorkspaceProvider>);
  `,loader:'tsx'},loader:{'.css':'empty'},jsx:'automatic',bundle:true,format:'esm',write:false})
  await context.route('**/calendar-regression.js',route=>route.fulfill({contentType:'text/javascript',body:calendarBundle.outputFiles[0].text}))
  await context.route('**/biblioteca/pizarra?**',route=>route.fulfill({contentType:'text/html',body:'<div id="root"></div><script type="module" src="/calendar-regression.js"></script>'}))
  await counter.getByRole('button').click()
  await expect(page.getByTitle('Biblioteca de Estudio')).toHaveAttribute('src',/taskSnapshot=/)
  const url=new URL(await page.getByTitle('Biblioteca de Estudio').getAttribute('src'),origin)
  assert.equal(url.searchParams.get('taskId'),'task')
  assert.equal(JSON.parse(url.searchParams.get('taskSnapshot')).dueDate,'2099-12-31')
  let calendar=page.frameLocator('iframe[title="Biblioteca de Estudio"]')
  await expect(calendar.getByRole('status')).toContainText('“Examen” (2099-12-31)')
  await expect(calendar.getByRole('heading',{name:/diciembre\s+2099/i})).toBeVisible()
  await page.getByRole('button',{name:'Cerrar biblioteca'}).click()
  await writeTasks([{id:'task',text:'Examen actualizado',startDate:'2026-01-01',dueDate:'2099-11-20',url:'',topics:[],archivedAt:'2026-12-01T12:00:00Z'}])
  await expect(counter).toHaveAttribute('data-task-missing','false')
  await expect(counter).toHaveAttribute('title',/Examen actualizado · 2099-11-20/)
  assert.equal((await readStudy()).taskId,'task')
  await counter.getByRole('button').click()
  calendar=page.frameLocator('iframe[title="Biblioteca de Estudio"]')
  await expect(calendar.locator('[data-calendar-date="2099-11-20"]')).toContainText('Examen actualizado')
  await expect(calendar.getByText(/No se encontró/)).toHaveCount(0)
})

test('review markers migrate and repair accepted placeholders; countdown and marker geometry follows zoom', { timeout: 120000 }, async t => {
  const browser=await chromium.launch({channel:process.env.CI?undefined:'chrome'}); t.after(()=>browser.close())
  const context=await browser.newContext({viewport:{width:1440,height:1000}}); await fixture(context)
  const page=await context.newPage(); await page.goto(origin+'/study-fixture?board=review'); await loaded(page)
  await expect(page.getByText('Elemento anterior: shapes:review-marker')).toHaveCount(0)
  await page.getByRole('button',{name:'Aceptar',exact:true}).click()
  const frame=engine(page), marker=frame.locator('[data-study=review]'), counter=frame.locator('[data-study=important]')
  await expect(marker).toHaveCount(1); await expect(counter.locator('.study-card-label')).toHaveText(/^\d+d$/)
  const sizes=[]
  for(const zoom of [1,.25,2]) {
    await frame.evaluate(zoom=>window.__komuboard.canvas.restoreStudyView({x:0,y:0,zoom}),zoom)
    await expect.poll(()=>marker.evaluate(el=>parseFloat(el.style.width))).toBe(56*zoom)
    sizes.push(await Promise.all([marker.boundingBox(),counter.boundingBox(),frame.locator('.komu-text[data-shape=rectangle]').boundingBox()]))
  }
  for(let i=0;i<3;i++) for(const [index,ratio] of [[1,.25],[2,2]]) {
    assert.ok(Math.abs(sizes[index][i].width/sizes[0][i].width-ratio)<.02)
    assert.ok(Math.abs(sizes[index][i].height/sizes[0][i].height-ratio)<.02)
  }
  await frame.evaluate(()=>window.__komuboard.canvas.restoreStudyView({x:0,y:0,zoom:1}))
  await marker.getByRole('button',{name:'Ir al repaso'}).click()
  const view=await frame.evaluate(()=>window.__komuboard.canvas.captureStudyReviewView())
  assert.ok(Math.abs(view.center.x-500)<.01); assert.ok(Math.abs(view.center.y-400)<.01)
  const original={id:'old',kind:'circle',visualType:'review-marker',x:250,y:300,width:56,height:56,color:'#202020'}
  await send(page,'insert',{object:{id:'repair-me',type:'text',authorId:'test',x:280,y:330,width:320,height:62,runs:[{text:'Old placeholder'}],fontFamily:'system-ui',fontSize:18,align:'left',study:{kind:'legacy',original},legacyOriginal:original}})
  await frame.locator('[data-study=legacy]').waitFor()
  const repairedId=await frame.locator('[data-study=legacy]').getAttribute('data-id')
  await page.getByRole('button',{name:/Volver a Estudio/}).click()
  await expect(page.getByRole('button',{name:'Reabrir',exact:true})).toBeVisible()
  await page.getByRole('button',{name:'Reabrir',exact:true}).click(); await loaded(page)
  await expect(engine(page).locator(`[data-id="${repairedId}"][data-study=review]`)).toHaveCount(1)
  const repaired=await engine(page).evaluate(id=>window.__komuboard.doc.getMap('objects').get(id).toJSON(),repairedId)
  assert.equal(repaired.x,280); assert.equal(repaired.y,330); assert.equal(repaired.width,56)
  await expect(page.getByText('Elemento anterior: shapes:review-marker')).toHaveCount(0)
})


test('study figjam dock, ink controls and live Shift preserve geometry, collaboration and checkpoints', { timeout: 120000 }, async t => {
  const { page, errors } = await pageRegression(t, 'figjam')
  await page.goto(origin + '/study-fixture?board=figjam'); await loaded(page)
  let frame = engine(page)
  await mkdir('test-results/study-figjam', { recursive: true })
  const dock = frame.locator('komu-tool-dock'), draw = frame.locator('komu-draw-bar')
  await expect(dock.locator('[data-tool="select"]')).toHaveAttribute('aria-pressed', 'true')
  await expect(draw).toBeHidden()
  const bounds = await dock.boundingBox()
  assert.ok(Math.abs(bounds.x + bounds.width / 2 - 720) <= 2)
  assert.ok(bounds.y > 920 && bounds.y + bounds.height <= 990)
  await page.screenshot({ path: 'test-results/study-figjam/opening.png' })
  await dock.locator('[data-tool="pen"]').click()
  await expect(draw).toBeVisible()
  const drawBounds = await draw.boundingBox()
  assert.ok(drawBounds.y + drawBounds.height < bounds.y)
  await draw.locator('[data-color="#f24822"]').click()
  await expect(draw.locator('[data-color="#f24822"]')).toHaveAttribute('aria-pressed', 'true')
  await draw.locator('[data-pop="width"]').click()
  await frame.locator('[data-width]').evaluate(input => { input.value = '13' })
  await frame.locator('[data-width]').dispatchEvent('input')
  await page.keyboard.press('Escape')
  await draw.locator('[data-pop="style"]').click()
  await frame.locator('[data-dash="dotted"]').click()
  await page.keyboard.press('Escape')
  await page.screenshot({ path: 'test-results/study-figjam/pencil.png' })
  await draw.locator('[data-brush="highlighter"]').click()
  await draw.locator('[data-color="#a3ff47"]').click()
  await page.screenshot({ path: 'test-results/study-figjam/highlighter.png' })
  await draw.locator('[data-pop="color"]').click()
  await expect(frame.locator('komu-color-picker')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(frame.locator('komu-color-picker')).toBeHidden()
  const peer = await page.context().newPage()
  await peer.goto(origin + '/study-fixture?board=figjam'); await loaded(peer)
  await page.bringToFront()
  const strokes = target => target.evaluate(() => [...window.__komuboard.doc.getMap('objects').values()].filter(m => m.get('type') === 'stroke').map(m => m.toJSON()))
  await frame.evaluate(() => window.__komuboard.canvas.restoreStudyView({ x: 100, y: 50, zoom: .7 }))
  await page.mouse.move(400, 350); await page.mouse.down()
  await page.mouse.move(470, 390, { steps: 5 })
  const draft = () => frame.evaluate(() => window.__komuboard.awareness.getLocalState().draw)
  await page.keyboard.down('Shift')
  await expect.poll(async () => (await draft())?.points.length).toBe(4)
  let points = (await draft()).points
  assert.equal(points[1], points[3])
  await page.mouse.move(420, 520, { steps: 4 })
  await expect.poll(async () => { const p = (await draft())?.points; return p && p[0] === p[2] }).toBe(true)
  // Awareness is throttled; a repeated Shift press publishes the final pointer sample immediately.
  await page.keyboard.down('Shift')
  points = (await draft()).points
  await page.keyboard.up('Shift')
  await expect.poll(async () => (await draft())?.points).toEqual(points)
  await page.keyboard.down('Shift')
  await expect.poll(() => engine(peer).evaluate(() => [...window.__komuboard.awareness.getStates().values()].some(state => state.draw?.points.length === 4))).toBe(true)
  await page.mouse.up(); await page.keyboard.up('Shift')
  await expect.poll(async () => (await strokes(frame)).length).toBe(1)
  const committed = (await strokes(frame))[0]
  assert.equal(committed.points[0], committed.points[2])
  assert.equal(committed.color, '#a3ff47'); assert.equal(committed.width, 13)
  assert.equal(committed.style, 'highlight-dashed')
  await expect.poll(async () => (await strokes(engine(peer)))[0]?.points).toEqual(committed.points)
  await frame.evaluate(() => window.__komuboard.canvas.undo())
  await expect.poll(async () => (await strokes(frame)).length).toBe(0)
  await frame.evaluate(() => window.__komuboard.canvas.redo())
  await expect.poll(async () => (await strokes(frame)).length).toBe(1)
  await page.mouse.move(600, 350); await page.mouse.down(); await page.mouse.move(640, 380)
  await frame.evaluate(() => window.dispatchEvent(new Event('blur')))
  await page.mouse.up()
  assert.equal((await strokes(frame)).length, 1)
  assert.equal(await draft(), null)
  await send(page, 'checkpoint')
  await expect.poll(() => page.evaluate(async () => {
    // The second tab may atomically replace the checkpoint between getFile and text().
    try { return (await window.read('progreso/pizarra-sync/figjam.json')).draft?.length > 0 }
    catch (error) { if (error.name === 'NotReadableError') return false; throw error }
  })).toBe(true)
  await peer.close()
  await page.reload(); await loaded(page)
  frame = engine(page)
  await expect.poll(async () => (await strokes(frame))[0]?.points).toEqual(committed.points)
  await expect(frame.locator('[data-tool="select"]')).toHaveAttribute('aria-pressed', 'true')
  await page.setViewportSize({ width: 768, height: 1000 })
  await frame.locator('[data-tool="pen"]').click()
  const tabletDraw = await frame.locator('komu-draw-bar').boundingBox()
  const tabletZoom = await frame.locator('komu-zoombar').boundingBox()
  assert.ok(tabletZoom.y + tabletZoom.height < tabletDraw.y)
  await frame.locator('[data-brush="eraser"]').click()
  await expect.poll(() => frame.evaluate(() => window.__komuboard.canvas.tool)).toBe('eraser')
  await expect(frame.locator('komu-draw-bar')).toBeVisible()
  await frame.locator('[data-brush="pen"]').click()
  await expect.poll(() => frame.evaluate(() => window.__komuboard.canvas.tool)).toBe('pen')
  await frame.locator('[data-tool="select"]').click()
  await page.setViewportSize({ width: 390, height: 844 })
  await frame.locator('[data-tool="pen"]').click()
  const mobileDock = await frame.locator('komu-tool-dock').boundingBox()
  const mobileDraw = await frame.locator('komu-draw-bar').boundingBox()
  assert.ok(mobileDock.x >= 0 && mobileDock.x + mobileDock.width <= 390)
  assert.ok(mobileDraw.x >= 0 && mobileDraw.x + mobileDraw.width <= 390)
  assert.ok(mobileDraw.y + mobileDraw.height < mobileDock.y)
  await frame.locator('.study-plus').click()
  await expect(page.getByRole('dialog', { name: 'Agregar a la pizarra', exact: true }).getByRole('button')).toHaveText(['Agrega material', 'Tabla', 'Calendario', 'Link Youtube', 'Biblioteca'])
  await page.keyboard.press('Escape')
  await frame.locator('[data-tool="text"]').click()
  await expect.poll(() => frame.evaluate(() => window.__komuboard.canvas.tool)).toBe('text')
  await expect(frame.locator('komu-draw-bar')).toBeHidden()
  await expect(frame.locator('komu-shape-menu')).toBeHidden()
  await expect(frame.locator('komu-sticky-bar')).toBeHidden()
  await send(page, 'toggle-theme')
  await expect(frame.locator('html')).toHaveAttribute('data-theme', 'dark')
  await expect.poll(() => frame.locator('#app').evaluate(el => getComputedStyle(el).backgroundColor)).toBe('rgb(14, 17, 22)')
  await page.screenshot({ path: 'test-results/study-figjam/mobile-dark.png' })
  assert.deepEqual(errors, [])
})

test('study chrome anchors the add menu and keeps diagrams and header controls compact', { timeout: 60000 }, async t => {
  const { page, errors } = await pageRegression(t, 'compact-chrome')
  await page.goto(origin + '/study-fixture?board=compact-chrome'); await loaded(page)
  await page.addStyleTag({ path: 'components/study-diagrams.css' })
  const frame = engine(page), plus = frame.locator('.study-plus')
  const menu = page.getByRole('dialog', { name: 'Agregar a la pizarra', exact: true })
  const pages = page.locator('.study-page-trigger'), theme = page.getByRole('switch', { name: 'Modo noche' })
  await expect(pages.locator('span')).toHaveCount(0)
  await expect(pages).toHaveAttribute('aria-label', 'Páginas · Page 1')
  await expect(theme.locator('svg')).toHaveCount(1)
  await theme.click(); await expect(theme).toHaveAttribute('aria-checked', 'true')
  await expect(theme.locator('.study-theme-moon')).toHaveCount(1)
  await theme.click(); await expect(theme).toHaveAttribute('aria-checked', 'false')
  await expect(theme.locator('.study-theme-sun')).toHaveCount(1)
  await expect(frame.locator('[data-tool="stamp"]')).toBeHidden()
  await frame.getByRole('button', { name: 'Diagramas', exact: true }).click()
  await expect(page.getByRole('dialog', { name: 'Diagramas', exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Cerrar diagramas', exact: true }).click()
  await plus.click()
  await expect(menu.getByRole('button')).toHaveText(['Agrega material', 'Tabla', 'Calendario', 'Link Youtube', 'Biblioteca'])
  const nearButton = async () => {
    const anchor = await plus.boundingBox(), popup = await menu.boundingBox()
    return !!anchor && !!popup && Math.abs(anchor.y - popup.y - popup.height - 8) < 2 && Math.abs(anchor.x + anchor.width - popup.x - popup.width) < 2 && popup.x >= 0 && popup.x + popup.width <= page.viewportSize().width
  }
  await expect.poll(nearButton).toBe(true)
  await mkdir('test-results/study-figjam', { recursive: true })
  await page.screenshot({ path: 'test-results/study-figjam/add-menu-desktop.png' })
  await page.setViewportSize({ width: 390, height: 844 })
  await expect.poll(nearButton).toBe(true)
  await expect(frame.getByRole('button', { name: 'Diagramas', exact: true })).toBeVisible()
  await expect(frame.locator('[data-tool="text"]')).toBeVisible()
  await expect(frame.locator('[data-tool="shapes"]')).toBeVisible()
  await page.screenshot({ path: 'test-results/study-figjam/add-menu-mobile.png' })
  await plus.click(); await expect(menu).toHaveCount(0)
  await plus.click(); await expect(menu).toBeVisible()
  await page.mouse.click(200, 250); await expect(menu).toHaveCount(0)
  await plus.click(); await expect(menu).toBeVisible(); await expect(menu.getByRole('button').first()).toBeFocused()
  await page.keyboard.press('Escape'); await expect(menu).toHaveCount(0)
  await plus.click(); await menu.getByRole('button', { name: 'Link Youtube', exact: true }).click()
  await expect(page.getByRole('textbox', { name: 'Link YouTube' })).toBeVisible()
  await page.getByRole('button', { name: 'Cerrar enlace', exact: true }).click()
  assert.deepEqual(errors, [])
})

test('study compact palettes and background double click keep placement direct and repeatable', { timeout: 120000 }, async t => {
  const { page, errors } = await pageRegression(t, 'compact-palettes')
  await page.goto(origin + '/study-fixture?board=compact-palettes'); await loaded(page)
  const frame = engine(page), dock = frame.locator('komu-tool-dock')
  const editor = frame.locator('.komu-text-editor[contenteditable="true"],.komu-text-editor [contenteditable="true"]')
  const objects = () => frame.evaluate(() => [...window.__komuboard.doc.getMap('objects').values()].map(m => m.toJSON()))
  await mkdir('test-results/study-figjam', { recursive: true })
  await frame.evaluate(() => window.__komuboard.canvas.restoreStudyView({ x: 80, y: 40, zoom: .7 }))
  const expected = await frame.evaluate(() => { const view = window.__komuboard.canvas.worldViewport(); return { x: view.x + 400 / .7, y: view.y + 250 / .7 } })
  await page.mouse.dblclick(400, 250)
  await expect(editor).toBeFocused()
  await editor.fill('Texto con doble clic')
  await dock.locator('[data-tool="select"]').click()
  const text = (await objects()).find(object => object.runs?.some(run => run.text.includes('Texto con doble clic')))
  assert.ok(text); assert.ok(Math.abs(text.x - expected.x) < 2); assert.ok(Math.abs(text.y - expected.y) < 2)
  const count = (await objects()).length
  await page.mouse.dblclick(500, 200); await expect(editor).toBeFocused(); await page.keyboard.press('Escape')
  assert.equal((await objects()).length, count)
  const textBox = await frame.locator(`.komu-text[data-id="${text.id}"]`).boundingBox()
  await page.mouse.dblclick(textBox.x + textBox.width / 2, textBox.y + textBox.height / 2); await expect(editor).toBeFocused()
  await dock.locator('[data-tool="select"]').click()
  assert.equal((await objects()).length, count)
  await dock.locator('[data-tool="hand"]').click(); await page.mouse.dblclick(600, 200)
  await expect(editor).toHaveCount(0)
  assert.deepEqual(errors, [])
})

test('study text formatting waits for explicit editing and stays hidden after moving', { timeout: 60000 }, async t => {
  const { page, errors } = await pageRegression(t, 'edit-toolbar')
  await page.goto(origin + '/study-fixture?board=edit-toolbar'); await loaded(page)
  const frame = engine(page), bar = frame.locator('.komu-text-bar')
  await frame.evaluate(() => window.__komuboard.canvas.pasteExternal([{ id: 'toolbar-text', type: 'text', x: 350, y: 250, fontSize: 24, runs: [{ text: 'Editar con intención' }] }]))
  const text = frame.locator('.komu-text[data-id]').filter({ hasText: 'Editar con intención' })
  const box = await text.boundingBox()
  await page.mouse.click(box.x + 10, box.y + 10)
  await page.waitForTimeout(450)
  await expect(bar).toBeHidden()
  await page.mouse.move(box.x + 10, box.y + 10); await page.mouse.down()
  await page.mouse.move(box.x + 100, box.y + 80, { steps: 8 }); await page.mouse.up()
  await page.waitForTimeout(450)
  await expect(bar).toBeHidden()
  const moved = await text.boundingBox()
  await page.mouse.dblclick(moved.x + 10, moved.y + 10)
  const editor = frame.locator('.komu-text-editor[contenteditable="true"],.komu-text-editor [contenteditable="true"]')
  await expect(editor).toBeFocused()
  await expect(bar).toBeHidden()
  await expect(bar).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(bar).toBeHidden()
  // A short editing session must not leave a delayed toolbar behind.
  await page.mouse.dblclick(moved.x + 10, moved.y + 10)
  await page.keyboard.press('Escape')
  await page.waitForTimeout(450)
  await expect(bar).toBeHidden()
  await expect(frame.locator('.ctb-link-card')).toHaveCount(0)
  assert.deepEqual(errors, [])
})

test('study PDF background never publishes local files or retries rejected uploads', { timeout: 60000 }, async t => {
  const { page } = await pageRegression(t, 'pdf-offline')
  let requests = 0
  await page.context().route('**/study-pdf/**', route => { requests++; return route.fulfill({ status: 422, body: 'Rejected' }) })
  await page.goto(origin + '/study-fixture?board=pdf-offline'); await loaded(page)
  await page.evaluate(async () => {
    const root = await navigator.storage.getDirectory()
    const dir = await (await root.getDirectoryHandle('teoria', { create: true })).getDirectoryHandle('offline', { create: true })
    const writer = await (await dir.getFileHandle('local.pdf', { create: true })).createWritable()
    await writer.write('%PDF-1.4 local'); await writer.close()
    const local = await (await (await root.getDirectoryHandle('teoria')).getFileHandle('uno.pdf', { create: true })).createWritable()
    await local.write('%PDF-1.4 local reader'); await local.close()
  })
  await engine(page).evaluate(() => {
    const transfer = new DataTransfer()
    transfer.setData('application/x-cursado-board-pdf', JSON.stringify({ materialId: 9, subjectId: 'offline', fileName: 'Local.pdf', workspaceFileId: 'workspace://teoria/offline/local.pdf' }))
    document.getElementById('board').dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: transfer, clientX: 600, clientY: 400 }))
  })
  await expect(engine(page).locator('[data-study="pdf"]').filter({ hasText: 'Local.pdf' })).toHaveCount(1)
  const notify = () => engine(page).evaluate(() => {
    const params = new URLSearchParams(location.search)
    const reference = { materialId: 9, subjectId: 'offline', fileName: 'Local.pdf', workspaceFileId: 'workspace://teoria/offline/local.pdf' }
    const send = (type, data) => parent.postMessage({ type: 'study-board:' + type, session: params.get('session'), boardId: params.get('topicBoard'), ...data }, location.origin)
    send('publish-pdf', { reference }); send('pdfs', { pdfs: [{ id: 'local-pdf', reference }] })
  })
  await notify()
  // Repeat the notifications produced by edits; publication must remain disabled.
  await page.waitForTimeout(300)
  for (let i = 0; i < 3; i++) await notify()
  await page.waitForTimeout(300)
  assert.equal(requests, 0)
  await page.reload(); await loaded(page)
  await notify()
  await expect(engine(page).locator('[data-study="pdf"]').filter({ hasText: 'Local.pdf' })).toHaveCount(1)
  await page.waitForTimeout(300)
  assert.equal(requests, 0)
  await expect(page.getByRole('button', { name: 'Cerrar aviso', exact: true })).toHaveCount(0)
  await engine(page).evaluate(() => {
    const map = [...window.__komuboard.doc.getMap('objects').values()].find(map => map.get('study')?.reference?.materialId === 1)
    document.dispatchEvent(new CustomEvent('study-open-pdf', { detail: { id: map.get('id') } }))
  })
  await expect(page.getByTitle('Lector de PDF de la pizarra')).toBeVisible()
  const reader = page.frames().find(frame => frame.url().includes('mode=reader'))
  await expect.poll(() => reader.evaluate(() => window.reference?.workspaceFileId)).toBe('workspace://teoria/uno.pdf')
  assert.equal(await page.evaluate(async () => {
    const root = await navigator.storage.getDirectory()
    return (await (await (await root.getDirectoryHandle('teoria')).getFileHandle('uno.pdf')).getFile()).text()
  }), '%PDF-1.4 local reader')
  assert.equal(requests, 0)
})

test('study typing keeps focus and caret across document updates', { timeout: 60000 }, async t => {
  const { page, errors } = await pageRegression(t, 'typing-focus')
  await page.goto(origin + '/study-fixture?board=typing-focus'); await loaded(page)
  const frame = engine(page)
  const editor = frame.locator('.komu-text-editor[contenteditable="true"],.komu-text-editor [contenteditable="true"]')
  await page.mouse.dblclick(400, 250)
  await editor.fill('Antes después')
  await page.keyboard.press('Home')
  await page.keyboard.press('ArrowRight')
  for (let i = 0; i < 3; i++) {
    await frame.evaluate(i => window.__komuboard.canvas.pasteExternal([{ id: 'background-' + i, type: 'text', x: 700, y: 300 + i * 60, fontSize: 24, runs: [{ text: 'Actualización ' + i }] }]), i)
    await expect(editor).toBeFocused()
    await page.keyboard.type(String(i))
  }
  await expect(editor).toHaveText('A012ntes después')
  await page.keyboard.press('Control+Enter')
  await expect(editor).toHaveCount(0)
  await expect.poll(() => frame.evaluate(() => [...window.__komuboard.doc.getMap('objects').values()].some(m => m.get('runs')?.some(r => r.text === 'A012ntes después')))).toBe(true)
  assert.deepEqual(errors, [])
})

test('Study outline branches keep editor focus, multiline text and folded state through checkpoints', { timeout: 60000 }, async t => {
  const { page, errors } = await pageRegression(t, 'outline-branches')
  await page.goto(origin + '/study-fixture?board=outline-branches'); await loaded(page)
  let frame = engine(page)
  await page.mouse.dblclick(400, 250)
  await frame.locator('.komu-text-editor[contenteditable="true"]').fill('Ejemplo')
  await page.keyboard.press('Control+Enter')
  const parent = await frame.evaluate(() => {
    const { doc, canvas } = window.__komuboard
    const map = [...doc.getMap('objects').values()].find(map => map.get('type') === 'text' && map.get('runs')?.some(run => run.text === 'Ejemplo'))
    canvas.selectById(map.get('id')); return map.get('id')
  })
  await frame.locator('#board').click({ position: { x: 10, y: 10 } })
  await frame.evaluate(id => window.__komuboard.canvas.selectById(id), parent)
  await page.keyboard.press('Tab')
  let editor = frame.locator('.komu-text-editor[contenteditable="true"]')
  await expect(editor).toBeFocused()
  await editor.fill('Unidad 1: Probabilidad\nUnidad 2: Variables aleatorias\nUnidad 3: Características')
  await page.keyboard.press('Control+Enter')
  const rows = await frame.evaluate(id => [...window.__komuboard.doc.getMap('objects').values()]
    .filter(map => map.get('branchParent') === id).map(map => map.get('id')), parent)
  assert.equal(rows.length, 1)
  assert.equal(await frame.evaluate(id=>window.__komuboard.doc.getMap('objects').get(id).get('runs').map(run=>run.text).join(''),rows[0]),'Unidad 1: Probabilidad\nUnidad 2: Variables aleatorias\nUnidad 3: Características')
  for (const id of rows) await expect(frame.locator(`[data-branch-toggle="${id}"]`)).toHaveCount(0)
  await frame.locator(`[data-branch-toggle="${parent}"]`).click()
  for (const id of rows) await expect(frame.locator(`.komu-text[data-id="${id}"]`)).toHaveCount(0)
  await expect.poll(() => page.evaluate(async () => {
    const root = await navigator.storage.getDirectory()
    const dir = await (await root.getDirectoryHandle('progreso')).getDirectoryHandle('pizarra-sync')
    const record = JSON.parse(await (await (await dir.getFileHandle('outline-branches.json')).getFile()).text())
    return !!record.draft
  })).toBe(true)
  await page.reload(); await loaded(page); frame = engine(page)
  await expect(frame.locator(`[data-branch-toggle="${parent}"]`)).toHaveText('>')
  await frame.locator(`[data-branch-toggle="${parent}"]`).click()
  for (const id of rows) await expect(frame.locator(`.komu-text[data-id="${id}"]`)).toBeVisible()
  assert.deepEqual(errors, [])
})

test('study compact palettes notes keep their horizontal layout and editing focus', { timeout: 60000 }, async t => {
  const { page, errors } = await pageRegression(t, 'compact-notes')
  await page.goto(origin + '/study-fixture?board=compact-notes'); await loaded(page)
  const frame = engine(page), dock = frame.locator('komu-tool-dock')
  const editor = frame.locator('.komu-text-editor[contenteditable="true"],.komu-text-editor [contenteditable="true"]')
  const objects = () => frame.evaluate(() => [...window.__komuboard.doc.getMap('objects').values()].map(m => m.toJSON()))
  await mkdir('test-results/study-figjam', { recursive: true })
  await dock.locator('[data-tool="sticky"]').click()
  const notes = frame.locator('komu-sticky-bar'), noteColors = notes.locator('.sw')
  const boxes = await noteColors.evaluateAll(buttons => buttons.map(button => { const r = button.getBoundingClientRect(); return { x: r.x, y: r.y } }))
  assert.ok(boxes.every(box => Math.abs(box.y - boxes[0].y) < 1)); assert.ok(boxes.at(-1).x > boxes[0].x)
  await page.mouse.click(350, 400); await editor.fill('Nota sin perder foco')
  const noteColor = await noteColors.last().getAttribute('data-color')
  await noteColors.last().click(); await expect(editor).toBeFocused(); await expect(editor).toContainText('Nota sin perder foco')
  await expect(noteColors.last()).toHaveAttribute('aria-pressed', 'true')
  await page.screenshot({ path: 'test-results/study-figjam/sticky-horizontal.png' })
  await dock.locator('[data-tool="shapes"]').click()
  assert.ok((await objects()).some(object => object.bg === noteColor))
  assert.deepEqual(errors, [])
})

test('study compact palettes shapes return to selection on typing, remember colors and sync their placements', { timeout: 120000 }, async t => {
  const { page, errors } = await pageRegression(t, 'compact-shapes')
  await page.goto(origin + '/study-fixture?board=compact-shapes'); await loaded(page)
  const frame = engine(page), dock = frame.locator('komu-tool-dock')
  const editor = frame.locator('.komu-text-editor[contenteditable="true"],.komu-text-editor [contenteditable="true"]')
  const objects = () => frame.evaluate(() => [...window.__komuboard.doc.getMap('objects').values()].map(m => m.toJSON()))
  const shapes = async () => (await objects()).filter(object => object.shape && !object.study)
  await mkdir('test-results/study-figjam', { recursive: true })
  await dock.locator('[data-tool="shapes"]').click()
  const menu = frame.locator('komu-shape-menu')
  const menuBox = await menu.boundingBox(), dockBox = await dock.boundingBox()
  assert.ok(menuBox.height <= 45 && menuBox.width > menuBox.height * 5)
  assert.ok(menuBox.y + menuBox.height < dockBox.y)
  await menu.locator('[data-kind="ellipse"]').click()
  await expect(dock.locator('[data-tool="shapes"]')).toHaveAttribute('data-shape', 'ellipse')
  await page.mouse.click(700, 250)
  await editor.fill('Primera elipse')
  await expect(dock.locator('[data-tool="select"]')).toHaveClass(/active/)
  await dock.locator('[data-tool="shapes"]').click()
  await menu.locator('[data-kind="ellipse"]').click()
  await page.mouse.click(1000, 250); await editor.fill('Segunda elipse')
  await dock.locator('[data-tool="shapes"]').click()
  await menu.locator('[data-kind="rectangle"]').click()
  assert.equal((await shapes()).filter(shape => shape.shape === 'ellipse').length, 2)
  assert.ok((await shapes()).every(shape => shape.bg?.toLowerCase() === '#8950ff'))
  await menu.locator('.study-shape-color').click()
  const hex = frame.locator('komu-color-picker:not(.hidden) .cp-hex')
  await hex.fill('#14b8a6'); await hex.press('Tab'); await page.keyboard.press('Escape')
  await expect(menu).toBeVisible()
  await page.mouse.click(1000, 450); await editor.fill('Rectángulo verde')
  await dock.locator('[data-tool="shapes"]').click()
  await menu.locator('[data-kind="arrow"]').click()
  await page.mouse.move(850, 650); await page.mouse.down(); await page.mouse.move(1050, 650, { steps: 4 }); await page.mouse.up()
  assert.ok((await objects()).some(object => object.type === 'connector' && object.color?.toLowerCase() === '#14b8a6'))
  assert.ok((await shapes()).some(shape => shape.shape === 'rectangle' && shape.bg?.toLowerCase() === '#14b8a6'))
  await menu.locator('.sm-more').click()
  await frame.locator('komu-shape-panel [data-kind="hexagon"]').click()
  await expect(frame.locator('komu-shape-panel')).toBeHidden()
  await expect.poll(() => frame.evaluate(() => window.__komuboard.canvas.tool)).toBe('shapes')
  await page.mouse.click(1100, 750); await editor.fill('Hexágono directo')
  await dock.locator('[data-tool="shapes"]').click()
  await menu.locator('[data-kind="cylinder"]').click()
  assert.ok((await shapes()).some(shape => shape.shape === 'hexagon'))
  await page.screenshot({ path: 'test-results/study-figjam/shapes-horizontal.png' })
  await page.keyboard.press('Escape')
  await expect.poll(() => frame.evaluate(() => window.__komuboard.canvas.tool)).toBe('select')
  const beforeUndo = (await objects()).length
  await frame.evaluate(() => window.__komuboard.canvas.undo())
  await expect.poll(async () => (await objects()).length).toBe(beforeUndo - 1)
  await frame.evaluate(() => window.__komuboard.canvas.redo())
  await expect.poll(async () => (await objects()).length).toBe(beforeUndo)
  const peer = await page.context().newPage()
  await peer.goto(origin + '/study-fixture?board=compact-shapes'); await loaded(peer)
  await expect.poll(() => engine(peer).evaluate(() => [...window.__komuboard.doc.getMap('objects').values()].filter(map => map.get('shape') && !map.get('study')).length)).toBe((await shapes()).length)
  await peer.close(); await page.bringToFront()
  await page.reload(); await loaded(page)
  const reopened = engine(page)
  await expect.poll(() => reopened.evaluate(() => [...window.__komuboard.doc.getMap('objects').values()].some(map => map.get('shape') === 'rectangle' && map.get('bg')?.toLowerCase() === '#14b8a6'))).toBe(true)
  await page.setViewportSize({ width: 390, height: 844 })
  await send(page, 'tool', { tool: 'shapes' })
  const mobileMore = await reopened.locator('komu-shape-menu .sm-more').boundingBox()
  assert.ok(mobileMore.x >= 0 && mobileMore.x + mobileMore.width <= 390)
  await expect(reopened.locator('komu-shape-menu .study-shape-scroll')).toBeVisible()
  await send(page, 'toggle-theme'); await expect(reopened.locator('html')).toHaveAttribute('data-theme', 'dark')
  await expect.poll(() => reopened.locator('#app').evaluate(el => getComputedStyle(el).backgroundColor)).toBe('rgb(14, 17, 22)')
  await page.screenshot({ path: 'test-results/study-figjam/shapes-mobile-dark.png' })
  await send(page, 'tool', { tool: 'sticky' })
  await expect(reopened.locator('komu-shape-menu')).toBeHidden()
  await expect(reopened.locator('komu-sticky-bar')).toBeVisible()
  await page.screenshot({ path: 'test-results/study-figjam/sticky-mobile-dark.png' })
  assert.deepEqual(errors, [])
})

async function pageRegression(t, name) {
  const browser = await chromium.launch({ channel: process.env.CI ? undefined : 'chrome' })
  let page, context
  t.after(async () => {
    try {
      if (process.env.STUDY_TEST_TRACE === '1' && page && context) {
        await mkdir('test-results/study-pages', { recursive: true })
        await page.screenshot({ path: `test-results/study-pages/${name}.png` }).catch(() => {})
        await context.tracing.stop({ path: `test-results/study-pages/${name}.zip` })
      }
    } finally { await browser.close() }
  })
  context = await browser.newContext({ viewport: { width: 1440, height: 1000 } })
  if (process.env.STUDY_TEST_TRACE === '1') await context.tracing.start({ screenshots: true, snapshots: true })
  await fixture(context)
  page = await context.newPage()
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  return { page, errors }
}

test('study pages keep the shell mounted, release old documents and preserve edits and tools', { timeout: 120000 }, async t => {
  const { page, errors } = await pageRegression(t, 'switching')
  await page.goto(origin + '/study-fixture?defer=1')
  await page.waitForFunction(() => typeof window.openPagesBoard === 'function')
  await page.evaluate(() => window.openPagesBoard()); await loaded(page, 'pages-regression')
  await expect(page.locator('.study-page-trigger span')).toHaveCount(0)
  const frame = engine(page)
  await frame.evaluate(() => {
    window.shellSentinel = crypto.randomUUID()
    window.originalDock = document.querySelector('komu-tool-dock')
    window.originalZoom = document.querySelector('komu-zoombar')
    window.oldDocDestroyed = 0
    window.__komuboard.doc.on('destroy', () => window.oldDocDestroyed++)
    window.__komuboard.canvas.pasteExternal([{ id: 'note-a', type: 'text', x: 300, y: 300, width: 240, fontSize: 24, runs: [{ text: 'Only on page A' }] }])
  })
  const sentinel = await frame.evaluate(() => window.shellSentinel)
  await frame.locator('[data-tool="pen"]').click()
  await frame.evaluate(() => {
    document.getElementById('app').dispatchEvent(new CustomEvent('pen-change', { bubbles: true, detail: { color: '#cc3366', width: 13 } }))
    window.__komuboard.canvas.setShapeColor('#ef476f')
    window.__komuboard.canvas.zoomTo(.7)
  })
  await page.locator('.study-page-trigger').click()
  await page.getByRole('button', { name: 'Crear página', exact: true }).click()
  await expect.poll(() => frame.evaluate(() => new URLSearchParams(location.search).get('topicBoard'))).not.toBe('pages-regression')
  await loaded(page)
  await expect(page.locator('iframe[title^="Pizarra de"]')).toHaveCount(1)
  assert.equal(await frame.evaluate(() => window.shellSentinel), sentinel)
  assert.equal(await frame.evaluate(() => window.originalDock === document.querySelector('komu-tool-dock') && window.originalZoom === document.querySelector('komu-zoombar')), true)
  assert.equal(await frame.evaluate(() => window.oldDocDestroyed), 1)
  assert.equal(await frame.evaluate(() => window.__komuboard.doc.getMap('objects').size), 0)
  await expect(page.locator('.study-page-trigger span')).toHaveCount(0)
  assert.deepEqual(await frame.evaluate(() => { const p = window.__komuboard.canvas.studyToolPreferences(); return [p.color, p.width, p.shapeColor, window.__komuboard.canvas.tool] }), ['#cc3366', 13, '#ef476f', 'pen'])
  await expect(frame.locator('.study-plus')).toHaveCount(1)
  await expect(frame.locator('.study-plus')).toHaveCount(1)
  await frame.evaluate(() => window.__komuboard.canvas.pasteExternal([{ id: 'note-b', type: 'text', x: 300, y: 300, width: 240, fontSize: 24, runs: [{ text: 'Only on page B' }] }]))
  const secondId = await frame.evaluate(() => new URLSearchParams(location.search).get('topicBoard'))
  const select = async name => {
    if (!await page.locator('#study-pages-panel').isVisible()) await page.locator('.study-page-trigger').click()
    await page.getByRole('button', { name, exact: true }).click()
    await expect(page.locator('iframe[title^="Pizarra de"]')).not.toHaveAttribute('inert', '')
  }
  const text = () => frame.evaluate(() => [...window.__komuboard.doc.getMap('objects').values()].flatMap(m => m.get('runs') || []).map(r => r.text).join(' '))
  for (let round = 0; round < 3; round++) {
    await select('Page 1'); await loaded(page, 'pages-regression')
    assert.match(await text(), /Only on page A/); assert.doesNotMatch(await text(), /Only on page B/)
    assert.ok(Math.abs(await frame.evaluate(() => window.__komuboard.canvas.getZoomPercent()) - 70) <= 1)
    await select('Page 2'); await loaded(page, secondId)
    assert.match(await text(), /Only on page B/); assert.doesNotMatch(await text(), /Only on page A/)
    assert.equal(await frame.evaluate(() => window.shellSentinel), sentinel)
    await expect(frame.locator('.study-plus')).toHaveCount(1)
    await expect(frame.locator('.text-layer')).toHaveCount(1)
    await expect(frame.locator('.canvas-grid')).toHaveCount(1)
  }
  let nativeDialogs = 0
  page.on('dialog', async dialog => { nativeDialogs++; await dialog.dismiss() })
  await page.locator('.study-page-trigger').click()
  await page.getByRole('button', { name: 'Opciones de Page 2', exact: true }).click()
  await page.getByRole('button', { name: 'Renombrar página', exact: true }).click()
  const rename = page.getByRole('textbox', { name: 'Nombre de la página', exact: true })
  await expect(rename).toBeFocused()
  await rename.fill('Renamed inline'); await rename.press('Enter')
  await expect(page.locator('.study-page-trigger')).toContainText('Renamed inline')
  await expect.poll(() => page.evaluate(async () => (await window.read('progreso/pizarra-sync/pages-regression.pages.json')).find(p => p.name === 'Renamed inline')?.renamed)).toBe(true)
  await expect.poll(() => page.evaluate(async () => (await window.read('progreso/pizarra-sync/pages-regression.pages.json')).find(p => p.boardId !== 'pages-regression').name)).toBe('Renamed inline')
  await page.getByRole('button', { name: 'Opciones de Renamed inline', exact: true }).click()
  await page.getByRole('button', { name: 'Renombrar página', exact: true }).click()
  await rename.fill('Cancelled name'); await rename.press('Escape')
  await expect(page.locator('.study-page-trigger')).toContainText('Renamed inline')
  assert.equal(nativeDialogs, 0)
  assert.deepEqual(errors, [])
})

test('night mode analyzes cross-origin images, inverts diagrams and restores originals', { timeout: 90000 }, async t => {
  const { page, errors } = await pageRegression(t, 'night-images')
  await page.goto(origin + '/study-fixture?defer=1'); await page.waitForFunction(() => typeof window.openPagesBoard === 'function'); await page.evaluate(() => window.openPagesBoard()); await loaded(page)
  const frame = engine(page)
  const ids = await frame.evaluate(async () => {
    const result = []
    const view = window.__komuboard.canvas.worldViewport()
    for (const kind of ['paper', 'transparent', 'photo']) {
      const image = document.createElement('canvas'); image.width = 240; image.height = 120
      const ctx = image.getContext('2d')
      if (kind === 'photo') {
        const gradient = ctx.createLinearGradient(0, 0, 240, 120); gradient.addColorStop(0, '#ff3333'); gradient.addColorStop(1, '#3399ff'); ctx.fillStyle = gradient; ctx.fillRect(0, 0, 240, 120)
      } else {
        if (kind === 'paper') { ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, 240, 120) }
        ctx.fillStyle = '#000'; ctx.font = '24px Arial'; ctx.fillText('Night diagram', 10, 45); ctx.fillRect(10, 70, 180, 4)
      }
      const blob = await new Promise(resolve => image.toBlob(resolve, 'image/png'))
      const response = await fetch('http://127.0.0.1:8787/upload', { method: 'POST', headers: { 'content-type': 'image/png' }, body: blob })
      if (!response.ok) throw new Error('Upload failed: ' + response.status)
      const { key } = await response.json()
      result.push(window.__komuboard.canvas.placeImage({ key, width: 240, height: 120 }, { clientX: 600, clientY: 250 + result.length * 150 }))
    }
    window.__komuboard.canvas.pasteExternal([{ id: 'black-stroke', type: 'stroke', points: [500, 750, 700, 750], color: '#000000', width: 4, style: 'solid', opacity: 1, authorId: 'night-test' }])
    return result
  })
  const images = ids.map(id => frame.locator(`.komu-image[data-id="${id}"] img`))
  for (const img of images) { await expect.poll(() => img.evaluate(el => el.complete && el.naturalWidth > 0)).toBe(true); await expect(img).toHaveAttribute('crossorigin', 'anonymous') }
  // The test must exercise a genuinely different origin, otherwise the missing-CORS bug passes.
  assert.notEqual(new URL(await images[0].getAttribute('src')).origin, new URL(frame.url()).origin)
  const before = await frame.evaluate(() => JSON.stringify([...window.__komuboard.doc.getMap('objects').values()].map(m => m.toJSON())))
  await page.getByRole('switch', { name: 'Modo noche' }).click()
  await expect(page.getByRole('switch', { name: 'Modo noche' })).toHaveAttribute('aria-checked', 'true')
  for (const img of images.slice(0, 2)) { await expect(img).toHaveAttribute('data-night-diagram', 'true'); await expect(img).toHaveCSS('filter', 'invert(0.9) hue-rotate(180deg)') }
  await expect(images[2]).toHaveCSS('filter', 'none')
  const stroke = frame.locator('.komu-stroke path').last()
  await expect.poll(() => stroke.getAttribute('stroke')).not.toBe('#000000')
  await page.locator('.study-page-trigger').click()
  const filter = page.getByRole('combobox', { name: 'Filtro nocturno de imágenes' })
  await filter.selectOption('original')
  for (const img of images) await expect(img).toHaveCSS('filter', 'none')
  await filter.selectOption('invert')
  for (const img of images) await expect(img).toHaveCSS('filter', 'invert(0.9) hue-rotate(180deg)')
  await filter.selectOption('auto')
  await page.locator('.study-page-trigger').click()
  await page.getByRole('switch', { name: 'Modo noche' }).click()
  for (const img of images) await expect(img).toHaveCSS('filter', 'none')
  assert.equal(await frame.evaluate(() => JSON.stringify([...window.__komuboard.doc.getMap('objects').values()].map(m => m.toJSON()))), before)
  assert.deepEqual(errors, [])
})


test('Study zoom stays inside the board over toolbars, scrollable panels and focused fields', { timeout: 60000 }, async t => {
  const { page, errors } = await pageRegression(t, 'zoom-guards')
  await page.goto(origin + '/study-fixture?board=zoom-guards'); await loaded(page)
  const frame = engine(page)
  for (const scope of [page, frame]) {
    const result = await scope.evaluate(() => {
      const panel = document.createElement('div')
      panel.style.cssText = 'height:20px;overflow-y:auto'
      panel.className = 'study-page-toolbar dock'
      panel.innerHTML = '<div style="height:500px"><input /></div>'
      document.body.append(panel)
      const input = panel.querySelector('input'); input.focus()
      const wheel = new WheelEvent('wheel', { bubbles: true, cancelable: true, ctrlKey: true, deltaY: -80, clientX: 400, clientY: 300 })
      input.dispatchEvent(wheel)
      const prevented = wheel.defaultPrevented
      panel.remove()
      return prevented
    })
    assert.equal(result, true, 'Ctrl+wheel must cancel native zoom even in scrollable UI')
    await expect.poll(() => frame.evaluate(() => window.__komuboard.canvas.captureStudyReviewView().zoom)).toBeGreaterThan(1)
    await frame.evaluate(() => window.__komuboard.canvas.zoomTo(1))
    await expect.poll(() => frame.evaluate(() => window.__komuboard.canvas.captureStudyReviewView().zoom)).toBe(1)
    for (const key of ['+', '-', '0']) {
      assert.equal(await scope.evaluate(key => {
        const input = document.createElement('input'); document.body.append(input); input.focus()
        const event = new KeyboardEvent('keydown', { key, ctrlKey: true, bubbles: true, cancelable: true })
        input.dispatchEvent(event); input.remove()
        return event.defaultPrevented
      }, key), true)
    }
    await expect.poll(() => frame.evaluate(() => window.__komuboard.canvas.captureStudyReviewView().zoom)).toBe(1)
  }
  assert.deepEqual(errors, [])
})


test('Study spelling uses browser corrections and preserves formatting and undo', { timeout: 60000 }, async t => {
  const { page, errors } = await pageRegression(t, 'spelling')
  await page.goto(origin + '/study-fixture?board=spelling'); await loaded(page)
  const frame = engine(page)
  await page.mouse.dblclick(400, 250)
  const editor = frame.locator('.komu-text-editor[contenteditable="true"],.komu-text-editor [contenteditable="true"]')
  await editor.evaluate(el => {
    el.innerHTML = '<b>camion</b> casa'
    el.dispatchEvent(new InputEvent('input', { bubbles: true }))
  })
  await expect(editor).toHaveAttribute('spellcheck', 'true')
  await expect(editor).toHaveAttribute('lang', 'es-AR')
  await expect(editor).toBeFocused()
  assert.equal(await editor.innerHTML(), '<b>camion</b> casa')
  // Native browser menus are outside the page DOM. Verify the board allows the default menu.
  assert.equal(await editor.evaluate(el => el.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))), true)
  await editor.locator('b').click()
  await expect(frame.locator('.study-spelling-menu')).toHaveCount(0)
  // Simulate the browser's text replacement; its spelling dictionaries are OS/profile dependent.
  await editor.evaluate(el => {
    const range = document.createRange(); range.selectNodeContents(el.querySelector('b'))
    const selection = window.getSelection(); selection.removeAllRanges(); selection.addRange(range)
    document.execCommand('insertText', false, 'cami\u00f3n')
  })
  await expect(editor).toHaveText('cami\u00f3n casa')
  await expect(editor.locator('b')).toHaveText('cami\u00f3n')
  await expect(editor).toBeFocused()
  await expect(frame.locator('.study-spelling-menu')).toHaveCount(0)
  await page.keyboard.press('Control+z')
  await expect(editor).toHaveText('camion casa')
  await page.keyboard.press('Control+Enter')
  await expect(editor).toHaveCount(0)
  assert.equal(await frame.evaluate(() => CSS.highlights.has('study-spelling')), false)
  assert.deepEqual(errors, [])
})


test('PDF and board access cards rename with one click and open with two while remaining tree nodes', { timeout: 90000 }, async t => {
  const browser = await chromium.launch({ channel: process.env.CI ? undefined : 'chrome' }); t.after(() => browser.close())
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } }); await fixture(context)
  const page = await context.newPage(); await page.goto(origin + '/study-fixture?board=access-cards'); await loaded(page)
  const frame = engine(page)
  await frame.evaluate(() => {
    const { doc, canvas } = window.__komuboard, objects = doc.getMap('objects'), MapType = objects.constructor
    canvas.setTool('select'); canvas.restoreStudyView({ x:0, y:0, zoom:1 })
    for (const value of [
      { id:'access-root', x:100, y:180, runs:[{text:'Materiales'}], branchEnabled:true },
      { id:'access-existing', x:800, y:200, runs:[{text:'Tema existente'}], branchParent:'access-root' },
      { id:'access-pdf', x:450, y:300, width:320, height:62, shape:'rounded', runs:[{text:'Original PDF'}], study:{kind:'pdf', reference:{materialId:1,subjectId:'subject',fileName:'Uno.pdf',workspaceFileId:'workspace://teoria/uno.pdf'}} },
      { id:'access-board', x:450, y:450, width:320, height:62, shape:'rounded', runs:[{text:'Original pizarra'}], study:{kind:'board', reference:{boardId:'target',name:'Destino'}} },
    ]) {
      const map = new MapType()
      for (const [key, item] of Object.entries({ type:'text',fontSize:18,fontFamily:'Arial',align:'left',authorId:'test', ...value })) map.set(key,item)
      objects.set(value.id,map); doc.getArray('order').push([value.id])
    }
  })
  for (const kind of ['pdf','board']) {
    const id = 'access-'+kind, card = frame.locator(`.komu-text[data-id="${id}"]:not(.komu-text-editor)`)
    const box = await card.boundingBox()
    if (kind === 'pdf') await card.locator('a').click({ force: true })
    else await page.mouse.click(box.x+box.width/2,box.y+box.height/2)
    const editor = frame.locator('.komu-text-editor [contenteditable=true]')
    await expect(editor).toBeVisible()
    await expect(page.getByTitle('Lector de PDF de la pizarra')).not.toBeVisible()
    await editor.fill('Mi acceso '+kind); await editor.press('Escape')
    await expect(card).toHaveText('Mi acceso '+kind)
    const from = await card.boundingBox()
    const destination = await frame.evaluate(() => {
      const {canvas} = window.__komuboard, area = canvas.textLayer.branches.area('access-root'), view = canvas.worldViewport(), rect = document.getElementById('board').getBoundingClientRect()
      return { x:rect.x+(area.x+area.width/2-view.x)/view.width*rect.width, y:rect.y+(area.y+area.height*.8-view.y)/view.height*rect.height }
    })
    await page.mouse.move(from.x+25,from.y+25); await page.mouse.down()
    await page.mouse.move(destination.x-from.width/2+25,destination.y-from.height/2+25,{steps:12}); await page.mouse.up()
    await expect.poll(() => frame.evaluate(id => window.__komuboard.canvas.textLayer.branches.index.parents.get(id),id)).toBe('access-root')
    await expect(editor).toHaveCount(0)
    const moved = await card.boundingBox()
    assert.equal(await frame.evaluate(({x,y}) => window.__komuboard.canvas.studyHitAt(x,y),{x:moved.x+10,y:moved.y+10}), id)
    await page.mouse.dblclick(moved.x+10,moved.y+10)
    if (kind === 'pdf') {
      await expect(page.getByTitle('Lector de PDF de la pizarra')).toBeVisible()
      await page.frames().find(frame => frame.url().includes('mode=reader')).locator('body').press('Escape')
      await expect(page.getByTitle('Lector de PDF de la pizarra')).not.toBeVisible()
      await expect(editor).toHaveCount(0)
    } else {
      await loaded(page,'target')
      await page.getByRole('button',{name:'Volver a la pizarra anterior',exact:true}).click()
      await loaded(page,'access-cards')
      await expect(engine(page).locator('[data-id="access-board"][data-study="board"]')).toHaveText('Mi acceso board')
    }
  }
  const nodes = await engine(page).evaluate(() => ['access-pdf','access-board'].map(id => window.__komuboard.doc.getMap('objects').get(id).toJSON()))
  assert.deepEqual(await engine(page).evaluate(() => ['access-pdf','access-board'].map(id => window.__komuboard.canvas.textLayer.branches.index.parents.get(id))), ['access-root','access-root'])
  assert.equal(nodes[0].study.reference.materialId,1); assert.equal(nodes[1].study.reference.boardId,'target')
})

test('arbitrary attachments rename on one click, download original bytes on double click and survive reopening', { timeout: 90000 }, async t => {
  const browser = await chromium.launch({ channel: process.env.CI ? undefined : 'chrome' }); t.after(() => browser.close())
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } }); await fixture(context)
  const page = await context.newPage(); await page.goto(origin + '/study-fixture?board=attachments'); await loaded(page)
  const bytes = Buffer.alloc(600 * 1024, 255); bytes.set([0, 1, 2, 13, 10])
  const names = ['plan.xls', 'plan.xlsx', 'datos.csv', 'archivo.zip', 'programa.exe', 'sin-extension', 'foto.bmp', 'audio.mp3']
  assert.equal(await page.locator('input[type=file]').getAttribute('accept'), null)
  await page.locator('input[type=file]').setInputFiles(names.map(name => ({ name, mimeType: name.endsWith('.bmp') ? 'image/bmp' : 'application/octet-stream', buffer: bytes })))
  const frame = engine(page)
  const files = () => frame.evaluate(() => [...window.__komuboard.doc.getMap('objects').values()].filter(map => map.get('study')?.kind === 'file').map(map => map.toJSON()))
  await expect.poll(async () => (await files()).length).toBe(names.length)
  assert.ok((await files()).every(item => /^[a-f0-9]{64}\.file$/.test(item.study.key)))
  const id = (await files())[0].id
  const originalKey = (await files())[0].study.key
  const peer = await context.newPage(); await peer.goto(origin + '/study-fixture?board=attachments'); await loaded(peer)
  await expect.poll(() => engine(peer).evaluate(() => [...window.__komuboard.doc.getMap('objects').values()].filter(map => map.get('study')?.kind === 'file').length)).toBe(names.length)
  await peer.close()
  await frame.evaluate(id => {
    const { doc, canvas } = window.__komuboard
    canvas.setTool('select'); canvas.restoreStudyView({ x: 0, y: 0, zoom: 1 })
    const map = doc.getMap('objects').get(id); map.set('x', 300); map.set('y', 300)
  }, id)
  const card = frame.locator(`[data-study=file][data-id="${id}"]`)
  const box = await card.boundingBox()
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
  const editor = frame.locator('.komu-text-editor [contenteditable=true]')
  await expect(editor).toBeVisible()
  await editor.fill('Renombrado.xls')
  await editor.press('Control+Enter')
  // The engine commits text on blur.
  await page.mouse.click(1000, 150)
  await expect.poll(async () => (await files()).find(item => item.id === id).runs.map(run => run.text).join('')).toBe('Renombrado.xls')
  const pending = page.waitForEvent('download')
  await page.mouse.dblclick(box.x + box.width / 2, box.y + box.height / 2)
  const download = await pending
  assert.equal(download.suggestedFilename(), 'Renombrado.xls')
  assert.deepEqual(await readFile(await download.path()), bytes)
  await expect(editor).toHaveCount(0)
  await frame.evaluate(() => {
    const { doc } = window.__komuboard, objects = doc.getMap('objects'), MapType = objects.constructor, root = new MapType()
    for (const [key, value] of Object.entries({ id:'file-tree', type:'text', x:100, y:180, runs:[{text:'Materiales'}], fontSize:24, fontFamily:'Arial', align:'left', authorId:'test', branchEnabled:true })) root.set(key,value)
    objects.set('file-tree',root); doc.getArray('order').push(['file-tree'])
    const child = new MapType()
    for (const [key,value] of Object.entries({ id:'existing-file-branch', type:'text', x:800, y:200, runs:[{text:'Tema existente'}], fontSize:24, fontFamily:'Arial', align:'left', authorId:'test', branchParent:'file-tree' })) child.set(key,value)
    objects.set('existing-file-branch',child); doc.getArray('order').push(['existing-file-branch'])
  })
  const destination = await frame.evaluate(() => {
    const {canvas} = window.__komuboard, area = canvas.textLayer.branches.area('file-tree'), view = canvas.worldViewport(), rect = document.getElementById('board').getBoundingClientRect()
    return { x:rect.x+(area.x+area.width/2-view.x)/view.width*rect.width, y:rect.y+(area.y+area.height/2-view.y)/view.height*rect.height }
  })
  const from = await card.boundingBox()
  await page.mouse.move(from.x+25,from.y+25); await page.mouse.down()
  await page.mouse.move(destination.x-from.width/2+25,destination.y-from.height/2+25,{steps:12}); await page.mouse.up()
  await expect.poll(() => frame.evaluate(id => window.__komuboard.canvas.textLayer.branches.index.parents.get(id), id)).toBe('file-tree')
  await expect(frame.locator('[data-branch-edge=file-tree]')).toBeVisible()
  await frame.locator('[data-branch-toggle=file-tree]').click()
  await expect(card).toHaveCount(0)
  await frame.locator('[data-branch-toggle=file-tree]').click()
  await expect(card).toBeVisible()
  await expect(editor).toHaveCount(0)
  await page.getByRole('button', { name: 'Volver a Estudio', exact: true }).click()
  await page.getByRole('button', { name: 'Reabrir', exact: true }).click()
  await loaded(page)
  const restored = await engine(page).evaluate(id => window.__komuboard.doc.getMap('objects').get(id).toJSON(), id)
  assert.equal(restored.study.kind, 'file')
  assert.equal(restored.runs.map(run => run.text).join(''), 'Renombrado.xls')
  assert.equal(restored.study.key, originalKey)
  assert.equal(await engine(page).evaluate(id => window.__komuboard.canvas.textLayer.branches.index.parents.get(id), id), 'file-tree')
})


test('container boards assign to Importantes and long press renames inline without changing identity', { timeout: 60000 }, async t => {
  const browser = await chromium.launch({ channel: process.env.CI ? undefined : 'chrome' }); t.after(() => browser.close())
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } }); await fixture(context)
  const page = await context.newPage()
  await page.goto(origin + '/study-fixture?defer=1')
  await page.waitForFunction(async () => { try { return (await window.read('progreso/importantes.json')).tasks.length > 0 } catch { return false } })
  await page.evaluate(() => window.assignmentFixture())
  await expect(page.getByRole('heading', {name:'Importantes',exact:true})).toBeVisible()
  await page.getByRole('button', {name:'Pizarra contenedor',exact:true}).click({button:'right'})
  await page.getByRole('menuitem', {name:'Agregar a Importante'}).click()
  await page.getByRole('button', {name:/Examen.*2099/}).click()
  assert.equal(await page.evaluate(()=>Boolean(window.containerOpened)),false)
  const chip=page.locator('[data-topic-board-id="container-existing"]')
  await expect(chip).toHaveText(/SYN Contenedor/)
  const bounds=await chip.boundingBox()
  await page.mouse.move(bounds.x+bounds.width-8,bounds.y+bounds.height/2)
  await page.mouse.down()
  const editor=page.getByRole('textbox', {name:'Nombre de la pizarra'})
  await expect(editor).toBeVisible()
  await page.mouse.up()
  await editor.fill('Repaso SYN')
  await editor.press('Enter')
  await expect(chip).toHaveText(/Repaso SYN/)
  await expect.poll(()=>page.evaluate(async()=> (await window.read('progreso/importantes.json')).tasks[0].topics)).toEqual(['Repaso SYN'])
  await chip.click()
  await expect.poll(()=>page.evaluate(()=>window.delegatedBoard?.boardId)).toBe('local:important-container-existing')
  assert.equal(await page.evaluate(()=>window.delegatedBoard.topic.cooperationSubjectId),'syn')
  assert.equal(await page.evaluate(()=>window.delegatedBoard.topic.cooperationWeekNumber),12)
})


test('background marquee reveals offscreen objects at all edges and resize continues under a stationary pointer', { timeout: 120000 }, async t => {
  const {page,errors}=await pageRegression(t,'marquee-edge-pan')
  await page.goto(origin+'/study-fixture?board=marquee-edge-pan');await loaded(page)
  await expect(page.locator('iframe').first()).not.toHaveAttribute('inert','')
  const frame=engine(page),bounds=await page.locator('iframe').first().boundingBox()
  const view=()=>frame.evaluate(()=>window.__komuboard.canvas.worldViewport())
  for(const [direction,zoom] of [['right',1],['left',.5],['down',1.5],['up',1]]){
    const horizontal=direction==='right'||direction==='left',sign=direction==='left'||direction==='up'?-1:1
    const x=horizontal?(sign>0?bounds.width+90:-130):400,y=horizontal?350:(sign>0?bounds.height+90:-130)
    await frame.evaluate(({x,y,zoom})=>{
      const {canvas,doc}=window.__komuboard,objects=doc.getMap('objects'),MapType=objects.constructor
      canvas.clearSelection();doc.transact(()=>{
        objects.clear();doc.getArray('order').delete(0,doc.getArray('order').length)
        const map=new MapType();for(const [key,value]of Object.entries({id:'edge-target',type:'text',authorId:'test',x:x/zoom,y:y/zoom,width:80/zoom,fontSize:20/zoom,fontFamily:'Arial',align:'left',runs:[{text:'Target'}]}))map.set(key,value)
        objects.set('edge-target',map);doc.getArray('order').push(['edge-target'])
      });canvas.setTool('select');canvas.restoreStudyView({x:0,y:0,zoom})
    },{x,y,zoom})
    const before=await frame.evaluate(()=>JSON.stringify(window.__komuboard.doc.getMap('objects').toJSON()))
    await page.mouse.move(bounds.x+300,bounds.y+250);await page.mouse.down()
    await page.mouse.move(horizontal?bounds.x+(sign>0?bounds.width-3:3):bounds.x+600,horizontal?bounds.y+500:bounds.y+(sign>0?bounds.height-3:3),{steps:8})
    await expect.poll(()=>frame.evaluate(()=>window.__komuboard.canvas.selectionIds())).toContain('edge-target')
    await page.mouse.up()
    const settled=await view();await page.waitForTimeout(150)
    assert.deepEqual(await view(),settled)
    assert.equal(await frame.evaluate(()=>JSON.stringify(window.__komuboard.doc.getMap('objects').toJSON())),before)
  }
  await frame.evaluate(()=>{
    const {canvas,doc}=window.__komuboard,map=doc.getMap('objects').get('edge-target')
    canvas.clearSelection();map.set('x',400);map.set('y',300);map.set('width',180);canvas.restoreStudyView({x:0,y:0,zoom:1});canvas.selectById('edge-target')
  })
  const handle=frame.locator('.komu-text-resize .h-se');await expect(handle).toBeVisible()
  const grip=await handle.boundingBox()
  await page.mouse.move(grip.x+grip.width/2,grip.y+grip.height/2);await page.mouse.down()
  await page.mouse.move(bounds.x+bounds.width-3,bounds.y+500,{steps:8})
  const atEdge=await view()
  await expect.poll(async()=>(await view()).x-atEdge.x).toBeGreaterThan(80)
  const live=await handle.boundingBox()
  assert.ok(Math.abs(live.x+live.width/2-(bounds.x+bounds.width-3))<5)
  await page.mouse.up()
  const settled=await view();await page.waitForTimeout(150);assert.deepEqual(await view(),settled)
  await frame.evaluate(({width,height})=>{
    const {canvas}=window.__komuboard;canvas.clearSelection();canvas.restoreStudyView({x:0,y:0,zoom:.75});canvas.textLayer.editOrCreate({x:(width-30)/.75,y:(height-40)/.75})
  },bounds)
  await page.keyboard.insertText('Texto que crece\nOtra linea\nOtra linea')
  await expect.poll(async()=>(await view()).x).toBeGreaterThan(20)
  await expect.poll(async()=>(await view()).y).toBeGreaterThan(20)
  const caret=await frame.evaluate(()=>{
    const selection=getSelection(),range=selection.getRangeAt(0).cloneRange();range.collapse(false)
    const rect=range.getBoundingClientRect(),board=document.getElementById('board').getBoundingClientRect()
    return {right:rect.right,bottom:rect.bottom,width:board.right,height:board.bottom,zoom:window.__komuboard.canvas.captureStudyReviewView().zoom}
  })
  assert.ok(caret.right<=caret.width-40);assert.ok(caret.bottom<=caret.height-85);assert.equal(caret.zoom,.75)
  assert.deepEqual(errors,[])
})
