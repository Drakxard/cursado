import type { BoardPdfReference } from './board-library-contract'

export type CalendarDuration = number
export type CalendarTask = {
  id: string; title: string; startDate: string; duration: CalendarDuration; color: string
  /** Tasks from one dropped text block share their insertion identity and pastel color. */
  insertionId?: string
  /** A task entered directly in a day's reserved line, above scheduled groups. */
  manual?: boolean
  /** Native text objects, one per weekly segment. Absent on older calendars. */
  blockIds?: string[]
  fontSize?: number; fontFamily?: string; bold?: boolean; italic?: boolean; minimumHeight?: number
  appearance?: Partial<Record<'shape' | 'shapeSvg' | 'shapeViewBox' | 'borderStyle' | 'borderColor', string | null>>
  pdfReference?: BoardPdfReference
}
export type StudyCalendar = {
  startDate: string
  endDate: string
  weekdayColors: string[]
  /** Relative column widths; absent on calendars created with equal days. */
  weekdayWidths?: number[]
  completionIcon: 'cross' | 'check' | 'dot'
  tasks: CalendarTask[]
  dayPdfs?: Record<string, BoardPdfReference>
}

export const CALENDAR_COLORS = ['#61d36b', '#dfccfc', '#f9bfeb', '#ffe1c5', '#fac6c2', '#b3b3b3', '#747474']
export const CALENDAR_WEEKDAYS = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo']
export const CALENDAR_INSERTION_COLORS = ['#deebff', '#ffdfc4', '#d5f1df', '#e9dcfa', '#fff1b8', '#f9dbe7', '#cff1ef', '#efe2d1']
export function nextCalendarInsertionColor(calendar: Pick<StudyCalendar, 'tasks'>): string {
  const used = new Set(calendar.tasks.map(task => task.color.toLowerCase()))
  const unused = CALENDAR_INSERTION_COLORS.find(color => !used.has(color))
  if (unused) return unused
  const previous = calendar.tasks.at(-1)?.color.toLowerCase() || ''
  return CALENDAR_INSERTION_COLORS[(CALENDAR_INSERTION_COLORS.indexOf(previous) + 1) % CALENDAR_INSERTION_COLORS.length]!
}
export function calendarColumns(calendar: Pick<StudyCalendar, 'weekdayWidths'>, width = 1031) {
  const total = Math.max(1, width - 135), minimum = Math.min(36, total / 7)
  const weights = Array.from({ length: 7 }, (_, i) => {
    const value = calendar.weekdayWidths?.[i]
    return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 1
  })
  const largest = Math.max(...weights), sum = weights.reduce((a, b) => a + b / largest, 0)
  const widths = weights.map(value => value / largest / sum * total)
  // Keep small columns usable, redistributing space only from columns above the minimum.
  for (let pass = 0; pass < 7; pass++) {
    const deficit = widths.reduce((sum, value) => sum + Math.max(0, minimum - value), 0)
    if (deficit < .0001) break
    const surplus = widths.reduce((sum, value) => sum + Math.max(0, value - minimum), 0)
    for (let i = 0; i < 7; i++) widths[i] = widths[i]! < minimum ? minimum : widths[i]! - (surplus ? deficit * (widths[i]! - minimum) / surplus : 0)
  }
  const offsets = [0]
  for (const value of widths) offsets.push(offsets.at(-1)! + value)
  return { widths, offsets, minimum }
}
const DAY = 86400000
export function localCalendarDate(now = new Date()): string {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
}
export function validCalendarDate(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value
}
export function addCalendarDays(date: string, days: number): string {
  return new Date(Date.parse(date) + days * DAY).toISOString().slice(0, 10)
}
export function calendarMonday(date: string): string {
  return addCalendarDays(date, -((new Date(date).getUTCDay() + 6) % 7))
}
export function calendarDayDistance(from: string, to: string): number { return Math.round((Date.parse(to) - Date.parse(from)) / DAY) }
/** Removing a task closes its time slot only inside its insertion group. */
export function removeCalendarTasks(calendar: StudyCalendar, removed: ReadonlySet<string>): StudyCalendar {
  const shifts = new Map<string, number>()
  const tasks: CalendarTask[] = []
  for (const task of calendar.tasks) {
    const group = task.insertionId || task.id
    if (removed.has(task.id)) { shifts.set(group, (shifts.get(group) || 0) + task.duration); continue }
    const shift = shifts.get(group) || 0
    tasks.push(shift ? { ...task, startDate: addCalendarDays(task.startDate, -shift) } : task)
  }
  return { ...calendar, tasks }
}

/** Keep the whole group inside the calendar, preserving every following task. */
export function retimeCalendarTask(calendar: StudyCalendar, taskId: string, duration: number): StudyCalendar {
  const index = calendar.tasks.findIndex(task => task.id === taskId), task = calendar.tasks[index]
  if (!task || !Number.isFinite(duration)) return calendar
  const following = calendar.tasks.slice(index + 1).filter(next => task.insertionId && next.insertionId === task.insertionId)
  const end = [task, ...following].map(next => addCalendarDays(next.startDate, next.duration - 1)).sort().at(-1)!
  const maximum = Math.max(1, task.duration + calendarDayDistance(end, calendar.endDate))
  const actual = Math.max(1, Math.min(Math.round(duration), maximum)), shift = actual - task.duration
  if (!shift) return calendar
  return { ...calendar, tasks: calendar.tasks.map((next, position) => position === index ? { ...next, duration: actual }
    : position > index && task.insertionId && next.insertionId === task.insertionId ? { ...next, startDate: addCalendarDays(next.startDate, shift) } : next) }
}

