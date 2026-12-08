import test from 'node:test'
import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { chromium, expect } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { resolve, extname, sep } from 'node:path'

const room = 'study-11111111-1111-4111-8111-111111111111'
const pdf = await readFile('public/pdfjs/web/compressed.tracemonkey-pldi-09.pdf')
const reference = { materialId: 1, subjectId: 'owner', fileName: 'Compartido.pdf', workspaceFileId: 'workspace://teoria/owner.pdf',
  sharedPdf: { roomId: room, hash: createHash('sha256').update(pdf).digest('hex'), size: pdf.length } }
const fixtures = {
  'next/navigation': `export const usePathname=()=>location.pathname;export const useSearchParams=()=>new URLSearchParams(location.search)`,
  '@/components/theme-provider': `export const ThemeProvider=({children})=>children`,
  '@/components/ui/toaster': `export const Toaster=()=>null`,
  './study-board-pages': `export const StudyBoardPages=()=>null`,
  './study-diagrams-dialog': `export const StudyDiagramsDialog=()=>null`,
  './study-image-viewer': `export const StudyImageViewer=()=>null`,
  './study-inline-table-editor': `export const InlineTableEditor=()=>null`,
  './important-progress-view': `export default ()=>null`,
  './subject-wheel-loader': `export const SubjectWheelLoader=()=>null`,
  '@/app/practice/viewer/practice-viewer-client': `export const PracticeViewerClient=()=>{throw Error('Shared PDF used the folder reader')}`,
}
const bundle = await build({ stdin: { contents: `
  import {createRoot} from 'react-dom/client';
  import {AppProviders} from './components/app-providers';
  import {SharedStudyBoardClient} from './components/shared-study-board-client';
  import {BoardLibraryClient} from './components/board-library-client';
  import {setReadyWorkspaceHandle} from './lib/local-workspace-client';
  // A previous local route may have left a connected folder in this tab.
  if(location.pathname==='/estudio/pizarra')setReadyWorkspaceHandle({kind:'directory',getDirectoryHandle(){window.folderCalls++;throw Error('Shared entry touched the previous folder')}});
  const root=createRoot(document.getElementById('root'));
  root.render(<AppProviders localMode>{location.pathname==='/biblioteca/pizarra'
    ? <BoardLibraryClient authSession={null}/>
    : <SharedStudyBoardClient roomId="${room}" name="Compartida"/>}</AppProviders>);
`, loader: 'tsx', resolveDir: process.cwd() }, jsx: 'automatic', bundle: true, write: false, format: 'esm',
  define: { 'process.env.NEXT_PUBLIC_STORAGE_MODE': '"local"' }, plugins: [{ name: 'shared-ui-fixtures', setup(builder) {
    builder.onResolve({ filter: /.*/ }, args => Object.hasOwn(fixtures, args.path) ? { path: args.path, namespace: 'fixture' } : undefined)
    builder.onLoad({ filter: /.*/, namespace: 'fixture' }, args => ({ contents: fixtures[args.path], resolveDir: process.cwd() }))
  } }] })

