import type * as Y from 'yjs'
import { objectsMap, deleteObject, type TextObject } from '@komuboard/shared'
import {
  CALENDAR_WEEKDAYS, addCalendarDays, calendarWeeks, calendarSegments, distributeCalendarText,
  localCalendarDate, newStudyCalendar, validCalendarDate, type StudyCalendar, type CalendarDuration,
} from '../../../../lib/study-calendar'
import './study-calendar.css'

const MONTHS = ['ENERO', 'FEBRERO', 'MARZO', 'ABRIL', 'MAYO', 'JUNIO', 'JULIO', 'AGOSTO', 'SEPTIEMBRE', 'OCTUBRE', 'NOVIEMBRE', 'DICIEMBRE']
const element = <K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text = '') => {
  const el = document.createElement(tag); el.className = className; el.textContent = text; return el
}
function button(text: string, action: () => void) {
  const el = element('button', '', text); el.type = 'button'; el.onclick = action; return el
}

/** All layout is in world units. The host applies the camera transform once. */
export function paintCalendar(host: HTMLElement, calendar: StudyCalendar, width = 1031, today = localCalendarDate(), edit?: (weekday: number) => void) {
  host.replaceChildren(); host.classList.add('study-calendar'); host.style.width = `${width}px`
  host.dataset.calendarWidth = String(width); host.dataset.calendarToday = today
  const gutter = 135, cellWidth = (width - gutter) / 7
  const heading = element('div', 'study-calendar-heading')
  heading.style.marginLeft = `${gutter}px`
  CALENDAR_WEEKDAYS.forEach((day, i) => {
    const title = edit ? button(day, () => edit(i)) : element('span', '', day)
    title.style.backgroundColor = calendar.weekdayColors[i]!
    if (edit) title.setAttribute('aria-label', `Cambiar color de ${day}`)
    heading.append(title)
  })
  host.append(heading)
  const weeks = calendarWeeks(calendar, today)
  const weekSegments = weeks.map(monday => calendarSegments(calendar, monday))
  // Batch DOM measurements so wrapping matches the actual task font and borders exactly.
  // The host may not be mounted yet, so use an off-screen measurement container.
  const measure = element('div', 'study-calendar')
  Object.assign(measure.style, { position: 'fixed', left: '-100000px', top: '0', visibility: 'hidden' })
  let laneHeight = 44, maxLanes = 1
  const probes: HTMLElement[] = []
  for (const segments of weekSegments) for (const segment of segments) {
    const probe = element('div', 'study-calendar-task', segment.task.title)
    probe.style.width = `${Math.max(36, cellWidth * segment.span)}px`
    measure.append(probe); probes.push(probe)
    maxLanes = Math.max(maxLanes, segment.lane + 1)
  }
  if (probes.length) {
    document.body.append(measure)
    for (const probe of probes) laneHeight = Math.max(laneHeight, Math.ceil(probe.getBoundingClientRect().height))
    measure.remove()
  }
  const rowHeight = Math.max(156, 36 + laneHeight * maxLanes + 14)
  host.style.setProperty('--calendar-row-height', `${rowHeight}px`)
  host.style.setProperty('--calendar-lane-height', `${laneHeight}px`)
  let lastMonth = ''
  weeks.forEach((monday, index) => {
    const week = element('div', 'study-calendar-week'); week.style.height = `${rowHeight}px`
    const label = element('div', 'study-calendar-month')
    const days = Array.from({ length: 7 }, (_, i) => addCalendarDays(monday, i))
    const validDays = days.filter(date => date >= calendar.startDate && date <= calendar.endDate)
    const months: string[] = []
    for (const date of validDays) {
      if (date.slice(0, 7) === lastMonth) continue
      months.push(MONTHS[Number(date.slice(5, 7)) - 1]!); lastMonth = date.slice(0, 7)
    }
    label.textContent = months.join('\n')
    week.append(label)
    const grid = element('div', 'study-calendar-grid'); grid.style.marginLeft = `${gutter}px`
    days.forEach((date, i) => {
      const cell = element('div', 'study-calendar-day'); cell.style.backgroundColor = calendar.weekdayColors[i]!
      cell.dataset.calendarDate = date
      const inRange = date >= calendar.startDate && date <= calendar.endDate
      cell.dataset.inRange = String(inRange); cell.setAttribute('aria-label', date)
      if (edit) {
        cell.tabIndex = 0; cell.setAttribute('role', 'button'); cell.setAttribute('aria-label', `Editar ${CALENDAR_WEEKDAYS[i]} (${date})`)
        cell.onclick = () => edit(i)
        cell.onkeydown = event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); edit(i) } }
      }
      if (!inRange) cell.classList.add('outside-range')
      const number = element('span', 'study-calendar-date', String(Number(date.slice(8))))
      cell.append(number)
      if (date < today) {
        const mark = element('span', `study-calendar-completed ${calendar.completionIcon}`, calendar.completionIcon === 'cross' ? '❌' : calendar.completionIcon === 'check' ? '✓' : '●')
        mark.setAttribute('aria-label', 'Completado'); cell.append(mark)
      }
      if (date === today) cell.classList.add('is-today')
      grid.append(cell)
    })
    for (const { task, column, span, lane } of weekSegments[index]!) {
      const title = element('div', 'study-calendar-task', task.title)
      title.dataset.taskId = task.id; title.title = task.title
      title.style.left = `${column / 7 * 100}%`; title.style.width = `${span / 7 * 100}%`
      title.style.top = `${36 + (rowHeight - 36 - laneHeight * maxLanes) / 2 + lane * laneHeight}px`; title.style.height = `${laneHeight}px`
      title.style.backgroundColor = task.color
      grid.append(title)
    }
    week.append(grid); host.append(week)
  })
  if (!weeks.length) host.append(element('p', 'study-calendar-empty', 'No quedan semanas pendientes.'))
}

