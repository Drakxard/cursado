import * as Y from 'yjs'
import { rememberStudyBoardView, studyBoardView, type StudyBoardView } from '../../../../lib/study-board-view'
import { addObject, objectsMap, orderArray, type BoardObject, type TextRun } from '@komuboard/shared'
import type YProvider from 'y-partyserver/provider'
import type { BoardCanvas } from './canvas'
import { uploadImage, uploadAttachment, UploadError, imageSrcUrl } from './uploads'
import { convertStudyBoard, repairStudyReviewMarker, migrationErrorSummary, studyCard, STUDY_CONVERTER_VERSION, type StudyObject, type StudyAttachment, type MigrationReport } from '../../../../lib/study-board-migration'
import { BOARD_PDF_MIME, BOARD_LINK_MIME, BOARD_IMPORTANT_MIME, BOARD_SHORTCUT_MIME, parseBoardShortcutDrag, parseBoardPdfDrag, parseBoardLinkDrag, parseImportantDrag } from '../../../../lib/board-library-contract'
import './study.css'
import { disposeStudy, paintImportantCountdown } from './study-render'
import { importantTaskSnapshot } from '../../../../lib/important-task-link'
import { studyPdfRuns } from './study-pdf-link'
import { installTheoryBridge } from './study-theory-bridge'
import { validPdfAnchor } from '../../../../lib/study-questions'
import { attachCalendarPdf, calendarPdfTargetAt, installCalendarPdfClicks } from './study-calendar-pdf'
import { showCalendarCreator, ensureCalendarTextBlocks, reflowCalendarTextBlocks } from './study-calendar'
// Keep insertion available in an open board after a deployment replaces hashed lazy chunks.
// PDF.js itself remains lazy inside openPdf; diagrams do not need to fetch another module.
import { importStudyFiles, renderPdfPage } from './study-imports'

function encode(bytes: Uint8Array) {
  let value = ''; for (let at = 0; at < bytes.length; at += 8192) value += String.fromCharCode(...bytes.subarray(at, at + 8192)); return btoa(value)
}
function decode(value: string) { return Uint8Array.from(atob(value), char => char.charCodeAt(0)) }

