'use client'
import type { BoardPdfReference } from '../board-library-contract'
import type { TheorySource } from '../study-theory'
import { getReadyInscreenConfigToken } from '../local-workspace-client'
import { readFile } from './cooperation-files'
import { downloadStudyPdf } from '../study-board-pdf'
import { TheoryStorage } from './study-theory-storage'
import { withWorkspaceFileLock } from '../workspace-file-lock'
import { QUESTION_COLORS, QUESTION_PROMPT_VERSION, legacyPdfPosition, normalizedAnchor, questionInput, questionRanges, questionRoundComplete, validPdfAnchor,
  type QuestionContext, type QuestionSet, type QuestionRound, type QuestionOutcome } from '../study-questions'

export async function resolveQuestionAnchors(base: TheoryStorage, context: QuestionContext, reference: BoardPdfReference, signal: AbortSignal) {
  const nodes = structuredClone(context.nodes), unresolved = nodes.filter(n => !validPdfAnchor(n.position?.anchor))
  if (!unresolved.length) return { ...context, nodes }
  let file = reference.workspaceFileId ? await readFile(base.root, reference.workspaceFileId.slice(12)) : null
  if (!file) { const path = await downloadStudyPdf(base.root, reference, () => {}, signal); file = await readFile(base.root, path.slice(12)) }
  if (!file) throw new Error('No se encontró el PDF para convertir sus fijaciones antiguas.')
  const pdfjs = await import('pdfjs-dist/build/pdf.mjs')
  pdfjs.GlobalWorkerOptions.workerSrc = '/pdfjs/build/pdf.worker.min.mjs'
  const task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }), abort = () => { void task.destroy() }
  signal.addEventListener('abort', abort, { once: true })
  try {
    const document = await task.promise
    for (const node of unresolved) {
      signal.throwIfAborted()
      try {
        const position = legacyPdfPosition(node.position!.hash)
        if (position.page > document.numPages) throw new Error()
        const page = await document.getPage(position.page), viewport = page.getViewport({ scale: 1 })
        node.position!.anchor = normalizedAnchor(position.page, viewport.convertToViewportPoint(position.x, position.y), viewport.width, viewport.height)
        page.cleanup()
      } catch { throw new Error(`No se pudo convertir la fijación de «${node.title}». Volvé a fijarla en el PDF.`) }
    }
    return { ...context, nodes }
  } finally { signal.removeEventListener('abort', abort); await task.destroy() }
}
export async function questionFingerprint(value: unknown) {
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(value))))].map(n => n.toString(16).padStart(2, '0')).join('')
}
export async function prepareQuestions(base: TheoryStorage, questions: TheoryStorage, initial: QuestionContext, reference: BoardPdfReference, signal: AbortSignal,
  progress: (remaining: number, total: number) => void, anchors: (nodes: QuestionContext['nodes']) => void,
  latest: () => QuestionContext) {
  await questions.check()
  const source = await base.read<TheorySource | null>('source.json', null), takes = await base.manifest()
  if (!source || source.version !== 1) throw new Error('Prepará primero el PDF con Ctrl+Enter.')
  const missing: string[] = []
  for (const node of initial.nodes) {
    if (node.position?.pdfId !== initial.rootId) missing.push(`«${node.title}»: falta fijación`)
    const take = takes.takes[node.id]
    if (!take || take.state !== 'confirmed' || !take.transcript.trim()) missing.push(`«${node.title}»: falta explicación confirmada`)
  }
  if (missing.length) throw new Error(`Completá estos datos antes de +Preguntas:\n${missing.join('\n')}`)
  const context = await resolveQuestionAnchors(base, initial, reference, signal)
  anchors(context.nodes)
  const ranges = new Map(questionRanges(source, context).map(r => [r.nodeId, r]))
  const inputs = await Promise.all(context.nodes.map(async node => {
    const range = ranges.get(node.id)!, explanation = takes.takes[node.id]!.transcript
    try { questionInput({ fragment: range.text, explanation }) } catch (error) { throw new Error(`«${node.title}»: ${error instanceof Error ? error.message : error}`) }
    const fingerprint = await questionFingerprint([QUESTION_PROMPT_VERSION, range.text, explanation])
    return { nodeId: node.id, range, explanation, fingerprint }
  }))
  const set = await questions.read<QuestionSet>('questions.json', { version: 1, current: {}, questions: {} })
  if (set.version !== 1 || !set.current || !set.questions) throw new Error('El archivo de preguntas no es válido.')
  for (const input of inputs) {
    const cached = set.questions[set.current[input.nodeId]!]
    if (cached?.fingerprint === input.fingerprint) cached.range = input.range
  }
  const pending = inputs.filter(input => set.questions[set.current[input.nodeId]!]?.fingerprint !== input.fingerprint)
  let remaining = pending.length
  progress(remaining, inputs.length)
  const configToken = getReadyInscreenConfigToken()
  for (const input of pending) {
    signal.throwIfAborted()
    const response = await fetch('/api/study-theory/questions', {
      method: 'POST', headers: { 'Content-Type': 'application/json', ...(configToken ? { 'x-inscreen-config-token': configToken } : {}) },
      body: JSON.stringify({ fragment: input.range.text, explanation: input.explanation }), signal,
    })
    const text = (await response.text()).trim()
    if (!response.ok) throw new Error(text || 'No se pudo obtener la pregunta.')
    if (!text || text.length > 1000) throw new Error('El modelo no devolvió una pregunta breve válida.')
    const id = crypto.randomUUID(), color = QUESTION_COLORS[crypto.getRandomValues(new Uint32Array(1))[0]! % QUESTION_COLORS.length]!
    set.questions[id] = { version: 1, id, nodeId: input.nodeId, fingerprint: input.fingerprint, text, color, range: input.range, createdAt: new Date().toISOString() }
    set.current[input.nodeId] = id
    await questions.put('questions.json', set)
    progress(--remaining, inputs.length)
  }
  signal.throwIfAborted()
  // Edits made while the model was working must not reveal a stale, partial question set.
  const now = latest(), relevant = (c: QuestionContext) => c.nodes.map(n => [n.id, n.position?.pdfId, n.position?.hash]).sort((a, b) => String(a[0]).localeCompare(String(b[0])))
  if (JSON.stringify(relevant(now)) !== JSON.stringify(relevant(initial))) throw new Error('El árbol o las fijaciones cambiaron. Reintentá para actualizar las preguntas afectadas.')
  const freshTakes = await base.manifest()
  if (inputs.some(input => freshTakes.takes[input.nodeId]?.transcript !== input.explanation || freshTakes.takes[input.nodeId]?.state !== 'confirmed')) throw new Error('Cambió una explicación durante la preparación. Reintentá para actualizarla.')
  await questions.put('questions.json', set)
  return set
}

