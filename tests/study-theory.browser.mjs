import test from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import { build } from 'esbuild'
import { chromium, expect } from '@playwright/test'
import { pdfFixture } from './helpers/pdf-fixture.mjs'

const tree = {version:1,nodes:[
  {id:'a',parentId:null,title:'Tema A',blockIds:['1:/page/0/Text/0']},
  {id:'b',parentId:null,title:'Tema B',blockIds:['1:/page/0/Text/0']},
  {id:'a1',parentId:'a',title:'Subtema A1',blockIds:['1:/page/0/Text/0']},
  {id:'b1',parentId:'b',title:'Subtema B1',blockIds:['1:/page/0/Text/0']},
]}
const parent = await build({stdin:{resolveDir:process.cwd(),loader:'tsx',contents:`
  import {createRoot} from 'react-dom/client'; import {createRef} from 'react';
  import {StudyTheory} from './components/study-theory';
  import {TheoryStorage} from './lib/client/study-theory-storage';
  import {TheoryRecorder} from './lib/client/study-theory-recorder';
  const root=await navigator.storage.getDirectory();
  const folder=await root.getDirectoryHandle('teoria',{create:true});
  const w=await(await folder.getFileHandle('test.pdf',{create:true})).createWritable();await w.write('PDF fixture');await w.close();
  const frame=createRef(),control=createRef();window.frameRef=frame;
  window.storage=new TheoryStorage(root,'board','pdf'); window.control=control;
  window.rootHandle=root;window.TheoryRecorder=TheoryRecorder;
  window.events=[];addEventListener('message',e=>{if(e.data.type?.startsWith('study-board:'))window.events.push(e.data)});
  createRoot(document.getElementById('root')).render(<><iframe ref={frame} title="Pizarra" src="/frame" style={{width:'100%',height:650}}/><StudyTheory frame={frame} rootHandle={root} boardId="board" session="session" control={control} theme="light"/></>);
`},bundle:true,format:'esm',write:false,jsx:'automatic',plugins:[{name:'pdf-batches-fixture',setup(b){
  b.onResolve({filter:/subject-pdf-files$/},()=>({path:'fixture-pdf-batches',namespace:'fixture'}))
  b.onLoad({filter:/.*/,namespace:'fixture'},()=>({contents:`export async function* splitPdfBatches(file,signal){signal.throwIfAborted();yield {pages:[0],file}}; export async function pdfHash(){return 'fixture-hash'}`}))
}}]})
const frame = await build({stdin:{resolveDir:process.cwd(),loader:'ts',contents:`
  import * as Y from './pizarra-sync/packages/client-web/node_modules/yjs/dist/yjs.mjs';
  import {installTheoryBridge} from './pizarra-sync/packages/client-web/src/study-theory-bridge';
  const doc=window.doc=new Y.Doc(),objects=doc.getMap('objects');
  const root=new Y.Map();for(const [k,v] of Object.entries({id:'pdf',type:'text',x:40,y:80,width:300,height:55,runs:[{text:'Fuente.pdf'}],study:{kind:'pdf',reference:{materialId:1,subjectId:'subject',fileName:'Fuente.pdf',workspaceFileId:'workspace://teoria/test.pdf'}}}))root.set(k,v);
  objects.set('pdf',root);let selected=['pdf'];window.selected=selected;
  const canvas={studySelectionIds:()=>selected,focusStudyTheoryNode:id=>{window.focused=id;selected=[id]}};
  window.canvas=canvas;window.select=id=>{selected=[id];document.dispatchEvent(new CustomEvent('study-selection',{detail:{ids:[id]}}))};
  function paint(){const board=document.getElementById('board');board.replaceChildren();for(const [id,map] of objects){const el=document.createElement('div');el.dataset.id=id;el.textContent=(map.get('runs')||[]).map(r=>r.text).join('');el.style.cssText='position:absolute;left:40px;top:'+((map.get('y')||0)/2)+'px;width:300px;height:30px;';board.append(el)}}
  doc.on('afterTransaction',paint);paint();
  installTheoryBridge(doc,canvas,(type,data={})=>parent.postMessage({type:'study-board:'+type,session:'session',boardId:'board',...data},location.origin),'session','board');
`},bundle:true,format:'esm',write:false,alias:{'@komuboard/shared':path.resolve('pizarra-sync/packages/shared/src/index.ts')}})

