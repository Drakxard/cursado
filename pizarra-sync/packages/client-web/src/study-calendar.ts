import type * as Y from 'yjs'
import { objectsMap, addText, deleteObject, deleteObjects, readObject, type TextObject } from '@komuboard/shared'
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

export function calendarTextLayout(calendar: StudyCalendar, width = 1031, today = localCalendarDate()) {
  const cellWidth = Math.max(36, (width - 135) / 7)
  const weeks = calendarWeeks(calendar, today)
  const weekSegments = weeks.map(monday => calendarSegments(calendar, monday))
  // Batch DOM measurements so wrapping matches the actual task font and borders exactly.
  // The host may not be mounted yet, so use an off-screen measurement container.
  const measure = element('div', 'study-calendar')
  Object.assign(measure.style, { position: 'fixed', left: '-100000px', top: '0', visibility: 'hidden' })
  let laneHeight = 44, maxLanes = 1
  const probes: HTMLElement[] = []
  for (const segments of weekSegments) for (const segment of segments) {
    const probe = element('div', 'komu-text shape', segment.task.title)
    probe.style.width = `${Math.max(32, cellWidth * segment.span - 4)}px`
    Object.assign(probe.style, {
      fontSize: `${segment.task.fontSize || 20}px`, fontFamily: segment.task.fontFamily || 'Arial',
      fontWeight: segment.task.bold ? '700' : '400', fontStyle: segment.task.italic ? 'italic' : 'normal',
      whiteSpace: 'pre-wrap', borderStyle: 'none', minHeight: `${segment.task.minimumHeight || 0}px`,
    })
    measure.append(probe); probes.push(probe)
    maxLanes = Math.max(maxLanes, segment.lane + 1)
  }
  if (probes.length) {
    document.body.append(measure)
    for (const probe of probes) laneHeight = Math.max(laneHeight, Math.ceil(probe.getBoundingClientRect().height))
    measure.remove()
  }
  const rowHeight = Math.max(156, 36 + laneHeight * maxLanes + 14)
  return { weeks, weekSegments, rowHeight, laneHeight, maxLanes, cellWidth }
}