test('shared entry, checkpoints and PDF reading work without any folder; reader URLs are freed on close', { timeout: 60000 }, async t => {
  const browser = await chromium.launch({ channel: process.env.CI ? undefined : 'chrome' }); t.after(() => browser.close())
  const context = await browser.newContext({ serviceWorkers: 'block' })
  await context.addInitScript(() => {
    window.folderCalls = 0; window.createdUrls = []; window.revokedUrls = []
    const forbidden = () => { window.top.folderCalls++; throw Error('Shared mode accessed storage') }
    window.showDirectoryPicker = forbidden
    indexedDB.open = forbidden
    navigator.storage.getDirectory = forbidden
    const create = URL.createObjectURL, revoke = URL.revokeObjectURL
    URL.createObjectURL = blob => { const url = create(blob); window.top.createdUrls.push(url); return url }
    URL.revokeObjectURL = url => { window.top.revokedUrls.push(url); return revoke(url) }
  })
  const page = await context.newPage(), errors = [], downloads = []
  page.on('pageerror', error => errors.push(error.message))
  await context.route('https://pizarra-komuboard.dariorafael2005.workers.dev/study-pdf/**', route => {
    downloads.push(route.request().url())
    return route.fulfill({ body: pdf, contentType: 'application/pdf', headers: { 'Access-Control-Allow-Origin': '*' } })
  })
  const directory = resolve('public')
  await context.route('https://shared.test/**', async route => {
    const url = new URL(route.request().url()), path = url.pathname
    if (path === '/estudio/pizarra' || path === '/biblioteca/pizarra') return route.fulfill({ contentType: 'text/html', body: '<div id="root"></div><script type="module" src="/entry.js"></script>' })
    if (path === '/entry.js') return route.fulfill({ contentType: 'text/javascript', body: bundle.outputFiles[0].text })
    if (path === '/study-board/index.html') return route.fulfill({ contentType: 'text/html', body: `<button id="open">Abrir PDF</button><script>
      const params=new URLSearchParams(location.search),session=params.get('session'),boardId=params.get('topicBoard');
      const send=(type,data={})=>parent.postMessage({type:'study-board:'+type,session,boardId,...data},location.origin);
      addEventListener('message',e=>{if(e.origin!==location.origin||e.source!==parent)return;
        if(e.data.type==='study-board:init'){window.init=e.data;send('ready');send('checkpoint',{draft:'RAM-only',revision:1})}
        if(e.data.type==='study-board:saved')document.body.dataset.saved=String(e.data.revision);
      });
      document.getElementById('open').onclick=()=>send('open',{id:'pdf',study:{kind:'pdf',reference:${JSON.stringify(reference)}},nodeId:'pdf',pdfId:'pdf',canPin:true,readingPosition:'#page=3&zoom=125,0,50'});
    </script>` })
    if (path.startsWith('/pdfjs/') || path.startsWith('/vendor/')) {
      const file = resolve(directory, '.' + path); assert.ok(file.startsWith(directory + sep))
      try { return route.fulfill({ body: await readFile(file), contentType: ({ '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.pdf': 'application/pdf', '.css': 'text/css', '.ftl': 'text/plain' })[extname(file)] || 'application/octet-stream' }) }
      catch { return route.fulfill({ status: 404, body: '' }) }
    }
    return route.fulfill({ status: 404, body: '{}' })
  })
  await page.goto(`https://shared.test/estudio/pizarra?room=${room}&name=Compartida`)
  const board = page.frameLocator('iframe[title="Pizarra de Compartida"]')
  await expect(board.locator('body')).toHaveAttribute('data-saved', '1')
  assert.equal(await board.locator('body').evaluate(() => window.init.shared), true)
  await expect(page.getByText('Selecciona tu carpeta')).toHaveCount(0)
  await board.locator('#open').click()
  const bridge = page.frameLocator('iframe[title="Lector de PDF de la pizarra"]')
  const viewer = bridge.frameLocator('iframe[title="PDF compartido"]')
  await expect.poll(() => viewer.locator('body').evaluate(() => window.PDFViewerApplication?.pdfViewer?.currentPageNumber), { timeout: 30000 }).toBe(3)
  await expect(page.getByRole('dialog', { name: 'Leer Compartido.pdf' })).toBeVisible()
  assert.equal(downloads.length, 1)
  assert.ok(downloads[0].endsWith(`/study-pdf/${room}/${reference.sharedPdf.hash}`))
  const pdfUrl = await viewer.locator('body').evaluate(() => new URLSearchParams(location.search).get('file'))
  assert.match(pdfUrl, /^blob:/)
  await expect.poll(() => viewer.locator('body').evaluate(() => window.PDFViewerApplication?.pdfViewer?.getPageView(2)?.renderingState), { timeout: 20000 }).toBe(3)
  await viewer.locator('body').press('Escape')
  await expect(page.locator('iframe[title="Lector de PDF de la pizarra"]')).toHaveCount(0)
  const urls = await page.evaluate(() => ({ created: createdUrls, revoked: revokedUrls, folderCalls }))
  assert.equal(urls.folderCalls, 0)
  assert.equal(await page.evaluate(async url => { try { await fetch(url); return false } catch { return true } }, pdfUrl), true, 'Closing releases the downloaded PDF URL')
  assert.deepEqual(errors, [])
})