async function setup(t, options={}) {
  const browser = await chromium.launch({channel:process.env.CI?undefined:'chrome',args:['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream']});t.after(()=>browser.close())
  const context=await browser.newContext();const counts={extract:0,poll:0,azure:0};let failAzure=true
  const questionStats={calls:0,inFlight:0,maxInFlight:0,requests:[]}
  await context.addInitScript(()=>{
    window.recorders=[];window.speeches=[];window.trackStops=0;
    window.RealMediaRecorder=window.MediaRecorder;window.realMediaDevices=navigator.mediaDevices;
    Object.defineProperty(navigator,'mediaDevices',{configurable:true,value:{getUserMedia:async()=>({getTracks:()=>[{stop(){window.trackStops++}}]})}})
    window.MediaRecorder=class extends EventTarget {
      static isTypeSupported(){return true} constructor(){super();this.state='inactive';this.mimeType='audio/webm';this.id=window.recorders.length;this.count=0;window.recorders.push(this)}
      start(){this.state='recording'} pause(){this.state='paused'} resume(){this.state='recording'}
      requestData(){const event=new Event('dataavailable');event.data=new Blob(['audio-'+this.id+'-'+this.count++]);queueMicrotask(()=>{this.ondataavailable?.(event);this.dispatchEvent(event)})}
      stop(){this.state='inactive';this.requestData();queueMicrotask(()=>this.dispatchEvent(new Event('stop')))}
    }
    window.SpeechRecognition=class {
      start(){window.speeches.push(this)} stop(){queueMicrotask(()=>this.onend?.())} abort(){}
      say(text){this.onresult?.({results:[{isFinal:true,0:{transcript:text}}]})}
    }
  })
  await context.route('https://theory.test/**',async route=>{
    const u=new URL(route.request().url())
    if(u.pathname==='/parent.js'||u.pathname==='/frame.js')return route.fulfill({contentType:'text/javascript',body:u.pathname==='/parent.js'?parent.outputFiles[0].text:frame.outputFiles[0].text})
    if(u.pathname==='/frame')return route.fulfill({contentType:'text/html',body:'<div id="board" tabindex="0" style="width:100%;height:600px"></div><script type="module" src="/frame.js"></script>'})
    if(u.pathname==='/pdfjs/build/pdf.worker.min.mjs')return route.fulfill({path:path.resolve('node_modules/pdfjs-dist/build/pdf.worker.min.mjs'),contentType:'text/javascript'})
    if(u.pathname==='/api/study-theory/questions'){
      questionStats.calls++;questionStats.inFlight++;questionStats.maxInFlight=Math.max(questionStats.maxInFlight,questionStats.inFlight)
      const call=questionStats.calls,body=route.request().postDataJSON();questionStats.requests.push(body)
      await new Promise(resolve=>setTimeout(resolve,options.questionDelay||50));questionStats.inFlight--
      return route.fulfill({status:call===options.questionFailAt?502:200,contentType:'text/plain',body:call===options.questionFailAt?'Fallo temporal de preguntas':'¿Qué precisión permite entender '+body.fragment+'?'})
    }
    if(u.pathname==='/api/subject-voice/pdf-extraction'){
      if(route.request().method()==='POST'){counts.extract++;return route.fulfill({json:{token:'job'}})}
      counts.poll++;return route.fulfill({json:{status:'complete',payload:{json:{children:[{id:'/page/0',block_type:'Page',bbox:[0,0,600,800],children:[{id:'/page/0/Text/0',block_type:'Text',bbox:[10,20,300,90],html:'<p>Temas y conceptos de la fuente</p>'}]}]},markdown:'Fuente',metadata:{}}}})
    }
    if(u.pathname==='/api/study-theory'){
      counts.azure++;if(failAzure){failAzure=false;return route.fulfill({status:502,json:{error:'Azure temporalmente no disponible'}})}
      return route.fulfill({json:tree})
    }
    return route.fulfill({contentType:'text/html',body:'<style>body{margin:0}button{min-width:36px;min-height:36px}.absolute{position:absolute}.relative{position:relative}.right-2{right:8px}.top-2{top:8px}.px-6{padding-left:24px;padding-right:24px}.pr-12{padding-right:48px}.py-4{padding-top:16px;padding-bottom:16px}.gap-2{gap:8px}.bottom-4{bottom:16px}.left-1\\/2{left:40%}.flex{display:flex}.flex-col{flex-direction:column}.z-50{z-index:50}.z-30{z-index:30}</style><div id="root"></div><script type="module" src="/parent.js"></script>'})
  })
  const page=await context.newPage();await page.goto('https://theory.test/');await page.waitForFunction(()=>window.storage&&window.frameRef.current?.contentWindow.canvas)
  const child=page.frames().find(f=>f.url().endsWith('/frame'))
  return {page,child,counts,questionStats}
}
async function prepare(page,child) {
  await child.locator('#board').focus();await page.keyboard.press('Control+Enter')
  await expect(page.getByRole('alert')).toContainText('Azure temporalmente')
  await page.getByRole('button',{name:'Reintentar preparación',exact:true}).click()
  await expect(child.getByRole('switch',{name:'+Teoría',exact:true})).toBeVisible()
}
async function say(page,text){await page.evaluate(text=>window.speeches.at(-1).say(text),text)}
async function manifest(page){return page.evaluate(()=>window.storage.manifest())}
async function start(page,child){await child.getByRole('switch',{name:'+Teoría',exact:true}).click();await expect(page.getByRole('toolbar',{name:'Práctica de teoría'})).toBeVisible();await expect(page.getByRole('button',{name:'Pausar (Espacio)',exact:true})).toBeEnabled()}