/** Apply one duration to the insertion, preserving gaps and every task before the range end. */
export function retimeCalendarGroup(calendar: StudyCalendar, taskId: string, duration: number): StudyCalendar {
  const selected = calendar.tasks.find(task => task.id === taskId)
  if (!selected || !Number.isFinite(duration)) return calendar
  const members = calendar.tasks.filter(task => task.id === taskId || !!selected.insertionId && task.insertionId === selected.insertionId)
    .slice().sort((a, b) => a.startDate.localeCompare(b.startDate))
  const gaps = members.map((task, index) => index ? Math.max(0, calendarDayDistance(addCalendarDays(members[index - 1]!.startDate, members[index - 1]!.duration), task.startDate)) : 0)
  const available = calendarDayDistance(members[0]!.startDate, calendar.endDate) + 1 - gaps.reduce((sum, gap) => sum + gap, 0)
  const days = Math.max(1, Math.min(Math.round(duration), Math.floor(available / members.length)))
  let date = members[0]!.startDate
  const updates = new Map(members.map((task, index) => {
    date = addCalendarDays(date, gaps[index]!)
    const next = { ...task, startDate: date, duration: days }; date = addCalendarDays(date, days)
    return [task.id, next] as const
  }))
  if (members.every(task => task.startDate === updates.get(task.id)!.startDate && task.duration === days)) return calendar
  return { ...calendar, tasks: calendar.tasks.map(task => updates.get(task.id) || task) }
}

/** Move an insertion as one timeline, keeping durations and gaps inside the date range. */
export function moveCalendarGroup(calendar: StudyCalendar, taskId: string, startDate: string): StudyCalendar {
  const task = calendar.tasks.find(task => task.id === taskId)
  if (!task || !validCalendarDate(startDate)) return calendar
  const members = calendar.tasks.filter(next => next.id === task.id || !!task.insertionId && next.insertionId === task.insertionId)
  const first = members.map(next => next.startDate).sort()[0]!
  const last = members.map(next => addCalendarDays(next.startDate, next.duration - 1)).sort().at(-1)!
  const shift = Math.max(calendarDayDistance(first, calendar.startDate), Math.min(calendarDayDistance(last, calendar.endDate), calendarDayDistance(task.startDate, startDate)))
  if (!shift) return calendar
  const ids = new Set(members.map(next => next.id))
  return { ...calendar, tasks: calendar.tasks.map(next => ids.has(next.id) ? { ...next, startDate: addCalendarDays(next.startDate, shift) } : next) }
}
export function newStudyCalendar(today = localCalendarDate()): StudyCalendar {
  return { startDate: today, endDate: '', weekdayColors: [...CALENDAR_COLORS], completionIcon: 'cross', tasks: [] }
}
export function calendarWeeks(calendar: StudyCalendar, today = localCalendarDate()): string[] {
  if (!validCalendarDate(calendar.startDate) || !validCalendarDate(calendar.endDate) || calendar.endDate < calendar.startDate) return []
  const first = [calendarMonday(calendar.startDate), calendarMonday(today)].sort().at(-1)!
  const weeks: string[] = []
  for (let date = first; date <= calendar.endDate; date = addCalendarDays(date, 7)) weeks.push(date)
  return weeks
}
export type CalendarSegment = { task: CalendarTask; column: number; span: number; lane: number }
export function calendarSegments(calendar: StudyCalendar, monday: string): CalendarSegment[] {
  const segments: CalendarSegment[] = [], scheduled: boolean[][] = [], manual: boolean[][] = []
  for (const task of calendar.tasks) {
    const start = [task.startDate, monday, calendar.startDate].sort().at(-1)!
    const end = [addCalendarDays(task.startDate, task.duration - 1), addCalendarDays(monday, 6), calendar.endDate].sort()[0]!
    if (start > end) continue
    const column = calendarDayDistance(monday, start), span = calendarDayDistance(start, end) + 1
    const occupied = task.manual ? manual : scheduled
    let lane = 0
    while (occupied[lane]?.slice(column, column + span).some(Boolean)) lane++
    occupied[lane] ??= Array(7).fill(false)
    occupied[lane]!.fill(true, column, column + span)
    segments.push({ task, column, span, lane })
  }
  return segments
}
export function distributeCalendarText(calendar: StudyCalendar, text: string, startDate: string, duration: CalendarDuration,
  id: () => string, color = nextCalendarInsertionColor(calendar)) {
  const lines = text.split(/\r?\n/).map(line => line.trim()).filter(Boolean)
  if (!Number.isInteger(duration) || duration < 1 || startDate < calendar.startDate || startDate > calendar.endDate) {
    return { tasks: [] as CalendarTask[], remaining: lines, clipped: false }
  }
  const tasks: CalendarTask[] = []
  let date = startDate, clipped = false
  for (const title of lines) {
    if (date > calendar.endDate) break
    const available = calendarDayDistance(date, calendar.endDate) + 1
    const actual = Math.min(duration, available) as CalendarDuration
    clipped ||= actual < duration
    tasks.push({ id: id(), title, startDate: date, duration: actual, color })
    date = addCalendarDays(date, duration)
  }
  return { tasks, remaining: lines.slice(tasks.length), clipped }
}
