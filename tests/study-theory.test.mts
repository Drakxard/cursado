import test from 'node:test'
import assert from 'node:assert/strict'
import { validateTheoryTree, theoryBreadthFirst, theorySections, theoryPrefix } from '../lib/study-theory.ts'

test('theory walks every level before descendants and tolerates removed nodes and cycles', () => {
  const children = new Map([['pdf', ['a', 'b']], ['a', ['a1', 'a2']], ['b', ['b1']], ['a1', ['deep']], ['deep', ['pdf']]])
  assert.deepEqual(theoryBreadthFirst('pdf', children), ['pdf', 'a', 'b', 'a1', 'a2', 'b1', 'deep'])
  children.set('a', ['a2'])
  assert.deepEqual(theoryBreadthFirst('pdf', children), ['pdf', 'a', 'b', 'a2', 'b1'])
})
test('model hierarchy rejects invented references, empty titles, duplicate IDs, absent parents and cycles', () => {
  const valid = { version: 1, nodes: [{ id: 'a', parentId: null, title: ' Tema ', blockIds: ['block'] }, { id: 'b', parentId: 'a', title: 'Subtema', blockIds: ['block'] }] }
  assert.equal(validateTheoryTree(valid, new Set(['block'])).nodes[0].title, 'Tema')
  for (const mutate of [
    value => value.nodes[0].blockIds.push('invented'), value => value.nodes[0].title = ' ',
    value => value.nodes[1].id = 'a', value => value.nodes[1].parentId = 'absent',
    value => value.nodes[0].parentId = 'b', value => value.nodes[0].blockIds = [],
  ] as ((value: any) => void)[]) {
    const value = structuredClone(valid); mutate(value)
    assert.throws(() => validateTheoryTree(value, new Set(['block'])))
  }
})
test('large paragraphs are split without truncating any character or losing source IDs', () => {
  const text = 'a'.repeat(92000) + 'FINAL'
  const sections = theorySections([{ id: 'long', text }, { id: 'tail', text: 'Última página' }])
  assert.ok(sections.length > 3)
  assert.equal(sections.flat().filter(b => b.id === 'long').map(b => b.text).join(''), text)
  assert.equal(sections.at(-1)!.at(-1)!.text, 'Última página')
  assert.ok(sections.every(section => JSON.stringify(section).length < 31000))
})
test('theory paths keep board and PDF identities in safe folder segments', () => {
  assert.equal(theoryPrefix('../board', 'pdf/a'), 'progreso/pizarra-sync/teoria/%2E%2E%2Fboard/pdf%2Fa')
  assert.throws(() => theoryPrefix('', 'pdf'))
})