test('PDF preparation resumes Azure without re-extracting, retains coordinates and never duplicates edited nodes',{timeout:60000},async t=>{
  const {page,child,counts}=await setup(t);await prepare(page,child)
  assert.deepEqual(counts,{extract:1,poll:1,azure:2})
  assert.equal(await page.evaluate(async()=>(await window.storage.read('source.json',null)).batches[0].payload.json.children[0].children[0].bbox[0]),10)
  await child.evaluate(()=>{doc.getMap('objects').get('pdf:theory:a').set('runs',[{text:'Mi título editado'}]);window.select('pdf')})
  await child.locator('#board').focus();await page.keyboard.press('Control+Enter')
  assert.equal(await child.evaluate(()=>doc.getMap('objects').size),5)
  assert.equal(await child.evaluate(()=>doc.getMap('objects').get('pdf:theory:a').get('runs')[0].text),'Mi título editado')
  assert.equal(counts.azure,2)
  // Untrusted windows cannot activate recording through the bridge.
  await page.evaluate(()=>dispatchEvent(new MessageEvent('message',{origin:'https://foreign.test',data:{type:'study-board:theory-start',session:'session',boardId:'board',rootId:'pdf',nodes:['pdf']}})))
  assert.equal(await page.evaluate(()=>window.recorders.length),0)
})