/** All layout is in world units. Native task objects use exactly the same grid. */
export function paintCalendar(host: HTMLElement, calendar: StudyCalendar, width = 1031, today = localCalendarDate(), edit?: (weekday: number) => void) {
  host.replaceChildren(); host.classList.add('study-calendar'); host.style.width = `${width}px`
  host.dataset.calendarWidth = String(width); host.dataset.calendarToday = today
  const gutter = 135
  const heading = element('div', 'study-calendar-heading')
  heading.style.marginLeft = `${gutter}px`
  CALENDAR_WEEKDAYS.forEach((day, i) => {
    const title = edit ? button(day, () => edit(i)) : element('span', '', day)
    title.style.backgroundColor = calendar.weekdayColors[i]!
    if (edit) title.setAttribute('aria-label', `Cambiar color de ${day}`)
    heading.append(title)
  })
  host.append(heading)
  const { weeks, weekSegments, rowHeight, laneHeight, maxLanes } = calendarTextLayout(calendar, width, today)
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
      if (task.blockIds) continue // native board objects paint these labels, including their editor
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

type CalendarBlock = { kind: 'calendar-task'; calendarId: string; taskId: string; calendarWeek: string; offsetX?: number; offsetY?: number }
const blockId = (calendarId: string, taskId: string, week: string) => `calendar-text:${calendarId}:${taskId}:${week}`
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

function taskPlacements(host: TextObject, today = localCalendarDate()) {
  const calendar = host.study!.calendar as StudyCalendar
  const { weeks, weekSegments, rowHeight, laneHeight, maxLanes, cellWidth } = calendarTextLayout(calendar, host.width, today)
  const positions = new Map<string, { x: number; y: number; width: number; height: number }>()
  weeks.forEach((week, index) => {
    for (const { task, column, span, lane } of weekSegments[index]!) positions.set(blockId(host.id, task.id, week), {
      x: host.x + 135 + cellWidth * column + 2,
      y: host.y + 52 + index * rowHeight + 36 + (rowHeight - 36 - maxLanes * laneHeight) / 2 + lane * laneHeight,
      width: cellWidth * span - 4, height: laneHeight,
    })
  })
  return positions
}

/** Upgrade legacy labels once; every visible segment is a normal editable TextObject. */
export function ensureCalendarTextBlocks(doc: Y.Doc) {
  const objects = objectsMap(doc)
  for (const [id, map] of [...objects]) {
    const host = readObject(map)
    if (host?.type !== 'text' || host.study?.kind !== 'calendar') continue
    const calendar = host.study.calendar as StudyCalendar
    if (!calendar.tasks.some(task => !task.blockIds)) continue
    const positions = taskPlacements(host, calendar.startDate)
    const tasks = calendar.tasks.map(task => {
      if (task.blockIds) return task
      const ids: string[] = []
      for (const week of calendarWeeks(calendar, calendar.startDate)) {
        const textId = blockId(id, task.id, week), position = positions.get(textId)
        if (!position) continue
        ids.push(textId)
        if (!objects.has(textId)) addText(doc, {
          id: textId, type: 'text', ...position, shape: 'rectangle', borderStyle: 'none', bg: task.color,
          runs: [{ text: task.title, ...(task.bold ? { bold: true } : {}), ...(task.italic ? { italic: true } : {}) }], fontFamily: task.fontFamily || 'Arial', fontSize: task.fontSize || 20,
          align: 'center', authorId: host.authorId,
          study: { kind: 'calendar-task', calendarId: id, taskId: task.id, calendarWeek: week },
        })
      }
      return { ...task, blockIds: ids }
    })
    map.set('study', { ...host.study, calendar: { ...calendar, tasks } })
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
      const desired = { ...position, x: position.x + (link.offsetX || 0), y: position.y + (link.offsetY || 0) }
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
      const calendar = host.study.calendar as StudyCalendar, positions = taskPlacements(host)
      const tasks = calendar.tasks.flatMap(task => {
        if (task.blockIds?.some(textId => deleted.has(textId))) {
          deleteObjects(doc, task.blockIds); return []
        }
        const edited = task.blockIds?.find(textId => fields.get(textId)?.size)
        const block = edited ? objects.get(edited) : undefined, changed = edited ? fields.get(edited)! : new Set<string>()
        if (!block) return [task]
        if (changed.has('width') && !changed.has('runs') && !fields.has(id)) {
          const link = block.get('study') as CalendarBlock
          const span = calendarSegments(calendar, link.calendarWeek).find(segment => segment.task.id === task.id)?.span
          if (span) {
            const width = Math.max(387, 135 + (Math.max(32, Number(block.get('width'))) + 4) / span * 7)
            if (Math.abs(Number(map.get('width')) - width) > .01) map.set('width', width)
          }
        }
        const styleFields = ['runs', 'fontSize', 'fontFamily', 'align', 'bg', 'borderStyle', 'borderColor', 'shape']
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
        } else if ((changed.has('x') || changed.has('y')) && !changed.has('width') && !changed.has('height') && !fields.has(id)) {
          // Explicit dragging stays possible; retain its offset when the calendar moves or reflows.
          const position = positions.get(edited!), link = block.get('study') as CalendarBlock
          if (position) block.set('study', { ...link, offsetX: Number(block.get('x')) - position.x, offsetY: Number(block.get('y')) - position.y })
        }
        if (changed.has('height') && !changed.has('runs')) task = { ...task, minimumHeight: Number(block.get('height')) }
        return [task]
      })
      if (!same(tasks, calendar.tasks)) map.set('study', { ...host.study, calendar: { ...calendar, tasks } })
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
  const result = distributeCalendarText(study.calendar, runs.map(run => run.text).join(''), date, duration, () => crypto.randomUUID(), String(source.get('bg') || '#deebff'))
  if (!result.tasks.length) return result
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
