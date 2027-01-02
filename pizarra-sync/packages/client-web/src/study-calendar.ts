import type * as Y from 'yjs'
import { objectsMap, addText, deleteObject, deleteObjects, readObject, type TextObject } from '@komuboard/shared'
import {
  CALENDAR_WEEKDAYS, addCalendarDays, calendarDayDistance, calendarWeeks, calendarSegments, calendarColumns, distributeCalendarText, removeCalendarTasks, retimeCalendarTask, retimeCalendarGroup, moveCalendarGroup,
  localCalendarDate, newStudyCalendar, nextCalendarInsertionColor, validCalendarDate, type StudyCalendar, type CalendarDuration,
} from '../../../../lib/study-calendar'
import './study-calendar.css'
import { SWATCHES } from './palette'

const MONTHS = ['ENERO', 'FEBRERO', 'MARZO', 'ABRIL', 'MAYO', 'JUNIO', 'JULIO', 'AGOSTO', 'SEPTIEMBRE', 'OCTUBRE', 'NOVIEMBRE', 'DICIEMBRE']
const CALENDAR_ENTRY_HEIGHT = 36
const GROUP_APPEARANCE = ['shape', 'shapeSvg', 'shapeViewBox', 'borderStyle', 'borderColor'] as const
const element = <K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text = '') => {
  const el = document.createElement(tag); el.className = className; el.textContent = text; return el
}
function button(text: string, action: () => void) {
  const el = element('button', '', text); el.type = 'button'; el.onclick = action; return el
}

export function calendarTextLayout(calendar: StudyCalendar, width = 1031, today = localCalendarDate()) {
  const { widths, offsets } = calendarColumns(calendar, width)
  const weeks = calendarWeeks(calendar, today)
  const weekSegments = weeks.map(monday => calendarSegments(calendar, monday))
  // Batch DOM measurements so wrapping matches the actual task font and borders exactly.
  // The host may not be mounted yet, so use an off-screen measurement container.
  const measure = element('div', 'study-calendar')
  Object.assign(measure.style, { position: 'fixed', left: '-100000px', top: '0', visibility: 'hidden' })
  const weekLayouts = weeks.map(() => ({ laneHeight: 44, maxLanes: 1, manualLaneHeight: 36, manualLanes: 0 }))
  const probes: { node: HTMLElement; manual: boolean; layout: typeof weekLayouts[number] }[] = []
  for (const [index, segments] of weekSegments.entries()) for (const segment of segments) {
    const layout = weekLayouts[index]!
    const probe = element('div', 'komu-text shape', segment.task.title)
    probe.style.width = `${Math.max(1, offsets[segment.column + segment.span]! - offsets[segment.column]! - 4)}px`
    Object.assign(probe.style, {
      fontSize: `${segment.task.fontSize || 20}px`, fontFamily: segment.task.fontFamily || 'Arial',
      fontWeight: segment.task.bold ? '700' : '400', fontStyle: segment.task.italic ? 'italic' : 'normal',
      whiteSpace: 'pre-wrap', borderStyle: 'none', minHeight: `${segment.task.minimumHeight || 0}px`,
    })
    measure.append(probe); probes.push({ node: probe, manual: !!segment.task.manual, layout })
    if (segment.task.manual) layout.manualLanes = Math.max(layout.manualLanes, segment.lane + 1)
    else layout.maxLanes = Math.max(layout.maxLanes, segment.lane + 1)
  }
  if (probes.length) {
    document.body.append(measure)
    for (const { node, manual, layout } of probes) {
      const height = Math.ceil(node.getBoundingClientRect().height)
      if (manual) layout.manualLaneHeight = Math.max(layout.manualLaneHeight, height)
      else layout.laneHeight = Math.max(layout.laneHeight, height)
    }
    measure.remove()
  }
  const weekHeights = weekLayouts.map(({ manualLaneHeight, manualLanes, laneHeight, maxLanes }) => Math.max(156, 36 + CALENDAR_ENTRY_HEIGHT + manualLaneHeight * manualLanes + laneHeight * maxLanes + 14))
  const weekOffsets: number[] = []
  let totalHeight = 0
  for (const height of weekHeights) { weekOffsets.push(totalHeight); totalHeight += height }
  const rowHeight = Math.max(156, ...weekHeights)
  return { weeks, weekSegments, rowHeight, weekHeights, weekOffsets, weekLayouts, widths, offsets }
}

