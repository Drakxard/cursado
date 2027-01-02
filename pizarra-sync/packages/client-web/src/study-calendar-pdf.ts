import type * as Y from 'yjs'
import { objectsMap } from '@komuboard/shared'
import { boardPdfReference, type BoardPdfReference } from '../../../../lib/board-library-contract'
import type { StudyAttachment } from '../../../../lib/study-board-migration'
import type { StudyCalendar } from '../../../../lib/study-calendar'
import { validCalendarDate } from '../../../../lib/study-calendar'
import { calendarTaskContext } from './study-calendar'

export type CalendarPdfTarget = { calendarId: string; taskId?: string; date?: string }

export function calendarPdfReference(doc: Y.Doc, target: CalendarPdfTarget) {
  const study = objectsMap(doc).get(target.calendarId)?.get('study') as StudyAttachment | undefined
  const calendar = study?.kind === 'calendar' ? study.calendar : undefined
  return boardPdfReference(target.taskId ? calendar?.tasks.find(task => task.id === target.taskId)?.pdfReference : calendar?.dayPdfs?.[target.date || ''])
}

export function attachCalendarPdf(doc: Y.Doc, target: CalendarPdfTarget, value: BoardPdfReference) {
  const reference = boardPdfReference(value), map = objectsMap(doc).get(target.calendarId)
  const study = map?.get('study') as StudyAttachment | undefined
  if (!reference || !map || map.get('locked') === true || study?.kind !== 'calendar' || !study.calendar) return false
  const calendar = study.calendar
  let next: StudyCalendar
  if (target.taskId) {
    const task = calendar.tasks.find(task => task.id === target.taskId)
    if (!task || task.blockIds?.some(id => objectsMap(doc).get(id)?.get('locked') === true)) return false
    next = { ...calendar, tasks: calendar.tasks.map(task => task.id === target.taskId ? { ...task, pdfReference: reference } : task) }
  } else {
    if (!target.date || !validCalendarDate(target.date) || target.date < calendar.startDate || target.date > calendar.endDate) return false
    next = { ...calendar, dayPdfs: { ...calendar.dayPdfs, [target.date]: reference } }
  }
  doc.transact(() => map.set('study', { ...study, calendar: next }))
  return true
}

export function calendarPdfTargetAt(doc: Y.Doc, hitId: string | undefined | null, x: number, y: number): CalendarPdfTarget | null {
  const context = hitId ? calendarTaskContext(doc, hitId) : null
  if (context) return { calendarId: context.host.id, taskId: context.task.id }
  if (hitId && (objectsMap(doc).get(hitId)?.get('study') as StudyAttachment | undefined)?.kind !== 'calendar') return null
  // Calendar backgrounds do not receive pointer events; use their painted bounds.
  for (const cell of document.querySelectorAll<HTMLElement>('[data-study="calendar"] [data-calendar-date]')) {
    const rect = cell.getBoundingClientRect()
    if (x < rect.left || x >= rect.right || y < rect.top || y >= rect.bottom || cell.dataset.inRange !== 'true') continue
    const host = cell.closest<HTMLElement>('[data-id]')
    if (host && (!hitId || host.dataset.id === hitId)) return { calendarId: host.dataset.id!, date: cell.dataset.calendarDate! }
  }
  return null
}

export function installCalendarPdfClicks(doc: Y.Doc, hitAt: (x: number, y: number) => string | null, open: (reference: BoardPdfReference) => void) {
  const controller = new AbortController(), options = { capture: true, signal: controller.signal }
  const targetAt = (event: MouseEvent) => {
    const id = hitAt(event.clientX, event.clientY)
    return id ? calendarPdfTargetAt(doc, id, event.clientX, event.clientY) : null
  }
  let press: { target: CalendarPdfTarget; x: number; y: number; pointer: number; at: number } | undefined
  document.addEventListener('pointerdown', event => {
    press = undefined
    if (event.button !== 0 || !event.isPrimary || (event.target as Element).closest('button,input,textarea,[contenteditable],.text-bar')) return
    const target = targetAt(event)
    if (target && calendarPdfReference(doc, target)) press = { target, x: event.clientX, y: event.clientY, pointer: event.pointerId, at: Date.now() }
  }, options)
  document.addEventListener('pointermove', event => {
    if (press && (event.pointerId !== press.pointer || Math.hypot(event.clientX - press.x, event.clientY - press.y) > 8)) press = undefined
  }, options)
  document.addEventListener('pointercancel', () => { press = undefined }, options)
  window.addEventListener('blur', () => { press = undefined }, options)
  document.addEventListener('pointerup', event => {
    const previous = press; press = undefined
    if (!previous || event.pointerId !== previous.pointer || Date.now() - previous.at > 500 || Math.hypot(event.clientX - previous.x, event.clientY - previous.y) > 8) return
    const target = targetAt(event)
    if (JSON.stringify(target) !== JSON.stringify(previous.target)) return
    const reference = calendarPdfReference(doc, target!)
    if (reference) open(reference)
  }, options)
  return () => controller.abort()
}
