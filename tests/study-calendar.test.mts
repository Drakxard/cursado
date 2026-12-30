import assert from 'node:assert/strict'
import test from 'node:test'
import { addCalendarDays, calendarWeeks, calendarSegments, distributeCalendarText, newStudyCalendar, validCalendarDate } from '../lib/study-calendar.ts'

test('calendar uses real dates across months, leap years and year boundaries', () => {
  assert.equal(validCalendarDate('2026-02-29'), false)
  assert.equal(validCalendarDate('2028-02-29'), true)
  assert.equal(validCalendarDate('not a date'), false)
  assert.equal(addCalendarDays('2028-02-28', 2), '2028-03-01')
  assert.equal(addCalendarDays('2026-12-31', 1), '2027-01-01')
})

test('only previous complete weeks are hidden and stored tasks are preserved', () => {
  const calendar = { ...newStudyCalendar('2026-01-01'), endDate: '2026-02-03' }
  assert.equal(calendarWeeks(calendar, '2026-01-14')[0], '2026-01-12')
  assert.equal(calendarWeeks(calendar, '2026-01-18')[0], '2026-01-12')
  assert.equal(calendarWeeks(calendar, '2026-01-19')[0], '2026-01-19')
  assert.deepEqual(calendarWeeks(calendar, '2026-02-09'), [])
  assert.equal(calendar.startDate, '2026-01-01')
})

test('each nonempty line occupies 1, 2 or 3 consecutive days including weekends', () => {
  const calendar = { ...newStudyCalendar('2026-01-01'), endDate: '2026-02-03' }
  for (const duration of [1, 2, 3] as const) {
    let id = 0
    const result = distributeCalendarText(calendar, ' Uno\r\n\nDos\nTres ', '2026-01-02', duration, () => String(++id))
    assert.deepEqual(result.tasks.map(task => task.title), ['Uno', 'Dos', 'Tres'])
    assert.equal(result.tasks[1]!.startDate, addCalendarDays('2026-01-02', duration))
    assert.ok(result.tasks.every(task => task.duration === duration))
    assert.equal(result.remaining.length, 0)
  }
})

test('cross-week tasks split into compact segments sharing identity, title and color', () => {
  const calendar = { ...newStudyCalendar('2026-01-01'), endDate: '2026-02-03' }
  calendar.tasks = distributeCalendarText(calendar, 'Tema largo', '2026-01-04', 3, () => 'task', '#ffcccc').tasks
  const sunday = calendarSegments(calendar, '2025-12-29')[0]!
  const monday = calendarSegments(calendar, '2026-01-05')[0]!
  assert.deepEqual([sunday.column, sunday.span], [6, 1])
  assert.deepEqual([monday.column, monday.span], [0, 2])
  assert.equal(sunday.task, monday.task)
  assert.equal(monday.task.color, '#ffcccc')
})

test('overlapping tasks occupy separate lanes, while adjacent tasks share a lane', () => {
  const calendar = { ...newStudyCalendar('2026-01-05'), endDate: '2026-01-11' }
  calendar.tasks = [
    { id: 'a', title: 'A', startDate: '2026-01-05', duration: 3, color: '#fff' },
    { id: 'b', title: 'B', startDate: '2026-01-06', duration: 1, color: '#fff' },
    { id: 'c', title: 'C', startDate: '2026-01-08', duration: 2, color: '#fff' },
  ]
  assert.deepEqual(calendarSegments(calendar, '2026-01-05').map(segment => segment.lane), [0, 1, 0])
})

test('range end clips the final task and retains every unassigned line', () => {
  const calendar = { ...newStudyCalendar('2026-01-01'), endDate: '2026-01-05' }
  const result = distributeCalendarText(calendar, 'A\nB\nC\nD', '2026-01-02', 3, () => 'id')
  assert.deepEqual(result.tasks.map(task => [task.startDate, task.duration]), [['2026-01-02', 3], ['2026-01-05', 1]])
  assert.equal(result.clipped, true)
  assert.deepEqual(result.remaining, ['C', 'D'])
  assert.deepEqual(distributeCalendarText(calendar, 'A', '2026-01-06', 1, () => 'id').remaining, ['A'])
})
