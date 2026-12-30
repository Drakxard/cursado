export type CalendarDuration = 1 | 2 | 3
export type CalendarTask = {
  id: string; title: string; startDate: string; duration: CalendarDuration; color: string
  /** Native text objects, one per weekly segment. Absent on older calendars. */
  blockIds?: string[]
  fontSize?: number; fontFamily?: string; bold?: boolean; italic?: boolean; minimumHeight?: number
}
export type StudyCalendar = {
  startDate: string
  endDate: string
  weekdayColors: string[]
  completionIcon: 'cross' | 'check' | 'dot'
  tasks: CalendarTask[]
}

export const CALENDAR_COLORS = ['#61d36b', '#dfccfc', '#f9bfeb', '#ffe1c5', '#fac6c2', '#b3b3b3', '#747474']
export const CALENDAR_WEEKDAYS = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo']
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
  const segments: CalendarSegment[] = [], occupied: boolean[][] = []
  for (const task of calendar.tasks) {
    const start = [task.startDate, monday, calendar.startDate].sort().at(-1)!
    const end = [addCalendarDays(task.startDate, task.duration - 1), addCalendarDays(monday, 6), calendar.endDate].sort()[0]!
    if (start > end) continue
    const column = calendarDayDistance(monday, start), span = calendarDayDistance(start, end) + 1
    let lane = 0
    while (occupied[lane]?.slice(column, column + span).some(Boolean)) lane++
    occupied[lane] ??= Array(7).fill(false)
    occupied[lane]!.fill(true, column, column + span)
    segments.push({ task, column, span, lane })
  }
  return segments
}
export function distributeCalendarText(calendar: StudyCalendar, text: string, startDate: string, duration: CalendarDuration,
  id: () => string, color = '#deebff') {
  const lines = text.split(/\r?\n/).map(line => line.trim()).filter(Boolean)
  if (![1, 2, 3].includes(duration) || startDate < calendar.startDate || startDate > calendar.endDate) {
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
