"use client"

import { useContext, useEffect, useMemo, useRef, useState } from 'react'
import { StudyBoardNavigationContext } from './study-board-navigation'
import { StudyBoardPages } from './study-board-pages'
import { StudyDiagramsDialog } from './study-diagrams-dialog'
import { StudyImageViewer, type StudyImage } from './study-image-viewer'
import { InlineTableEditor } from './study-inline-table-editor'
import { boardPdfReference, parseBoardLinkDrag, type BoardPdfReference, type BoardLinkReference } from '@/lib/board-library-contract'
import { openStudyBoard, saveStudyBoard, confirmStudyMigration } from '@/lib/study-board-workspace'
import { migrationNeedsReview, migrationErrorSummary, migrationTypeLabel, studyCard, type MigrationReport, type StudyAttachment } from '@/lib/study-board-migration'
import { readImportantTasks, importantTaskProgress, importantCountdownStyle } from '@/lib/important-tasks'
import { importantTaskSnapshot } from '@/lib/important-task-link'
import { cooperationStudyRoomId } from '@/lib/client/cooperation'
import { startVisibleTask } from '@/lib/client/visible-task'
import { writeStudyBoardLocation } from '@/lib/study-location'
import { studyBoardView } from '@/lib/study-board-view'
import { StudyTheory, type StudyTheoryControl } from './study-theory'

export type StudyTopicBoardProps = {
  boardId: string; name: string; rootHandle: FileSystemDirectoryHandle | null; onClose: () => void
  pdfReferences?: BoardPdfReference[]; cooperationSubjectId?: string; cooperationWeekNumber?: number; backLabel?: string
  sharedRoomId?: string
}
type Destination = Pick<StudyTopicBoardProps, 'boardId' | 'name' | 'pdfReferences' | 'cooperationSubjectId' | 'cooperationWeekNumber'>
type Pin = { id: string; reference: BoardPdfReference }
type ReaderContext = { nodeId?: string; pdfId?: string; readingPosition?: string; positionPinned?: boolean; canPin?: boolean }
const pdfKey = (reference: BoardPdfReference) => reference.sharedPdf?.hash || `${reference.subjectId}:${reference.materialId}:${reference.workspaceFileId}`

export function StudyTopicBoardOverlay(props: StudyTopicBoardProps) {
  const delegate = useContext(StudyBoardNavigationContext)
  useEffect(() => {
    if (delegate) delegate({ boardId: `local:important-${props.boardId}`, name: props.name, topic: { pdfReferences: props.pdfReferences, cooperationSubjectId: props.cooperationSubjectId, cooperationWeekNumber: props.cooperationWeekNumber } })
  }, [delegate, props.boardId, props.name, props.pdfReferences, props.cooperationSubjectId, props.cooperationWeekNumber])
  const [page, setPage] = useState<{ boardId: string; name: string } | null>(null)
  const [stack, setStack] = useState<Destination[]>([{ boardId: props.boardId, name: props.name, pdfReferences: props.pdfReferences, cooperationSubjectId: props.cooperationSubjectId, cooperationWeekNumber: props.cooperationWeekNumber }])
  const destination = useMemo(() => ({ ...stack[stack.length - 1]!, ...page }), [stack, page])
  useEffect(() => { if (!delegate && props.rootHandle) writeStudyBoardLocation(destination) }, [delegate, destination, props.rootHandle])
  useEffect(() => {
    if (delegate) return
    const overflow = document.body.style.overflow
    const focus = document.activeElement as HTMLElement | null
    document.body.style.overflow = 'hidden'
    return () => { document.body.style.overflow = overflow; focus?.focus({ preventScroll: true }) }
  }, [delegate])
  if (delegate) return null
  // The iframe shell stays mounted while its active document changes.
  return <StudyBoardSession key={stack[stack.length - 1]!.boardId} {...props} {...destination} backLabel={stack.length > 1 ? 'Volver a la pizarra anterior' : props.backLabel}
    onClose={() => { if (stack.length > 1) { setPage(null); setStack(current => current.slice(0, -1)) } else { writeStudyBoardLocation(null); props.onClose() } }}
    sharedRoomId={page && page.boardId !== props.boardId ? undefined : props.sharedRoomId} cooperationSubjectId={page && page.boardId !== props.boardId ? undefined : destination.cooperationSubjectId} pagesRootId={stack[stack.length - 1]!.boardId} onPage={setPage} onNavigate={value => { setPage(null); setStack(current => [...current, value]) }} onCancel={() => { writeStudyBoardLocation(null); props.onClose() }} />
}