test('practice hides dictation, pauses, confirms, retries, advances breadth first and exits with double Escape',{timeout:60000},async t=>{
  const {page,child}=await setup(t);await prepare(page,child);await start(page,child)
  await say(page,'Explicación de la raíz')
  await page.getByRole('button',{name:'Pausar (Espacio)',exact:true}).click()
  await expect(page.getByRole('button',{name:'Reanudar (Espacio)',exact:true})).toBeEnabled()
  await expect(page.getByText('Explicación de la raíz')).toHaveCount(0)
  await page.getByRole('button',{name:'Escuchar',exact:true}).click();await expect(page.locator('audio[controls]')).toBeVisible()
  await page.getByRole('button',{name:'Reanudar (Espacio)',exact:true}).click();await expect(page.locator('audio')).toHaveCount(0)
  await expect(page.getByRole('button',{name:'Pausar (Espacio)',exact:true})).toBeEnabled()
  await page.evaluate(()=>window.oldSpeech=window.speeches.at(-1).onresult)
  await child.locator('#board').focus();await page.keyboard.press('ArrowRight')
  await expect.poll(()=>child.evaluate(()=>window.focused)).toBe('pdf:theory:a')
  await expect.poll(async()=>(await manifest(page)).takes.pdf?.state).toBe('confirmed')
  await expect(page.getByRole('button',{name:'Pausar (Espacio)',exact:true})).toBeEnabled()
  await page.evaluate(()=>window.oldSpeech({results:[{isFinal:true,0:{transcript:'TARDE'}}]}))
  await say(page,'Primer intento A');await page.getByRole('button',{name:'Confirmar',exact:true}).click()
  await expect.poll(async()=>(await manifest(page)).takes['pdf:theory:a']?.transcript).toBe('Primer intento A')
  const old=(await manifest(page)).takes['pdf:theory:a']
  assert.equal(await child.evaluate(()=>window.focused),'pdf:theory:a')
  await page.getByRole('button',{name:'Reintentar este tema',exact:true}).click()
  await expect(page.getByRole('button',{name:'Pausar (Espacio)',exact:true})).toBeEnabled()
  assert.equal((await manifest(page)).takes['pdf:theory:a'].id,old.id)
  await say(page,'Segundo intento A');await page.getByRole('button',{name:'Siguiente tema (→)',exact:true}).click()
  await expect.poll(()=>child.evaluate(()=>window.focused)).toBe('pdf:theory:b')
  assert.equal((await manifest(page)).takes['pdf:theory:a'].transcript,'Segundo intento A')
  assert.notEqual((await manifest(page)).takes['pdf:theory:a'].id,old.id)
  for(const next of ['pdf:theory:a1','pdf:theory:b1']){
    await expect(page.getByRole('button',{name:'Siguiente tema (→)',exact:true})).toBeEnabled();await page.getByRole('button',{name:'Siguiente tema (→)',exact:true}).click();await expect.poll(()=>child.evaluate(()=>window.focused)).toBe(next)
  }
  await expect(page.getByRole('button',{name:'Siguiente tema (→)',exact:true})).toBeEnabled();await page.getByRole('button',{name:'Siguiente tema (→)',exact:true}).click()
  await expect(page.getByRole('button',{name:'Reanudar (Espacio)',exact:true})).toBeDisabled()
  await child.locator('#board').focus();await page.keyboard.press('Escape');await expect(page.getByRole('toolbar')).toBeVisible();await page.keyboard.press('Escape')
  await expect(page.getByRole('toolbar')).toHaveCount(0);await expect(child.getByRole('switch',{name:'+Teoría',exact:true})).toHaveAttribute('aria-checked','false')
  assert.ok(await page.evaluate(()=>window.trackStops)>=5)
})