function modal(title: string) {
  const backdrop = element('div', 'study-calendar-backdrop')
  const panel = element('div', 'study-calendar-dialog')
  panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-modal', 'true'); panel.setAttribute('aria-label', title)
  panel.append(element('h2', '', title)); backdrop.append(panel); document.body.append(backdrop)
  const previous = document.activeElement as HTMLElement | null
  const close = () => { backdrop.remove(); document.removeEventListener('keydown', onKey, true); previous?.focus({ preventScroll: true }) }
  let cancel = close
  const onKey = (event: KeyboardEvent) => {
    if (event.key === 'Escape') { event.preventDefault(); event.stopImmediatePropagation(); cancel() }
    if (event.key === 'Tab') {
      const fields = [...panel.querySelectorAll<HTMLElement>('button,input,select')].filter(el => !(el as HTMLButtonElement).disabled)
      const first = fields[0], last = fields.at(-1)
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus() }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus() }
    }
  }
  document.addEventListener('keydown', onKey, true)
  backdrop.addEventListener('pointerdown', event => { if (event.target === backdrop) cancel() })
  return { panel, close, onCancel: (action: () => void) => { cancel = action } }
}

export function showCalendarCreator(onCreate: (calendar: StudyCalendar) => void): () => void {
  const today = localCalendarDate()
  const calendar = newStudyCalendar(addCalendarDays(today, 1)), { panel, close } = modal('Toca para editar')
  const scroll = element('div', 'study-calendar-preview-scroll'), preview = element('div')
  scroll.append(preview); panel.append(scroll)
  const controls = element('div', 'study-calendar-controls')
  const dateLabel = element('label', '', 'Desde mañana hasta '), date = element('input')
  date.type = 'date'; date.min = calendar.startDate; date.required = true; date.setAttribute('aria-label', 'Fecha hasta')
  dateLabel.append(date)
  const colorLabel = element('label', '', 'Color de Lunes '), color = element('input')
  color.type = 'color'; color.value = calendar.weekdayColors[0]!; color.setAttribute('aria-label', 'Color del día seleccionado')
  colorLabel.append(color)
  let weekday = 0
  const selectWeekday = () => {
    preview.querySelectorAll('.study-calendar-heading > *').forEach((el, n) => el.classList.toggle('selected', n === weekday))
    preview.querySelectorAll('.study-calendar-day').forEach((el, n) => el.classList.toggle('preview-selected', n % 7 === weekday))
  }
  const iconLabel = element('label', '', 'Completado '), icon = element('select')
  icon.setAttribute('aria-label', 'Icono de completado')
  for (const [value, title] of [['cross', '❌'], ['check', '✓'], ['dot', '●']]) { const opt = element('option', '', title); opt.value = value!; icon.append(opt) }
  iconLabel.append(icon)
  const render = () => {
    // A one-week preview is useful before the end date is chosen, as in the prototype.
    paintCalendar(preview, { ...calendar, endDate: calendar.startDate }, 1031, today, i => {
      weekday = i; color.value = calendar.weekdayColors[i]!; colorLabel.firstChild!.textContent = `Color de ${CALENDAR_WEEKDAYS[i]} `
      selectWeekday()
      color.focus()
    })
    selectWeekday()
  }
  const confirm = button('Confirmar', () => {
    if (!validCalendarDate(date.value) || date.value < calendar.startDate) { date.reportValidity(); date.focus(); return }
    onCreate({ ...calendar, endDate: date.value }); close()
  })
  confirm.disabled = true
  date.oninput = () => { calendar.endDate = date.value; confirm.disabled = !validCalendarDate(date.value) || date.value < calendar.startDate }
  color.oninput = () => { calendar.weekdayColors[weekday] = color.value; render() }
  icon.onchange = () => { calendar.completionIcon = icon.value as StudyCalendar['completionIcon']; render() }
  controls.append(dateLabel, colorLabel, iconLabel, button('Cancelar', close), confirm); panel.append(controls)
  render(); date.focus(); return close
}

