import assert from 'node:assert/strict'
import test from 'node:test'
import { importantTaskSnapshot, importantLinkPresentation } from '../lib/important-task-link.ts'
import { parseImportantDrag } from '../lib/board-library-contract.ts'

const snapshot = { text: 'Mesa de SYN', startDate: '2026-12-01', dueDate: '2026-12-16' }

test('calendar drags preserve source details and continue accepting existing ID-only links', () => {
  assert.deepEqual(parseImportantDrag(JSON.stringify({ taskId: 'syn', taskSnapshot: snapshot })), { taskId: 'syn', taskSnapshot: snapshot })
  assert.deepEqual(parseImportantDrag('{"taskId":"syn"}'), { taskId: 'syn' })
  for (const value of [null, {}, { ...snapshot, dueDate: '2026-02-30' }, { ...snapshot, text: 3 }]) {
    assert.equal(importantTaskSnapshot(value), undefined)
    assert.deepEqual(parseImportantDrag(JSON.stringify({ taskId: 'syn', taskSnapshot: value })), { taskId: 'syn' })
  }
})

test('missing calendar tasks retain their countdown, name, date and original ID', () => {
  const result = importantLinkPresentation(snapshot, true, 'syn', undefined, new Date(2026, 11, 10))
  assert.equal(result.label, '6d')
  assert.match(result.title, /Mesa de SYN · 2026-12-16/)
  assert.match(result.title, /no está en los Importantes/)
  assert.match(result.title, /Referencia conservada: syn/)
  assert.equal(importantLinkPresentation(snapshot, true, 'syn', undefined, new Date(2026, 11, 30)).label, '0d')
  assert.equal(importantLinkPresentation(undefined, true, 'old', 'Mesa de SYN').label, 'Sin tarea')
  assert.match(importantLinkPresentation(undefined, true, 'old', 'Mesa de SYN').title, /Mesa de SYN/)
})