test('saved drafts recover, failed replacement preserves the prior take, and permissions stop recording',{timeout:60000},async t=>{
  const {page,child}=await setup(t);await prepare(page,child)
  const result=await page.evaluate(async()=>{
    const storage=window.storage,now=new Date().toISOString(),take={version:1,id:'old',nodeId:'node',state:'draft',mimeType:'audio/webm',chunks:[],transcript:'Recuperable',transcriptionComplete:true,createdAt:now,updatedAt:now}
    await storage.draft(take,[new Blob(['original'])]);await storage.recover('node')
    const original=(await storage.manifest()).takes.node
    await storage.draft({...take,id:'empty',transcript:''},[]);await storage.recover('node')
    if((await storage.manifest()).takes.node.id!=='old')throw new Error('Un borrador vacío reemplazó la toma anterior')
    const put=storage.put.bind(storage);storage.put=async name=>{if(name==='takes.json')throw new Error('disk full')}
    let rejected=false;try{await storage.finish({...take,id:'new',transcript:'No guardado'},[new Blob(['new'])])}catch{rejected=true}
    storage.put=put
    const persisted=(await storage.manifest()).takes.node
    const denied=new window.storage.constructor({...window.rootHandle,queryPermission:async()=>'denied'},'denied','pdf')
    const recorder=new window.TheoryRecorder(denied,()=>{},()=>{});let permission=false;try{await recorder.start('node')}catch{permission=true}
    return {original,persisted,rejected,permission,audio:await(await storage.audio('node')).text(),recorders:window.recorders.length}
  })
  assert.equal(result.original.transcriptionComplete,false);assert.equal(result.persisted.id,'old');assert.equal(result.audio,'original');assert.ok(result.rejected&&result.permission);assert.equal(result.recorders,0)
  await page.evaluate(()=>{window.SpeechRecognition=undefined;window.webkitSpeechRecognition=undefined})
  await child.getByRole('switch',{name:'+Teoría',exact:true}).click();await expect(page.getByRole('alert')).toContainText('no admite reconocimiento')
  assert.equal(await page.evaluate(()=>window.recorders.length),0)
})

test('real browser audio stays playable across pause and resume and is saved beside its transcript',{timeout:60000},async t=>{
  const {page,child}=await setup(t);await prepare(page,child)
  await page.evaluate(()=>{window.MediaRecorder=window.RealMediaRecorder;Object.defineProperty(navigator,'mediaDevices',{configurable:true,value:window.realMediaDevices})})
  await start(page,child);await say(page,'Audio de prueba')
  await page.waitForTimeout(250)
  await page.getByRole('button',{name:'Pausar (Espacio)',exact:true}).click()
  await expect(page.getByRole('button',{name:'Reanudar (Espacio)',exact:true})).toBeEnabled()
  await page.getByRole('button',{name:'Reanudar (Espacio)',exact:true}).click()
  await expect(page.getByRole('button',{name:'Pausar (Espacio)',exact:true})).toBeEnabled()
  await page.waitForTimeout(250)
  await page.getByRole('button',{name:'Confirmar',exact:true}).click()
  await expect(page.getByRole('button',{name:'Reanudar (Espacio)',exact:true})).toBeDisabled()
  await expect.poll(async()=>(await manifest(page)).takes.pdf?.state).toBe('confirmed')
  const result=await page.evaluate(async()=>{
    const take=(await window.storage.manifest()).takes.pdf,blob=await window.storage.audio('pdf'),audio=new Audio(URL.createObjectURL(blob))
    await new Promise((resolve,reject)=>{audio.onloadeddata=resolve;audio.onerror=()=>reject(new Error('Audio no reproducible'));setTimeout(()=>reject(new Error('Audio sin datos')),5000)})
    const transcript=await(await window.storage.file(window.storage.prefix+'/audio/'+take.id+'.txt')).text()
    return {size:blob.size,transcript,readyState:audio.readyState,state:take.state}
  })
  assert.ok(result.size>100);assert.equal(result.transcript,'Audio de prueba');assert.equal(result.state,'confirmed');assert.ok(result.readyState>=2)
})

