'use client'
import { useEffect, useImperativeHandle, useRef, useState, type RefObject } from 'react'
import { Pause, Play, Check, RotateCcw, Headphones, ArrowRight, X } from 'lucide-react'
import { boardPdfReference } from '@/lib/board-library-contract'
import { TheoryStorage } from '@/lib/client/study-theory-storage'
import { TheoryRecorder } from '@/lib/client/study-theory-recorder'
import { prepareTheory } from '@/lib/client/study-theory-prepare'
import { withWorkspaceFileLock } from '@/lib/workspace-file-lock'
import { StudyQuestions, type StudyQuestionsControl } from './study-questions'

export type StudyTheoryControl = { finish(): Promise<void> }
type Active = { rootId: string; nodeId: string; nodes: string[]; visited: Set<string> }
export function StudyTheory({ frame, rootHandle, boardId, session, control, theme }: {
  frame: RefObject<HTMLIFrameElement | null>; rootHandle: FileSystemDirectoryHandle | null; boardId: string; session: string
  control: RefObject<StudyTheoryControl | null>; theme: string
}) {
  const [active, setActive] = useState(false), [busy, setBusy] = useState(false), [message, setMessage] = useState(''), [error, setError] = useState('')
  const [, render] = useState(0), [audioUrl, setAudioUrl] = useState<string | null>(null)
  const current = useRef<Active | null>(null), recorder = useRef<TheoryRecorder | null>(null), operations = useRef(Promise.resolve())
  const player = useRef<HTMLAudioElement>(null), url = useRef<string | null>(null), mounted = useRef(true), escapeAt = useRef<number | null>(null)
  const retry = useRef<(() => Promise<void>) | null>(null), preparing = useRef(new Set<string>())
  const advancingRemovedNode = useRef(false)
  const preparations = useRef(Promise.resolve()), preparationAbort = useRef<AbortController | null>(null)
  const questionsControl = useRef<StudyQuestionsControl | null>(null)
  const send = (type: string, data: Record<string, unknown>) => frame.current?.contentWindow?.postMessage({ type: `study-board:${type}`, session, boardId, ...data }, location.origin)
  const clearAudio = () => { player.current?.pause(); if (url.current) URL.revokeObjectURL(url.current); url.current = null; setAudioUrl(null) }
  const changed = () => { if (mounted.current) render(n => n + 1) }
  const enqueue = (work: () => Promise<void>) => {
    const result = operations.current.then(async () => {
      if (!mounted.current) return
      setBusy(true); setError('')
      try { await work() } finally { if (mounted.current) setBusy(false) }
    })
    operations.current = result.catch(reason => { if (mounted.current) setError(reason instanceof Error ? reason.message : String(reason)) })
    return result
  }
  const exit = async () => {
    if (recorder.current) await recorder.current.finish(recorder.current.take?.state === 'confirmed' ? 'confirmed' : 'draft')
    current.current = null; recorder.current = null; setActive(false); clearAudio(); escapeAt.current = null
    send('theory-state', { rootId: null, nodeId: null })
  }
  useImperativeHandle(control, () => ({ finish: async () => { preparationAbort.current?.abort(); await questionsControl.current?.finish(); await enqueue(exit) } }))
  const command = async (action: string) => {
    const state = current.current, capture = recorder.current
    if (!state || !capture) return
    if (action === 'exit') { await exit(); return }
    if (action === 'pause') {
      clearAudio()
      if (capture.paused) await capture.resume(); else await capture.pause()
    }
    if (action === 'confirm') { await capture.finish('confirmed'); clearAudio() }
    if (action === 'retry') {
      await capture.finish(capture.take?.state === 'confirmed' ? 'confirmed' : 'draft'); clearAudio()
      await capture.start(state.nodeId)
    }
    if (action === 'listen') {
      const blob = await capture.preview()
      if (blob?.size) { clearAudio(); url.current = URL.createObjectURL(blob); setAudioUrl(url.current) }
    }
    if (action === 'next') {
      await capture.finish('confirmed'); clearAudio()
      state.visited.add(state.nodeId)
      const next = state.nodes.find(id => !state.visited.has(id))
      if (next) {
        state.nodeId = next
        send('theory-state', { rootId: state.rootId, nodeId: next })
        await capture.start(next)
      }
    }
    changed()
  }
  const handleCommand = (action: string) => {
    if (action === 'escape') {
      const now = Date.now()
      if (escapeAt.current === null || now - escapeAt.current > 1000) { escapeAt.current = now; return }
      escapeAt.current = null; action = 'exit'
    } else escapeAt.current = null
    void enqueue(() => command(action)).catch(() => {})
  }
  useEffect(() => {
    mounted.current = true
    const abort = new AbortController()
    preparationAbort.current = new AbortController()
    const launchPreparation = (work: () => Promise<void>) => {
      const next = preparations.current.then(async () => {
        abort.signal.throwIfAborted()
        if (preparationAbort.current?.signal.aborted) preparationAbort.current = new AbortController()
        await work()
      })
      preparations.current = next.catch(reason => {
        if (mounted.current && !abort.signal.aborted) { setError(reason instanceof Error ? reason.message : String(reason)); setMessage('') }
      })
      return next
    }
    const prepare = async (rootId: string, reference: NonNullable<ReturnType<typeof boardPdfReference>>) => {
      if (!rootHandle) throw new Error('Conectá la carpeta de Estudio para preparar y guardar teoría.')
      const storage = new TheoryStorage(rootHandle, boardId, rootId)
      const signal = AbortSignal.any([abort.signal, preparationAbort.current!.signal])
      const tree = await withWorkspaceFileLock(`prepare:${storage.prefix}`, () => prepareTheory(storage, reference, signal, text => { if (mounted.current && !signal.aborted) setMessage(text) }))
      signal.throwIfAborted()
      send('theory-prepared', { rootId, tree }); setMessage(''); retry.current = null
    }
    const receive = (event: MessageEvent) => {
      const data = event.data
      if (event.origin !== location.origin || event.source !== frame.current?.contentWindow || data?.session !== session || data.boardId !== boardId) return
      if (data.type === 'study-board:theory-prepare' && typeof data.rootId === 'string') {
        const reference = boardPdfReference(data.reference)
        if (!reference || preparing.current.has(data.rootId)) return
        const work = async () => {
          setError('')
          preparing.current.add(data.rootId)
          try { await prepare(data.rootId, reference) }
          catch (reason) { send('theory-prepared', { rootId: data.rootId, error: true }); throw reason }
          finally { preparing.current.delete(data.rootId) }
        }
        retry.current = () => launchPreparation(work)
        void launchPreparation(work).catch(() => {})
      }
      if (data.type === 'study-board:theory-start' && typeof data.rootId === 'string' && Array.isArray(data.nodes) && data.nodes[0] === data.rootId) {
        void enqueue(async () => {
          if (!rootHandle) throw new Error('Conectá la carpeta de Estudio para guardar la práctica.')
          await questionsControl.current?.finish()
          if (current.current || recorder.current) await exit()
          send('theory-state', { rootId: null, nodeId: null, pending: true })
          const storage = new TheoryStorage(rootHandle, boardId, data.rootId)
          const capture = new TheoryRecorder(storage, changed, text => { if (mounted.current) setError(text) })
          recorder.current = capture
          try {
            await capture.start(data.rootId)
            current.current = { rootId: data.rootId, nodeId: data.rootId, nodes: data.nodes.filter((id: unknown) => typeof id === 'string'), visited: new Set() }
            setActive(true); send('theory-state', { rootId: data.rootId, nodeId: data.rootId })
          } catch (reason) { await capture.dispose(); recorder.current = null; send('theory-state', { rootId: null, nodeId: null }); throw reason }
        }).catch(() => { send('theory-state', { rootId: current.current?.rootId ?? null, nodeId: current.current?.nodeId ?? null }) })
      }
      if (data.type === 'study-board:theory-nodes' || data.type === 'study-board:theory-command') {
        if (current.current && (!data.rootId || data.rootId === current.current.rootId) && Array.isArray(data.nodes)) {
          current.current.nodes = data.nodes.filter((id: unknown) => typeof id === 'string')
          if (!data.nodes.includes(current.current.rootId)) { handleCommand('exit'); return }
          if (!data.nodes.includes(current.current.nodeId) && data.type === 'study-board:theory-nodes') {
            if (!advancingRemovedNode.current) {
              advancingRemovedNode.current = true
              void enqueue(() => command('next')).catch(() => {}).finally(() => { advancingRemovedNode.current = false })
            }
            return
          }
        }
        if (data.type === 'study-board:theory-command' && ['pause', 'next', 'exit', 'escape'].includes(data.command)) handleCommand(data.command)
      }
    }
    const key = (event: KeyboardEvent) => {
      if (!current.current || event.repeat || event.isComposing || event.ctrlKey || event.metaKey || event.altKey ||
        (event.target as Element)?.closest('input,textarea,select,[contenteditable],[role="textbox"]')) return
      if (['ArrowRight', ' ', 'Escape'].includes(event.key)) {
        event.preventDefault(); event.stopImmediatePropagation()
        handleCommand(event.key === 'ArrowRight' ? 'next' : event.key === ' ' ? 'pause' : 'escape')
      }
    }
    const visibility = () => { if (document.hidden && current.current && !recorder.current?.paused) void enqueue(() => recorder.current!.pause()).catch(() => {}) }
    const unloading = (event: BeforeUnloadEvent) => {
      if (current.current) { event.preventDefault(); event.returnValue = ''; void recorder.current?.pause().catch(() => {}) }
    }
    window.addEventListener('message', receive); window.addEventListener('keydown', key, true)
    document.addEventListener('visibilitychange', visibility); window.addEventListener('beforeunload', unloading)
    return () => {
      mounted.current = false; abort.abort(); window.removeEventListener('message', receive); window.removeEventListener('keydown', key, true)
      document.removeEventListener('visibilitychange', visibility); window.removeEventListener('beforeunload', unloading)
      void recorder.current?.dispose().catch(() => {}); if (url.current) URL.revokeObjectURL(url.current)
    }
  }, [boardId, session, rootHandle])
  const capture = recorder.current, stopped = !capture?.recorder || capture.recorder.state === 'inactive'
  const button = (label: string, icon: React.ReactNode, action: string, disabled = false) => <button type="button" aria-label={label} title={label} disabled={busy || disabled} onClick={() => handleCommand(action)} className="flex h-10 w-10 items-center justify-center rounded-full hover:bg-slate-500/15 disabled:opacity-40">{icon}</button>
  return <>
    <StudyQuestions frame={frame} rootHandle={rootHandle} boardId={boardId} session={session} control={questionsControl} beforeStart={() => enqueue(exit)} />
    {active && <div role="toolbar" aria-label="Práctica de teoría" className="absolute bottom-4 left-1/2 z-30 flex -translate-x-1/2 flex-col items-center gap-2 rounded-2xl border p-2 shadow-lg" style={{ background: theme === 'dark' ? '#191e27' : '#fff', color: theme === 'dark' ? '#edf0f5' : '#202020' }}>
      <div className="flex items-center gap-1">
        {button(capture?.paused ? 'Reanudar (Espacio)' : 'Pausar (Espacio)', capture?.paused ? <Play size={19} /> : <Pause size={19} />, 'pause', stopped)}
        {button('Confirmar', <Check size={19} />, 'confirm')}
        {button('Reintentar este tema', <RotateCcw size={19} />, 'retry')}
        {button('Escuchar', <Headphones size={19} />, 'listen', !capture?.paused)}
        {button('Siguiente tema (→)', <ArrowRight size={19} />, 'next')}
        {button('Salir (Esc Esc)', <X size={19} />, 'exit')}
      </div>
      {audioUrl && <audio ref={player} controls src={audioUrl} aria-label="Grabación del tema" className="h-9 max-w-[80vw]" />}
    </div>}
    {(message || error) && <div role={error ? 'alert' : 'status'} className="absolute bottom-24 left-4 z-50 max-w-sm rounded-xl border bg-white p-3 text-sm text-slate-900 shadow-lg">
      {error || message}
      {error && <div className="mt-2 flex gap-3">{retry.current && <button disabled={busy} aria-label="Reintentar preparación" title="Reintentar preparación" onClick={() => { setError(''); void retry.current!().catch(() => {}) }}><RotateCcw size={18} /></button>}<button aria-label="Cerrar aviso" title="Cerrar aviso" onClick={() => setError('')}><X size={18} /></button></div>}
    </div>}
  </>
}
