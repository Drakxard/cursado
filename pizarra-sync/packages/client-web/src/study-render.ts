import type { TextObject } from '@komuboard/shared'
import { paintCalendar } from './study-calendar'
import { createFormulaEvaluator } from '../../../../pizarraproyecto-main/src/formulas_excel'
import { createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { SyncedYouTubePlayer } from '../../../../components/study-youtube-player'
import './study-video.css'
import { importantLinkPresentation, importantTaskSnapshot, importantCountdownStyle, importantLinkDays } from '../../../../lib/important-task-link'

export function paintImportantCountdown(el: HTMLElement, study: any, fallback: string, missing = false) {
  const snapshot = importantTaskSnapshot(study.taskSnapshot)
  const presentation = importantLinkPresentation(snapshot, missing, study.taskId || '', fallback)
  const label = el.querySelector<HTMLElement>('.study-card-label')
  if (label) label.textContent = presentation.label
  el.title = presentation.title
  el.querySelector('button')?.setAttribute('aria-label', presentation.title)
  el.style.background = snapshot ? importantCountdownStyle(importantLinkDays(snapshot.dueDate)).from : '#cbd5e1'
  el.dataset.taskMissing = String(missing)
}

const videoRoots = new WeakMap<HTMLElement, Root>()
export function disposeStudy(element: HTMLElement) {
  videoRoots.get(element)?.unmount(); videoRoots.delete(element)
}

// Study cards remain ordinary engine objects: its selection/transform/undo code is reused.
export function paintStudy(el: HTMLElement, obj: TextObject): boolean {
  const study = obj.study
  if (!study) {
    if (el.dataset.study === 'shortcut') { delete el.dataset.study; el.removeAttribute('title'); el.removeAttribute('aria-label') }
    return false
  }
  el.dataset.study = study.kind
  if (study.kind === 'calendar-task') {
    el.dataset.calendarTask = study.taskId
    el.dataset.calendarPdf = String(!!study.reference)
    el.title = study.reference ? `Abrir ${study.reference.fileName} con un clic` : ''
    return false // the regular board text renderer and editor own this object
  }
  if (study.kind === 'calendar' && study.calendar) {
    disposeStudy(el)
    el.style.background = 'transparent'; el.style.border = '0'; el.style.borderRadius = '0'; el.style.overflow = 'visible'
    paintCalendar(el, study.calendar, obj.width || 1031)
    return true
  }
  if (study.kind === 'file') {
    el.title = 'Un clic para editar el nombre · Doble clic para descargar'
    el.setAttribute('aria-label', obj.runs.map(run => run.text).join(''))
    return false
  }
  if (study.kind === 'pdf' || study.kind === 'board') {
    el.dataset.pinned = String(!!study.pinned)
    el.title = (study.kind === 'pdf' ? 'Clic en el nombre para editar · Clic en el borde para seleccionar' : 'Un clic para editar el nombre') + ' · Doble clic para abrir' + (study.kind === 'pdf' ? ' · Mantener presionado para fijar' : '')
    return false
  }
  el.style.overflow = 'hidden'
  el.style.background = obj.bg || '#eff6ff'
  el.style.color = '#1e293b'
  el.style.border = '1px solid #94a3b8'
  el.style.borderRadius = '10px'
  if (study.kind === 'youtube' && /^[\w-]{11}$/.test(study.videoId)) {
    let root = videoRoots.get(el)
    if (!root) {
      const body = document.createElement('div')
      body.className = 'study-video-body'
      el.replaceChildren(body)
      root = createRoot(body); videoRoots.set(el, root)
    }
    const body = el.firstElementChild as HTMLElement
    body.style.width = `${obj.width || 560}px`
    body.style.height = `${obj.height || 360}px`
    const emit = (detail: Record<string, unknown>) => document.dispatchEvent(new CustomEvent('study-video', { detail: { id: obj.id, ...detail } }))
    const noop = () => {}
    root.render(createElement('div', { className: 'study-video-content' },
      createElement('div', { className: 'study-video-drag', title: 'Arrastrar el video' }, 'Video · Arrastrar para mover'),
      createElement(SyncedYouTubePlayer, {
      item: { id: obj.id, videoId: study.videoId, x: obj.x, y: obj.y, width: obj.width || 560, height: obj.height || 360, start: study.start || 0, ...(study.end !== undefined ? { end: study.end } : {}) },
      signal: study.signal, connected: true, interactionTool: 'pan',
      onBroadcast: (_id, action, position) => emit({ action, position }),
      onRange: (_id, start, end) => emit({ start, end }), onPointer: noop,
      onInkPointerDown: noop, onInkPointerMove: noop, onInkPointerUp: noop, onInkPointerCancel: noop,
      onSelectPointerDown: noop, onSelectPointerMove: noop, onSelectPointerUp: noop,
    })))
    return true
  }
  disposeStudy(el)
  el.replaceChildren()
  if (study.kind === 'review') {
    const button = document.createElement('button')
    button.type = 'button'; button.dataset.studyAction = 'review'; button.className = 'study-review-marker'
    button.setAttribute('aria-label', study.view ? 'Ir al repaso' : 'Guardar vista de repaso')
    button.title = 'Clic: ir al repaso. Mayús + clic: guardar la vista actual.'
    button.style.color = study.view ? '#16a34a' : obj.borderColor || '#202020'
    button.innerHTML = '<svg viewBox="0 0 56 56" aria-hidden="true"><circle cx="28" cy="28" r="25" fill="white" stroke="currentColor" stroke-width="3.5"/><path d="M28 15V30" stroke="currentColor" stroke-width="5" stroke-linecap="round"/><circle cx="28" cy="40" r="2.8" fill="currentColor"/></svg>'
    button.addEventListener('pointerdown', event => event.stopPropagation())
    el.append(button); return true
  }
  if (study.kind === 'important') {
    const button = document.createElement('button')
    button.type = 'button'; button.dataset.studyAction = 'open'; button.className = 'study-countdown'
    button.setAttribute('aria-label', 'Abrir tarea del contador')
    const label = document.createElement('span'); label.className = 'study-card-label'; label.textContent = obj.runs.map(run => run.text).join('')
    button.append(label); button.addEventListener('pointerdown', event => event.stopPropagation()); el.append(button)
    paintImportantCountdown(el, study, obj.runs.map(run => run.text).join(''), el.dataset.taskMissing === 'true')
    return true
  }
  if (study.kind === 'table' && study.table) {
    const table = document.createElement('table')
    table.className = 'study-sheet'
    const caption = table.createCaption(); caption.textContent = study.table.name || 'Tabla'
    const cells = study.table.cells || [], evaluate = createFormulaEvaluator(cells)
    cells.forEach((row: any[], r: number) => {
      const tr = table.insertRow()
      row.forEach((cell: any, c: number) => {
        const td = tr.insertCell(); td.textContent = String(evaluate(r, c)); td.style.backgroundColor = cell.backgroundColor || '#fff'; td.style.color = cell.textColor || '#1f2937'
      })
    })
    el.append(table)
  } else {
    const label = document.createElement('span'); label.textContent = obj.runs.map(run => run.text).join(''); label.className = 'study-card-label'; el.append(label)
  }
  if (['pdf', 'board', 'shortcut'].includes(study.kind)) {
    el.title = study.kind === 'pdf' ? 'Doble toque para abrir ? Mantener presionado para fijar o desfijar' : 'Doble toque para abrir'
    el.setAttribute('aria-label', obj.runs.map(run => run.text).join(''))
    el.dataset.pinned = String(!!study.pinned)
    return true
  }
  const actions = document.createElement('span'); actions.className = 'study-card-actions'
  const action = (label: string, name: string) => {
    const button = document.createElement('button'); button.type = 'button'; button.textContent = label; button.dataset.studyAction = name; button.setAttribute('aria-label', label)
    // Action clicks must not start the canvas's drag gesture or select underlying objects.
    button.addEventListener('pointerdown', event => event.stopPropagation())
    actions.append(button)
  }
  action(study.kind === 'legacy' ? 'Ver original' : study.kind === 'table' ? 'Editar tabla' : 'Abrir', 'open')
  if (study.kind === 'pdf') action(study.pinned ? 'Desfijar PDF' : 'Fijar PDF', 'pin')
  if (study.kind === 'table') el.prepend(actions)
  else el.append(actions)
  return true
}