test('recognition failure pauses safely, removed nodes advance once, and hiding or closing preserves a draft',{timeout:60000},async t=>{
  const {page,child}=await setup(t);await prepare(page,child);await start(page,child)
  await say(page,'Explicación parcial')
  await page.evaluate(()=>window.speeches.at(-1).onerror({error:'network'}))
  await expect(page.getByRole('button',{name:'Reanudar (Espacio)',exact:true})).toBeEnabled()
  await expect(page.getByRole('alert')).toContainText('interrumpió la transcripción')
  await page.getByRole('button',{name:'Reintentar este tema',exact:true}).click()
  await expect(page.getByRole('button',{name:'Pausar (Espacio)',exact:true})).toBeEnabled()
  await say(page,'Explicación nueva')
  await page.getByRole('button',{name:'Siguiente tema (→)',exact:true}).click()
  await expect.poll(()=>child.evaluate(()=>window.focused)).toBe('pdf:theory:a')
  await expect(page.getByRole('button',{name:'Pausar (Espacio)',exact:true})).toBeEnabled()
  await child.evaluate(()=>{doc.getMap('objects').delete('pdf:theory:a');doc.transact(()=>{});doc.transact(()=>{})})
  await expect.poll(()=>child.evaluate(()=>window.focused)).toBe('pdf:theory:b')
  await expect(page.getByRole('button',{name:'Pausar (Espacio)',exact:true})).toBeEnabled()
  await say(page,'Borrador B')
  await page.evaluate(()=>{Object.defineProperty(document,'hidden',{configurable:true,value:true});document.dispatchEvent(new Event('visibilitychange'))})
  await expect(page.getByRole('button',{name:'Reanudar (Espacio)',exact:true})).toBeEnabled()
  await page.evaluate(async()=>{Object.defineProperty(document,'hidden',{configurable:true,value:false});await window.control.current.finish()})
  await expect(page.getByRole('toolbar')).toHaveCount(0)
  const saved=await manifest(page)
  assert.equal(saved.takes.pdf.transcript,'Explicación nueva');assert.equal(saved.takes.pdf.transcriptionComplete,true)
  assert.equal(saved.takes['pdf:theory:b'].transcript,'Borrador B');assert.equal(saved.takes['pdf:theory:b'].state,'draft')
})

async function seedQuestions(page,child,{legacy=false}={}){
  const ids=['pdf','pdf:theory:a','pdf:theory:b','pdf:theory:a1','pdf:theory:b1']
  await page.evaluate(async({ids,bytes})=>{
    const source={version:1,hash:'question-source',fileName:'Fuente.pdf',batches:[],blocks:Array.from({length:5},(_,i)=>({id:'book-'+i,text:'Libro bloque '+i,page:1,bbox:[10,10+i*140,500,90+i*140],region:{page:1,rotation:0,x1:.1,y1:.02+i*.18,x2:.9,y2:.14+i*.18}}))}
    await window.storage.put('source.json',source)
    const writer=await(await(await window.rootHandle.getDirectoryHandle('teoria')).getFileHandle('test.pdf')).createWritable();await writer.write(new Uint8Array(bytes));await writer.close()
    for(let i=0;i<ids.length;i++){
      const now=new Date().toISOString(),take={version:1,id:'explanation-'+i,nodeId:ids[i],state:'confirmed',mimeType:'audio/webm',chunks:[],transcript:'Narración original de '+ids[i],transcriptionComplete:true,createdAt:now,updatedAt:now}
      await window.storage.finish(take,[new Blob(['explanation-audio-'+i])])
    }
    window.qstorage=new window.storage.constructor(window.rootHandle,'board','pdf',['preguntas'])
    window.readRound=async()=>{const active=await window.qstorage.read('active-round.json',null);return active?window.qstorage.read('rounds/'+active.id+'.json',null):null}
  },{ids,bytes:[...pdfFixture(1)]})
  await child.evaluate(({ids,legacy})=>{
    const order=[0,1,3,2,4]
    doc.transact(()=>ids.forEach((id,i)=>{
      const y=.08+order[i]*.18
      doc.getMap('objects').get(id).set('branchPdfPosition',{pdfId:'pdf',hash:'#page=1&zoom=100,100,'+(792*(1-y)),...(!legacy||i!==0?{anchor:{version:1,page:1,x:.2,y}}:{})})
    }))
  },{ids,legacy})
}
async function startQuestions(page,child){
  await child.getByRole('switch',{name:'+Preguntas',exact:true}).click()
  await expect(page.getByRole('toolbar',{name:'Responder pregunta'})).toBeVisible()
  await expect(page.getByRole('button',{name:'Siguiente pregunta (→)',exact:true})).toBeEnabled()
}
const readRound=page=>page.evaluate(()=>window.readRound())
const subtitle=page=>page.getByRole('status',{name:'Pregunta del imitador',exact:true})
async function nextQuestion(page){await page.getByRole('button',{name:'Siguiente pregunta (→)',exact:true}).click();await expect(page.getByRole('button',{name:'Siguiente pregunta (→)',exact:true})).toBeEnabled()}

