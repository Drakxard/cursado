import test from 'node:test'
import assert from 'node:assert/strict'
import { legacyPdfPosition, normalizedAnchor, validPdfAnchor, questionRanges, questionHidden, questionRoundComplete, questionInput, QUESTION_INPUT_LIMIT, type QuestionContext, type QuestionRound } from '../lib/study-questions.ts'
import type { TheorySource } from '../lib/study-theory.ts'

const source: TheorySource = { version: 1, hash: 'hash', fileName: 'pdf', batches: [], blocks: [
  { id: 'p1-a', text: 'Párrafo inicial', page: 1, bbox: null, region: { page: 1, rotation: 0, x1: 0.1, y1: 0.1, x2: 0.9, y2: 0.3 } },
  { id: 'p1-b', text: 'Párrafo siguiente', page: 1, bbox: null, region: { page: 1, rotation: 0, x1: 0.1, y1: 0.5, x2: 0.9, y2: 0.7 } },
  { id: 'p2-a', text: 'Último párrafo', page: 2, bbox: null, region: { page: 2, rotation: 0, x1: 0.1, y1: 0.1, x2: 0.9, y2: 0.8 } },
] }
const context = (): QuestionContext => ({ rootId: 'pdf', nodes: [
  { id: 'pdf', title: 'Raíz', position: { pdfId: 'pdf', hash: '#page=1&zoom=100,0,700', anchor: { version: 1, page: 1, x: 0.1, y: 0.2 } } },
  { id: 'b', title: 'Segundo tema', position: { pdfId: 'pdf', hash: '#page=2&zoom=100,0,700', anchor: { version: 1, page: 2, x: 0.1, y: 0.2 } } },
  { id: 'a', title: 'Primer tema', position: { pdfId: 'pdf', hash: '#page=1&zoom=100,0,400', anchor: { version: 1, page: 1, x: 0.1, y: 0.6 } } },
] })
test('question fragments follow book order, snap within paragraphs, and include the last page', () => {
  const ranges = questionRanges(source, context())
  assert.deepEqual(ranges.map(r => [r.nodeId, r.blockIds]), [['pdf', ['p1-a']], ['a', ['p1-b']], ['b', ['p2-a']]])
  assert.equal(ranges[0].endBlockId, 'p1-b'); assert.equal(ranges.at(-1)!.endBlockId, null)
  assert.equal(ranges.map(r => r.text).join(' '), source.blocks.map(b => b.text).join(' '))
  const fewer = context(); fewer.nodes.pop()
  assert.deepEqual(questionRanges(source, fewer)[0].blockIds, ['p1-a', 'p1-b'])
})
test('duplicate, absent, foreign and unresolvable pins block fragment generation', () => {
  const duplicate = context(); duplicate.nodes[2].position!.anchor!.y = 0.25
  assert.throws(() => questionRanges(source, duplicate), /coinciden.*párrafo/)
  const missing = context(); delete missing.nodes[1].position
  assert.throws(() => questionRanges(source, missing), /fijar/)
  const foreign = context(); foreign.nodes[1].position!.pdfId = 'other'
  assert.throws(() => questionRanges(source, foreign), /fijar/)
  const absent = context(); absent.nodes[1].position!.anchor!.page = 9
  assert.throws(() => questionRanges(source, absent), /coordenadas/)
})
test('legacy reading hashes keep PDF coordinates independent of scale and normalized anchors are bounded', () => {
  assert.deepEqual(legacyPdfPosition('#page=3&zoom=page-width,12.5,700'), { page: 3, x: 12.5, y: 700 })
  assert.deepEqual(normalizedAnchor(3, [12.5, 100], 500, 800), { version: 1, page: 3, x: 0.025, y: 0.125 })
  assert.deepEqual(normalizedAnchor(1, [-10, 900], 500, 800), { version: 1, page: 1, x: 0, y: 1 })
  for (const hash of ['#page=1&zoom=100', '#page=0&zoom=100,0,700', '#page=1&zoom=100,,', '#page=2&zoom=100,a,b']) assert.throws(() => legacyPdfPosition(hash))
  assert.equal(validPdfAnchor({ version: 1, page: 1, x: NaN, y: 0 }), false)
})
test('X hides a question until all nodes are answered or marked, and old questions cannot complete new ones', () => {
  const round: QuestionRound = { version: 1, id: 'r', rootId: 'pdf', nodeIds: ['pdf', 'a'], questionIds: { pdf: 'q0', a: 'q1' }, outcomes: {}, createdAt: 'now' }
  round.outcomes.pdf = { questionId: 'q0', unknownAt: 'now' }
  assert.equal(questionHidden(round, 'pdf'), true); assert.equal(questionRoundComplete(round), false)
  round.outcomes.a = { questionId: 'old', answeredAt: 'now' }
  assert.equal(questionRoundComplete(round), false)
  round.outcomes.a = { questionId: 'q1', answeredAt: 'now' }
  assert.equal(questionRoundComplete(round), true)
  round.completedAt = 'now'; assert.equal(questionHidden(round, 'pdf'), false)
  round.outcomes.pdf.answeredAt = 'later'; assert.equal(round.outcomes.pdf.unknownAt, 'now')
})
test('question input rejects absent narration and oversized fragments without truncation', () => {
  assert.throws(() => questionInput({ fragment: 'Fuente', explanation: ' ' }))
  assert.throws(() => questionInput({ fragment: 'x'.repeat(QUESTION_INPUT_LIMIT), explanation: 'Narración' }), /tramo menor/)
  const input = { fragment: 'Texto completo\ncon el final.', explanation: 'Mi explicación' }
  assert.deepEqual(questionInput(input), input)
})