export async function openQuestionRound(storage: TheoryStorage, context: QuestionContext, set: QuestionSet) {
  const active = await storage.read<{ id: string } | null>('active-round.json', null)
  const previous = active ? await storage.read<QuestionRound | null>(`rounds/${active.id}.json`, null) : null
  const questionIds = Object.fromEntries(context.nodes.map(node => [node.id, set.current[node.id]!]))
  let round: QuestionRound
  if (previous && !previous.completedAt) {
    round = previous
    const changed = round.nodeIds.length !== context.nodes.length || context.nodes.some(n => round.questionIds[n.id] !== questionIds[n.id])
    if (changed) {
      // Keep the old round as a historical record; carry forward only unchanged outcomes.
      round = { version: 1, id: crypto.randomUUID(), rootId: context.rootId, nodeIds: context.nodes.map(n => n.id), questionIds,
        outcomes: Object.fromEntries(Object.entries(previous.outcomes).filter(([id, outcome]) => outcome.questionId === questionIds[id])), createdAt: new Date().toISOString() }
    }
  } else round = { version: 1, id: crypto.randomUUID(), rootId: context.rootId, nodeIds: context.nodes.map(n => n.id), questionIds, outcomes: {}, createdAt: new Date().toISOString() }
  await storage.put(`rounds/${round.id}.json`, round)
  await storage.put('active-round.json', { id: round.id })
  return round
}
export async function saveQuestionOutcome(storage: TheoryStorage, round: QuestionRound, nodeId: string, update: Partial<Omit<QuestionOutcome, 'questionId'>>) {
  return withWorkspaceFileLock(`question-round:${storage.prefix}:${round.id}`, async () => {
    const next = structuredClone(await storage.read<QuestionRound>(`rounds/${round.id}.json`, round))
    next.outcomes[nodeId] = { ...next.outcomes[nodeId], questionId: next.questionIds[nodeId]!, ...update }
    if (questionRoundComplete(next)) next.completedAt ??= new Date().toISOString()
    await storage.put(`rounds/${next.id}.json`, next)
    return next
  })
}
