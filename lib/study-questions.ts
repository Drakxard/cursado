import type { TheorySource } from './study-theory.ts'

export type PdfAnchor = { version: 1; page: number; x: number; y: number }
export type QuestionNode = { id: string; title: string; position?: { pdfId: string; hash: string; anchor?: PdfAnchor } }
export type QuestionContext = { rootId: string; nodes: QuestionNode[] }
export type QuestionRange = { version: 1; nodeId: string; startBlockId: string; endBlockId: string | null; blockIds: string[]; text: string }
export type StudyQuestion = { version: 1; id: string; nodeId: string; fingerprint: string; text: string; color: string; range: QuestionRange; createdAt: string }
export type QuestionSet = { version: 1; current: Record<string, string>; questions: Record<string, StudyQuestion> }
export type QuestionOutcome = { questionId: string; unknownAt?: string; answerTakeId?: string; recordingRoundId?: string; answeredAt?: string }
export type QuestionRound = { version: 1; id: string; rootId: string; nodeIds: string[]; questionIds: Record<string, string>; outcomes: Record<string, QuestionOutcome>; createdAt: string; completedAt?: string }
export const QUESTION_PROMPT_VERSION = 'imitador-1'
export const QUESTION_INPUT_LIMIT = 120000
export const QUESTION_COLORS = ['#ffffff', '#fef08a', '#a5f3fc', '#bbf7d0', '#fbcfe8', '#ddd6fe', '#fed7aa'] as const

export function validPdfAnchor(value: unknown): value is PdfAnchor {
  const a = value as PdfAnchor
  return !!a && a.version === 1 && Number.isSafeInteger(a.page) && a.page >= 1 && Number.isFinite(a.x) && Number.isFinite(a.y) && a.x >= 0 && a.x <= 1 && a.y >= 0 && a.y <= 1
}
export function legacyPdfPosition(hash: string) {
  const params = new URLSearchParams(hash.replace(/^#/, '')), page = Number(params.get('page')), zoom = params.get('zoom')?.split(',')
  if (!Number.isSafeInteger(page) || page < 1 || !zoom || zoom.length < 3 || !zoom[1]?.trim() || !zoom[2]?.trim()) throw new Error('Volvé a fijar esta posición: no conserva coordenadas utilizables.')
  const x = Number(zoom[1]), y = Number(zoom[2])
  if (!Number.isFinite(x) || !Number.isFinite(y)) throw new Error('La fijación tiene coordenadas inválidas.')
  return { page, x, y }
}
export function normalizedAnchor(page: number, point: number[], width: number, height: number): PdfAnchor {
  if (!(width > 0 && height > 0) || point.length < 2 || !point.every(Number.isFinite)) throw new Error('No se pudo resolver la geometría de la fijación.')
  return { version: 1, page, x: Math.max(0, Math.min(1, point[0]! / width)), y: Math.max(0, Math.min(1, point[1]! / height)) }
}
export function questionRanges(source: TheorySource, context: QuestionContext): QuestionRange[] {
  const boundaries = context.nodes.map(node => {
    const anchor = node.position?.anchor
    if (node.position?.pdfId !== context.rootId || !validPdfAnchor(anchor)) throw new Error(`Volvé a fijar la posición de «${node.title}».`)
    const blocks = source.blocks.map((block, index) => ({ block, index })).filter(({ block }) => block.page === anchor.page && block.region)
    const contains = blocks.filter(({ block }) => anchor.y >= block.region!.y1 && anchor.y <= block.region!.y2)
    const selected = contains.find(({ block }) => anchor.x >= block.region!.x1 && anchor.x <= block.region!.x2) ?? contains[0]
      ?? blocks.find(({ block }) => block.region!.y1 >= anchor.y) ?? blocks.at(-1)
    if (!selected) throw new Error(`La fijación de «${node.title}» no señala texto con coordenadas. Volvé a fijarla sobre un párrafo.`)
    return { node, index: selected.index }
  }).sort((a, b) => a.index - b.index)
  for (let i = 1; i < boundaries.length; i++) if (boundaries[i]!.index === boundaries[i - 1]!.index) throw new Error(`Las fijaciones de «${boundaries[i - 1]!.node.title}» y «${boundaries[i]!.node.title}» coinciden en el mismo párrafo. Separalas para delimitar sus fragmentos.`)
  return boundaries.map(({ node, index }, i) => {
    const end = boundaries[i + 1]?.index ?? source.blocks.length, blocks = source.blocks.slice(index, end)
    const text = blocks.map(b => b.text).join('\n\n')
    if (!text.trim()) throw new Error(`El tramo de «${node.title}» está vacío.`)
    return { version: 1, nodeId: node.id, startBlockId: blocks[0]!.id, endBlockId: source.blocks[end]?.id ?? null, blockIds: blocks.map(b => b.id), text }
  })
}
export function questionRoundComplete(round: QuestionRound) {
  return round.nodeIds.every(id => {
    const outcome = round.outcomes[id]
    return !!outcome && outcome.questionId === round.questionIds[id] && !!(outcome.unknownAt || outcome.answeredAt)
  })
}
export function questionHidden(round: QuestionRound, nodeId: string) {
  const outcome = round.outcomes[nodeId]
  return !round.completedAt && !!outcome && outcome.questionId === round.questionIds[nodeId] && !!outcome.unknownAt
}
export function questionInput(value: unknown) {
  const input = value as { fragment: string; explanation: string }
  if (!input || typeof input.fragment !== 'string' || !input.fragment.trim() || typeof input.explanation !== 'string' || !input.explanation.trim()) throw new Error('Se requieren el fragmento del libro y una explicación narrada.')
  if (input.fragment.length + input.explanation.length > QUESTION_INPUT_LIMIT) throw new Error('El fragmento o la explicación son demasiado extensos. Agregá fijaciones para delimitar un tramo menor; no se recortó el texto.')
  return { fragment: input.fragment, explanation: input.explanation }
}