function StudyBoardSession({ boardId, name, rootHandle, pdfReferences, sharedRoomId, cooperationSubjectId, onClose, onNavigate, onCancel, backLabel = 'Volver a Estudio', pagesRootId, onPage }: StudyTopicBoardProps & { onNavigate: (value: Destination) => void; onCancel: () => void; pagesRootId: string; onPage: (page: { boardId: string; name: string }) => void }) {
  const [session] = useState(() => crypto.randomUUID())
  const theoryControl = useRef<StudyTheoryControl | null>(null)
  const frame = useRef<HTMLIFrameElement>(null), library = useRef<HTMLIFrameElement>(null), readerFrame = useRef<HTMLIFrameElement>(null)
  const [frameSrc, setFrameSrc] = useState<string | null>(null)
  const frameBoardId = useRef<string | null>(null)
  const [initial, setInitial] = useState<Awaited<ReturnType<typeof openStudyBoard>> | null>(null)
  const [ready, setReady] = useState(false), [error, setError] = useState(''), [status, setStatus] = useState('')
  const [menu, setMenu] = useState(false), [split, setSplit] = useState(false), [urlInput, setUrlInput] = useState(false), [url, setUrl] = useState('')
  const addMenu = useRef<HTMLDivElement>(null)
  const [menuPosition, setMenuPosition] = useState({ left: 8, bottom: 76, maxHeight: 240 })
  const positionAddMenu = () => {
    const button = frame.current?.contentDocument?.querySelector('.study-plus')?.getBoundingClientRect()
    const bounds = frame.current?.getBoundingClientRect()
    if (!button || !bounds) return;
    const top = bounds.top + button.top
    setMenuPosition({ left: Math.max(8, Math.min(bounds.left + button.right - 192, window.innerWidth - 200)), bottom: window.innerHeight - top + 8, maxHeight: Math.max(80, top - 16) })
  }
  useEffect(() => {
    if (!menu) return;
    addMenu.current?.querySelector('button')?.focus({ preventScroll: true })
    const child = frame.current?.contentWindow
    const dismiss = (event: PointerEvent) => {
      if ((event.target as Element | null)?.closest?.('.study-plus')) return;
      if (!addMenu.current?.contains(event.target as Node)) setMenu(false)
    }
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') { setMenu(false); frame.current?.focus() } }
    window.addEventListener('resize', positionAddMenu)
    document.addEventListener('pointerdown', dismiss)
    document.addEventListener('keydown', escape)
    child?.addEventListener('pointerdown', dismiss)
    child?.addEventListener('keydown', escape)
    return () => {
      window.removeEventListener('resize', positionAddMenu)
      document.removeEventListener('pointerdown', dismiss)
      document.removeEventListener('keydown', escape)
      child?.removeEventListener('pointerdown', dismiss)
      child?.removeEventListener('keydown', escape)
    }
  }, [menu])
  const [pins, setPins] = useState<Pin[]>([]), [reader, setReader] = useState<BoardPdfReference | null>(null), [readerVisible, setReaderVisible] = useState(false)
  const [review, setReview] = useState<MigrationReport | null>(null), [attachment, setAttachment] = useState<{ id: string; study: StudyAttachment } | null>(null)
  const [closing, setClosing] = useState(false)
  const [boardTheme, setBoardTheme] = useState('light')
  const [nightImages, setNightImages] = useState('auto')
  const [diagrams, setDiagrams] = useState(false)
  const [imageReader, setImageReader] = useState<{ images: StudyImage[]; initialId: string } | null>(null)
  const [diagramEdit, setDiagramEdit] = useState<{ id: string; source: string } | null>(null)
  const diagramImport = useRef<{ id: string; resolve: () => void; reject: (error: Error) => void } | null>(null)
  const [readerLoading, setReaderLoading] = useState(false)
  const loadedReader = useRef<string | null>(null)
  const lastPdf = useRef<{ reference: BoardPdfReference; context: ReaderContext } | null>(null)
  const readerContext = useRef<ReaderContext>({}), readerRequest = useRef('')
  const files = useRef<HTMLInputElement>(null), saveQueue = useRef<Promise<unknown>>(Promise.resolve()), positions = useRef(new Map<string, string>())
  const saveError = useRef<unknown>(null)
  const dirtyRevision = useRef(0), persistedRevision = useRef(0)
  const pendingClose = useRef<(() => void) | null>(null)
  const mounted = useRef(true)
  const live = useRef({ initial, pins, reader, readerVisible, review, attachment })
  live.current = { initial, pins, reader, readerVisible, review, attachment }
  const send = (type: string, data: Record<string, unknown> = {}) => frame.current?.contentWindow?.postMessage({ type: `study-board:${type}`, session, boardId, ...data }, location.origin)
  useEffect(() => {
    if (!ready) return
    const wheel = (event: WheelEvent) => {
      const target = event.target instanceof Element ? event.target : null
      const bar = target?.closest('.study-page-toolbar') || (target && addMenu.current?.contains(target) ? addMenu.current : null)
      const bounds = frame.current?.getBoundingClientRect()
      if (!target || (!bar && !event.ctrlKey) || !bounds) return
      if (readerVisible && !event.ctrlKey) return
      for (let node: Element | null = event.ctrlKey ? null : target; node; node = node.parentElement) {
        if (/(auto|scroll)/.test(getComputedStyle(node).overflowY) && node.scrollHeight > node.clientHeight &&
          (event.deltaY < 0 ? node.scrollTop > 0 : node.scrollTop + node.clientHeight < node.scrollHeight - 1)) return
        if (node === bar) break
      }
      event.preventDefault()
      send('wheel', { deltaY: event.deltaY, deltaMode: event.deltaMode, clientX: event.clientX - bounds.left, clientY: event.clientY - bounds.top, ctrlKey: event.ctrlKey })
    }
    const keydown = (event: KeyboardEvent) => {
      if (!readerVisible && (event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === 'f') {
        event.preventDefault(); event.stopImmediatePropagation();
        send('find'); frame.current?.focus(); return
      }
      if (!(event.ctrlKey || event.metaKey) || !['=', '+', '-', '_', '0'].includes(event.key)) return
      event.preventDefault()
      event.stopImmediatePropagation()
      send('zoom-key', { key: event.key })
    }
    document.addEventListener('wheel', wheel, { capture: true, passive: false })
    window.addEventListener('keydown', keydown, true)
    return () => {
      document.removeEventListener('wheel', wheel, true)
      window.removeEventListener('keydown', keydown, true)
    }
  }, [ready, readerVisible, boardId, session])
  const save = (work: () => Promise<unknown>) => {
    const result = saveQueue.current.then(work)
    saveQueue.current = result.then(value => { saveError.current = null; return value }, reason => { saveError.current = reason; setError(String(reason)) })
    return result
  }
  const persist = (update: Parameters<typeof saveStudyBoard>[2]) => rootHandle
    ? saveStudyBoard(rootHandle, boardId, update)
    : Promise.resolve(live.current.initial ? Object.assign(live.current.initial.record, update) : undefined)
  const initialize = () => { const value = live.current.initial; if (value) send('init', { ...value.record, name, snapshot: value.snapshot, pdfReferences, shared:!!sharedRoomId }) }
  const focusBoard = () => frame.current?.focus()
  const insertDiagram = (file: File, source: string, rootFile?: File) => new Promise<void>((resolve, reject) => {
    const id = crypto.randomUUID()
    diagramImport.current = { id, resolve, reject }
    send('import-files', { files: [rootFile || file], diagramFullFile: rootFile ? file : undefined, requestId: id, preserveImageResolution: true, diagramSource: source, replaceDiagramId: diagramEdit?.id })
  })
  const closeReader = () => {
    setReaderLoading(false); send('open-finished')
    live.current.readerVisible = false
    setReaderVisible(false)
    if (!live.current.reader || !live.current.pins.some(pin => pdfKey(pin.reference) === pdfKey(live.current.reader!))) setReader(null)
    focusBoard()
  }
  const openReader = (value: BoardPdfReference, context: ReaderContext = {}) => {
    lastPdf.current = { reference: value, context }
    if (!live.current.reader || pdfKey(live.current.reader) !== pdfKey(value)) loadedReader.current = null
    readerContext.current = { nodeId: context.nodeId, pdfId: context.pdfId, readingPosition: context.readingPosition, positionPinned: !!context.positionPinned, canPin: !!context.canPin }; readerRequest.current = crypto.randomUUID()
    setReaderLoading(loadedReader.current !== pdfKey(value) || !!context.readingPosition)
    live.current.reader = value; live.current.readerVisible = true; setReader(value); setReaderVisible(true); setMenu(false)
    if (loadedReader.current === pdfKey(value)) readerFrame.current?.contentWindow?.postMessage({
      type: 'board-library:reader-open', session, boardId, requestId: readerRequest.current, ...readerContext.current,
    }, location.origin)
  }
  const togglePdf = (context?: ReaderContext & { reference?: unknown }) => {
    if (live.current.readerVisible) closeReader()
    else if (context) { const reference = boardPdfReference(context.reference); if (reference) openReader(reference, context) }
    else if (lastPdf.current) openReader(lastPdf.current.reference, { ...lastPdf.current.context, readingPosition: positions.current.get(pdfKey(lastPdf.current.reference)) || lastPdf.current.context.readingPosition })
    else send('request-pdf-context')
  }
  const close = async (action: () => void = onClose) => {
    setClosing(true)
    try {
      await theoryControl.current?.finish()
      if (!ready) { action(); return }
      pendingClose.current = action; send('close')
    } catch (reason) { setClosing(false); setError(String(reason)) }
  }
  const navigate = (reference: BoardLinkReference) => {
    const id = reference.boardId.startsWith('local:important-') ? reference.boardId.slice(16) : reference.boardId
    if (!/^[a-zA-Z0-9-]{1,100}$/.test(id)) { setError('Este acceso no pertenece a una pizarra de Estudio.'); return }
    if (id === boardId) { setSplit(false); setAttachment(null); focusBoard(); return }
    close(() => onNavigate({ boardId: id, name: reference.name, ...reference.topic }))
  }
  const refreshTasks = async () => {
    if (document.hidden || !rootHandle) return
    try {
      const tasks = await readImportantTasks(rootHandle)
      send('countdowns', { tasks: Object.fromEntries(tasks.map(task => { const days = importantTaskProgress(task).remaining; return [task.id, { days, color: importantCountdownStyle(days).from, taskSnapshot: importantTaskSnapshot(task) }] })) })
    } catch (reason) { setError(String(reason)) }
  }
  useEffect(() => {
    let active = true
    mounted.current = true
    setReady(false); setClosing(false); setError(''); setInitial(null)
    setPins([]); setReader(null); setReaderVisible(false); setReview(null); setAttachment(null); setMenu(false)
    setImageReader(null); setDiagramEdit(null); setDiagrams(false); setReaderLoading(false); loadedReader.current = null
    live.current.initial = null
    void (rootHandle ? cooperationStudyRoomId(cooperationSubjectId, boardId) : Promise.resolve(undefined)).then(roomId => openStudyBoard(rootHandle, boardId, sharedRoomId, roomId)).then(value => { if (active) {
      live.current.initial = value; setInitial(value)
      if (frameBoardId.current && frameBoardId.current !== boardId) send('switch-page', { roomId: value.record.roomId, name })
      if (!frameBoardId.current) setFrameSrc(`/study-board/index.html?topicBoard=${encodeURIComponent(boardId)}&room=${encodeURIComponent(value.record.roomId)}&session=${session}&studyTitle=${encodeURIComponent(name)}`)
      frameBoardId.current = boardId
    } }).catch(reason => { if (active) setError(String(reason)) })
    return () => { active = false; mounted.current = false; diagramImport.current?.reject(new Error('Se cerró la pizarra.')); diagramImport.current = null }
  }, [rootHandle, boardId, sharedRoomId, cooperationSubjectId])
  useEffect(() => { if (initial) initialize() }, [initial])
  useEffect(() => {
    const receive = (event: MessageEvent) => {
      const data = event.data
      if (event.origin !== location.origin || data?.session !== session || data?.boardId !== boardId) return
      if (event.source === frame.current?.contentWindow) {
        if (data.type === 'study-board:theme' && ['light', 'dark'].includes(data.theme)) { setBoardTheme(data.theme); if (['auto', 'original', 'invert'].includes(data.nightImages)) setNightImages(data.nightImages) }
        if (data.type === 'study-board:read-image' && typeof data.initialId === 'string' && Array.isArray(data.images)) {
          const images = data.images.filter((image: any): image is StudyImage => typeof image?.id === 'string' && typeof image.url === 'string' && /^https?:\/\//.test(image.url))
          if (images.some((image: StudyImage) => image.id === data.initialId)) setImageReader({ images, initialId: data.initialId })
        }
        if (data.type === 'study-board:diagrams') { setDiagramEdit(null); setDiagrams(true) }
        if (data.type === 'study-board:edit-diagram' && typeof data.id === 'string' && typeof data.source === 'string' && data.source.length <= 100000) {
          setDiagramEdit({ id: data.id, source: data.source }); setDiagrams(true)
        }
        if (data.type === 'study-board:import-result' && data.requestId === diagramImport.current?.id) {
          const pending = diagramImport.current; diagramImport.current = null
          if (pending) { if (data.ok) pending.resolve(); else pending.reject(new Error(data.error || 'No se pudo insertar el diagrama.')) }
        }
        if (data.type === 'study-board:request-init') initialize()
        if (data.type === 'study-board:ready') {
          setReady(true); setError(''); const report = data.report as MigrationReport | undefined, current = live.current.initial
          if (!sharedRoomId && report && current && current.record.status !== 'accepted' && migrationNeedsReview(report, current.approved)) setReview(report)
          else if (report && current?.record.status !== 'accepted') void save(() => persist({ status: 'accepted', report })).catch(() => {})
          focusBoard(); void refreshTasks()
        }
        if (data.type === 'study-board:checkpoint' && typeof data.draft === 'string') {
          const revision = Number.isInteger(data.revision) ? data.revision : dirtyRevision.current
          const view = studyBoardView(data.view)
          void save(() => persist({ draft: data.draft, report: data.report, imported: !!data.imported, ...(view ? { view } : {}) })).then(() => {
            persistedRevision.current = Math.max(persistedRevision.current, revision)
            send('saved', { revision })
          }).catch(() => {})
        }
        if (data.type === 'study-board:view') {
          const view = studyBoardView(data.view)
          if (view) void save(() => persist({ view })).catch(() => {})
        }
        if (data.type === 'study-board:closed') void saveQueue.current.then(() => { if (saveError.current) { setClosing(false); return }; const action = pendingClose.current; pendingClose.current = null; setClosing(false); action?.() })
        if (data.type === 'study-board:error') { setError(data.error || 'No se pudo abrir la pizarra.'); setClosing(false) }
        if (data.type === 'study-board:migration-errors') { setReview(null); setError(migrationErrorSummary(data.report.errors || [])); setStatus('') }
        if (data.type === 'study-board:status') setStatus(data.status || '')
        if (data.type === 'study-board:pins') {
          const valid = (data.pins || []).flatMap((pin: any) => { const reference = boardPdfReference(pin.reference); return reference && typeof pin.id === 'string' ? [{ id: pin.id, reference }] : [] })
          live.current.pins = valid; setPins(valid)
          if (!live.current.readerVisible && live.current.reader && !valid.some((pin: Pin) => pdfKey(pin.reference) === pdfKey(live.current.reader!))) setReader(null)
        }
        if (data.type === 'study-board:pin' && typeof data.id === 'string') send('pin', { id: data.id })
        if (data.type === 'study-board:toggle-pdf') togglePdf(data)
        if (data.type === 'study-board:toggle-last-pdf') togglePdf()
        if (data.type === 'study-board:pdf-position-updated' && data.nodeId === readerContext.current.nodeId && data.pdfId === readerContext.current.pdfId) {
          readerContext.current = { ...readerContext.current, positionPinned: !!data.positionPinned, readingPosition: data.readingPosition }
          readerFrame.current?.contentWindow?.postMessage({ type: 'board-library:reader-context', session, boardId, ...readerContext.current }, location.origin)
        }
        if (data.type === 'study-board:open-pinned') { const pin = live.current.pins.at(-1); if (pin) openReader(pin.reference) }
        if (data.type === 'study-board:menu') { positionAddMenu(); setMenu(value => !value) }
        if (data.type === 'study-board:files') send('import-files', { files: data.files })
        if (data.type === 'study-board:changed') { dirtyRevision.current = data.revision ?? dirtyRevision.current + 1; void refreshTasks() }
        if (data.type === 'study-board:open') {
          const study = data.study as StudyAttachment
          if (study?.kind === 'pdf') { const reference = boardPdfReference(study.reference); if (reference) openReader(reference, data) }
          else if (study?.kind === 'board') navigate(study.reference)
          else if (study?.kind === 'important') { setAttachment({ id: data.id, study }); setSplit(true) }
          else if (study) setAttachment({ id: data.id, study })
        }
        return
      }
      const isReader = event.source === readerFrame.current?.contentWindow, isLibrary = event.source === library.current?.contentWindow
      if (!isReader && !isLibrary) return
      if (isLibrary && data.type === 'board-library:open-board') {
        const reference = parseBoardLinkDrag(JSON.stringify(data.reference))
        if (reference) navigate(reference)
      }
      if (data.type === 'board-library:ready') {
        event.source?.postMessage({ type: 'board-library:init', session, boardId, rootHandle, memoryOnly: !rootHandle, reference: isReader ? live.current.reader : null, readerVisible: live.current.readerVisible,
          ...(isReader ? { ...readerContext.current, requestId: readerRequest.current, readingPosition: readerContext.current.readingPosition || positions.current.get(pdfKey(live.current.reader!)) } : {}) }, { targetOrigin: location.origin })
      }
      if (isReader && data.type === 'board-library:pin-position' && data.nodeId === readerContext.current.nodeId && data.pdfId === readerContext.current.pdfId && readerContext.current.canPin) {
        send('pin-reading-position', { nodeId: data.nodeId, pdfId: data.pdfId, hash: data.hash, anchor: data.anchor, pinned: !readerContext.current.positionPinned })
      }
      if (isReader && ['board-library:reader-rendered', 'board-library:reader-error'].includes(data.type)) {
        if (data.requestId && data.requestId !== readerRequest.current) return
        if (live.current.reader && data.type === 'board-library:reader-rendered') loadedReader.current = pdfKey(live.current.reader)
        setReaderLoading(false); send('open-finished')
      }
      if (isReader && data.type === 'board-library:reading-position' && typeof data.hash === 'string' && data.hash.length <= 512 && live.current.reader) {
        positions.current.set(pdfKey(live.current.reader), data.hash)
        if (positions.current.size > 50) positions.current.delete(positions.current.keys().next().value!)
      }
      if (isReader && data.type === 'board-library:reader-closed') closeReader()
      if (isLibrary && ['board-library:escape', 'board-library:calendar-closed'].includes(data.type)) { setSplit(false); setAttachment(null); focusBoard() }
    }
    const key = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.repeat || event.isComposing || (event.target as Element)?.closest('input,textarea,select,[contenteditable],[role="textbox"]')) return
      if (event.key === '<') { event.preventDefault(); togglePdf() }
      if (event.key === 'Escape' && live.current.readerVisible) { event.preventDefault(); closeReader() }
    }
    const stopRefresh = startVisibleTask(refreshTasks, 5000)
    const refresh = () => void refreshTasks()
    window.addEventListener('message', receive); window.addEventListener('keydown', key); window.addEventListener('focus', refresh); window.addEventListener('cursado-workspace-saved', refresh)
    const persistCurrentView = () => {
      // Read synchronously: a postMessage round trip can be interrupted by closing the window.
      const child = frame.current?.contentWindow as (Window & { __cursadoCaptureStudyView?: () => unknown }) | null
      const view = studyBoardView(child?.__cursadoCaptureStudyView?.())
      if (view) void save(() => persist({ view })).catch(() => {})
    }
    const visibility = () => { if (document.visibilityState === 'hidden') persistCurrentView() }
    const beforeUnload = (event: BeforeUnloadEvent) => {
      persistCurrentView()
      if (dirtyRevision.current > persistedRevision.current || saveError.current) { send('checkpoint'); event.preventDefault(); event.returnValue = '' }
    }
    window.addEventListener('beforeunload', beforeUnload)
    window.addEventListener('pagehide', persistCurrentView)
    document.addEventListener('visibilitychange', visibility)
    return () => {
      stopRefresh()
      window.removeEventListener('beforeunload', beforeUnload)
      window.removeEventListener('pagehide', persistCurrentView)
      document.removeEventListener('visibilitychange', visibility)
      window.removeEventListener('message', receive); window.removeEventListener('keydown', key); window.removeEventListener('focus', refresh); window.removeEventListener('cursado-workspace-saved', refresh)
    }
  }, [session, boardId, rootHandle])
  useEffect(() => {
    send('reader-visibility', { visible: readerVisible })
    readerFrame.current?.contentWindow?.postMessage({ type: 'board-library:reader-visibility', session, boardId, visible: readerVisible }, location.origin)
    if (readerVisible && !readerLoading) readerFrame.current?.focus()
  }, [readerVisible, reader, readerLoading, session, boardId])
  useEffect(() => {
    if (!readerVisible && reader && !pins.some(pin => pdfKey(pin.reference) === pdfKey(reader))) setReader(null)
  }, [pins, readerVisible, reader])
  async function accept() {
    if (!review) return
    try {
      await saveQueue.current
      if (saveError.current) throw saveError.current
      if (rootHandle) await confirmStudyMigration(rootHandle, boardId, review)
      if (live.current.initial) live.current.initial.record.status = 'accepted'
      setReview(null)
    } catch (reason) { setError(String(reason)) }
  }
  async function cancel() {
    try { await save(() => persist({ status: 'cancelled' })); close(onCancel) } catch (reason) { setError(String(reason)) }
  }
  function addVideo(event: React.FormEvent) {
    event.preventDefault()
    try {
      const parsed = new URL(url), host = parsed.hostname.toLowerCase(), id = host === 'youtu.be' ? parsed.pathname.split('/')[1] : ['youtube.com', 'www.youtube.com', 'm.youtube.com', 'youtube-nocookie.com', 'www.youtube-nocookie.com'].includes(host) ? parsed.searchParams.get('v') || parsed.pathname.match(/^\/(?:shorts|embed|live)\/([^/]+)/)?.[1] : null
      if (!id || !/^[\w-]{11}$/.test(id)) throw new Error('Pegá un enlace válido de YouTube.')
      const start = Number(parsed.searchParams.get('start') || parsed.searchParams.get('t')?.replace(/s$/, '') || 0)
      const object = studyCard('', 'YouTube', { kind: 'youtube', videoId: id, start: Number.isFinite(start) ? start : 0 }); delete object.x; delete object.y; object.width = 560; object.height = 360
      send('insert', { object }); setUrl(''); setUrlInput(false)
    } catch (reason) { setError(String(reason)) }
  }
  function addTable() {
    const id = crypto.randomUUID();
    const table = { id, name: 'Tabla', x: 0, y: 0, cellWidth: 114, cellHeight: 33,
      cells: Array.from({ length: 4 }, () => Array.from({ length: 3 }, () => ({ input: '' }))) };
    const object = studyCard(id, table.name, { kind: 'table', table });
    delete object.x; delete object.y; object.width = 38 + 3 * 114; object.height = 59 + 4 * 33;
    send('insert', { object }); setMenu(false); focusBoard();
  }
  return <div role="dialog" aria-modal="true" aria-label={`Pizarra de ${name}`} className="fixed inset-0 z-[150] bg-white text-slate-900">
    <StudyTheory key={boardId} frame={frame} rootHandle={rootHandle} boardId={boardId} session={session} control={theoryControl} theme={boardTheme} />
    {imageReader && <StudyImageViewer {...imageReader} theme={boardTheme} nightImages={nightImages} onClose={() => { setImageReader(null); requestAnimationFrame(focusBoard) }} />}
    <div inert={!!imageReader} style={{ display: 'contents' }}>
    <div className="flex h-full">
      <div className="relative min-w-0" style={{ width: split ? '50%' : '100%', height: '100%' }}>
        {frameSrc && <iframe inert={!ready} ref={frame} title={`Pizarra de ${name}`} src={frameSrc} className="h-full w-full border-0" onLoad={initialize} />}
        {!ready && !error && !status && <p role="status" className="absolute bottom-4 left-4 rounded bg-white p-3">Abriendo pizarra…</p>}
      </div>
      {split && <aside className="relative h-full w-1/2 border-l bg-background text-foreground">
        <button className="absolute right-3 top-2 z-10 rounded border bg-background px-2" aria-label="Cerrar biblioteca" onClick={() => { setSplit(false); setAttachment(null); focusBoard() }}>×</button>
        <iframe key={attachment?.study.taskId || 'library'} ref={library} title="Biblioteca de Estudio" className="h-full w-full border-0" src={`/biblioteca/pizarra?session=${session}&boardId=${encodeURIComponent(boardId)}${attachment?.study.kind === 'important' ? `&mode=calendar&taskId=${encodeURIComponent(attachment.study.taskId || '')}${attachment.study.taskSnapshot ? `&taskSnapshot=${encodeURIComponent(JSON.stringify(attachment.study.taskSnapshot))}` : ''}` : ''}`} />
      </aside>}
    </div>
    {(!readerVisible || readerLoading) && <button aria-label={backLabel} title={backLabel} disabled={closing} onClick={() => close()} style={{ background: boardTheme === 'dark' ? '#191e27' : '#fff', color: boardTheme === 'dark' ? '#edf0f5' : '#374151', borderColor: boardTheme === 'dark' ? '#343c49' : '#e5e7eb', boxShadow: '0 1px 3px #00000014' }} className="absolute left-0 top-3 z-20 flex h-11 w-11 items-center justify-center rounded-xl border text-xl">{closing ? '…' : '←'}</button>}
    {rootHandle && !readerVisible && <StudyBoardPages rootHandle={rootHandle} rootId={pagesRootId} boardId={boardId} disabled={!ready || closing} onSelect={page => close(() => onPage(page))} onDuplicate={action => close(() => { void action().catch(reason => { setClosing(false); setError(String(reason)) }) })} theme={boardTheme} onImages={mode => send('night-images', { mode })} onTheme={() => send('toggle-theme')} />}
    {menu && <div ref={addMenu} role="dialog" aria-label="Agregar a la pizarra" style={{ position: 'fixed', ...menuPosition, width: 192, boxSizing: 'border-box', maxWidth: 'calc(100vw - 16px)', overflowY: 'auto', background: boardTheme === 'dark' ? '#191e27' : '#fff', color: boardTheme === 'dark' ? '#edf0f5' : '#202020' }} className="absolute z-30 flex flex-col gap-1 rounded-xl border p-2 shadow-lg">
      <button className="rounded px-4 py-2 text-left hover:bg-slate-100" onClick={() => { files.current?.click(); setMenu(false) }}>Agrega material</button>
      <button className="rounded px-4 py-2 text-left hover:bg-slate-100" onClick={addTable}>Tabla</button>
      <button className="rounded px-4 py-2 text-left hover:bg-slate-100" onClick={() => { send('calendar-create'); setMenu(false); focusBoard() }}>Calendario</button>
      <button className="rounded px-4 py-2 text-left hover:bg-slate-100" onClick={() => { setUrlInput(true); setMenu(false) }}>Link Youtube</button>
      {rootHandle && <button className="rounded px-4 py-2 text-left hover:bg-slate-100" onClick={() => { setSplit(true); setAttachment(null); setMenu(false) }}>Biblioteca</button>}
    </div>}
    {urlInput && <form onSubmit={addVideo} className="absolute bottom-16 left-16 z-30 flex max-w-[85vw] gap-1 rounded-lg border bg-white p-2 shadow"><input autoFocus type="url" aria-label="Link YouTube" placeholder="Link de YouTube" value={url} onChange={event => setUrl(event.target.value)} className="min-w-0 rounded border px-2" /><button type="submit">Agregar</button><button type="button" aria-label="Cerrar enlace" onClick={() => setUrlInput(false)}>×</button></form>}
    <input ref={files} hidden type="file" multiple onChange={event => { const selected = [...(event.target.files || [])]; event.target.value = ''; send('import-files', { files: selected }) }} />
    {diagrams && <StudyDiagramsDialog theme={boardTheme} key={diagramEdit?.id || 'new'} initialSource={diagramEdit?.source} editing={!!diagramEdit} onClose={() => { setDiagrams(false); setDiagramEdit(null); focusBoard() }} onInsert={insertDiagram} />}
    {reader && <div aria-hidden={!readerVisible || readerLoading} inert={!readerVisible || readerLoading} role={readerVisible ? 'dialog' : undefined} aria-modal={readerVisible || undefined} aria-label={`Leer ${reader.fileName}`} className="absolute inset-0 z-40 bg-white" style={{ visibility: readerVisible && !readerLoading ? 'visible' : 'hidden', pointerEvents: readerVisible && !readerLoading ? 'auto' : 'none' }}>
      <iframe key={pdfKey(reader)} ref={readerFrame} title="Lector de PDF de la pizarra" className="h-full w-full border-0" src={`/biblioteca/pizarra?mode=reader&session=${session}&boardId=${encodeURIComponent(boardId)}&materialId=${reader.materialId}`} />
    </div>}
    {attachment && !['important', 'pdf', 'board', 'shortcut', 'youtube'].includes(attachment.study.kind) && <StudyAttachmentEditor value={attachment} onClose={() => setAttachment(null)} onSave={table => { send('update-table', { id: attachment.id, table }); setAttachment(null) }} />}
    {review && !readerVisible && !error && <div role="status" className="absolute bottom-3 left-3 z-30 max-w-sm rounded-xl border bg-white p-3 text-sm shadow-lg">
      <p>¿Confirmás la migración?</p><p className="text-xs text-slate-600">{review.types.map(migrationTypeLabel).join(', ')}{review.partial.length ? ` · Conversión parcial: ${review.partial.map(migrationTypeLabel).join(', ')}` : ''}</p>
      {!!review.errors.length && <p role="alert" className="text-red-700">{review.errors.join(' · ')}</p>}
      <div className="mt-2 flex gap-3"><button disabled={!!review.errors.length} onClick={() => void accept()} className="rounded bg-blue-600 px-3 py-1 text-white disabled:opacity-40">Aceptar</button><button onClick={() => void cancel()}>Cancelar</button></div>
    </div>}
    {(error || status) && <div role={error ? 'alert' : 'status'} className="absolute bottom-3 left-3 z-50 max-w-sm rounded-xl border bg-white p-3 text-sm shadow" style={{ maxHeight: 'min(240px, 40vh)', overflow: 'auto' }}>
      <p className="whitespace-pre-wrap">{error || status}</p>
      {error && <div className="mt-2 flex gap-3">{!ready ? <><button onClick={() => { setError(''); setReview(null); setStatus('Reintentando la migración…'); initialize() }}>Reintentar migración</button><button onClick={() => void cancel()}>Volver a Estudio</button></> : <button onClick={() => setError('')}>Cerrar aviso</button>}</div>}
    </div>}
    </div>
  </div>
}