test('questions wait for the complete sequential set, recover partial generation and convert legacy PDF pins',{timeout:60000},async t=>{
  const {page,child,questionStats}=await setup(t,{questionFailAt:2,questionDelay:200});await prepare(page,child);await seedQuestions(page,child,{legacy:true})
  await child.getByRole('switch',{name:'+Preguntas',exact:true}).click()
  await expect.poll(()=>questionStats.calls).toBe(1)
  await expect(subtitle(page)).toHaveCount(0)
  assert.equal(await page.evaluate(()=>window.recorders.length),0)
  await expect(page.getByRole('alert')).toContainText('Fallo temporal de preguntas')
  await expect(child.getByRole('status',{name:'Preguntas pendientes'})).toHaveText('4/5')
  await page.getByRole('button',{name:'Reintentar preguntas',exact:true}).click()
  await expect(subtitle(page)).toContainText('Libro bloque 0')
  assert.equal(questionStats.maxInFlight,1);assert.equal(questionStats.calls,6)
  assert.equal(await page.evaluate(()=>window.recorders.length),0)
  const pin=await child.evaluate(()=>doc.getMap('objects').get('pdf').get('branchPdfPosition'))
  assert.equal(pin.anchor.page,1);assert.ok(Math.abs(pin.anchor.y-.08)<.001)
  assert.deepEqual(questionStats.requests.map(r=>r.fragment),['Libro bloque 0','Libro bloque 1','Libro bloque 1','Libro bloque 3','Libro bloque 2','Libro bloque 4'])
  await expect(child.getByRole('status',{name:'Preguntas pendientes'})).toHaveText('0/5')
  const color=await subtitle(page).evaluate(el=>el.style.color)
  await child.getByRole('button',{name:'Off',exact:true}).click();await expect(subtitle(page)).toHaveCount(0)
  await startQuestions(page,child);assert.equal(questionStats.calls,6);assert.equal(await subtitle(page).evaluate(el=>el.style.color),color)
})