/** All layout is in world units. Native task objects use exactly the same grid. */
export function paintCalendar(host: HTMLElement, calendar: StudyCalendar, width = 1031, today = localCalendarDate(), edit?: (weekday: number) => void) {
  host.replaceChildren(); host.classList.add('study-calendar'); host.style.width = `${width}px`
  host.dataset.calendarWidth = String(width); host.dataset.calendarToday = today
  const gutter = 135
  const { widths, offsets } = calendarColumns(calendar, width)
  const columns = widths.map(value => `${value}px`).join(' ')
  const heading = element('div', 'study-calendar-heading')
  heading.style.marginLeft = `${gutter}px`
  heading.style.gridTemplateColumns = columns
  CALENDAR_WEEKDAYS.forEach((day, i) => {
    const title = edit ? button(day, () => edit(i)) : element('span', '', day)
    title.dataset.weekday = String(i)
    title.style.backgroundColor = calendar.weekdayColors[i]!
    if (edit) title.setAttribute('aria-label', `Cambiar color de ${day}`)
    heading.append(title)
  })
  host.append(heading)
  const { weeks, weekSegments, rowHeight, weekHeights, weekLayouts } = calendarTextLayout(calendar, width, today)
  host.style.setProperty('--calendar-row-height', `${rowHeight}px`)
  let lastMonth = ''
  weeks.forEach((monday, index) => {
    const { manualLanes, manualLaneHeight, laneHeight } = weekLayouts[index]!
    const week = element('div', 'study-calendar-week'); week.style.height = `${weekHeights[index]}px`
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
    grid.style.gridTemplateColumns = columns
    days.forEach((date, i) => {
      const cell = element('div', 'study-calendar-day'); cell.style.backgroundColor = calendar.weekdayColors[i]!
      cell.dataset.weekday = String(i)
      cell.dataset.calendarDate = date
      const pdf = calendar.dayPdfs?.[date]
      if (pdf) { cell.title = `Abrir ${pdf.fileName}`; cell.dataset.calendarPdf = 'true' }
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
      if (pdf) number.append(element('span', 'study-calendar-pdf-label', `PDF: ${pdf.fileName}`))
      if (inRange) {
        const entry = element('div', 'study-calendar-entry')
        entry.dataset.calendarEntry = date
        entry.style.height = `${CALENDAR_ENTRY_HEIGHT}px`
        cell.append(entry)
      }
      if (date < today) {
        const mark = element('span', `study-calendar-completed ${calendar.completionIcon}`, calendar.completionIcon === 'cross' ? '❌' : calendar.completionIcon === 'check' ? '✓' : '●')
        mark.setAttribute('aria-label', 'Completado'); cell.append(mark)
      }
      if (date === today) cell.classList.add('is-today')
      grid.append(cell)
    })
    for (const { task, column, span, lane } of weekSegments[index]!) {
      if (task.blockIds) continue // native board objects paint these labels, including their editor
      const title = element('div', 'study-calendar-task', task.title)
      title.dataset.taskId = task.id; title.title = task.title
      title.style.left = `${offsets[column]}px`; title.style.width = `${offsets[column + span]! - offsets[column]!}px`
      title.style.top = `${36 + CALENDAR_ENTRY_HEIGHT + 7 + (task.manual ? lane * manualLaneHeight : manualLanes * manualLaneHeight + lane * laneHeight)}px`
      title.style.height = `${task.manual ? manualLaneHeight : laneHeight}px`
      title.style.backgroundColor = task.color
      title.style.fontSize = `${task.fontSize || 20}px`; title.style.fontFamily = task.fontFamily || 'Arial'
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

export function chooseCalendarDuration(host: HTMLElement, calendar: StudyCalendar, onPick: (duration: CalendarDuration, startDate: string) => void, onCancel: () => void): () => void {
  const pop = element('div', 'ctb-pop study-calendar-schedule')
  pop.setAttribute('role', 'toolbar'); pop.setAttribute('aria-label', 'Distribuir temas')
  const hint = element('span', 'study-calendar-schedule-hint', 'Cada cuántos días')
  hint.setAttribute('role', 'status')
  pop.append(hint)
  const minimum = [calendar.startDate, localCalendarDate()].sort().at(-1)!
  let duration: number | null = null, closed = false, highlighted: HTMLElement | null = null
  const picks: HTMLButtonElement[] = []
  const custom = element('input'); custom.type = 'number'; custom.min = '1'; custom.max = '365'; custom.value = '1'
  custom.setAttribute('aria-label', 'Días por tema')
  const selectDuration = (days: number) => {
    if (!Number.isInteger(days) || days < 1 || days > 365) {
      duration = null; hint.textContent = 'Cada cuántos días'; host.classList.remove('calendar-picking-start')
      for (const pick of picks) pick.setAttribute('aria-pressed', 'false')
      return
    }
    duration = days; custom.value = String(days)
    for (const pick of picks) pick.setAttribute('aria-pressed', String(pick.dataset.days === String(days)))
    hint.textContent = 'Desde: tocá un día'
    host.classList.add('calendar-picking-start')
    position()
  }
  for (const days of [1, 2, 3]) {
    const pick = button(`${days}d`, () => selectDuration(days))
    pick.dataset.days = String(days); pick.setAttribute('aria-pressed', 'false')
    picks.push(pick); pop.append(pick)
  }
  custom.oninput = custom.onchange = () => selectDuration(Number(custom.value)); pop.append(custom)
  const previous = [...host.querySelectorAll<HTMLElement>('.study-calendar-day[data-in-range="true"]')].map(cell => {
    const attributes = ['role', 'tabindex', 'aria-label'].map(name => [name, cell.getAttribute(name)] as const)
    if (cell.dataset.calendarDate! >= minimum) {
      cell.setAttribute('role', 'button'); cell.tabIndex = 0; cell.setAttribute('aria-label', `Empezar el ${cell.dataset.calendarDate}`)
    }
    return { cell, attributes }
  })
  const close = () => {
    if (closed) return
    closed = true; pop.remove(); host.classList.remove('calendar-picking-start'); highlighted?.classList.remove('calendar-start-target')
    for (const { cell, attributes } of previous) for (const [name, value] of attributes) {
      if (value === null) cell.removeAttribute(name); else cell.setAttribute(name, value)
    }
    document.removeEventListener('pointerdown', down, true); document.removeEventListener('pointermove', move, true)
    document.removeEventListener('keydown', key, true); document.removeEventListener('board-view-changed', position, true)
    window.removeEventListener('resize', position)
  }
  const cancel = () => { close(); onCancel() }
  const pickDate = (cell: HTMLElement | null) => {
    const date = cell?.dataset.calendarDate
    if (duration === null || !date || date < minimum || date > calendar.endDate) return false
    close(); onPick(duration, date); return true
  }
  const cellAt = (event: PointerEvent) => [...host.querySelectorAll<HTMLElement>('.study-calendar-day[data-in-range="true"]')].find(cell => {
    const rect = cell.getBoundingClientRect()
    return event.clientX >= rect.left && event.clientX < rect.right && event.clientY >= rect.top && event.clientY < rect.bottom
  }) || null
  const down = (event: PointerEvent) => {
    if (pop.contains(event.target as Node) || event.button !== 0 || duration === null) return
    const cell = cellAt(event)
    if (cell && cell.dataset.calendarDate! >= minimum) { event.preventDefault(); event.stopImmediatePropagation(); pickDate(cell) }
  }
  const move = (event: PointerEvent) => {
    if (!host.isConnected) { cancel(); return }
    highlighted?.classList.remove('calendar-start-target')
    highlighted = duration === null ? null : cellAt(event)
    if (highlighted && highlighted.dataset.calendarDate! >= minimum) highlighted.classList.add('calendar-start-target')
  }
  const key = (event: KeyboardEvent) => {
    if (event.key === 'Escape') { event.preventDefault(); event.stopImmediatePropagation(); cancel() }
    else if (duration !== null && ['Enter', ' '].includes(event.key) && host.contains(event.target as Node)) {
      const cell = (event.target as Element).closest<HTMLElement>('.study-calendar-day')
      if (pickDate(cell)) { event.preventDefault(); event.stopImmediatePropagation() }
    }
  }
  const position = () => {
    const rect = host.getBoundingClientRect()
    pop.style.left = `${Math.max(8, Math.min(rect.left + 135 * (Number(host.dataset.layoutScale) || 1), window.innerWidth - pop.offsetWidth - 8))}px`
    pop.style.top = `${Math.max(8, Math.min(rect.top - pop.offsetHeight - 12, window.innerHeight - pop.offsetHeight - 8))}px`
  }
  pop.append(button('Cancelar', cancel)); document.body.append(pop); position()
  document.addEventListener('pointerdown', down, true); document.addEventListener('pointermove', move, true)
  document.addEventListener('keydown', key, true); document.addEventListener('board-view-changed', position, true)
  window.addEventListener('resize', position); picks[0]?.focus({ preventScroll: true })
  return cancel
}

type CalendarBlock = { kind: 'calendar-task'; calendarId: string; taskId: string; calendarWeek: string; offsetX?: number; offsetY?: number; manualWidth?: number; manualHeight?: number }
const blockId = (calendarId: string, taskId: string, week: string) => `calendar-text:${calendarId}:${taskId}:${week}`
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

/** Older saved calendars predate insertion identities. Keep their scheduled tasks together,
 * independently of their current colors; an earlier individual recolor must not split them. */
function withCalendarGroups(calendar: StudyCalendar, calendarId: string): StudyCalendar {
  return { ...calendar, tasks: calendar.tasks.map(task => task.insertionId ? task : {
    ...task, insertionId: task.manual ? `manual:${calendarId}:${task.id}` : `legacy:${calendarId}`,
  }) }
}

function taskPlacements(host: TextObject, today = localCalendarDate()) {
  const calendar = host.study!.calendar as StudyCalendar
  const { weeks, weekSegments, weekOffsets, weekLayouts, offsets } = calendarTextLayout(calendar, host.width, today)
  const positions = new Map<string, { x: number; y: number; width: number; height: number }>()
  weeks.forEach((week, index) => {
    const { manualLanes, manualLaneHeight, laneHeight } = weekLayouts[index]!
    for (const { task, column, span, lane } of weekSegments[index]!) positions.set(blockId(host.id, task.id, week), {
      x: host.x + 135 + offsets[column]! + 2,
      y: host.y + 52 + weekOffsets[index]! + 36 + CALENDAR_ENTRY_HEIGHT + 7 + (task.manual ? lane * manualLaneHeight : manualLanes * manualLaneHeight + lane * laneHeight),
      width: offsets[column + span]! - offsets[column]! - 4, height: task.manual ? manualLaneHeight : laneHeight,
    })
  })
  return positions
}

function resizedColumns(calendar: StudyCalendar, width: number, column: number, delta: number) {
  const { widths } = calendarColumns(calendar, width)
  return Array(7).fill(Math.max(36, widths[column]! + delta)) as number[]
}

function commitColumnWidths(doc: Y.Doc, id: string, widths: number[], position?: { x: number; y: number }) {
  const map = objectsMap(doc).get(id), study = map?.get('study') as { kind?: string; calendar?: StudyCalendar } | undefined
  if (!map || map.get('locked') || study?.kind !== 'calendar') return
  doc.transact(() => {
    if (position) { map.set('x', position.x); map.set('y', position.y) }
    map.set('width', 135 + widths.reduce((sum, value) => sum + value, 0))
    map.set('study', { ...study, calendar: { ...study.calendar, weekdayWidths: widths } })
    reflowCalendarTextBlocks(doc)
  })
}

/** DOM-only preview; releasing the divider commits one undoable document edit. */
function beginColumnResize(event: PointerEvent, host: HTMLElement, object: TextObject, column: number, doc: Y.Doc, finish: () => void) {
  const calendar = object.study!.calendar as StudyCalendar, width = object.width || 1031
  const startX = event.clientX, startY = event.clientY, pointer = event.pointerId
  const rect = host.getBoundingClientRect(), scale = Number(host.dataset.layoutScale) || rect.width / width
  const initialLeft = parseFloat(host.style.left), initialTop = parseFloat(host.style.top)
  const angle = (Number(host.dataset.layoutRotation) || 0) * Math.PI / 180
  let widths = calendarColumns(calendar, width).widths, changed = false, closed = false
  let position = { x: object.x, y: object.y }
  const move = (next: PointerEvent) => {
    if (next.pointerId !== pointer) return
    next.preventDefault(); next.stopPropagation()
    if (!host.isConnected) { close(false); return }
    const delta = ((next.clientX - startX) * Math.cos(angle) + (next.clientY - startY) * Math.sin(angle)) / scale
    widths = resizedColumns(calendar, width, Math.max(0, column), column < 0 ? -delta / 7 : delta / (column + 1)); changed = Math.abs(delta) > .01
    const preview = { ...calendar, weekdayWidths: widths }
    const previewWidth = 135 + widths.reduce((sum, value) => sum + value, 0)
    const shift = column < 0 ? width - previewWidth : 0
    position = { x: object.x + shift * Math.cos(angle), y: object.y + shift * Math.sin(angle) }
    paintCalendar(host, preview, previewWidth)
    if (column < 0) {
      host.style.left = `${initialLeft + (position.x - object.x) * scale}px`
      host.style.top = `${initialTop + (position.y - object.y) * scale}px`
    }
    host.dataset.calendarResizing = 'true'
    const guide = element('div', 'study-calendar-column-guide')
    guide.style.left = `${135 + calendarColumns(preview, previewWidth).offsets[column + 1]!}px`; host.append(guide)
    const positions = taskPlacements({ ...object, ...position, width: previewWidth, study: { ...object.study!, calendar: preview } })
    const zoom = Number(host.dataset.layoutScale || 1)
    for (const block of host.parentElement?.querySelectorAll<HTMLElement>('[data-calendar-task]') || []) {
      const position = positions.get(block.dataset.id!)
      if (!position) continue
      const link = objectsMap(doc).get(block.dataset.id!)?.get('study') as CalendarBlock | undefined
      block.style.left = `${initialLeft + (position.x - object.x + (link?.offsetX || 0)) * zoom}px`
      block.style.top = `${initialTop + (position.y - object.y + (link?.offsetY || 0)) * zoom}px`
      block.style.width = `${(link?.manualWidth ?? position.width) * zoom}px`; block.style.minHeight = `${(link?.manualHeight ?? position.height) * zoom}px`
    }
  }
  const close = (commit: boolean) => {
    if (closed) return
    closed = true
    window.removeEventListener('pointermove', move, true); window.removeEventListener('pointerup', up, true)
    window.removeEventListener('pointercancel', cancel, true); window.removeEventListener('keydown', key, true); window.removeEventListener('blur', cancel)
    delete host.dataset.calendarResizing
    if (commit && changed) commitColumnWidths(doc, object.id, widths, column < 0 ? position : undefined)
    finish()
  }
  const up = (next: PointerEvent) => { if (next.pointerId === pointer) { move(next); next.stopPropagation(); close(true) } }
  const cancel = () => close(false)
  const key = (next: KeyboardEvent) => { if (next.key === 'Escape') { next.preventDefault(); next.stopImmediatePropagation(); cancel() } }
  window.addEventListener('pointermove', move, true); window.addEventListener('pointerup', up, true)
  window.addEventListener('pointercancel', cancel, true); window.addEventListener('keydown', key, true); window.addEventListener('blur', cancel)
  return cancel
}

export function addCalendarColumnHandles(host: HTMLElement, object: TextObject, doc: Y.Doc, canInteract: () => boolean,
  start: (cancel: () => void) => void, finish: () => void) {
  host.querySelectorAll('.study-calendar-column-resize').forEach(handle => handle.remove())
  if (object.locked) return
  const calendar = object.study!.calendar as StudyCalendar, width = object.width || 1031
  const { widths, offsets } = calendarColumns(calendar, width)
  for (let column = -1; column < 7; column++) {
    const handle = element('div', 'study-calendar-column-resize')
    handle.dataset.column = String(column); handle.style.left = `${135 + offsets[column + 1]!}px`
    handle.tabIndex = 0; handle.setAttribute('role', 'separator'); handle.setAttribute('aria-orientation', 'vertical')
    const leftEdge = column < 0
    if (leftEdge || column === 6) handle.classList.add('study-calendar-column-edge')
    handle.setAttribute('aria-label', leftEdge ? 'Ancho de Lunes (borde izquierdo)' : `Ancho de ${CALENDAR_WEEKDAYS[column]}`); handle.setAttribute('aria-valuenow', String(Math.round(widths[Math.max(0, column)]!)))
    handle.title = 'Arrastrá para ajustar el ancho de todos los días'
    handle.onpointerdown = event => {
      if (event.button !== 0 || !canInteract()) return
      event.preventDefault(); event.stopPropagation()
      start(beginColumnResize(event, host, object, column, doc, finish))
    }
    handle.ondblclick = event => { event.preventDefault(); event.stopPropagation() }
    handle.onkeydown = event => {
      if (!['ArrowLeft', 'ArrowRight'].includes(event.key) || !canInteract()) return
      event.preventDefault(); event.stopPropagation()
      const widths = resizedColumns(calendar, width, Math.max(0, column), (event.key === 'ArrowRight' ? 1 : -1) * (leftEdge ? -1 : 1) * (event.shiftKey ? 20 : 5))
      const shift = leftEdge ? width - 135 - widths.reduce((sum, value) => sum + value, 0) : 0
      const angle = (Number(host.dataset.layoutRotation) || 0) * Math.PI / 180
      commitColumnWidths(doc, object.id, widths, leftEdge ? { x: object.x + shift * Math.cos(angle), y: object.y + shift * Math.sin(angle) } : undefined)
      finish()
      host.querySelector<HTMLElement>(`[data-column="${column}"]`)?.focus()
    }
    host.append(handle)
  }
}

/** Reconcile weekly segments after scheduling changes, preserving the task's editable styles. */
export function ensureCalendarTextBlocks(doc: Y.Doc) {
  const objects = objectsMap(doc)
  for (const [id, map] of [...objects]) {
    const host = readObject(map)
    if (host?.type !== 'text' || host.study?.kind !== 'calendar') continue
    const stored = host.study.calendar as StudyCalendar
    const calendar = withCalendarGroups(stored, id)
    const positions = taskPlacements(host, calendar.startDate)
    const obsolete: string[] = []
    const tasks = calendar.tasks.map(task => {
      const previous = task.blockIds?.map(textId => objects.get(textId)).find(Boolean)
      const template = previous ? readObject(previous) : null
      const appearance: Partial<TextObject> = {}
      for (const key of GROUP_APPEARANCE) {
        const value = task.appearance && key in task.appearance ? task.appearance[key] : template?.type === 'text' ? template[key] : undefined
        if (value !== undefined) (appearance as Record<string, unknown>)[key] = value === null ? undefined : value
      }
      const ids: string[] = []
      for (const week of calendarWeeks(calendar, calendar.startDate)) {
        const textId = blockId(id, task.id, week), position = positions.get(textId)
        if (!position) continue
        ids.push(textId)
        if (!objects.has(textId)) addText(doc, {
          ...(template?.type === 'text' ? template : {}),
          id: textId, type: 'text', ...position, shape: 'rectangle', borderStyle: 'none', ...appearance, bg: task.color,
          runs: template?.type === 'text' ? template.runs : [{ text: task.title, ...(task.bold ? { bold: true } : {}), ...(task.italic ? { italic: true } : {}) }], fontFamily: task.fontFamily || 'Arial', fontSize: task.fontSize || 20,
          align: 'center', authorId: host.authorId,
          study: { ...(template?.type === 'text' ? template.study : {}), kind: 'calendar-task', calendarId: id, taskId: task.id, calendarWeek: week },
        })
      }
      obsolete.push(...(task.blockIds || []).filter(textId => !ids.includes(textId)))
      return same(task.blockIds, ids) ? task : { ...task, blockIds: ids }
    })
    if (!same(tasks, stored.tasks)) map.set('study', { ...host.study, calendar: { ...calendar, tasks } })
    if (obsolete.length) deleteObjects(doc, obsolete)
  }
}

/** Reflow is stored alongside the originating edit and participates in its single undo step. */
export function reflowCalendarTextBlocks(doc: Y.Doc) {
  const objects = objectsMap(doc)
  for (const map of objects.values()) {
    const host = readObject(map)
    if (host?.type !== 'text' || host.study?.kind !== 'calendar') continue
    if ((host.width || 1031) < 387) { host.width = 387; map.set('width', host.width) }
    const positions = taskPlacements(host)
    for (const [id, position] of positions) {
      const block = objects.get(id), link = block?.get('study') as CalendarBlock | undefined
      if (!block || link?.kind !== 'calendar-task') continue
      const reference = (host.study.calendar as StudyCalendar).tasks.find(task => task.id === link.taskId)?.pdfReference
      if (!same((link as CalendarBlock & { reference?: unknown }).reference, reference)) block.set('study', { ...link, reference })
      const desired = { ...position, x: position.x + (link.offsetX || 0), y: position.y + (link.offsetY || 0),
        width: link.manualWidth ?? position.width, height: link.manualHeight ?? position.height }
      for (const [key, value] of Object.entries(desired)) if (Math.abs(Number(block.get(key)) - value) > .01) block.set(key, value)
    }
  }
}

export function calendarTextVisible(doc: Y.Doc, object: { id: string; study?: TextObject['study'] }, today = localCalendarDate()) {
  if (object.study?.kind !== 'calendar-task') return true
  const link = object.study as CalendarBlock, host = objectsMap(doc).get(link.calendarId)
  const study = host?.get('study') as TextObject['study']
  return study?.kind === 'calendar' && study.calendar.tasks.some((task: StudyCalendar['tasks'][number]) => task.blockIds?.includes(object.id)) &&
    calendarWeeks(study.calendar, today).includes(link.calendarWeek)
}

export function calendarTaskContext(doc: Y.Doc, textId: string) {
  const objects = objectsMap(doc), block = objects.get(textId), link = block?.get('study') as CalendarBlock | undefined
  const map = link?.kind === 'calendar-task' ? objects.get(link.calendarId) : undefined
  const host = map ? readObject(map) : null
  if (!block || host?.type !== 'text' || host.study?.kind !== 'calendar') return null
  const calendar = host.study.calendar as StudyCalendar, task = calendar.tasks.find(task => task.id === link!.taskId)
  return task ? { host, calendar, task, map: map!, block, link: link! } : null
}

export function commitCalendarManualTask(doc: Y.Doc, calendarId: string, date: string, title: string) {
  const map = objectsMap(doc).get(calendarId), host = map ? readObject(map) : null
  const name = title.trim()
  if (!map || host?.type !== 'text' || host.study?.kind !== 'calendar' || host.locked || !name || !validCalendarDate(date)) return
  const calendar = host.study.calendar as StudyCalendar
  if (date < calendar.startDate || date > calendar.endDate) return
  const id = crypto.randomUUID()
  doc.transact(() => {
    map.set('study', { ...host.study, calendar: { ...calendar, tasks: [...calendar.tasks,
      { id, insertionId: id, manual: true, title: name, startDate: date, duration: 1, color: nextCalendarInsertionColor(calendar) }] } })
    ensureCalendarTextBlocks(doc); reflowCalendarTextBlocks(doc)
  })
  return id
}

export function addCalendarEntryHandlers(host: HTMLElement, object: TextObject, canInteract: () => boolean, edit: (date: string) => void) {
  if (object.locked) return
  for (const entry of host.querySelectorAll<HTMLElement>('[data-calendar-entry]')) {
    const date = entry.dataset.calendarEntry!
    entry.tabIndex = 0; entry.setAttribute('role', 'button'); entry.setAttribute('aria-label', `Agregar tarea el ${date}`)
    entry.title = 'Doble clic para escribir una tarea'
    entry.onpointerdown = event => { if (canInteract()) event.stopPropagation() }
    entry.ondblclick = event => {
      if (!canInteract()) return
      event.preventDefault(); event.stopPropagation(); edit(date)
    }
    entry.onkeydown = event => {
      if (!canInteract() || !['Enter', 'F2'].includes(event.key)) return
      event.preventDefault(); event.stopPropagation(); edit(date)
    }
  }
}

export function showCalendarManualTaskInput(entry: HTMLElement, doc: Y.Doc, calendarId: string, date: string, finish: () => void): () => void {
  const input = element('input', 'study-calendar-entry-input')
  input.type = 'text'; input.placeholder = 'Nueva tarea'; input.setAttribute('aria-label', `Nueva tarea el ${date}`)
  let closed = false
  const close = (commit: boolean) => {
    if (closed) return
    closed = true
    if (commit) commitCalendarManualTask(doc, calendarId, date, input.value)
    input.remove(); delete entry.dataset.editing; finish()
  }
  entry.dataset.editing = 'true'; entry.replaceChildren(input)
  input.onpointerdown = event => event.stopPropagation(); input.ondblclick = event => event.stopPropagation()
  input.onkeydown = event => {
    event.stopPropagation()
    if (event.key === 'Enter') { event.preventDefault(); close(true) }
    if (event.key === 'Escape') { event.preventDefault(); close(false) }
  }
  input.onblur = () => close(true)
  input.focus({ preventScroll: true })
  return () => close(false)
}

export function calendarTaskSelection(doc: Y.Doc, calendarId: string, taskId: string): string | undefined {
  const study = objectsMap(doc).get(calendarId)?.get('study') as { calendar?: StudyCalendar } | undefined
  const task = study?.calendar?.tasks.find(task => task.id === taskId)
  return task?.blockIds?.find(id => {
    const map = objectsMap(doc).get(id), object = map ? readObject(map) : null
    return object && calendarTextVisible(doc, object)
  })
}

export function calendarSelectionAfterDelete(doc: Y.Doc, ids: string[]) {
  if (ids.length !== 1) return null
  const context = calendarTaskContext(doc, ids[0]!)
  if (!context?.task.insertionId) return null
  const index = context.calendar.tasks.findIndex(task => task.id === context.task.id)
  const next = context.calendar.tasks.slice(index + 1).find(task => task.insertionId === context.task.insertionId)
  return next ? { calendarId: context.host.id, taskId: next.id } : null
}

export function commitCalendarTaskDuration(doc: Y.Doc, textId: string, duration: number) {
  const context = calendarTaskContext(doc, textId)
  if (!context || context.host.locked || context.block.get('locked')) return
  const calendar = retimeCalendarTask(context.calendar, context.task.id, duration)
  if (calendar !== context.calendar) doc.transact(() => {
    context.map.set('study', { ...context.host.study, calendar })
    ensureCalendarTextBlocks(doc); reflowCalendarTextBlocks(doc)
  })
  return calendarTaskSelection(doc, context.host.id, context.task.id)
}

export function commitCalendarGroupDuration(doc: Y.Doc, textId: string, duration: number) {
  const context = calendarTaskContext(doc, textId)
  if (!context || context.host.locked || context.block.get('locked')) return
  const original = withCalendarGroups(context.calendar, context.host.id)
  const calendar = retimeCalendarGroup(original, context.task.id, duration)
  if (calendar !== original) doc.transact(() => {
    context.map.set('study', { ...context.host.study, calendar })
    ensureCalendarTextBlocks(doc); reflowCalendarTextBlocks(doc)
  })
  return calendarTaskSelection(doc, context.host.id, context.task.id)
}

export function previewCalendarGroupMove(doc: Y.Doc, textId: string, date: string, host: HTMLElement) {
  const context = calendarTaskContext(doc, textId)
  if (!context || context.host.locked || context.block.get('locked')) return null
  const calendar = moveCalendarGroup(withCalendarGroups(context.calendar, context.host.id), context.task.id, date)
  for (const block of host.parentElement?.querySelectorAll<HTMLElement>('[data-calendar-task]') || []) {
    const link = objectsMap(doc).get(block.dataset.id!)?.get('study') as CalendarBlock | undefined
    if (link?.calendarId === context.host.id) block.style.display = 'none'
  }
  paintCalendar(host, { ...calendar, tasks: calendar.tasks.map(({ blockIds, ...task }) => task) }, context.host.width)
  host.querySelectorAll<HTMLElement>('.study-calendar-task').forEach(block => {
    if (block.dataset.taskId === context.task.id) block.classList.add('calendar-moving-task')
  })
  return calendar
}

export function commitCalendarGroupMove(doc: Y.Doc, textId: string, date: string) {
  const context = calendarTaskContext(doc, textId)
  if (!context || context.host.locked || context.block.get('locked')) return
  const original = withCalendarGroups(context.calendar, context.host.id)
  const group = original.tasks.find(task => task.id === context.task.id)!.insertionId
  const calendar = moveCalendarGroup(original, context.task.id, date)
  if (calendar !== original) doc.transact(() => {
    context.map.set('study', { ...context.host.study, calendar })
    for (const task of calendar.tasks) if (task.id === context.task.id || task.insertionId === group) {
      for (const id of task.blockIds || []) {
        const block = objectsMap(doc).get(id), link = block?.get('study') as CalendarBlock | undefined
        if (block && link) block.set('study', { ...link, offsetX: 0, offsetY: 0 })
      }
    }
    ensureCalendarTextBlocks(doc); reflowCalendarTextBlocks(doc)
  })
  return calendarTaskSelection(doc, context.host.id, context.task.id)
}

/** A selected task's right handle changes scheduled days, with an immediate visual reflow. */
export function beginCalendarTaskDurationResize(event: PointerEvent, host: HTMLElement, doc: Y.Doc, textId: string,
  finish: () => void, report: (days: number) => void): () => void {
  const context = calendarTaskContext(doc, textId)
  if (!context || context.host.locked || context.block.get('locked')) return () => {}
  const pointer = event.pointerId, startX = event.clientX, startY = event.clientY
  const scale = Number(host.dataset.layoutScale) || 1, width = context.host.width || 1031
  const average = (width - 135) / 7
  let desired = context.task.duration, closed = false
  const move = (next: PointerEvent) => {
    if (next.pointerId !== pointer) return
    next.preventDefault(); next.stopPropagation()
    if (!host.isConnected) { close(false); return }
    if (Math.hypot(next.clientX - startX, next.clientY - startY) < 2) return
    let date: string | undefined
    for (const cell of host.querySelectorAll<HTMLElement>('.study-calendar-day[data-in-range="true"]')) {
      const rect = cell.getBoundingClientRect()
      if (next.clientX - 1 >= rect.left && next.clientX - 1 < rect.right && next.clientY >= rect.top && next.clientY < rect.bottom) { date = cell.dataset.calendarDate; break }
    }
    const wanted = date ? calendarDayDistance(context.task.startDate, date) + 1
      : context.task.duration + Math.round((next.clientX - startX) / scale / average)
    const calendar = retimeCalendarTask(context.calendar, context.task.id, wanted)
    desired = calendar.tasks.find(task => task.id === context.task.id)!.duration
    // Weekly segments can appear or disappear during the gesture; use temporary labels until release.
    for (const block of host.parentElement?.querySelectorAll<HTMLElement>('[data-calendar-task]') || []) {
      const link = objectsMap(doc).get(block.dataset.id!)?.get('study') as CalendarBlock | undefined
      if (link?.calendarId === context.host.id) block.style.display = 'none'
    }
    paintCalendar(host, { ...calendar, tasks: calendar.tasks.map(({ blockIds, ...task }) => task) }, width)
    report(desired)
  }
  const close = (commit: boolean) => {
    if (closed) return
    closed = true
    window.removeEventListener('pointermove', move, true); window.removeEventListener('pointerup', up, true)
    window.removeEventListener('pointercancel', cancel, true); window.removeEventListener('keydown', key, true); window.removeEventListener('blur', cancel)
    if (commit) commitCalendarTaskDuration(doc, textId, desired)
    finish()
  }
  const up = (next: PointerEvent) => { if (next.pointerId === pointer) { move(next); next.stopPropagation(); close(true) } }
  const cancel = () => close(false)
  const key = (next: KeyboardEvent) => { if (next.key === 'Escape') { next.preventDefault(); next.stopImmediatePropagation(); cancel() } }
  window.addEventListener('pointermove', move, true); window.addEventListener('pointerup', up, true)
  window.addEventListener('pointercancel', cancel, true); window.addEventListener('keydown', key, true); window.addEventListener('blur', cancel)
  return cancel
}

export function showCalendarDayColors(doc: Y.Doc, calendarId: string, weekday: number, x: number, y: number): () => void {
  const pop = element('div', 'ctb-pop ctb-color-pop study-calendar-day-colors')
  pop.setAttribute('role', 'dialog'); pop.setAttribute('aria-label', `Color de ${CALENDAR_WEEKDAYS[weekday]}`)
  pop.append(element('div', 'study-calendar-color-title', `Fondo de ${CALENDAR_WEEKDAYS[weekday]}`))
  const grid = element('div', 'swatches')
  const apply = (color: string) => {
    const map = objectsMap(doc).get(calendarId), study = map?.get('study') as { kind?: string; calendar?: StudyCalendar } | undefined
    if (!map || map.get('locked') || study?.kind !== 'calendar' || !study.calendar) return
    const colors = [...study.calendar.weekdayColors]; colors[weekday] = color
    map.set('study', { ...study, calendar: { ...study.calendar, weekdayColors: colors } })
  }
  const close = () => { pop.remove(); document.removeEventListener('pointerdown', outside, true); document.removeEventListener('keydown', key, true) }
  const outside = (event: PointerEvent) => { if (!pop.contains(event.target as Node)) close() }
  const key = (event: KeyboardEvent) => { if (event.key === 'Escape') { event.preventDefault(); event.stopImmediatePropagation(); close() } }
  const colors = [...new Set(['#61d36b', '#dfccfc', '#f9bfeb', '#ffe1c5', '#fac6c2', '#b3b3b3', '#747474', '#deebff', '#d5f1df', '#fff1b8', '#cff1ef', ...SWATCHES])]
  for (const color of colors) {
    const swatch = button('', () => { apply(color); close() }); swatch.className = 'sw'
    swatch.style.setProperty('--sw', color); swatch.setAttribute('aria-label', `Usar ${color}`); grid.append(swatch)
  }
  const custom = element('input'); custom.type = 'color'; custom.setAttribute('aria-label', 'Color personalizado del día')
  const study = objectsMap(doc).get(calendarId)?.get('study') as { calendar?: StudyCalendar } | undefined
  custom.value = study?.calendar?.weekdayColors[weekday] || '#ffffff'
  custom.oninput = custom.onchange = () => apply(custom.value)
  pop.append(grid, custom); pop.onpointerdown = event => event.stopPropagation(); pop.onkeydown = event => event.stopPropagation()
  document.body.append(pop)
  pop.style.left = `${Math.max(8, Math.min(x, window.innerWidth - pop.offsetWidth - 8))}px`
  pop.style.top = `${Math.max(8, Math.min(y + 8, window.innerHeight - pop.offsetHeight - 8))}px`
  document.addEventListener('pointerdown', outside, true); document.addEventListener('keydown', key, true)
  grid.querySelector('button')?.focus({ preventScroll: true })
  return close
}

export function synchronizeCalendarTextBlocks(doc: Y.Doc, events: Y.YEvent<Y.Map<unknown>>[], origin: unknown) {
  const objects = objectsMap(doc), deleted = new Set<string>(), affected = new Set<string>(), fields = new Map<string, Set<string>>()
  for (const event of events) {
    if (event.path.length) { const id = String(event.path[0]); fields.set(id, new Set(event.changes.keys.keys())); affected.add(id) }
    else for (const [id, change] of event.changes.keys) { affected.add(id); if (change.action === 'delete') deleted.add(id) }
  }
  const directlyChanged = [...affected].some(id => ['calendar', 'calendar-task'].includes(String((objects.get(id)?.get('study') as TextObject['study'])?.kind)))
  const relatedDeletion = deleted.size > 0 && [...objects.values()].some(map => {
    const study = map.get('study') as TextObject['study']
    return study?.kind === 'calendar-task' ? deleted.has(study.calendarId) : study?.kind === 'calendar' &&
      (study.calendar as StudyCalendar).tasks.some(task => task.blockIds?.some(id => deleted.has(id)))
  })
  if (!directlyChanged && !relatedDeletion) return
  doc.transact(() => {
    // Deleting the calendar also deletes its native task objects.
    const orphans = [...objects].filter(([, map]) => {
      const study = map.get('study') as CalendarBlock | undefined
      return study?.kind === 'calendar-task' && deleted.has(study.calendarId)
    }).map(([id]) => id)
    if (orphans.length) deleteObjects(doc, orphans)
    for (const [id, map] of [...objects]) {
      const host = readObject(map)
      if (host?.type !== 'text' || host.study?.kind !== 'calendar') continue
      const original = host.study.calendar as StudyCalendar
      const removed = new Set(original.tasks.filter(task => task.blockIds?.some(textId => deleted.has(textId))).map(task => task.id))
      const calendar = removeCalendarTasks(withCalendarGroups(original, id), removed)
      const previousPositions = fields.has(id) ? new Map() : taskPlacements(host)
      const arrangements = fields.has(id) ? [] : calendar.tasks.flatMap(task => (task.blockIds || []).flatMap(textId => {
        const changed = fields.get(textId), block = objects.get(textId)
        if (!block || !changed || changed.has('runs') || !['x', 'y', 'width', 'height'].some(key => changed.has(key))) return []
        const link = block.get('study') as CalendarBlock, base = previousPositions.get(textId)
        const resizedWidth = changed.has('width') && Math.abs(Number(block.get('width')) - (link.manualWidth ?? base?.width ?? 0)) > .01
        const resizedHeight = changed.has('height') && Math.abs(Number(block.get('height')) - (link.manualHeight ?? base?.height ?? 0)) > .01
        return [{ textId, x: Number(block.get('x')), y: Number(block.get('y')), width: resizedWidth ? Math.max(32, Number(block.get('width'))) : undefined,
          height: resizedHeight ? Math.max(16, Number(block.get('height'))) : undefined }]
      }))
      for (const task of original.tasks) if (removed.has(task.id)) deleteObjects(doc, task.blockIds || [])
      const groupColors = new Map<string, string>()
      const groupAppearance = new Map<string, NonNullable<StudyCalendar['tasks'][number]['appearance']>>()
      for (const task of calendar.tasks) if (task.insertionId) {
        const edited = task.blockIds?.find(textId => fields.get(textId)?.has('bg'))
        const color = edited ? objects.get(edited)?.get('bg') : undefined
        if (typeof color === 'string') groupColors.set(task.insertionId, color)
        for (const textId of task.blockIds || []) {
          const changed = fields.get(textId), block = objects.get(textId)
          if (!changed || !block) continue
          for (const key of GROUP_APPEARANCE) if (changed.has(key) || changed.has('shape') && (key === 'shapeSvg' || key === 'shapeViewBox')) {
            const patch = groupAppearance.get(task.insertionId) || {}
            patch[key] = block.has(key) ? String(block.get(key)) : null
            groupAppearance.set(task.insertionId, patch)
          }
        }
      }
      const tasks = calendar.tasks.flatMap(task => {
        const edited = task.blockIds?.find(textId => fields.get(textId)?.size)
        const block = edited ? objects.get(edited) : undefined, changed = edited ? fields.get(edited)! : new Set<string>()
        if (!block) return [task]
        const styleFields = ['runs', 'fontSize', 'fontFamily', 'align', 'bg', ...GROUP_APPEARANCE]
        if (styleFields.some(key => changed.has(key))) {
          for (const textId of task.blockIds || []) {
            const sibling = objects.get(textId)
            if (!sibling || sibling === block) continue
            for (const key of styleFields) if (changed.has(key) && !same(sibling.get(key), block.get(key))) {
              if (block.has(key)) sibling.set(key, block.get(key)); else sibling.delete(key)
            }
          }
          const runs = block.get('runs') as TextObject['runs']
          task = { ...task, title: runs.map(run => run.text).join(''), color: String(block.get('bg') || task.color),
            fontSize: Number(block.get('fontSize')) * Math.max(1, ...runs.map(run => run.fontScale || 1)),
            fontFamily: String(block.get('fontFamily')), bold: runs.some(run => run.bold), italic: runs.some(run => run.italic) }
        }
        const resized = arrangements.find(item => item.textId === edited)
        if (resized?.height !== undefined) task = { ...task, minimumHeight: resized.height }
        return [task]
      }).map(task => {
        const color = task.insertionId ? groupColors.get(task.insertionId) : undefined
        const appearance = task.insertionId ? groupAppearance.get(task.insertionId) : undefined
        if (!color && !appearance) return task
        for (const textId of task.blockIds || []) {
          const block = objects.get(textId)
          if (block && color && block.get('bg') !== color) block.set('bg', color)
          if (block && appearance) for (const key of GROUP_APPEARANCE) if (key in appearance) {
            const value = appearance[key]
            if (value === null) block.delete(key)
            else if (block.get(key) !== value) block.set(key, value)
          }
        }
        return { ...task, ...(color ? { color } : {}), ...(appearance ? { appearance: { ...task.appearance, ...appearance } } : {}) }
      })
      if (!same(tasks, original.tasks)) map.set('study', { ...host.study, calendar: { ...calendar, tasks } })
      if (arrangements.length) {
        const updated = readObject(map) as TextObject, positions = taskPlacements(updated)
        for (const desired of arrangements) {
          const block = objects.get(desired.textId), base = positions.get(desired.textId)
          if (!block || !base) continue
          const link = block.get('study') as CalendarBlock
          block.set('study', { ...link, offsetX: desired.x - base.x, offsetY: desired.y - base.y,
            ...(desired.width !== undefined ? { manualWidth: desired.width } : {}), ...(desired.height !== undefined ? { manualHeight: desired.height } : {}) })
        }
      }
    }
    ensureCalendarTextBlocks(doc)
    reflowCalendarTextBlocks(doc)
  }, origin)
}

/** Atomic scheduling: source removal and every assignment belong to one undo step. */
export function commitCalendarDrop(doc: Y.Doc, sourceId: string, calendarId: string, date: string, duration: CalendarDuration) {
  const objects = objectsMap(doc), source = objects.get(sourceId), target = objects.get(calendarId)
  const study = target?.get('study') as { kind?: string; calendar?: StudyCalendar } | undefined
  if (!source || source.get('locked') || source.get('type') !== 'text' || source.get('study') || target?.get('locked') || study?.kind !== 'calendar' || !study.calendar) return
  const runs = source.get('runs') as TextObject['runs']
  const result = distributeCalendarText(study.calendar, runs.map(run => run.text).join(''), date, duration, () => crypto.randomUUID())
  if (!result.tasks.length) return result
  const insertionId = crypto.randomUUID()
  result.tasks = result.tasks.map(task => ({ ...task, insertionId }))
  doc.transact(() => {
    target!.set('study', { ...study, calendar: { ...study.calendar!, tasks: [...study.calendar!.tasks, ...result.tasks] } })
    ensureCalendarTextBlocks(doc)
    reflowCalendarTextBlocks(doc)
    if (result.remaining.length) source.set('runs', [{ text: result.remaining.join('\n') }])
    else deleteObject(doc, sourceId)
  })
  return result
}

export function calendarNotice(message: string) {
  const notice = element('div', 'study-calendar-notice', message); notice.setAttribute('role', 'alert')
  notice.append(button('Cerrar', () => notice.remove())); document.body.append(notice)
}