export function chooseCalendarDuration(onPick: (duration: CalendarDuration) => void, onCancel: () => void): () => void {
  const dialog = modal('¿Cuántos días ocupa cada tarea?')
  const cancel = () => { dialog.close(); onCancel() }
  dialog.onCancel(cancel)
  const controls = element('div', 'study-calendar-controls')
  for (const duration of [1, 2, 3] as const) controls.append(button(`${duration}d`, () => { dialog.close(); onPick(duration) }))
  controls.append(button('Cancelar', cancel)); dialog.panel.append(controls); controls.querySelector('button')?.focus()
  return cancel
}

/** Atomic scheduling: source removal and every assignment belong to one undo step. */
export function commitCalendarDrop(doc: Y.Doc, sourceId: string, calendarId: string, date: string, duration: CalendarDuration) {
  const objects = objectsMap(doc), source = objects.get(sourceId), target = objects.get(calendarId)
  const study = target?.get('study') as { kind?: string; calendar?: StudyCalendar } | undefined
  if (!source || source.get('locked') || source.get('type') !== 'text' || source.get('study') || target?.get('locked') || study?.kind !== 'calendar' || !study.calendar) return
  const runs = source.get('runs') as TextObject['runs']
  const result = distributeCalendarText(study.calendar, runs.map(run => run.text).join(''), date, duration, () => crypto.randomUUID(), String(source.get('bg') || '#deebff'))
  if (!result.tasks.length) return result
  doc.transact(() => {
    target!.set('study', { ...study, calendar: { ...study.calendar!, tasks: [...study.calendar!.tasks, ...result.tasks] } })
    if (result.remaining.length) source.set('runs', [{ text: result.remaining.join('\n') }])
    else deleteObject(doc, sourceId)
  })
  return result
}

export function calendarNotice(message: string) {
  const notice = element('div', 'study-calendar-notice', message); notice.setAttribute('role', 'alert')
  notice.append(button('Cerrar', () => notice.remove())); document.body.append(notice)
}