test('question rounds record manual answers separately, allow skipping, persist X, and reveal questions after all nodes',{timeout:60000},async t=>{
  const {page,child,questionStats}=await setup(t);await prepare(page,child);await seedQuestions(page,child);await startQuestions(page,child)
  const original=await manifest(page)
  await nextQuestion(page);await expect(subtitle(page)).toContainText('Libro bloque 1')
  assert.deepEqual((await readRound(page)).outcomes,{})
  await page.getByRole('button',{name:'Iniciar respuesta (Espacio)',exact:true}).click();await expect(page.getByRole('button',{name:'Pausar respuesta (Espacio)',exact:true})).toBeEnabled()
  await say(page,'Respuesta propia del imitador')
  await page.getByRole('button',{name:'Confirmar respuesta',exact:true}).click()
  await expect.poll(async()=>!!(await readRound(page)).outcomes['pdf:theory:a']?.answeredAt).toBe(true)
  await child.evaluate(()=>window.select('pdf'));await expect(subtitle(page)).toContainText('Libro bloque 0')
  await page.getByRole('button',{name:'No sé — ocultar pregunta',exact:true}).click();await expect(subtitle(page)).toHaveCount(0)
  const firstRound=await readRound(page)
  await child.getByRole('button',{name:'Off',exact:true}).click();await expect(page.getByRole('toolbar',{name:'Responder pregunta'})).toHaveCount(0)
  await startQuestions(page,child);await expect(subtitle(page)).toHaveCount(0)
  assert.equal((await readRound(page)).id,firstRound.id)
  await nextQuestion(page);await expect(subtitle(page)).toContainText('Libro bloque 1')
  await page.getByRole('button',{name:'Escuchar respuesta',exact:true}).click();await expect(page.locator('audio[aria-label="Audio de la respuesta"]')).toBeVisible()
  for(const text of ['Libro bloque 3','Libro bloque 2','Libro bloque 4']){
    await nextQuestion(page);await expect(subtitle(page)).toContainText(text)
    await page.getByRole('button',{name:'No sé — ocultar pregunta',exact:true}).click()
    await expect(page.getByRole('button',{name:'Siguiente pregunta (→)',exact:true})).toBeEnabled()
  }
  await expect.poll(async()=>!!(await readRound(page)).completedAt).toBe(true)
  await nextQuestion(page);await expect(subtitle(page)).toContainText('Libro bloque 0')
  const saved=await readRound(page)
  assert.ok(saved.outcomes.pdf.unknownAt);assert.ok(saved.outcomes['pdf:theory:a'].answeredAt)
  assert.deepEqual((await manifest(page)).takes,original.takes)
  const answer=await page.evaluate(async()=>{
    const round=await window.readRound(),storage=new window.storage.constructor(window.rootHandle,'board','pdf',['preguntas','vueltas',round.id,round.questionIds['pdf:theory:a']])
    return (await storage.manifest()).takes['pdf:theory:a']
  })
  assert.equal(answer.transcript,'Respuesta propia del imitador');assert.equal(answer.state,'confirmed')
  await child.getByRole('button',{name:'Off',exact:true}).click();await startQuestions(page,child)
  assert.notEqual((await readRound(page)).id,saved.id);assert.equal(questionStats.calls,5)
})

test('question prerequisites prevent API calls and changed narration regenerates only its question while keeping X history',{timeout:60000},async t=>{
  const {page,child,questionStats}=await setup(t);await prepare(page,child)
  await child.getByRole('switch',{name:'+Preguntas',exact:true}).click()
  await expect(page.getByRole('alert')).toContainText('falta fijación');assert.equal(questionStats.calls,0)
  await child.getByRole('button',{name:'Off',exact:true}).click();await seedQuestions(page,child);await startQuestions(page,child)
  const old=await page.evaluate(()=>window.qstorage.read('questions.json',null))
  await page.getByRole('button',{name:'No sé — ocultar pregunta',exact:true}).click();await expect(subtitle(page)).toHaveCount(0)
  await child.getByRole('button',{name:'Off',exact:true}).click()
  await page.evaluate(async()=>{const take=(await window.storage.manifest()).takes['pdf:theory:a'];await window.storage.finish({...take,id:'updated-narration',transcript:'Explicación ampliada'},[new Blob(['new narration'])])})
  await startQuestions(page,child)
  assert.equal(questionStats.calls,6)
  const updated=await page.evaluate(()=>window.qstorage.read('questions.json',null))
  assert.notEqual(updated.current['pdf:theory:a'],old.current['pdf:theory:a'])
  for(const id of ['pdf','pdf:theory:b','pdf:theory:a1','pdf:theory:b1'])assert.equal(updated.current[id],old.current[id])
  assert.equal(Object.keys(updated.questions).length,6)
  await expect(subtitle(page)).toHaveCount(0);assert.ok((await readRound(page)).outcomes.pdf.unknownAt)
})