export function installStudyBridge(doc: Y.Doc, provider: YProvider, canvas: BoardCanvas) {
  const lifetime = new AbortController()
  const options = (value?: boolean | AddEventListenerOptions): AddEventListenerOptions => ({ ...(typeof value === 'boolean' ? { capture: value } : value), signal: lifetime.signal })
  const onWindow = ((type: string, listener: EventListenerOrEventListenerObject, value?: boolean | AddEventListenerOptions) => window.addEventListener(type, listener, options(value))) as Window['addEventListener']
  const onDocument = ((type: string, listener: EventListenerOrEventListenerObject, value?: boolean | AddEventListenerOptions) => document.addEventListener(type, listener, options(value))) as Document['addEventListener']
  const onBoard = ((type: string, listener: EventListenerOrEventListenerObject, value?: boolean | AddEventListenerOptions) => document.getElementById('board')!.addEventListener(type, listener, options(value))) as HTMLElement['addEventListener']
  const cleanups: (() => void)[] = [() => lifetime.abort()]
  let calendarDialog: (() => void) | undefined
  cleanups.push(() => calendarDialog?.())
  const dispose = () => { for (const cleanup of cleanups) cleanup() }
  const params = new URLSearchParams(location.search), session = params.get('session'), boardId = params.get('topicBoard')
  const observer = new MutationObserver(records => {
    // text-layer moves nodes to maintain z-order; only unmount truly removed players.
    for (const record of records) for (const node of record.removedNodes) if (node instanceof HTMLElement && !node.isConnected) {
      if (node.matches('[data-study="youtube"]')) disposeStudy(node)
      node.querySelectorAll<HTMLElement>('[data-study="youtube"]').forEach(disposeStudy)
    }
  })
  observer.observe(document.getElementById('board')!, { childList: true, subtree: true })
  cleanups.push(() => {
    observer.disconnect()
    document.querySelectorAll<HTMLElement>('[data-study="youtube"]').forEach(disposeStudy)
  })
  onDocument('study-video', ((event: CustomEvent) => {
    const data = event.detail, map = objectsMap(doc).get(data.id), study = map?.get('study') as any
    if (study?.kind !== 'youtube') return
    if (data.action) {
      const signal = { video_id: study.videoId, position: data.position, playing: data.action === 'play' || (['seek', 'position'].includes(data.action) && !!study.signal?.playing), start: study.start || 0, end: study.end ?? null, at: Date.now() / 1000, serial: Date.now() }
      map!.set('study', { ...study, signal })
    } else map!.set('study', { ...study, start: data.start, end: data.end })
  }) as EventListener)
  if (!session || !boardId || window.parent === window) {
    onDocument('click', event => {
      if ((event.target as Element)?.closest('[data-study-action]')) alert('Abrí esta pizarra desde Estudio para acceder a sus materiales y tareas locales.')
    })
    return dispose
  }
  document.body.classList.add('study-embedded')
  const viewRoomId = params.get('room') || boardId
  onDocument('wheel', event => {
    const target = event.target instanceof Element ? event.target : null
    const bar = target?.closest('.dock,.draw-bar,.sticky-bar,.shape-menu,.zoombar,.text-bar')
    if (!bar && !event.ctrlKey) return
    // Let genuinely scrollable menus consume their own vertical wheel movement.
    for (let node = event.ctrlKey ? null : target; node; node = node.parentElement) {
      const overflow = getComputedStyle(node).overflowY
      if (/(auto|scroll)/.test(overflow) && node.scrollHeight > node.clientHeight &&
        (event.deltaY < 0 ? node.scrollTop > 0 : node.scrollTop + node.clientHeight < node.scrollHeight - 1)) return
      if (node === bar) break
    }
    event.stopPropagation()
    canvas.handleViewportWheel(event)
  }, { capture: true, passive: false })
  // Capture before fields, dialogs and toolbar handlers can let page zoom escape.
  onWindow('keydown', event => {
    if (!(event.ctrlKey || event.metaKey) || !['=', '+', '-', '_', '0'].includes(event.key)) return
    event.preventDefault()
    event.stopImmediatePropagation()
    if (event.key === '0') canvas.zoomTo(1)
    else canvas.zoomStep(event.key === '=' || event.key === '+' ? 1 : -1)
  }, { capture: true })
  document.getElementById('board')!.dataset.studyGrid = 'true'
  document.querySelector('komu-draw-bar')?.enableStudy()
  document.querySelector('komu-shape-menu')?.enableStudy()
  document.querySelectorAll<HTMLElement>('komu-tool-dock [data-tool]').forEach(button => button.dataset.tipPos = 'top')
  document.querySelector('komu-tool-dock [data-tool="image"]')?.remove()
  let initialized = false, busy = false, report: MigrationReport | undefined, checkpointTimer: ReturnType<typeof setTimeout> | undefined
  cleanups.push(() => { if (checkpointTimer) clearTimeout(checkpointTimer) })
  const send = (type: string, data: Record<string, unknown> = {}) => { if (lifetime.signal.aborted) return; parent.postMessage({ type: `study-board:${type}`, session, boardId, ...data }, location.origin) }
  cleanups.push(installTheoryBridge(doc, canvas, send, session, boardId))
  const notifyTheme = () => send('theme', { theme: document.documentElement.dataset.theme || 'light', nightImages: document.documentElement.dataset.nightImages || 'auto' })
  const themeObserver = new MutationObserver(notifyTheme)
  themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'data-night-images'] })
  cleanups.push(() => themeObserver.disconnect())
  const readImage = (id: string) => {
    canvas.finishStudyEdits()
    const images = [...new Set(orderArray(doc).toArray())].flatMap(imageId => {
      const map = objectsMap(doc).get(imageId), src = map?.get('plantumlFullSrc') || map?.get('src')
      return map?.get('type') === 'image' && typeof src === 'string' ? [{ id: imageId, url: imageSrcUrl(src), document: typeof map.get('plantumlSource') === 'string' }] : []
    })
    send('read-image', { initialId: id, images })
  }
  onBoard('dblclick', event => {
    if (event.button !== 0 || (event.target as Element).closest('button,input,textarea,[contenteditable]')) return
    const id = canvas.studyHitAt(event.clientX, event.clientY)
    const study = id ? objectsMap(doc).get(id)?.get('study') as StudyAttachment | undefined : undefined
    if (study && ['file', 'pdf', 'board'].includes(study.kind)) {
      event.preventDefault(); event.stopImmediatePropagation()
      cancelCardRename(); canvas.finishStudyEdits()
      return
    }
    if (!id || objectsMap(doc).get(id)?.get('type') !== 'image') return
    event.preventDefault(); event.stopImmediatePropagation()
    readImage(id)
  }, true)
  let revision = 0, savedRevision = 0
  let lastView: StudyBoardView | null = null, viewTimer: ReturnType<typeof setTimeout> | undefined
  const captureView = () => {
    const view = canvas.captureStudyView()
    if (!lastView || view.x !== lastView.x || view.y !== lastView.y || view.zoom !== lastView.zoom) {
      lastView = { ...view, updatedAt: Date.now() }
      rememberStudyBoardView(viewRoomId, lastView)
    }
    return lastView
  }
  const captureWindow = window as Window & { __cursadoCaptureStudyView?: () => StudyBoardView | null }
  const captureForClose = () => initialized ? captureView() : null
  captureWindow.__cursadoCaptureStudyView = captureForClose
  cleanups.push(() => {
    if (viewTimer) clearTimeout(viewTimer)
    if (captureWindow.__cursadoCaptureStudyView === captureForClose) delete captureWindow.__cursadoCaptureStudyView
  })
  onBoard('board-view-changed', () => {
    if (!initialized) return
    captureView()
    if (viewTimer) clearTimeout(viewTimer)
    viewTimer = setTimeout(() => { viewTimer = undefined; send('view', { view: captureView() }) }, 200)
  })
  const checkpoint = () => { if (checkpointTimer) clearTimeout(checkpointTimer); checkpointTimer = undefined; send('checkpoint', { draft: encode(Y.encodeStateAsUpdate(doc)), report, revision, view: captureView(), imported: !!doc.getMap('study-migration').get('complete') }) }
  onWindow('beforeunload', event => {
    if (!initialized) return
    canvas.finishStudyEdits(); checkpoint()
    if (busy || revision > savedRevision) { event.preventDefault(); (event as BeforeUnloadEvent).returnValue = '' }
  })
  let resumeHiddenEdit: (() => void) | undefined
  onDocument('visibilitychange', () => {
    if (!initialized) return
    if (document.visibilityState === 'hidden') {
      resumeHiddenEdit ??= canvas.suspendStudyEdits()
      checkpoint()
    } else {
      const resume = resumeHiddenEdit
      resumeHiddenEdit = undefined
      resume?.()
    }
  })
  cleanups.push(() => { resumeHiddenEdit = undefined })
  const atCenter = () => { const view = canvas.worldViewport(); return { x: view.x + view.width / 2, y: view.y + view.height / 2 } }
  const insert = (object: StudyObject) => {
    if (objectsMap(doc).has(object.id)) return
    if (object.study?.kind === 'pdf') object = { ...object, runs: studyPdfRuns(object.id, object.runs) }
    addObject(doc, object as BoardObject)
    const map = objectsMap(doc).get(object.id)!
    if (object.study) map.set('study', object.study)
    if (object.legacyOriginal) map.set('legacyOriginal', object.legacyOriginal)
  }
  const emitPins = () => {
    const pins = [...objectsMap(doc).values()].flatMap(map => {
    const study = map.get('study') as any
    return study?.kind === 'pdf' && study.pinned ? [{ id: map.get('id'), reference: study.reference }] : []
    })
    send('pins', { pins })
    send('pdfs',{pdfs:[...objectsMap(doc).values()].flatMap(map=>{
      const study = map.get('study') as any
      return study?.kind === 'pdf' ? [{id:map.get('id'),reference:study.reference}] : []
    })})
  }
  const uploaded = new Map<string, Promise<string>>()
  const pinPdf = (id: string, pinned: boolean) => doc.transact(() => {
    for (const [key, map] of objectsMap(doc)) {
      const study = map.get('study') as StudyAttachment | undefined
      if (study?.kind === 'pdf' && (key === id || (pinned && study.pinned)))
        map.set('study', { ...study, pinned: key === id ? pinned : false })
    }
  })
  let resumeReaderEdit: (() => void) | undefined
  const openContextPdf = () => {
    const objects = objectsMap(doc), { selected, index } = canvas.studyBranchContext()
    const nodeId = selected.length === 1 && (index.parents.has(selected[0]!) || index.enabled.has(selected[0]!)) ? selected[0] : undefined
    const node = nodeId ? objects.get(nodeId) : undefined
    const savedPosition = node?.get('branchPdfPosition') as { pdfId: string; hash: string } | undefined
    const position = savedPosition && typeof savedPosition.pdfId === 'string' && typeof savedPosition.hash === 'string' && savedPosition.hash.length <= 512 && /^#?page=[1-9]\d*&zoom=/.test(savedPosition.hash) ? savedPosition : undefined
    const isPdf = (id?: string) => id && (objects.get(id)?.get('study') as StudyAttachment | undefined)?.kind === 'pdf'
    let pdfId = position && isPdf(position.pdfId) ? position.pdfId : selected.length === 1 && isPdf(selected[0]) ? selected[0] : undefined
    let ancestor = nodeId
    while (ancestor && !pdfId) {
      if (isPdf(ancestor)) pdfId = ancestor
      else ancestor = index.parents.get(ancestor)
    }
    if (nodeId && !pdfId) {
      // Search the selected branch before widening to its ancestors. A PDF that
      // happened to be pinned elsewhere must not override this node's source.
      let branch: string | undefined = nodeId
      while (branch && !pdfId) {
        pdfId = [branch, ...index.descendants(branch)].find(id => isPdf(id))
        branch = index.parents.get(branch)
      }
    }
    if (!nodeId) pdfId ??= [...objects].find(([, map]) => { const study = map.get('study') as StudyAttachment | undefined; return study?.kind === 'pdf' && study.pinned })?.[0]
    if (!pdfId) return false
    resumeReaderEdit = canvas.suspendStudyEdits()
    const study = objects.get(pdfId)!.get('study') as StudyAttachment
    if (nodeId && !study.pinned) pinPdf(pdfId, true)
    send('toggle-pdf', { reference: study.reference, nodeId, pdfId,
      readingPosition: position?.pdfId === pdfId ? position.hash : undefined,
      positionPinned: position?.pdfId === pdfId, canPin: !!node && node.get('locked') !== true })
    return true
  }
  let imageIndex = 0, imageCount = 0, uploadFailure: UploadError | null = null
  async function uploadLegacy(item: any, data?: string) {
    if (!data) throw new Error(`Falta el archivo ${item.name || item.assetId}`)
    if (uploadFailure) throw uploadFailure
    const current = ++imageIndex
    const progress = `Migrando imagen ${current} de ${imageCount}…`
    send('status', { status: progress })
    const key = `${item.assetId}:${item.pdfSource ? item.pageNumber : ''}`
    if (!uploaded.has(key)) uploaded.set(key, (async () => {
      let blob = await (await fetch(data)).blob()
      if (item.kind === 'file') return uploadAttachment(blob)
      if (item.pdfSource) {
        blob = await renderPdfPage(blob, item.pageNumber || 1)
      }
      return (await uploadImage(new File([blob], 'migracion.png', { type: blob.type }), {
        reuseExisting: true,
        onWait: ms => send('status', { status: ms ? `${progress} Pausa automática de ${Math.ceil(ms / 1000)} s; la subida continuará sola.` : progress }),
      })).key
    })().catch(error => { uploaded.delete(key); if (error instanceof UploadError && error.retryable) uploadFailure = error; throw error }))
    return uploaded.get(key)!
  }
  async function initialize(data: any) {
    if (initialized || busy) return
    busy = true
    try {
      if (typeof data.name === 'string' && !doc.getMap('metadata').get('studyName')) doc.getMap('metadata').set('studyName', data.name)
      if (data.draft) Y.applyUpdate(doc, decode(data.draft))
      const marker = doc.getMap<any>('study-migration')
      const previous = marker.get('report') as MigrationReport | undefined
      if (!marker.get('complete') && data.snapshot) {
        imageIndex = 0; imageCount = (data.snapshot.content.media || []).filter((item: any) => item.kind !== 'audio').length; uploadFailure = null
        const converted = await convertStudyBoard(data.snapshot, uploadLegacy)
        // Deterministic source ids plus a deterministic Yjs client make parallel initial imports
        // the SAME CRDT update, including order entries; user edits keep their own client ids.
        report = converted.report
        if (report.errors.length) { send('migration-errors', { report }); throw new Error(migrationErrorSummary(report.errors)) }
        const seed = new Y.Doc(); seed.clientID = 2147483001
        const updates: Uint8Array[] = []
        seed.on('update', (update: Uint8Array) => updates.push(update))
        for (const object of converted.objects) {
          addObject(seed, object as BoardObject)
          const map = objectsMap(seed).get(object.id)!
          if (object.study) map.set('study', object.study)
          map.set('legacyOriginal', object.legacyOriginal)
        }
        seed.getMap('study-migration').set('report', report)
        seed.getMap('study-migration').set('complete', true)
        if (updates.some(update => update.byteLength > 480 * 1024)) { seed.destroy(); throw new Error('Un elemento supera el límite de sincronización. El original se conservó; dividí ese elemento antes de migrarlo.') }
        // The existing worker caps individual WS messages at 512 KiB. Seed in bounded,
        // deterministic updates, including a completion marker only in the final batch.
        let batch: Uint8Array[] = [], size = 0
        for (const update of updates) {
          if (size + update.byteLength > 192 * 1024 && batch.length) {
            Y.applyUpdate(doc, Y.mergeUpdates(batch), 'study-migration'); batch = []; size = 0
            await new Promise(resolve => setTimeout(resolve, 50))
          }
          batch.push(update); size += update.byteLength
        }
        if (batch.length) Y.applyUpdate(doc, Y.mergeUpdates(batch), 'study-migration')
        seed.destroy()
        if (data.snapshot.content.camera) canvas.restoreStudyView(data.snapshot.content.camera)
      } else report = previous ?? data.report
      if (!data.shared && !data.snapshot && !marker.get('complete')) {
        report = { version: STUDY_CONVERTER_VERSION, types: [], partial: [], errors: [], count: 0 }
        doc.transact(() => { marker.set('report', report!); marker.set('complete', true) }, 'study-migration')
      }
      // Repair v1 placeholders in place, including already accepted/checkpointed boards.
      doc.transact(() => {
        for (const map of objectsMap(doc).values()) {
          const study = map.get('study') as StudyAttachment | undefined
          if (study?.kind === 'pdf') map.set('runs', studyPdfRuns(String(map.get('id')), (map.get('runs') || []) as TextRun[]))
          const link = study?.kind === 'shortcut' ? parseBoardShortcutDrag(JSON.stringify(study.reference)) : null
          if (link) {
            map.set('runs', ((map.get('runs') || []) as TextRun[]).map(run => ({ ...run, link: link.url })))
            map.delete('study')
          }
          const repaired = repairStudyReviewMarker(map.toJSON())
          if (repaired) for (const [key, value] of Object.entries(repaired)) map.set(key, value)
        }
        if (report?.partial.includes('shapes:review-marker')) {
          report = { ...report, version: STUDY_CONVERTER_VERSION, partial: report.partial.filter(type => type !== 'shapes:review-marker') }
          marker.set('report', report)
        }
      }, 'study-migration-repair')
      // New PDFs in a container are appended once, without reopening any reader.
      doc.transact(() => {
        for (const reference of data.pdfReferences || []) {
          const id = `pdf:${boardId}:${reference.materialId}`
          const exists = [...objectsMap(doc).values()].some(map => (map.get('study') as any)?.kind === 'pdf' && (map.get('study') as any).reference?.materialId === reference.materialId)
          if (!exists && !doc.getMap('study-pdf-seeded').has(id)) {
            const view = atCenter(); insert(studyCard(id, reference.fileName, { kind: 'pdf', reference }, view.x - 160, view.y + doc.getMap('study-pdf-seeded').size * 76)); doc.getMap('study-pdf-seeded').set(id, true)
          }
        }
      }, 'study-migration')
      // Draft restoration and migration can add branches after the room's initial sync.
      // Reuse the idempotent opening repair before publishing the checkpoint.
      await document.fonts.ready
      if (lifetime.signal.aborted) return
      doc.transact(() => { ensureCalendarTextBlocks(doc); reflowCalendarTextBlocks(doc) }, 'study-migration')
      canvas.repairBranchOverlaps()
      const view = studyBoardView(data.view)
      if (view) { lastView = view; canvas.restoreStudyView(view); rememberStudyBoardView(viewRoomId, view) }
      document.getElementById('board')!.inert = false
      initialized = true; send('ready', { report, converterVersion: STUDY_CONVERTER_VERSION }); checkpoint(); emitPins()
    } catch (error) { send('error', { error: String(error) }) }
    finally { busy = false; send('status', { status: '' }) }
  }
  onWindow('message', event => {
    if (event.origin !== location.origin || event.source !== parent || event.data?.session !== session || event.data?.boardId !== boardId) return
    const data = event.data
    if (data.type === 'study-board:find' && initialized) document.dispatchEvent(new Event('board-find-open'))
    if (data.type === 'study-board:reader-visibility' && data.visible === false) {
      const resume = resumeReaderEdit; resumeReaderEdit = undefined; resume?.()
    }
    if (data.type === 'study-board:checkpoint' && initialized) {
      resumeHiddenEdit ??= canvas.suspendStudyEdits()
      checkpoint()
      if (document.visibilityState !== 'hidden') {
        const resume = resumeHiddenEdit
        resumeHiddenEdit = undefined
        resume?.()
      }
    }
    if (data.type === 'study-board:saved' && Number.isInteger(data.revision)) savedRevision = Math.max(savedRevision, Math.min(revision, data.revision))
    if (data.type === 'study-board:night-images' && ['auto', 'original', 'invert'].includes(data.mode)) { document.documentElement.dataset.nightImages = data.mode; localStorage.setItem('study-night-images', data.mode) }
    if (data.type === 'study-board:toggle-theme') document.querySelector<HTMLElement>('[data-theme-toggle]')?.click()
    if (data.type === 'study-board:wheel' && [data.deltaY, data.clientX, data.clientY].every(Number.isFinite))
      canvas.handleViewportWheel(new WheelEvent('wheel', { deltaY: data.deltaY, deltaMode: data.deltaMode, clientX: data.clientX, clientY: data.clientY, ctrlKey: !!data.ctrlKey }))
    if (data.type === 'study-board:zoom-key' && ['=', '+', '-', '_', '0'].includes(data.key)) {
      if (data.key === '0') canvas.zoomTo(1)
      else canvas.zoomStep(data.key === '=' || data.key === '+' ? 1 : -1)
    }
    if (data.type === 'study-board:history' && ['undo', 'redo', 'reset-view'].includes(data.action)) document.querySelector<HTMLButtonElement>(`#topbar [data-act="${data.action}"]`)?.click()
    if (data.type === 'study-board:tool' && ['sticky', 'text', 'shapes', 'stamp', 'eraser'].includes(data.tool)) document.querySelector<HTMLButtonElement>(`komu-tool-dock [data-tool="${data.tool}"]`)?.click()
    if(data.type === 'study-board:pdf-published') {
      const map = objectsMap(doc).get(data.id), study = map?.get('study') as any
      if(study?.kind === 'pdf' && study.reference.materialId === data.reference?.materialId && study.reference.workspaceFileId === data.reference?.workspaceFileId) map!.set('study',{...study,reference:{...study.reference,sharedPdf:data.sharedPdf}})
    }
    if (data.type === 'study-board:init') {
      notifyTheme()
      if (provider.synced || !data.shared || data.draft) void initialize(data)
      else { const sync = (synced: boolean) => { if (synced) { provider.off('sync', sync); void initialize(data) } }; provider.on('sync', sync) }
    }
    if (data.type === 'study-board:close') {
      if (busy) { send('error', { error: 'Esperá a que termine la importación antes de salir.' }); return }
      canvas.finishStudyEdits(); checkpoint(); send('closed')
    }
    if (data.type === 'study-board:pin') {
      const map = objectsMap(doc).get(data.id), study = map?.get('study') as any
      if (study?.kind === 'pdf') doc.transact(() => {
        for (const node of objectsMap(doc).values()) { const old = node.get('study') as any; if (old?.kind === 'pdf' && old.pinned) node.set('study', { ...old, pinned: false }) }
        map!.set('study', { ...study, pinned: !study.pinned })
      })
    }
    if (data.type === 'study-board:request-pdf-context') openContextPdf()
    if (data.type === 'study-board:pin-reading-position') {
      const node = objectsMap(doc).get(data.nodeId), pdf = objectsMap(doc).get(data.pdfId)
      if (node && node.get('locked') !== true && (pdf?.get('study') as StudyAttachment | undefined)?.kind === 'pdf') {
        if (data.pinned === false) node.delete('branchPdfPosition')
        else if (typeof data.hash === 'string' && data.hash.length <= 512 && /^#?page=[1-9]\d*&zoom=/.test(data.hash))
          node.set('branchPdfPosition', { pdfId: data.pdfId, hash: data.hash, ...(validPdfAnchor(data.anchor) ? { anchor: data.anchor } : {}) })
        const position = node.get('branchPdfPosition') as { pdfId: string; hash: string } | undefined
        send('pdf-position-updated', { nodeId: data.nodeId, pdfId: data.pdfId, positionPinned: position?.pdfId === data.pdfId, readingPosition: position?.hash })
      }
    }
    if (data.type === 'study-board:insert' && initialized) {
      const at = atCenter(); const value = data.object
      if (value && typeof value === 'object') doc.transact(() => insert({ ...value, id: crypto.randomUUID(), x: value.x ?? at.x, y: value.y ?? at.y }))
    }
    if (data.type === 'study-board:calendar-create' && initialized) {
      calendarDialog?.()
      calendarDialog = showCalendarCreator(calendar => {
        const at = atCenter(), id = crypto.randomUUID()
        const object = studyCard(id, 'Calendario', { kind: 'calendar', calendar }, at.x - 515, at.y - 100)
        object.width = 1031; delete object.height; delete object.shape; object.bg = 'transparent'; object.borderStyle = 'none'
        doc.transact(() => insert(object))
      })
    }
    if (data.type === 'study-board:update-table') {
      const map = objectsMap(doc).get(data.id), study = map?.get('study') as any
      if (study?.kind === 'table' && map?.get('locked') !== true) doc.transact(() => {
        map!.set('study', { ...study, table: data.table })
        map!.set('width', 38 + Math.max(1, ...data.table.cells.map((row: unknown[]) => row.length)) * data.table.cellWidth)
        map!.set('height', 59 + data.table.cells.length * data.table.cellHeight)
      })
    }
    if (data.type === 'study-board:countdowns') {
      // Store the source details in Yjs/checkpoints, including migrated counters.
      // Missing tasks must never erase the last known reference.
      doc.transact(() => {
        for (const map of objectsMap(doc).values()) {
          const study = map.get('study') as StudyAttachment | undefined
          if (study?.kind !== 'important') continue
          const snapshot = importantTaskSnapshot(data.tasks?.[study.taskId || '']?.taskSnapshot)
          if (snapshot && JSON.stringify(snapshot) !== JSON.stringify(study.taskSnapshot)) map.set('study', { ...study, taskSnapshot: snapshot })
        }
      }, 'study-important-reference')
      document.querySelectorAll<HTMLElement>('[data-study="important"]').forEach(element => {
        const map = objectsMap(doc).get(element.dataset.id!), study = map?.get('study') as any, task = data.tasks?.[study?.taskId]
        if (study) paintImportantCountdown(element, study, ((map?.get('runs') || []) as TextRun[]).map(run => run.text).join(''), !task)
      })
    }
    if (data.type === 'study-board:import-files' && (!initialized || busy)) {
      send(data.requestId ? 'import-result' : 'error', { requestId: data.requestId, ok: false, error: 'Esperá a que termine la carga o importación en curso.' }); return
    }
    if (data.type === 'study-board:import-files' && initialized && !busy) {
      busy = true
      void (async () => {
        const source = typeof data.diagramSource === 'string' && data.diagramSource.trim() && data.diagramSource.length <= 100000 ? data.diagramSource : undefined
        if (data.diagramSource !== undefined && (!source || data.files?.length !== 1)) throw new Error('El código del diagrama no es válido.')
        if (data.replaceDiagramId && !source) throw new Error('Falta el código del diagrama.')
        const fullSrc = source && data.diagramFullFile instanceof File
          ? (await uploadImage(data.diagramFullFile, { reuseExisting: true, preserveResolution: true })).key : undefined
        for await (const object of importStudyFiles(data.files, atCenter(), status => send('status', { status }), { preserveImageResolution: data.preserveImageResolution === true })) doc.transact(() => {
          if (source && object.type === 'image') { object.plantumlSource = source; if (fullSrc) object.plantumlFullSrc = fullSrc }
          if (data.replaceDiagramId) {
            const current = objectsMap(doc).get(data.replaceDiagramId)
            if (!current || current.get('type') !== 'image' || typeof current.get('plantumlSource') !== 'string') throw new Error('El diagrama ya no está en la pizarra.')
            if (current.get('locked') === true) throw new Error('El diagrama está bloqueado.')
            const width = Number(current.get('width'))
            current.set('src', object.src)
            current.set('plantumlSource', source)
            if (fullSrc) current.set('plantumlFullSrc', fullSrc)
            else current.delete('plantumlFullSrc')
            if (fullSrc) current.set('width', object.width)
            current.set('height', fullSrc ? object.height : width * object.height / object.width)
          } else insert(object)
        })
        if (data.requestId) send('import-result', { requestId: data.requestId, ok: true })
      })().catch(error => send(data.requestId ? 'import-result' : 'error', { requestId: data.requestId, ok: false, error: String(error) })).finally(() => { busy = false; send('status', { status: '' }); checkpoint() })
    }
  })
  const onUpdate = () => {
    if (!initialized || lifetime.signal.aborted) return
    if (checkpointTimer) clearTimeout(checkpointTimer)
    checkpointTimer = setTimeout(checkpoint, 500)
    revision++; emitPins(); send('changed', { revision })
  }
  doc.on('update', onUpdate)
  cleanups.push(() => doc.off('update', onUpdate))
  onDocument('click', event => {
    const button = (event.target as Element).closest<HTMLElement>('[data-study-action]')
    const element = button?.closest<HTMLElement>('[data-id]')
    if (!element) return
    event.stopPropagation()
    const map = objectsMap(doc).get(element.dataset.id!), study = map?.get('study') as StudyAttachment | undefined
    if (study?.kind === 'review') {
      if (study.view && !(event as MouseEvent).shiftKey) canvas.restoreStudyReviewView(study.view)
      else map!.set('study', { ...study, view: canvas.captureStudyReviewView() })
      return
    }
    send(button!.dataset.studyAction === 'pin' ? 'pin' : 'open', { id: element.dataset.id, study })
  }, true)
  // Observe taps without consuming the engine's selection and drag events.
  const openPdf = (id: string) => {
    const study = objectsMap(doc).get(id)?.get('study') as StudyAttachment | undefined
    if (study?.kind !== 'pdf') return
    canvas.finishStudyEdits()
    const { index } = canvas.studyBranchContext()
    const inTree = index.parents.has(id) || !!index.children.get(id)?.length
    const position = objectsMap(doc).get(id)?.get('branchPdfPosition') as {pdfId:string;hash:string} | undefined
    if (inTree && !study.pinned) pinPdf(id,true)
    card(id)?.classList.add('study-opening'); send('open', { id, study,
      ...(inTree ? { nodeId:id,pdfId:id,canPin:objectsMap(doc).get(id)?.get('locked')!==true,
        positionPinned:position?.pdfId===id,readingPosition:position?.pdfId===id ? position.hash : undefined } : {}) })
  }
  onDocument('study-open-pdf', ((event: CustomEvent) => openPdf(event.detail.id)) as EventListener)
  const calendarTarget = (event: MouseEvent) => calendarPdfTargetAt(doc, canvas.studyHitAt(event.clientX, event.clientY), event.clientX, event.clientY)
  cleanups.push(installCalendarPdfClicks(doc, (x, y) => canvas.studyHitAt(x, y), reference => {
    canvas.finishStudyEdits(); send('open', { study: { kind: 'pdf', reference } })
  }))
  type CardPress = { id: string; pointer: number; x: number; y: number; held: boolean; diagram: boolean; name: boolean; timer?: ReturnType<typeof setTimeout> }
  let press: CardPress | undefined
  let lastTap: { id: string; at: number } | undefined
  let cardRenameTimer: ReturnType<typeof setTimeout> | undefined
  const cancelCardRename = () => { clearTimeout(cardRenameTimer); cardRenameTimer = undefined }
  cleanups.push(cancelCardRename)
  const card = (id: string) => [...document.querySelectorAll<HTMLElement>('[data-study][data-id]')].find(el => el.dataset.id === id)
  const hitsName = (id: string, x: number, y: number) => {
    const element = card(id)
    if (!element) return false
    const bounds = element.getBoundingClientRect()
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT)
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (!node.textContent?.trim()) continue
      const range = document.createRange(); range.selectNodeContents(node)
      for (const rect of range.getClientRects()) if (x >= Math.max(rect.left, bounds.left) && x <= Math.min(rect.right, bounds.right) && y >= Math.max(rect.top, bounds.top) && y <= Math.min(rect.bottom, bounds.bottom)) return true
    }
    return false
  }
  const clearPress = () => {
    if (press?.timer) clearTimeout(press.timer)
    if (press) card(press.id)?.classList.remove('study-holding')
    press = undefined
  }
  cleanups.push(() => clearPress())
  onDocument('pointerdown', event => {
    cancelCardRename()
    if (press) { clearPress(); lastTap = undefined; return }
    if (event.button !== 0 || !event.isPrimary || (event.target as Element).closest('button,input,[contenteditable],.text-bar')) return
    const id = canvas.studyHitAt(event.clientX, event.clientY)
    const map = id ? objectsMap(doc).get(id) : undefined
    const study = map?.get('study') as StudyAttachment | undefined
    const diagram = map?.get('type') === 'image' && typeof map.get('plantumlSource') === 'string' && map.get('locked') !== true
    if (!id || (!diagram && (!study || !['pdf', 'board', 'file'].includes(study.kind)))) { lastTap = undefined; return }
    const current = press = { id, pointer: event.pointerId, x: event.clientX, y: event.clientY, held: false, diagram, name: hitsName(id, event.clientX, event.clientY) } as CardPress
    if (diagram || study?.kind === 'pdf') {
      card(id)?.classList.add('study-holding')
      current.timer = setTimeout(() => {
        if (press !== current) return
        current.held = true; lastTap = undefined
        card(id)?.classList.remove('study-holding')
        if (diagram) {
          // End the engine's press before the parent modal covers the iframe.
          // Otherwise the physical pointerup can miss its drag/selection handlers.
          const target = event.target as Element
          target.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: event.pointerId, pointerType: event.pointerType, clientX: current.x, clientY: current.y, button: 0, buttons: 0, isPrimary: true }))
          if (target.hasPointerCapture?.(event.pointerId)) target.releasePointerCapture(event.pointerId)
          const latest = objectsMap(doc).get(id)
          if (latest?.get('locked') !== true && typeof latest?.get('plantumlSource') === 'string') send('edit-diagram', { id, source: latest.get('plantumlSource') })
        } else send('pin', { id })
      }, 600)
    }
  }, true)
  onDocument('pointermove', event => {
    if (press?.pointer === event.pointerId && Math.hypot(event.clientX - press.x, event.clientY - press.y) > 8) { clearPress(); lastTap = undefined }
  }, true)
  onDocument('pointerup', event => {
    if (!press || press.pointer !== event.pointerId) return
    const current = press; clearPress()
    if (current.held) return
    if (current.diagram) {
      lastTap = undefined
      if (!event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey &&
        typeof objectsMap(doc).get(current.id)?.get('plantumlFullSrc') === 'string') readImage(current.id)
      return
    }
    const study = objectsMap(doc).get(current.id)?.get('study') as StudyAttachment | undefined
    if (study && ['file', 'pdf', 'board'].includes(study.kind)) {
      if (lastTap?.id === current.id && Date.now() - lastTap.at < 450) {
        lastTap = undefined
        if (study.kind === 'pdf') { openPdf(current.id); return }
        if (study.kind === 'board') {
          canvas.finishStudyEdits()
          card(current.id)?.classList.add('study-opening')
          send('open', { id: current.id, study }); return
        }
        if (typeof study.key !== 'string' || !/^[a-f0-9]{64}\.file$/.test(study.key)) return
        const name = ((objectsMap(doc).get(current.id)?.get('runs') || []) as TextRun[]).map(run => run.text).join('') || 'Archivo'
        void (async () => {
          const response = await fetch(imageSrcUrl(study.key!))
          if (!response.ok) throw new Error(`No se pudo descargar el archivo (HTTP ${response.status}).`)
          const url = URL.createObjectURL(await response.blob()), anchor = document.createElement('a')
          anchor.href = url; anchor.download = name
          document.body.append(anchor); anchor.click(); anchor.remove()
          setTimeout(() => URL.revokeObjectURL(url), 60000)
        })().catch(error => send('error', { error: String(error) }))
      } else {
        lastTap = { id: current.id, at: Date.now() }
        if (study.kind !== 'pdf' || current.name) cardRenameTimer = setTimeout(() => { cardRenameTimer = undefined; lastTap = undefined; canvas.editStudyCard(current.id) }, 450)
      }
      return
    }
  }, true)
  onDocument('pointercancel', () => { clearPress(); lastTap = undefined }, true)
  onWindow('blur', clearPress)
  onWindow('message', event => {
    if (event.origin !== location.origin || event.source !== parent || event.data?.session !== session || event.data?.boardId !== boardId) return
    if (event.data.type === 'study-board:open-finished') document.querySelectorAll('.study-opening').forEach(el => el.classList.remove('study-opening'))
  })
  onDocument('keydown', event => {
    if (event.key !== '<' || event.repeat || event.isComposing || event.altKey || event.metaKey) return
    const target = event.target as Element
    const editor = target?.closest('.komu-text-editor')
    if (target?.closest('input,textarea,select,[contenteditable],[role="textbox"]') && !editor) return
    if (event.ctrlKey) {
      if (editor) {
        event.preventDefault(); event.stopImmediatePropagation()
        document.execCommand('insertText', false, '<')
      }
      return
    }
    event.preventDefault(); event.stopImmediatePropagation(); send('toggle-last-pdf')
  }, true)
  const board = document.getElementById('board')!
  onBoard('dragover', event => {
    if ([BOARD_PDF_MIME, BOARD_LINK_MIME, BOARD_IMPORTANT_MIME, BOARD_SHORTCUT_MIME].some(mime => event.dataTransfer?.types.includes(mime)) || event.dataTransfer?.types.includes('Files')) { event.preventDefault(); event.stopImmediatePropagation() }
  }, true)
  onBoard('drop', event => {
    const transfer = event.dataTransfer; if (!transfer) return
    const pdf = parseBoardPdfDrag(transfer.getData(BOARD_PDF_MIME)), link = parseBoardLinkDrag(transfer.getData(BOARD_LINK_MIME)), important = parseImportantDrag(transfer.getData(BOARD_IMPORTANT_MIME))
    const shortcut = parseBoardShortcutDrag(transfer.getData(BOARD_SHORTCUT_MIME))
    if (!pdf && !link && !important && !shortcut && !transfer.files.length) return
    event.preventDefault(); event.stopImmediatePropagation()
    const rect = board.getBoundingClientRect(), view = canvas.worldViewport(), x = view.x + (event.clientX - rect.left) / rect.width * view.width, y = view.y + (event.clientY - rect.top) / rect.height * view.height
    if (pdf) {
      const target = calendarTarget(event)
      if (target) {
        if (attachCalendarPdf(doc, target, pdf)) send('publish-pdf', { reference: pdf })
      } else { send('publish-pdf',{reference:pdf}); doc.transact(() => insert(studyCard(crypto.randomUUID(), pdf.fileName, { kind: 'pdf', reference: pdf }, x, y))) }
    }
    if (link) doc.transact(() => insert(studyCard(crypto.randomUUID(), link.name, { kind: 'board', reference: link }, x, y)))
    if (shortcut) doc.transact(() => insert(studyCard(crypto.randomUUID(), shortcut.name, { kind: 'shortcut', reference: shortcut }, x, y)))
    if (important) doc.transact(() => insert(studyCard(crypto.randomUUID(), important.taskSnapshot?.text || 'Importante', { kind: 'important', ...important }, x, y)))
    if (transfer.files.length) send('files', { files: [...transfer.files] })
  }, true)
  const diagrams = document.querySelector<HTMLButtonElement>('.study-diagrams') || document.createElement('button'); diagrams.type = 'button'; diagrams.className = 'tool study-diagrams'
  diagrams.setAttribute('aria-label', 'Diagramas'); diagrams.title = 'Diagramas'
  if (!diagrams.firstChild) diagrams.innerHTML = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="8" y="2" width="8" height="5" rx="1.5"/><rect x="1" y="17" width="8" height="5" rx="1.5"/><rect x="15" y="17" width="8" height="5" rx="1.5"/><path d="M12 7v5M5 17v-5h14v5"/></svg>'
  diagrams.onclick = () => send('diagrams')
  const plus = document.querySelector<HTMLButtonElement>('.study-plus') || document.createElement('button'); plus.type = 'button'; plus.className = 'tool study-plus'; plus.textContent = '+'; plus.setAttribute('aria-label', 'Agregar a la pizarra'); plus.onclick = () => send('menu')
  const dock = document.querySelector('komu-tool-dock')
  const stamp = dock?.querySelector('[data-tool="stamp"]')
  if (stamp) stamp.before(diagrams)
  else if (!diagrams.isConnected) dock?.append(diagrams)
  if (!plus.isConnected) dock?.append(plus)
  send('request-init')
  return dispose
}
