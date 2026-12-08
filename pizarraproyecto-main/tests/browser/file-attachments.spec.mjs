import { test, expect } from '@playwright/test'
import { readFile } from 'node:fs/promises'

async function content(page) {
  return page.evaluate(async()=>{
    const active=localStorage.getItem('pizarra_activa');if(!active)return null
    const db=await new Promise(resolve=>{const r=indexedDB.open('pizarra-dispositivo',1);r.onsuccess=()=>resolve(r.result)})
    const board=await new Promise(resolve=>{const r=db.transaction('boards').objectStore('boards').get(active);r.onsuccess=()=>resolve(r.result)})
    db.close();return board?.draft??board?.content
  })
}

test('arbitrary dropped files survive reload, connect to trees, download unchanged and restore from backup',async({page})=>{
  const errors=[];page.on('pageerror',error=>errors.push(error.message))
  await page.route('**/api/**',route=>route.fulfill({status:503,body:'offline'}))
  await page.goto('/pizarra/')
  await page.getByRole('button',{name:'Abrir privadas y copias de este dispositivo'}).click()
  await expect.poll(async()=>(await content(page))?.camera).toBeDefined()
  const files=[['plan.xls','application/vnd.ms-excel'],['plan.xlsx','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'],['datos.excel',''],['archivo.zip','application/zip']]
  const transfer=await page.evaluateHandle(files=>{
    const transfer=new DataTransfer()
    for(const [name,type] of files)transfer.items.add(new File([new Uint8Array([0,1,2,255,13,10])],name,{type}))
    return transfer
  },files)
  await page.locator('canvas[tabindex]').dispatchEvent('drop',{dataTransfer:transfer,clientX:140,clientY:180})
  await transfer.dispose()
  await expect.poll(async()=>(await content(page))?.media?.length).toBe(4)
  expect((await content(page)).media.every(item=>item.kind==='file')).toBe(true)
  expect((await content(page)).tables??[]).toHaveLength(0)
  await page.getByRole('button',{name:'Elementos académicos',exact:true}).click()
  await expect(page.getByRole('button',{name:/Insertar tabla/})).toHaveCount(0)
  await page.getByRole('button',{name:'Árbol desde expresión…',exact:true}).click()
  await page.getByRole('textbox',{name:'Expresión del árbol binario'}).fill('(A B C)')
  await page.getByRole('button',{name:'Crear árbol visual',exact:true}).click()
  await expect.poll(async()=>(await content(page)).shapes?.length).toBeGreaterThan(0)
  const scene=await content(page),node=scene.shapes.find(item=>!item.connector),file=scene.media[0]
  const point=item=>({x:(item.x+item.width/2)*scene.camera.zoom+scene.camera.x,y:(item.y+item.height/2)*scene.camera.zoom+scene.camera.y})
  const source=point(node),target=point(file)
  await page.getByRole('button',{name:'Conectar objetos',exact:true}).click()
  await page.mouse.move(source.x,source.y);await page.mouse.down()
  await page.mouse.move(target.x,target.y,{steps:10});await page.mouse.up()
  await expect.poll(async()=>(await content(page)).shapes?.some(item=>item.connector?.to?.object?.kind==='media')).toBe(true)
  await page.reload()
  await expect.poll(async()=>(await content(page))?.media?.length).toBe(4)
  await page.getByRole('button',{name:'Seleccionar área',exact:true}).click()
  // Use an exposed corner of the first card, outside the overlapping cards.
  await page.mouse.click(file.x*scene.camera.zoom+scene.camera.x+8,file.y*scene.camera.zoom+scene.camera.y+8)
  const downloaded=page.waitForEvent('download')
  await page.getByRole('button',{name:'Descargar archivo',exact:true}).click()
  const download=await downloaded
  expect(download.suggestedFilename()).toBe('plan.xls')
  expect(await readFile(await download.path())).toEqual(Buffer.from([0,1,2,255,13,10]))
  const doubleClickDownload=page.waitForEvent('download')
  await page.mouse.dblclick(file.x*scene.camera.zoom+scene.camera.x+8,file.y*scene.camera.zoom+scene.camera.y+8)
  expect((await doubleClickDownload).suggestedFilename()).toBe('plan.xls')
  await page.getByRole('button',{name:/Mi pizarra privada/}).first().click()
  const backupDownload=page.waitForEvent('download')
  await page.getByRole('button',{name:'Descargar respaldo',exact:true}).click()
  const backup=JSON.parse(await readFile(await (await backupDownload).path(),'utf8'))
  expect(backup.content.media.map(item=>item.name)).toEqual(files.map(([name])=>name))
  await Promise.all([page.waitForEvent('load'),page.locator('input[type=file][accept="application/json,.json"]').setInputFiles({name:'respaldo.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(backup))})])
  await expect.poll(async()=>(await content(page))?.media?.length).toBe(4)
  expect(errors).toEqual([])
})

test('attachments drag with the pen tool, rename inline and download with a double click; shapes return to selection',async({page})=>{
  await page.addInitScript(()=>{
    window.fileLabels=[]
    const fill=CanvasRenderingContext2D.prototype.fillText
    CanvasRenderingContext2D.prototype.fillText=function(text,...args){window.fileLabels.push(text);return fill.call(this,text,...args)}
  })
  await page.route('**/api/**',route=>route.fulfill({status:503,body:'offline'}))
  await page.goto('/pizarra/')
  await page.getByRole('button',{name:'Abrir privadas y copias de este dispositivo'}).click()
  await expect.poll(async()=>(await content(page))?.camera).toBeDefined()
  await page.locator('input[type=file]:not([accept])').setInputFiles({name:'original.xls',mimeType:'application/vnd.ms-excel',buffer:Buffer.from('contenido original')})
  await expect.poll(async()=>(await content(page))?.media?.length).toBe(1)
  const scene=await content(page),item=scene.media[0],camera=scene.camera
  const x=(item.x+60)*camera.zoom+camera.x,y=(item.y+35)*camera.zoom+camera.y
  await page.keyboard.press('p')
  await page.mouse.move(x,y);await page.mouse.down();await page.mouse.move(x+110,y+70,{steps:10});await page.mouse.up()
  await expect.poll(async()=>(await content(page)).media[0].x).toBeCloseTo(item.x+110/camera.zoom)
  expect((await content(page)).strokes).toHaveLength(0)
  await page.mouse.click(x+110,y+55)
  await expect(page.getByRole('button',{name:'Cambiar nombre',exact:true})).toHaveCount(0)
  await page.getByRole('textbox',{name:'Nombre del archivo',exact:true}).fill('Renombrado.xls')
  await page.getByRole('textbox',{name:'Nombre del archivo',exact:true}).press('Enter')
  await expect.poll(async()=>(await content(page)).media[0].name).toBe('Renombrado.xls')
  expect((await content(page)).texts).toHaveLength(0)
  await page.reload()
  await expect(page.locator('canvas[tabindex]')).toBeVisible()
  await expect.poll(()=>page.evaluate(()=>window.fileLabels.includes('Renombrado.xls'))).toBe(true)
  const downloaded=page.waitForEvent('download')
  await page.mouse.dblclick(x+110,y+70)
  const file=await downloaded
  expect(file.suggestedFilename()).toBe('Renombrado.xls')
  expect(await readFile(await file.path(),'utf8')).toBe('contenido original')
  await page.getByRole('button',{name:'Formas',exact:true}).click()
  await page.getByTitle('Rectángulo', {exact:true}).click()
  await page.mouse.move(200,420);await page.mouse.down();await page.mouse.move(340,500,{steps:5});await page.mouse.up()
  await expect.poll(async()=>(await content(page)).shapes?.length).toBe(1)
  await expect(page.getByRole('button',{name:'Seleccionar área',exact:true})).toHaveClass(/active/)
  await page.mouse.move(220,450);await page.mouse.down();await page.mouse.move(300,530,{steps:5});await page.mouse.up()
  await expect.poll(async()=>(await content(page)).shapes[0].x).toBeGreaterThan(200)
  expect((await content(page)).shapes).toHaveLength(1)
})
