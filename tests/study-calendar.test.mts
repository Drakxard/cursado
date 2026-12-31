import assert from 'node:assert/strict'
import test from 'node:test'
import { addCalendarDays, calendarWeeks, calendarSegments, calendarColumns, CALENDAR_INSERTION_COLORS, nextCalendarInsertionColor, distributeCalendarText, removeCalendarTasks, retimeCalendarTask, moveCalendarGroup, newStudyCalendar, validCalendarDate, type StudyCalendar } from '../lib/study-calendar.ts'

test('moving any group member translates its whole timeline and clamps to both calendar edges', () => {
  const calendar: StudyCalendar = { ...newStudyCalendar('2027-01-01'), endDate:'2027-01-20', tasks:[
    {id:'a',title:'A',startDate:'2027-01-04',duration:2,color:'#fff',insertionId:'one'},
    {id:'b',title:'B',startDate:'2027-01-08',duration:3,color:'#fff',insertionId:'one'},
    {id:'other',title:'Other',startDate:'2027-01-05',duration:1,color:'#fff',insertionId:'two'},
  ] }
  assert.deepEqual(moveCalendarGroup(calendar,'b','2027-01-10').tasks.map(task=>[task.startDate,task.duration]), [['2027-01-06',2],['2027-01-10',3],['2027-01-05',1]])
  assert.deepEqual(moveCalendarGroup(calendar,'b','2026-12-01').tasks.map(task=>task.startDate), ['2027-01-01','2027-01-05','2027-01-05'])
  assert.deepEqual(moveCalendarGroup(calendar,'a','2028-01-01').tasks.map(task=>task.startDate), ['2027-01-14','2027-01-18','2027-01-05'])
  assert.equal(moveCalendarGroup(calendar,'a','invalid'),calendar)
  assert.equal(calendar.tasks[0]!.startDate,'2027-01-04')
  assert.equal(distributeCalendarText(calendar,'A\nB','2027-01-01',5,()=>crypto.randomUUID()).tasks[1]!.startDate,'2027-01-06')
})

test('manual entries stack separately from scheduled tasks on the same date', () => {
  const calendar: StudyCalendar = { ...newStudyCalendar('2027-01-04'), endDate: '2027-01-10', tasks: [
    {id:'scheduled',title:'Tema',startDate:'2027-01-04',duration:2,color:'#fff'},
    {id:'exam',title:'Final',startDate:'2027-01-04',duration:1,color:'#fff',manual:true},
    {id:'delivery',title:'Entrega',startDate:'2027-01-04',duration:1,color:'#fff',manual:true},
    {id:'other-day',title:'Consulta',startDate:'2027-01-05',duration:1,color:'#fff',manual:true},
  ] }
  assert.deepEqual(calendarSegments(calendar, '2027-01-04').map(({task,lane}) => [task.id,lane]), [
    ['scheduled',0],['exam',0],['delivery',1],['other-day',0],
  ])
})

test('deleting tasks translates only the remaining tasks of the same insertion group', () => {
  const calendar: StudyCalendar = { ...newStudyCalendar('2026-12-30'), endDate: '2027-01-20', tasks: [
    {id:'a',title:'A',startDate:'2026-12-30',duration:2,color:'#fff',insertionId:'one'},
    {id:'other',title:'Other',startDate:'2027-01-01',duration:2,color:'#fff',insertionId:'two'},
    {id:'b',title:'B',startDate:'2027-01-01',duration:3,color:'#fff',insertionId:'one'},
    {id:'c',title:'C',startDate:'2027-01-04',duration:1,color:'#fff',insertionId:'one'},
  ] }
  const result = removeCalendarTasks(calendar, new Set(['a']))
  assert.deepEqual(result.tasks.map(task => [task.id,task.startDate,task.duration]), [['other','2027-01-01',2],['b','2026-12-30',3],['c','2027-01-02',1]])
  assert.equal(removeCalendarTasks(result, new Set(['b'])).tasks.find(task=>task.id==='c')!.startDate, '2026-12-30')
  assert.deepEqual(removeCalendarTasks(calendar, new Set(['a','b','c'])).tasks.map(task=>task.id), ['other'])
  assert.equal(calendar.tasks[2]!.startDate, '2027-01-01')
})

test('extending and shortening a task retimes its group across weeks without losing the tail', () => {
  const calendar: StudyCalendar = { ...newStudyCalendar('2027-01-01'), endDate:'2027-01-10', tasks:[
    {id:'a',title:'A',startDate:'2027-01-01',duration:2,color:'#fff',insertionId:'one'},
    {id:'b',title:'B',startDate:'2027-01-03',duration:2,color:'#fff',insertionId:'one'},
    {id:'other',title:'Other',startDate:'2027-01-05',duration:1,color:'#fff',insertionId:'two'},
  ] }
  const extended = retimeCalendarTask(calendar, 'a', 5)
  assert.deepEqual(extended.tasks.map(task=>[task.startDate,task.duration]), [['2027-01-01',5],['2027-01-06',2],['2027-01-05',1]])
  assert.equal(retimeCalendarTask(extended,'a',1).tasks[1]!.startDate,'2027-01-02')
  const capped = retimeCalendarTask(calendar,'a',100)
  assert.equal(capped.tasks[0]!.duration,8)
  assert.equal(capped.tasks[1]!.startDate,'2027-01-09')
  assert.equal(capped.tasks.length,3)
  assert.equal(retimeCalendarTask(calendar,'a',0).tasks[0]!.duration,1)
  assert.equal(retimeCalendarTask(calendar,'a',NaN),calendar)
})

test('each inserted text block shares one pastel and successive insertions use distinct colors', () => {
  const calendar = { ...newStudyCalendar('2026-01-01'), endDate: '2026-03-01' }
  let previous = '', id = 0
  for (let insertion = 0; insertion < CALENDAR_INSERTION_COLORS.length + 2; insertion++) {
    const expected = nextCalendarInsertionColor(calendar)
    const result = distributeCalendarText(calendar, 'Tema uno\nTema dos\nTema tres', '2026-01-02', 2, () => String(++id))
    assert.ok(result.tasks.every(task => task.color === expected))
    assert.notEqual(expected, previous)
    if (insertion < CALENDAR_INSERTION_COLORS.length) assert.ok(calendar.tasks.every(task => task.color !== expected))
    calendar.tasks.push(...result.tasks); previous = expected
  }
  assert.equal(distributeCalendarText(calendar, 'Tema con color explícito', '2026-01-02', 1, () => 'custom', '#ffcccc').tasks[0]!.color, '#ffcccc')
})

test('calendar columns preserve custom proportions and usable minimum widths at any board size', () => {
  assert.deepEqual(calendarColumns({}).widths, Array(7).fill(128))
  for (const width of [200, 700, 1031, 2062]) {
    const layout = calendarColumns({ weekdayWidths: [200, 56, 128, 128, 128, 128, 128] }, width)
    assert.ok(Math.abs(layout.offsets[7]! - (width - 135)) < .001)
    assert.ok(layout.widths.every(value => value >= layout.minimum - .001))
    if (width - 135 > 7 * 36) assert.ok(layout.widths[0]! > layout.widths[1]!)
  }
  for (const weights of [[NaN, -1, 0, Infinity], [1e308, 1, 1, 1, 1, 1, 1]]) {
    const layout = calendarColumns({ weekdayWidths: weights })
    assert.ok(layout.widths.every(value => Number.isFinite(value) && value >= 36 - .001))
    assert.ok(Math.abs(layout.offsets[7]! - 896) < .001)
  }
})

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