function StudyAttachmentEditor({ value, onClose, onSave }: { value: { id: string; study: StudyAttachment }; onClose: () => void; onSave: (table: any) => void }) {
  const [table, setTable] = useState(() => structuredClone(value.study.table))
  return <div role="dialog" aria-modal="true" aria-label={table ? 'Editar tabla' : 'Información original'} className="absolute inset-8 z-40 flex flex-col overflow-auto rounded-xl border bg-white p-4 shadow-xl">
    <div className="mb-3 flex gap-4"><button onClick={onClose}>Cerrar</button>{table && <button onClick={() => onSave(table)}>Guardar tabla</button>}</div>
    {table ? <div className="relative min-h-0 flex-1 overflow-auto"><InlineTableEditor table={{...table,x:0,y:120,rotation:0}} camera={{x:0,y:0,zoom:1}} anchorRef={null}
      onChange={setTable} notice="" onMoveStart={()=>{}} onMove={()=>{}} onMoveEnd={()=>{}}
      onCellChange={(r,c,input)=>setTable((current:any)=>({...current,cells:current.cells.map((row:any[],ri:number)=>ri===r?row.map((cell:any,ci:number)=>ci===c?{...cell,input}:cell):row)}))}
      onPasteCells={(r,c,raw)=>setTable((current:any)=>{const pasted=raw.replace(/\r\n?/g,'\n').replace(/\n$/,'').split('\n').map(line=>line.split('\t'));const rows=Math.min(180,Math.max(current.cells.length,r+pasted.length)),cols=Math.min(32,Math.max(current.cells[0]?.length||0,c+Math.max(...pasted.map(row=>row.length))));return {...current,cells:Array.from({length:rows},(_,ri)=>Array.from({length:cols},(_,ci)=>{const cell=current.cells[ri]?.[ci]||{input:''};return ri>=r&&ci>=c&&pasted[ri-r]?.[ci-c]!==undefined?{...cell,input:pasted[ri-r][ci-c]}:cell}))}})}
      onAddRow={()=>setTable((current:any)=>({...current,cells:[...current.cells,Array.from({length:current.cells[0]?.length||1},()=>({input:''}))].slice(0,180)}))}
      onAddColumn={()=>setTable((current:any)=>({...current,cells:current.cells.map((row:any[])=>[...row,{input:''}].slice(0,32))}))}
      onCopyRange={range=>{const text=table.cells.slice(Math.min(range.r0,range.r1),Math.max(range.r0,range.r1)+1).map((row:any[])=>row.slice(Math.min(range.c0,range.c1),Math.max(range.c0,range.c1)+1).map(cell=>cell.input).join('\t')).join('\n');void navigator.clipboard.writeText(text)}}
      onExport={()=>{void (async()=>{const response=await fetch('/pizarra/api/excel/export',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name:table.name,cells:table.cells})});if(!response.ok)throw new Error('No se pudo exportar la tabla.');const url=URL.createObjectURL(await response.blob()),a=document.createElement('a');a.href=url;a.download=(table.name||'tabla')+'.xlsx';a.click();URL.revokeObjectURL(url)})().catch(error=>alert(String(error)))}} />
    </div> : <pre className="whitespace-pre-wrap text-xs">{JSON.stringify(value.study.original, null, 2)}</pre>}
  </div>
}
