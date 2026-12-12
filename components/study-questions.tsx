'use client'
import { useEffect, useImperativeHandle, useRef, useState, type RefObject } from 'react'
import { Play, Pause, Check, RotateCcw, Headphones, ArrowRight, X, LogOut } from 'lucide-react'
import { boardPdfReference, type BoardPdfReference } from '@/lib/board-library-contract'
import { TheoryStorage } from '@/lib/client/study-theory-storage'
import { TheoryRecorder } from '@/lib/client/study-theory-recorder'
import { prepareQuestions, openQuestionRound, saveQuestionOutcome } from '@/lib/client/study-questions'
import { questionHidden, type QuestionContext, type QuestionSet, type QuestionRound } from '@/lib/study-questions'
import { withWorkspaceFileLock } from '@/lib/workspace-file-lock'

export type StudyQuestionsControl = { finish(): Promise<void> }
type Session = {
  context: QuestionContext; reference: BoardPdfReference; base: TheoryStorage; storage: TheoryStorage
  set: QuestionSet | null; round: QuestionRound | null; nodeId: string; recorder: TheoryRecorder | null
}
const signature = (context: QuestionContext) => JSON.stringify(context.nodes.map(n => [n.id, n.position?.pdfId, n.position?.hash]).sort((a, b) => String(a[0]).localeCompare(String(b[0]))))
export function StudyQuestions({ frame, rootHandle, boardId, session, control, beforeStart }: {
  frame: RefObject<HTMLIFrameElement | null>; rootHandle: FileSystemDirectoryHandle | null; boardId: string; session: string
  control: RefObject<StudyQuestionsControl | null>; beforeStart: () => Promise<void>
}) {
  const [phase, setPhase] = useState<'off' | 'loading' | 'ready' | 'error'>('off'), [error, setError] = useState(''), [busy, setBusy] = useState(false)
  const [, render] = useState(0), [audio, setAudio] = useState<string | null>(null)
  const active = useRef<Session | null>(null), operations = useRef(Promise.resolve()), pending = useRef<AbortController | null>(null), generation = useRef(0)
  const alive = useRef(true), phaseRef = useRef(phase), before = useRef(beforeStart), escapeAt = useRef<number | null>(null), audioUrl = useRef<string | null>(null), player = useRef<HTMLAudioElement>(null)
  phaseRef.current = phase; before.current = beforeStart
  const changed = () => { if (alive.current) render(n => n + 1) }
  const send = (type: string, data: Record<string, unknown>) => frame.current?.contentWindow?.postMessage({ type: `study-board:${type}`, session, boardId, ...data }, location.origin)
  const state = (value: Session | null, loading = false, focus = true) => send('theory-state', { mode: 'questions', rootId: value?.context.rootId ?? null, nodeId: !loading && focus ? value?.nodeId ?? null : null, loading })
  const clearAudio = () => { player.current?.pause(); if (audioUrl.current) URL.revokeObjectURL(audioUrl.current); audioUrl.current = null; setAudio(null) }
  const queue = (work: () => Promise<void>) => {
    const result = operations.current.then(async () => {
      if (!alive.current) return
      setBusy(true); setError('')
      try { await work() } finally { if (alive.current) setBusy(false) }
    })
    operations.current = result.catch(reason => { if (alive.current) setError(reason instanceof Error ? reason.message : String(reason)) })
    return result
  }
  const answerStorage = (value: Session, existing = false) => new TheoryStorage(value.base.root, boardId, value.context.rootId,
    ['preguntas', 'vueltas', (existing && value.round!.outcomes[value.nodeId]?.recordingRoundId) || value.round!.id, value.round!.questionIds[value.nodeId]!])
  const saveAnswer = async (value: Session, requested: 'draft' | 'confirmed') => {
    const capture = value.recorder
    if (!capture?.take || !value.round) return
    const status = requested === 'draft' && capture.take.state === 'confirmed' ? 'confirmed' : requested
    await capture.finish(status)
    const saved = (await answerStorage(value).manifest()).takes[value.nodeId]
    if (saved?.id === capture.take.id && (saved.audioPath || saved.transcript.trim()))
      value.round = await saveQuestionOutcome(value.storage, value.round, value.nodeId, { answerTakeId: saved.id, recordingRoundId: value.round.id,
        ...(status === 'confirmed' ? { answeredAt: new Date().toISOString() } : {}) })
    changed()
  }
  const exit = async () => {
    pending.current?.abort(); generation.current++
    const value = active.current
    if (value) await saveAnswer(value, 'draft')
    active.current = null; phaseRef.current = 'off'; setPhase('off'); clearAudio(); escapeAt.current = null
    state(null)
  }
  useImperativeHandle(control, () => ({ finish: () => { pending.current?.abort(); return queue(exit) } }))
  const navigate = async (id: string) => {
    const value = active.current
    if (!value?.round || id === value.nodeId || !value.context.nodes.some(n => n.id === id)) return
    await saveAnswer(value, 'confirmed')
    value.recorder = null; value.nodeId = id; clearAudio(); state(value); changed()
  }
  const command = async (action: string) => {
    const value = active.current
    if (action === 'exit') { await exit(); return }
    if (!value?.round || !value.set || phaseRef.current !== 'ready') return
    if (action === 'next') {
      const ids = value.context.nodes.map(n => n.id), at = ids.indexOf(value.nodeId), next = ids[(at + 1) % ids.length]
      if (next === value.nodeId) await saveAnswer(value, 'confirmed')
      else if (next) await navigate(next)
    }
    if (action === 'unknown') {
      await saveAnswer(value, 'draft')
      value.round = await saveQuestionOutcome(value.storage, value.round, value.nodeId, { unknownAt: new Date().toISOString() })
      value.recorder = null; clearAudio(); changed()
    }
    if (action === 'pause' || action === 'retry') {
      if (questionHidden(value.round, value.nodeId)) return
      clearAudio()
      if (action === 'retry' && value.recorder) { await saveAnswer(value, 'draft'); value.recorder = null }
      const capture = value.recorder
      if (capture?.recorder && capture.recorder.state !== 'inactive') {
        if (capture.paused) await capture.resume(); else await capture.pause()
      } else {
        const recorder = new TheoryRecorder(answerStorage(value), changed, message => { if (alive.current) setError(message) })
        value.recorder = recorder
        await recorder.start(value.nodeId)
      }
    }
    if (action === 'confirm') await saveAnswer(value, 'confirmed')
    if (action === 'listen') {
      const blob = value.recorder ? await value.recorder.preview() : await answerStorage(value, true).audio(value.nodeId)
      if (blob?.size) { clearAudio(); audioUrl.current = URL.createObjectURL(blob); setAudio(audioUrl.current) }
    }
    changed()
  }
  const handle = (action: string) => {
    if (action === 'escape') {
      const now = Date.now()
      if (escapeAt.current === null || now - escapeAt.current > 1000) { escapeAt.current = now; return }
      escapeAt.current = null; action = 'exit'
    } else escapeAt.current = null
    if (action === 'exit') pending.current?.abort()
    void queue(() => command(action)).catch(() => {})
  }
  const generate = (value: Session) => {
    pending.current?.abort()
    const abort = new AbortController(), serial = ++generation.current
    pending.current = abort
    value.set = null; value.round = null; phaseRef.current = 'loading'; setPhase('loading'); clearAudio(); state(value, true)
    send('questions-progress', { rootId: value.context.rootId, remaining: value.context.nodes.length, total: value.context.nodes.length })
    const initial = structuredClone(value.context)
    void withWorkspaceFileLock(`questions:${value.storage.prefix}`, async () => {
      const set = await prepareQuestions(value.base, value.storage, initial, value.reference, abort.signal,
        (remaining, total) => { if (!abort.signal.aborted) send('questions-progress', { rootId: initial.rootId, remaining, total }) },
        nodes => { if (!abort.signal.aborted) send('questions-anchors', { rootId: initial.rootId, nodes }) }, () => value.context)
      abort.signal.throwIfAborted()
      const round = await openQuestionRound(value.storage, value.context, set)
      abort.signal.throwIfAborted()
      if (!alive.current || serial !== generation.current) return
      value.set = set; value.round = round; value.nodeId = value.context.rootId
      phaseRef.current = 'ready'; setPhase('ready'); setError(''); state(value); changed()
    }).catch(reason => {
      if (alive.current && !abort.signal.aborted && serial === generation.current) {
        phaseRef.current = 'error'; setPhase('error'); setError(reason instanceof Error ? reason.message : String(reason))
        state(value, true)
      }
    })
  }
  useEffect(() => {
    alive.current = true
    const receive = (event: MessageEvent) => {
      const data = event.data
      if (event.origin !== location.origin || event.source !== frame.current?.contentWindow || data?.session !== session || data.boardId !== boardId) return
      if (data.type === 'study-board:questions-start') {
        const reference = boardPdfReference(data.reference)
        if (!reference || typeof data.rootId !== 'string' || !Array.isArray(data.nodes) || !data.nodes.length || data.nodes[0]?.id !== data.rootId || data.nodes.some((n: any) => typeof n?.id !== 'string' || typeof n.title !== 'string')) return
        pending.current?.abort()
        void before.current().then(() => queue(async () => {
          if (!rootHandle) throw new Error('Conectá la carpeta de Estudio para guardar las preguntas y respuestas.')
          await exit()
          const value: Session = { context: { rootId: data.rootId, nodes: data.nodes }, reference, base: new TheoryStorage(rootHandle, boardId, data.rootId),
            storage: new TheoryStorage(rootHandle, boardId, data.rootId, ['preguntas']), set: null, round: null, nodeId: data.rootId, recorder: null }
          active.current = value; generate(value)
        })).catch(reason => {
          if (alive.current) setError(reason instanceof Error ? reason.message : String(reason))
          if (active.current) state(active.current)
          else send('questions-start-failed', {})
        })
      }
      if (data.type === 'study-board:questions-context' && data.rootId === active.current?.context.rootId && Array.isArray(data.nodes)) {
        const value = active.current!, context: QuestionContext = { rootId: data.rootId, nodes: data.nodes }
        if (!context.nodes.length) { handle('exit'); return }
        const changedInput = signature(context) !== signature(value.context)
        value.context = context
        if (changedInput && phaseRef.current === 'ready') {
          pending.current?.abort()
          // Immediately hide old questions while the edited source is revalidated.
          phaseRef.current = 'loading'; setPhase('loading'); state(value, true)
          void queue(async () => { await saveAnswer(value, 'draft'); value.recorder = null; generate(value) }).catch(() => {})
        }
      }
      if (data.type === 'study-board:questions-command' && ['next', 'pause', 'exit', 'escape'].includes(data.command)) handle(data.command)
      if (data.type === 'study-board:questions-select' && data.rootId === active.current?.context.rootId && typeof data.nodeId === 'string' && phaseRef.current === 'ready')
        void queue(() => navigate(data.nodeId)).catch(() => { if (active.current) state(active.current) })
    }
    const key = (event: KeyboardEvent) => {
      if (!active.current || event.repeat || event.isComposing || event.ctrlKey || event.metaKey || event.altKey ||
        (event.target as Element)?.closest('input,textarea,select,[contenteditable],[role="textbox"]')) return
      if ((phaseRef.current === 'ready' && [' ', 'ArrowRight'].includes(event.key)) || event.key === 'Escape') {
        event.preventDefault(); event.stopImmediatePropagation(); handle(event.key === ' ' ? 'pause' : event.key === 'ArrowRight' ? 'next' : 'escape')
      }
    }
    const hide = () => { const capture = active.current?.recorder; if (document.hidden && capture && !capture.paused) void queue(() => capture.pause()).catch(() => {}) }
    const unload = (event: BeforeUnloadEvent) => { if (active.current?.recorder?.take) { event.preventDefault(); event.returnValue = ''; void active.current.recorder.pause().catch(() => {}) } }
    window.addEventListener('message', receive); window.addEventListener('keydown', key, true); window.addEventListener('beforeunload', unload); document.addEventListener('visibilitychange', hide)
    return () => {
      alive.current = false; pending.current?.abort(); generation.current++
      window.removeEventListener('message', receive); window.removeEventListener('keydown', key, true); window.removeEventListener('beforeunload', unload); document.removeEventListener('visibilitychange', hide)
      void active.current?.recorder?.dispose().catch(() => {}); if (audioUrl.current) URL.revokeObjectURL(audioUrl.current)
    }
  }, [boardId, session, rootHandle])
  const value = active.current, round = value?.round, question = value?.set && round ? value.set.questions[round.questionIds[value.nodeId]!] : null
  const hidden = !!(round && value && questionHidden(round, value.nodeId)), capture = value?.recorder, live = !!capture?.recorder && capture.recorder.state !== 'inactive'
  const button = (label: string, icon: React.ReactNode, action: string, disabled = false) => <button type="button" aria-label={label} title={label} disabled={busy || disabled} onClick={() => handle(action)} className="flex h-10 w-10 items-center justify-center rounded-full hover:bg-white/15 disabled:opacity-40">{icon}</button>
  return <>
    {phase === 'ready' && question && <div className="absolute bottom-4 left-1/2 z-30 flex max-w-[92vw] -translate-x-1/2 flex-col items-center gap-2" style={{ width: 'min(760px, 92vw)' }}>
      {!hidden && <div role="status" aria-label="Pregunta del imitador" className="relative w-full rounded-2xl px-6 py-4 pr-12 text-center shadow-xl" style={{ color: question.color, background: 'rgba(8, 12, 20, 0.94)', fontSize: 'clamp(18px, 2.1vw, 26px)', lineHeight: 1.45 }}>
        {question.text}
        <button type="button" aria-label="No sé — ocultar pregunta" title="No sé" disabled={busy} onClick={() => handle('unknown')} className="absolute right-2 top-2 flex h-8 w-8 items-center justify-center rounded-full hover:bg-white/15"><X size={19} /></button>
      </div>}
      <div role="toolbar" aria-label="Responder pregunta" className="flex flex-col items-center rounded-2xl border border-white/20 p-1 text-white shadow-lg" style={{ background: 'rgba(8, 12, 20, 0.94)' }}>
        <div className="flex items-center">
          {button(!live ? 'Iniciar respuesta (Espacio)' : capture?.paused ? 'Reanudar respuesta (Espacio)' : 'Pausar respuesta (Espacio)', live && !capture?.paused ? <Pause size={19} /> : <Play size={19} />, 'pause', hidden)}
          {button('Confirmar respuesta', <Check size={19} />, 'confirm', !capture?.take || hidden)}
          {button('Reintentar respuesta', <RotateCcw size={19} />, 'retry', hidden)}
          {button('Escuchar respuesta', <Headphones size={19} />, 'listen', live && !capture?.paused)}
          {button('Siguiente pregunta (→)', <ArrowRight size={19} />, 'next')}
          {button('Salir de preguntas (Esc Esc)', <LogOut size={19} />, 'exit')}
        </div>
        {audio && <audio ref={player} controls src={audio} aria-label="Audio de la respuesta" className="h-9 max-w-[80vw]" />}
      </div>
    </div>}
    {error && <div role="alert" className="absolute bottom-28 left-4 z-50 max-w-sm whitespace-pre-wrap rounded-xl border bg-white p-3 text-sm text-slate-900 shadow-lg">
      {error}<div className="mt-2 flex gap-3">{active.current && phase === 'error' && <button aria-label="Reintentar preguntas" title="Reintentar preguntas" disabled={busy} onClick={() => { setError(''); if (active.current) generate(active.current) }}><RotateCcw size={18} /></button>}<button aria-label="Cerrar aviso de preguntas" onClick={() => setError('')}><X size={18} /></button></div>
    </div>}
  </>
}
