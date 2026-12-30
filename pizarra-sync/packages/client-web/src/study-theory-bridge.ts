import * as Y from 'yjs'
import { addObject, objectsMap, BranchIndex, type TextObject } from '@komuboard/shared'
import type { BoardCanvas } from './canvas'
import { theoryBreadthFirst, validateTheoryTree, type TheoryTree } from '../../../../lib/study-theory'
import { validPdfAnchor, type QuestionContext } from '../../../../lib/study-questions'

export function installTheoryBridge(doc: Y.Doc, canvas: BoardCanvas, send: (type: string, data?: Record<string, unknown>) => void,
  session: string, boardId: string) {
  const lifetime = new AbortController(), objects = objectsMap(doc), prepared = doc.getMap<TheoryTree>('study-theory')
  let activeRoot: string | null = null, activeNode: string | null = null, frame = 0, starting = false
  let mode: 'theory' | 'questions' = 'theory', loadingQuestions = false, selecting = false, contextSignature = ''
  const pending = new Set<string>(), switches = new Map<string, HTMLDivElement>(), progress = new Map<string, { remaining: number; total: number }>()
  const layer = document.createElement('div'); layer.className = 'study-theory-switches'; document.body.append(layer)
  const nodes = (root: string) => {
    const index = new BranchIndex(doc)
    const children = new Map([...index.children].map(([id, children]) => [id, [...children].sort((a, b) => Number(objects.get(a)?.get('y') ?? 0) - Number(objects.get(b)?.get('y') ?? 0) || a.localeCompare(b))]))
    return theoryBreadthFirst(root, children).filter(id => objects.has(id))
  }
  const context = (rootId: string): QuestionContext => ({ rootId, nodes: nodes(rootId).map(id => ({ id,
    title: ((objects.get(id)?.get('runs') ?? []) as { text: string }[]).map(r => r.text).join('') || id,
    position: objects.get(id)?.get('branchPdfPosition') as QuestionContext['nodes'][number]['position'],
  })) })
  const update = () => {
    frame = 0
    for (const [id, control] of switches) if (!objects.has(id) || !prepared.has(id)) { control.remove(); switches.delete(id) }
    for (const [id] of prepared) {
      if ((objects.get(id)?.get('study') as any)?.kind !== 'pdf') continue
      let control = switches.get(id)
      if (!control) {
        control = document.createElement('div'); control.className = 'study-theory-control'; control.setAttribute('role', 'group'); control.setAttribute('aria-label', 'Modo de estudio del PDF')
        for (const value of ['off', 'theory', 'questions']) {
          const button = document.createElement('button'); button.type = 'button'; button.dataset.mode = value; button.className = 'study-theory-switch'
          const label = value === 'off' ? 'Off' : value === 'theory' ? '+Teoría' : '+Preguntas'
          button.title = label; button.textContent = label; button.setAttribute('aria-label', label)
          if (value !== 'off') button.setAttribute('role', 'switch')
          button.addEventListener('pointerdown', e => e.stopPropagation())
          button.onclick = () => {
            if (starting) return
            if (value === 'off') { if (activeRoot === id) send(mode === 'questions' ? 'questions-command' : 'theory-command', { command: 'exit' }); return }
            if (activeRoot === id && mode === value) return
            starting = true; schedule()
            if (value === 'questions') send('questions-start', { ...context(id), reference: (objects.get(id)?.get('study') as any)?.reference })
            else send('theory-start', { rootId: id, nodes: nodes(id) })
          }
          control.append(button)
        }
        const counter = document.createElement('span'); counter.className = 'study-question-progress'; counter.setAttribute('role', 'status'); counter.setAttribute('aria-label', 'Preguntas pendientes'); control.append(counter)
        switches.set(id, control); layer.append(control)
      }
      for (const button of control.querySelectorAll('button')) {
        const checked = activeRoot === id && mode === button.dataset.mode
        if (button.dataset.mode !== 'off') button.setAttribute('aria-checked', String(checked))
        else button.setAttribute('aria-pressed', String(activeRoot !== id))
        button.disabled = starting && button.dataset.mode !== 'off'
      }
      const counter = control.querySelector<HTMLElement>('.study-question-progress')!, count = progress.get(id)
      counter.hidden = activeRoot !== id || mode !== 'questions' || !count
      counter.textContent = count ? `${count.remaining}/${count.total}` : ''
      const card = document.querySelector<HTMLElement>(`[data-id="${CSS.escape(id)}"]`), rect = card?.getBoundingClientRect()
      control.hidden = !rect || !rect.width || !rect.height || rect.bottom < 0 || rect.top > innerHeight || rect.right < 0 || rect.left > innerWidth
      if (rect) { control.style.left = `${rect.left}px`; control.style.top = `${rect.bottom + 6}px` }
    }
  }
  const schedule = () => { if (!frame) frame = requestAnimationFrame(update) }
  const observer = new MutationObserver(schedule)
  observer.observe(document.getElementById('board')!, { subtree: true, childList: true, attributes: true, attributeFilter: ['style', 'class'] })
  const changed = () => {
    schedule()
    if (activeRoot && mode === 'theory') send('theory-nodes', { rootId: activeRoot, nodes: objects.has(activeRoot) ? nodes(activeRoot) : [] })
    if (activeRoot && mode === 'questions') {
      const data = objects.has(activeRoot) ? context(activeRoot) : { rootId: activeRoot, nodes: [] }, signature = JSON.stringify(data)
      if (signature !== contextSignature) { contextSignature = signature; send('questions-context', data) }
    }
  }
  doc.on('afterTransaction', changed)
  function key(event: KeyboardEvent) {
    if (event.repeat || event.isComposing || (event.target as Element)?.closest('input,textarea,select,[contenteditable],[role="textbox"]')) return
    if (activeRoot && (!loadingQuestions || event.key === 'Escape') && !(event.shiftKey && event.key === 'ArrowRight') && !event.ctrlKey && !event.metaKey && !event.altKey && ['ArrowRight', ' ', 'Escape'].includes(event.key)) {
      event.preventDefault(); event.stopImmediatePropagation()
      send(mode === 'questions' ? 'questions-command' : 'theory-command', { command: event.key === 'ArrowRight' ? 'next' : event.key === ' ' ? 'pause' : 'escape', rootId: activeRoot, nodes: nodes(activeRoot) })
      return
    }
    if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
      const selected = canvas.studySelectionIds()
      if (selected.length !== 1) return
      const rootId = selected[0]!, map = objects.get(rootId), study = map?.get('study') as any
      if (study?.kind !== 'pdf' || map?.get('locked') === true) return
      event.preventDefault(); event.stopImmediatePropagation()
      if (prepared.has(rootId)) { canvas.focusStudyTheoryNode(rootId); return }
      if (pending.has(rootId)) return
      pending.add(rootId); send('theory-prepare', { rootId, reference: study.reference })
    }
  }
  document.addEventListener('keydown', key, { capture: true, signal: lifetime.signal })
  window.addEventListener('resize', schedule, { signal: lifetime.signal })
  document.addEventListener('study-selection', ((event: CustomEvent<{ ids: string[] }>) => {
    if (selecting || !activeRoot || mode !== 'questions' || loadingQuestions) return
    const ids = event.detail.ids
    if (ids.length === 1 && ids[0] !== activeNode && nodes(activeRoot).includes(ids[0]!)) send('questions-select', { rootId: activeRoot, nodeId: ids[0] })
  }) as EventListener, { signal: lifetime.signal })
  window.addEventListener('message', event => {
    const data = event.data
    if (event.origin !== location.origin || event.source !== parent || data?.session !== session || data.boardId !== boardId) return
    if (data.type === 'study-board:questions-start-failed') { starting = false; schedule() }
    if (data.type === 'study-board:questions-progress' && typeof data.rootId === 'string') {
      progress.set(data.rootId, { remaining: data.remaining, total: data.total }); schedule()
    }
    if (data.type === 'study-board:questions-anchors' && Array.isArray(data.nodes)) doc.transact(() => {
      for (const node of data.nodes) {
        const map = objects.get(node.id), position = map?.get('branchPdfPosition') as any
        if (position?.pdfId === data.rootId && position.hash === node.position?.hash && validPdfAnchor(node.position?.anchor) && map?.get('locked') !== true)
          map!.set('branchPdfPosition', { ...position, anchor: node.position.anchor })
      }
    })
    if (data.type === 'study-board:theory-prepared') {
      pending.delete(data.rootId)
      if (data.error || prepared.has(data.rootId)) return
      const root = objects.get(data.rootId)
      if ((root?.get('study') as any)?.kind !== 'pdf' || root?.get('locked') === true) return
      try {
        const tree = validateTheoryTree(data.tree, new Set((data.tree as TheoryTree).nodes.flatMap(n => n.blockIds)))
        const children = new Map<string | null, typeof tree.nodes>()
        for (const node of tree.nodes) children.set(node.parentId, [...(children.get(node.parentId) ?? []), node])
        const positions = new Map<string, { x: number; y: number }>(); let row = 0
        const position = (id: string | null, depth: number): number => {
          const list = children.get(id) ?? []
          const rows = list.map(n => position(n.id, depth + 1))
          const y = rows.length ? (rows[0]! + rows.at(-1)!) / 2 : row++ * 100
          if (id !== null) positions.set(id, { x: Number(root!.get('x')) + depth * 400, y: Number(root!.get('y')) + y })
          return y
        }
        position(null, 0)
        doc.transact(() => {
          root!.set('branchEnabled', true)
          for (const node of tree.nodes) {
            const id = `${data.rootId}:theory:${node.id}`
            if (objects.has(id)) continue
            const object: TextObject = { id, type: 'text', ...positions.get(node.id)!, width: 300, height: 58, fontFamily: 'system-ui', fontSize: 18, align: 'left', runs: [{ text: node.title }], authorId: 'estudio', branchEnabled: true, branchParent: node.parentId ? `${data.rootId}:theory:${node.parentId}` : data.rootId }
            addObject(doc, object)
          }
          prepared.set(data.rootId, tree)
        })
        schedule()
      } catch (error) { send('error', { error: String(error) }) }
    }
    if (data.type === 'study-board:theory-state') {
      starting = !!data.pending
      mode = data.mode === 'questions' ? 'questions' : 'theory'
      loadingQuestions = !!data.loading
      activeRoot = typeof data.rootId === 'string' ? data.rootId : null
      activeNode = typeof data.nodeId === 'string' ? data.nodeId : null
      if (activeNode) { selecting = true; try { canvas.focusStudyTheoryNode(activeNode) } finally { selecting = false } }
      if (mode === 'questions' && activeRoot) { contextSignature = ''; changed() }
      schedule()
    }
  }, { signal: lifetime.signal })
  schedule()
  return () => { lifetime.abort(); doc.off('afterTransaction', changed); observer.disconnect(); cancelAnimationFrame(frame); layer.remove() }
}
