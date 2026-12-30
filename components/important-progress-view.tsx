"use client"
import { ContextMenu, ContextMenuTrigger, ContextMenuContent, ContextMenuItem } from "./ui/context-menu"

import { isNativeReadOnly } from '@/lib/native-workspace'

import { useState, useEffect, useMemo, useRef, useCallback, type ReactNode, type DragEvent } from "react"
import { Button } from "@/components/progress-original/button"
import { Input } from "@/components/progress-original/input"
import { CalendarDays, ChevronLeft, ChevronRight, Flame, Sun, TreePine, X, Plus, ChartNoAxesGantt } from "lucide-react"
import { ImportantTimeline } from "@/components/important-timeline"
import { TopicBoardOverlay } from "@/components/topic-board-overlay"
import { setStudyBoardRouteHint } from '@/lib/study-location'
import { getWeekNumberForDate } from '@/lib/subject-utils'
import { AlertDialog, AlertDialogContent, AlertDialogHeader, AlertDialogTitle, AlertDialogDescription, AlertDialogFooter, AlertDialogCancel, AlertDialogAction } from "@/components/ui/alert-dialog"

const TOPIC_DRAG_TYPE = "application/x-cursado-important-topic"

function HoldableTaskRow({ children, label, onHold, onTopicDrop }: { children: ReactNode; label: string; onHold: () => void; onTopicDrop: (event: DragEvent<HTMLDivElement>) => void }) {
  const [dragOver, setDragOver] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const origin = useRef({ x: 0, y: 0 })
  const cancel = () => { if (timer.current !== null) clearTimeout(timer.current); timer.current = null }
  useEffect(() => cancel, [])
  return <div className={`relative overflow-hidden bg-card border rounded-lg shadow-sm ${dragOver ? "ring-2 ring-green-500" : ""}`} role="group" aria-label={`Fila ${label}`} tabIndex={0}
    onDragOver={event => {
      if (isNativeReadOnly() || !event.dataTransfer.types.includes(TOPIC_DRAG_TYPE)) return
      event.preventDefault()
      event.dataTransfer.dropEffect = "move"
      cancel()
      setDragOver(true)
    }}
    onDragLeave={event => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragOver(false) }}
    onDrop={event => { setDragOver(false); onTopicDrop(event) }}
    onMouseLeave={cancel}
    onPointerDown={event => {
      if (isNativeReadOnly()) return
      if (!event.isPrimary || event.button !== 0 || (event.target as Element).closest('button, input, textarea, select, a, [data-row-activation-stop="true"]')) return
      cancel()
      origin.current = { x: event.clientX, y: event.clientY }
      event.currentTarget.setPointerCapture(event.pointerId)
      timer.current = setTimeout(() => { timer.current = null; onHold() }, 650)
    }}
    onPointerMove={event => { if (Math.hypot(event.clientX - origin.current.x, event.clientY - origin.current.y) > 12) cancel() }}
    onPointerUp={cancel} onPointerCancel={cancel} onLostPointerCapture={cancel}
    onContextMenu={event => { if (!(event.target as Element).closest('button, input, textarea, select, a, [data-row-activation-stop="true"]')) event.preventDefault() }}
    onKeyDown={event => {
      if (isNativeReadOnly()) return
      if (event.target !== event.currentTarget || !["Enter", " "].includes(event.key)) return
      event.preventDefault()
      if (!event.repeat) { cancel(); timer.current = setTimeout(() => { timer.current = null; onHold() }, 650) }
    }}
    onKeyUp={event => { if (event.target === event.currentTarget) cancel() }}
    onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) cancel() }}
  >{children}</div>
}

function CalendarGestures({ children, onMonthChange }: { children: ReactNode; onMonthChange: (direction: number) => void }) {
  const surface = useRef<HTMLDivElement>(null)
  const start = useRef<{ x: number; y: number } | null>(null)
  const suppressClick = useRef(false)
  useEffect(() => {
    const element = surface.current
    if (!element) return
    let lastChange = -Infinity
    let delta = 0
    const wheel = (event: WheelEvent) => {
      if (event.ctrlKey || !event.deltaY) return
      event.preventDefault()
      const now = performance.now()
      if (now - lastChange < 250) return
      const movement = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? element.clientHeight : 1)
      if (Math.sign(movement) !== Math.sign(delta)) delta = 0
      delta += movement
      if (Math.abs(delta) < 40) return
      onMonthChange(Math.sign(delta))
      delta = 0
      lastChange = now
    }
    element.addEventListener("wheel", wheel, { passive: false })
    return () => element.removeEventListener("wheel", wheel)
  }, [onMonthChange])
  return <div ref={surface} data-calendar-gestures className="bg-card p-4 rounded-lg shadow-lg w-full max-w-3xl" style={{ touchAction: "pan-y" }}
    onTouchStart={event => {
      event.stopPropagation()
      suppressClick.current = false
      start.current = event.touches.length === 1 ? { x: event.touches[0].clientX, y: event.touches[0].clientY } : null
    }}
    onTouchCancel={event => { event.stopPropagation(); start.current = null }}
    onTouchEnd={event => {
      event.stopPropagation()
      const origin = start.current
      start.current = null
      if (!origin || !event.changedTouches.length) return
      const dx = event.changedTouches[0].clientX - origin.x
      const dy = event.changedTouches[0].clientY - origin.y
      if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) {
        suppressClick.current = true
        onMonthChange(dx < 0 ? 1 : -1)
      }
    }}
    onClickCapture={event => {
      if (suppressClick.current) { event.preventDefault(); event.stopPropagation(); suppressClick.current = false }
    }}
  >{children}</div>
}

function TopicChip({ topic, taskId, boardId, onRemove, onRename, onOpen }: { topic: string; taskId: string; boardId?:string; onRemove: () => void; onRename: (name: string) => void; onOpen: () => void }) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(topic)
  const rename = () => { setDraft(topic); setEditing(true) }
  const held = useRef(false)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const origin = useRef({ x: 0, y: 0 })
  const cancel = () => {
    if (timer.current !== null) clearTimeout(timer.current)
    timer.current = null
  }
  useEffect(() => cancel, [])
  if (editing) return <input autoFocus aria-label="Nombre de la pizarra" value={draft} maxLength={500}
    className="min-w-0 rounded-xl border-2 border-green-500 p-3 text-xl" data-row-activation-stop="true"
    onChange={event => setDraft(event.target.value)}
    onBlur={() => { if (draft.trim()) onRename(draft.trim()); setEditing(false) }}
    onKeyDown={event => { event.stopPropagation(); if (event.key === 'Enter') event.currentTarget.blur(); if (event.key === 'Escape') { event.preventDefault(); setEditing(false) } }} />
  return <ContextMenu><ContextMenuTrigger asChild><button
    type="button"
    draggable={Boolean(boardId) && !isNativeReadOnly()}
    data-topic-board-id={boardId}
    onDragStart={event => {
      if (isNativeReadOnly() || !boardId) { event.preventDefault(); return }
      cancel()
      held.current = true
      event.stopPropagation()
      event.dataTransfer.effectAllowed = "copyMove"
      event.dataTransfer.setData(TOPIC_DRAG_TYPE, JSON.stringify({ taskId, boardId }))
      event.dataTransfer.setData("application/x-cursado-board-link", JSON.stringify({ boardId: `local:important-${boardId}`, name: topic }))
    }}
    title="Abrir pizarra · Arrastrá para mover a otra fila · Mantené presionado para cambiar el nombre"
    aria-label={`Tema ${topic}. Abrir pizarra. Mantener presionado para cambiar el nombre`}
    className="flex min-h-[4.5rem] min-w-0 items-center justify-center break-words rounded-[1.25rem] bg-green-500 px-4 py-3 text-center text-[1.75rem] leading-tight text-white cursor-pointer select-none touch-pan-y transition-colors hover:bg-green-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
    data-row-activation-stop="true"
    onPointerDown={event => {
      if (isNativeReadOnly()) return
      if (!event.isPrimary || event.button !== 0) return
      cancel()
      held.current = false
      origin.current = { x: event.clientX, y: event.clientY }
      event.currentTarget.setPointerCapture(event.pointerId)
      timer.current = setTimeout(() => { timer.current = null; held.current = true; rename() }, 650)
    }}
    onPointerMove={event => {
      if (Math.hypot(event.clientX - origin.current.x, event.clientY - origin.current.y) > 12) cancel()
    }}
    onPointerUp={cancel}
    onPointerCancel={cancel}
    onLostPointerCapture={cancel}
    onClick={() => { if (!held.current) onOpen() }}
    onKeyDown={event => {
      if (isNativeReadOnly()) return
      if ((event.key === " " || event.key === "Enter") && !event.repeat) {
        event.preventDefault()
        cancel()
        held.current = false
        timer.current = setTimeout(() => { timer.current = null; held.current = true; rename() }, 650)
      }
    }}
    onKeyUp={event => {
      if (event.key === " " || event.key === "Enter") {
        event.preventDefault()
        const wasPending = timer.current !== null
        cancel()
        if (wasPending && !held.current) onOpen()
      }
    }}
    onBlur={cancel}
  >{boardId&&<span draggable={!isNativeReadOnly()} title="Arrastrar acceso a esta pizarra" aria-label={`Arrastrar pizarra ${topic}`} className="mr-2 cursor-grab" onPointerDown={event=>event.stopPropagation()} onClick={event=>event.stopPropagation()}>▧</span>}{topic}</button></ContextMenuTrigger><ContextMenuContent>
    <ContextMenuItem disabled={isNativeReadOnly()} onSelect={rename}>Cambiar nombre</ContextMenuItem>
    <ContextMenuItem disabled={isNativeReadOnly()} onSelect={onRemove}>Quitar de Importantes</ContextMenuItem>
  </ContextMenuContent></ContextMenu>
}

const parseDateInput = (input?: string): Date | null => {
  if (!input) return null
  if (/^\d+d$/.test(input)) {
    const days = parseInt(input.slice(0, -1), 10)
    const date = new Date()
    date.setDate(date.getDate() + days)
    return date
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(input)) {
    const [year, month, day] = input.split("-").map(Number)
    return new Date(year, month - 1, day)
  }
  const date = new Date(input)
  if (isNaN(date.getTime())) {
    return null
  }
  if (/[zZ]$/.test(input) || /[+-]\d{2}:\d{2}$/.test(input)) {
    return new Date(date.getTime() + date.getTimezoneOffset() * 60000)
  }
  return date
}

const normalizeDate = (date: Date) =>
  new Date(date.getFullYear(), date.getMonth(), date.getDate())

const computeDaysUntil = (targetDate: Date) => {
  const today = new Date()
  today.setHours(0, 0, 0, 0)
  const normalizedSelected = normalizeDate(targetDate)
  const diffMs = normalizedSelected.getTime() - today.getTime()
  return Math.max(0, Math.ceil(diffMs / (1000 * 60 * 60 * 24)))
}

const normalizeUrlForOpen = (url?: string) => {
  if (!url) return ""
  const trimmed = url.trim()
  if (!trimmed) return ""
  return /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`
}

const formatDateForStorage = (date: Date) => {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, "0")
  const day = String(date.getDate()).padStart(2, "0")
  return `${year}-${month}-${day}`
}

const ABSOLUTE_DATE_REGEX = /^\d{4}-\d{2}-\d{2}(?:$|T)/

const rollDateForwardWeekly = (date: Date, today: Date) => {
  let nextDate = normalizeDate(date)
  while (nextDate <= today) {
    nextDate = normalizeDate(
      new Date(nextDate.getFullYear(), nextDate.getMonth(), nextDate.getDate() + 7),
    )
  }
  return nextDate
}

const SUBJECT_RESOURCE_LINKS: Record<string, { theory?: string; practice?: string }> = {
  Álgebra: {
    theory: "https://v0-pdf-navigation-app.vercel.app/teoria/algebra",
    practice: "https://v0-pdf-navigation-app.vercel.app/practica/algebra",
  },
  Cálculo: {
    theory: "https://v0-pdf-navigation-app.vercel.app/teoria/calculo",
    practice: "https://v0-pdf-navigation-app.vercel.app/practica/calculo",
  },
  Poo: {
    theory: "https://v0-pdf-navigation-app.vercel.app/teoria/poo",
    practice: "https://v0-pdf-navigation-app.vercel.app/práctica/poo",
  },
}

interface CalendarEvent {
  date: Date
  label: string
  color: string
  url?: string
  source?: {
    kind: "important" | "theory" | "practice"
    taskId?: string
    tableIndex?: number
  }
}

interface TaskItem {
  alias?: string
  archivedAt?: string
  autoArchive?: boolean
  startDate?: string
  dueDate?: string
  cooperation?: ImportantTask["cooperation"]
  id: string
  text: string
  numerator: number
  denominator: number
  days?: number
  topics?: string[]
  topicBoardIds?: string[]
  topicBoardContexts?: ImportantTask["topicBoardContexts"]
  url?: string
}

function compareTaskDaysRemaining(a: TaskItem, b: TaskItem) {
  return (a.days ?? Math.max(a.denominator - a.numerator, 0)) -
    (b.days ?? Math.max(b.denominator - b.numerator, 0))
}

interface Table {
  title: string
  tasks: TaskItem[]
}

import { archiveExpiredImportantTask, importantCountdownStyle, importantTaskProgress, readImportantTasks, writeImportantTasks, type ImportantTask } from "@/lib/important-tasks"
import { useLocalWorkspace } from "@/components/local-workspace-provider"
import { readCalendarMarks, writeCalendarMark, type CalendarMarks } from '@/lib/calendar-marks'

// UI copied from progreso/components/progress-tracker.tsx; only local persistence and study navigation are adapted.
export default function ImportantProgressView({ active, onBack, initialCalendarTaskId, initialCalendarTaskSnapshot }: { active: boolean; onBack: () => void; initialCalendarTaskId?: string; initialCalendarTaskSnapshot?: import('@/lib/important-task-link').ImportantTaskSnapshot }) {
  const currentTableIndex = 0
  const [editingId, setEditingId] = useState<string | null>(null)
  const [showArchived, setShowArchived] = useState(false)
  const [editText, setEditText] = useState("")
  const isTransitioning = false
  const [isLoading, setIsLoading] = useState(true)
  const [topicInputs, setTopicInputs] = useState<Record<string, string>>({})
  const [addingTopicId, setAddingTopicId] = useState<string | null>(null)
  const [selectedTopicBoard, setSelectedTopicBoard] = useState<{ boardId: string; name: string; cooperationSubjectId?: string; cooperationWeekNumber?: number; pdfReferences?: import("@/lib/board-library-contract").BoardPdfReference[] } | null>(null)
  const closeTopicBoard = useCallback(() => setSelectedTopicBoard(null), [])
  const [deleteTarget, setDeleteTarget] = useState<
    { kind: "task"; taskId: string; label: string } |
    { kind: "topic"; taskId: string; boardId: string; label: string } | null
  >(null)
 
  const [isEventMode, setIsEventMode] = useState(false)
  const [eventTasks, setEventTasks] = useState<
    { task: TaskItem; tableTitle: string; tableIndex: number; daysRemaining: number }[]
  >([])
  const [eventIndex, setEventIndex] = useState(0)
  const [eventZoom, setEventZoom] = useState(2)
  const [isCalendarMode, setIsCalendarMode] = useState(Boolean(initialCalendarTaskId))
  const [isTimelineMode, setIsTimelineMode] = useState(false)
  const [calendarDate, setCalendarDate] = useState(new Date())
  const [calendarMarks, setCalendarMarks] = useState<CalendarMarks>({})
  const [markDraft, setMarkDraft] = useState<{ date: string; name: string } | null>(null)
  const dayHold = useRef<ReturnType<typeof setTimeout> | null>(null)
  const heldDay = useRef<string | null>(null)
  const dayOrigin = useRef({ x: 0, y: 0 })
  const cancelDayHold = () => { if(dayHold.current !== null)clearTimeout(dayHold.current); dayHold.current = null }
  useEffect(() => { setMarkDraft(null); cancelDayHold(); return cancelDayHold }, [calendarDate, isCalendarMode])
  const moveCalendarMonth = useCallback((direction: number) => {
    setCalendarDate(prev => new Date(prev.getFullYear(), prev.getMonth() + direction, 1))
  }, [])
  const [calendarSelection, setCalendarSelection] = useState<
    { taskId: string; tableIndex: number } | null
  >(null)
  const [toast, setToast] = useState<{ type: "success" | "error"; message: string } | null>(
    null,
  )


  const { rootHandle, isReady } = useLocalWorkspace()
  const [tables, setTables] = useState<Table[]>([{ title: "Importantes", tasks: [] }])
  const [storageError, setStorageError] = useState("")
  const subjectSchedules: { name: string; theoryDate?: string; practiceDate?: string }[] = []
  const queue = useRef(Promise.resolve())
  const loaded = useRef(false)
  const baseline = useRef<ImportantTask[]>([])
  const [externalRevision, setExternalRevision] = useState(0)
  useEffect(() => { const refresh = () => { void queue.current.finally(() => setExternalRevision(n => n + 1)) }; window.addEventListener("cursado-cooperation-applied", refresh); window.addEventListener("cursado-important-board-assigned", refresh); return () => { window.removeEventListener("cursado-cooperation-applied", refresh); window.removeEventListener("cursado-important-board-assigned", refresh) } }, [])
  useEffect(() => {
    if (!active) return
    let subscribed = true
    loaded.current = false
    setIsLoading(true)
    setStorageError("")
    if (rootHandle && isReady) Promise.all([readImportantTasks(rootHandle, isNativeReadOnly()), readCalendarMarks(rootHandle)]).then(([tasks, marks]) => {
      if (!subscribed) return
      setCalendarMarks(marks)
      baseline.current = tasks
      if(initialCalendarTaskId){
        const task=tasks.find(task=>task.id===initialCalendarTaskId) ?? initialCalendarTaskSnapshot
        if(task){const [year,month,day]=task.dueDate.split('-').map(Number);setCalendarDate(new Date(year,month-1,day))}
      }
      setTables([{ title: "Importantes", tasks: tasks.map(original => {
        const task = archiveExpiredImportantTask(original)
        const progress = importantTaskProgress(task)
        return { ...task, numerator: progress.elapsed, denominator: progress.total, days: progress.remaining, topicBoardIds: task.topicBoardIds ?? task.topics.map(() => crypto.randomUUID()) }
      }).sort(compareTaskDaysRemaining) }])
      loaded.current = true
      setIsLoading(false)
    }).catch(error => { if (subscribed) { setStorageError(String(error)); setIsLoading(false) } })
    return () => { subscribed = false }
  }, [rootHandle, isReady, active, initialCalendarTaskId, initialCalendarTaskSnapshot?.text, initialCalendarTaskSnapshot?.startDate, initialCalendarTaskSnapshot?.dueDate, externalRevision])
  useEffect(() => {
    if (!active || !loaded.current) return
    setTables(previous => {
      const tasks = [...previous[0].tasks].sort(compareTaskDaysRemaining)
      if (tasks.every((task, index) => task === previous[0].tasks[index])) return previous
      return [{ ...previous[0], tasks }]
    })
  }, [active])
  useEffect(() => {
    if (!active) return
    const refresh = () => {
      if (!loaded.current) return
      setTables(previous => {
        let changed = false
        const tasks = previous[0].tasks.map(task => {
          if (!task.dueDate || !task.startDate) return task
          const stored = archiveExpiredImportantTask(task as ImportantTask)
          const progress = importantTaskProgress(stored)
          if (stored.archivedAt === task.archivedAt && progress.remaining === task.days) return task
          changed = true
          return { ...task, archivedAt: stored.archivedAt, days: progress.remaining, numerator: progress.elapsed, denominator: progress.total }
        })
        return changed ? [{ ...previous[0], tasks }] : previous
      })
    }
    const timer = setInterval(refresh, 30000)
    window.addEventListener("focus", refresh)
    return () => { clearInterval(timer); window.removeEventListener("focus", refresh) }
  }, [active])
  useEffect(() => {
    if (isNativeReadOnly() || !loaded.current || !rootHandle) return
    const today = normalizeDate(new Date())
    const tasks = tables[0].tasks.map(task => {
      const due = new Date(today)
      due.setDate(due.getDate() + (task.days ?? task.denominator - task.numerator))
      const start = new Date(due)
      start.setDate(start.getDate() - task.denominator)
      return { cooperation: task.cooperation, id: task.id, text: task.text, alias: task.alias, archivedAt: task.archivedAt, autoArchive: task.autoArchive, startDate: task.startDate ?? formatDateForStorage(start), dueDate: task.dueDate ?? formatDateForStorage(due), url: task.url ?? "", topics: task.topics ?? [], topicBoardIds: task.topicBoardIds ?? [], topicBoardContexts: task.topicBoardContexts }
    })
    const previous = baseline.current
    baseline.current = tasks
    queue.current = queue.current.catch(() => {}).then(async () => { await writeImportantTasks(rootHandle, tasks, previous) }).then(() => setStorageError("")).catch(error => setStorageError(String(error)))
  }, [tables, rootHandle])
  const changeTask = (id: string, patch: Partial<TaskItem>) => { if (!isNativeReadOnly()) setTables(prev => [{ ...prev[0], tasks: prev[0].tasks.map(task => task.id === id ? { ...task, ...patch } : task) }]) }
  const saveTask = async (id: string) => { changeTask(id, { text: editText }); setEditingId(null); setEditText("") }
  const addImportantTask = () => {
    setShowArchived(false)
    const today = new Date()
    const due = new Date(today)
    due.setDate(due.getDate() + 7)
    setTables(prev => [{ ...prev[0], tasks: [...prev[0].tasks, { id: crypto.randomUUID(), text: "", startDate: formatDateForStorage(today), dueDate: formatDateForStorage(due), days: 7, numerator: 0, denominator: 7, topics: [] }] }])
  }
  const archiveTask = (id: string) => changeTask(id, { archivedAt: new Date().toISOString() })
  const removeImportantTask = (id: string) => setTables(prev => [{ ...prev[0], tasks: prev[0].tasks.filter(task => task.id !== id) }])
  const addTopic = (id: string, topic: string) => {
    if (topic.trim()) setTables(prev => [{ ...prev[0], tasks: prev[0].tasks.map(task => task.id === id ? { ...task, topics: [...(task.topics ?? []), topic.trim()], topicBoardIds: [...(task.topicBoardIds ?? []), crypto.randomUUID()] } : task) }])
  }
  const removeTopic = (id: string, index: number) => setTables(prev => [{ ...prev[0], tasks: prev[0].tasks.map(task => task.id === id ? { ...task, topics: (task.topics ?? []).filter((_, i) => i !== index), topicBoardIds: (task.topicBoardIds ?? []).filter((_, i) => i !== index) } : task) }])
  const dropTopic = (event: DragEvent<HTMLDivElement>, targetTaskId: string) => {
    if (isNativeReadOnly() || !event.dataTransfer.types.includes(TOPIC_DRAG_TYPE)) return
    event.preventDefault()
    event.stopPropagation()
    let source: { taskId: string; boardId: string }
    try { source = JSON.parse(event.dataTransfer.getData(TOPIC_DRAG_TYPE)) } catch { return }
    if (!source || typeof source.taskId !== "string" || typeof source.boardId !== "string") return
    const beforeBoardId = (event.target as Element).closest<HTMLElement>("[data-topic-board-id]")?.dataset.topicBoardId
    setTables(previous => {
      const tasks = previous[0].tasks
      const from = tasks.find(task => task.id === source.taskId)
      const to = tasks.find(task => task.id === targetTaskId)
      const index = from?.topicBoardIds?.indexOf(source.boardId) ?? -1
      if (!from || !to || index < 0 || !from.topics || beforeBoardId === source.boardId) return previous
      const topic = from.topics[index]
      const updated = tasks.map(task => {
        if (task.id !== from.id && task.id !== to.id) return task
        const topics = [...(task.topics ?? [])]
        const ids = [...(task.topicBoardIds ?? [])]
        if (task.id === from.id) { topics.splice(index, 1); ids.splice(index, 1) }
        if (task.id === to.id) {
          const before = beforeBoardId ? ids.indexOf(beforeBoardId) : -1
          const position = before < 0 ? ids.length : before
          topics.splice(position, 0, topic)
          ids.splice(position, 0, source.boardId)
        }
        return { ...task, topics, topicBoardIds: ids, topicBoardContexts: task.id === to.id && from.topicBoardContexts?.[source.boardId] ? { ...task.topicBoardContexts, [source.boardId]: from.topicBoardContexts[source.boardId] } : task.topicBoardContexts }
      })
      return [{ ...previous[0], tasks: updated }]
    })
  }
  const handleCalendarDateSelection = async (date: Date) => {
    if (!calendarSelection) return
    const task = tables[0].tasks.find(task => task.id === calendarSelection.taskId)
    if (!task) return
    const days = computeDaysUntil(date)
    const denominator = Math.max(task.denominator, days, 1)
    const start = new Date(date)
    start.setDate(start.getDate() - denominator)
    changeTask(task.id, { days, denominator, numerator: denominator - days, startDate: formatDateForStorage(start), dueDate: formatDateForStorage(date), autoArchive: undefined })
    setCalendarSelection(null)
    setIsCalendarMode(false)
  }
  const calendarEvents = useMemo(() => {
    const events: CalendarEvent[] = []

    const importantTableIndex = 0
    const importantTasks = tables[0].tasks.filter(task => !task.archivedAt || task.id === initialCalendarTaskId)
    const today = new Date()
    importantTasks.forEach((task) => {
      if (task.days !== undefined && task.days >= 0) {
        const due = parseDateInput(task.dueDate) ?? new Date(today.getFullYear(), today.getMonth(), today.getDate() + (task.days || 0))
        events.push({
          date: due,
          label: `${task.text} (${task.days}d)`,
          color: "bg-orange-500",
          source: {
            kind: "important",
            taskId: task.id,
            tableIndex: importantTableIndex,
          },
        })
      }
    })

    return events
  }, [tables, initialCalendarTaskId])

  const selectedCalendarTask = useMemo(() => {
    if (!calendarSelection) return null
    const table = tables[calendarSelection.tableIndex]
    if (!table) return null
    const task = table.tasks.find((t) => t.id === calendarSelection.taskId)
    if (!task) return null

    let dueDate: Date | null = null
    if (task.dueDate) {
      dueDate = parseDateInput(task.dueDate)
    } else if (table.title === "Importantes" && typeof task.days === "number") {
      const base = new Date()
      base.setHours(0, 0, 0, 0)
      base.setDate(base.getDate() + task.days)
      dueDate = base
    } else if (table.title === "Teoría" || table.title === "Práctica") {
      const subject = subjectSchedules.find((item) => item.name === task.text)
      if (subject) {
        const rawDate =
          table.title === "Teoría" ? subject.theoryDate : subject.practiceDate
        const parsedDate = parseDateInput(rawDate)
        if (parsedDate) {
          dueDate = parsedDate
        }
      }
    }

    return {
      task,
      tableTitle: table.title,
      dueDate,
    }
  }, [calendarSelection, tables, subjectSchedules])

  useEffect(() => {
    const handleKeyDown = (event: globalThis.KeyboardEvent) => {
      if (!active || selectedTopicBoard || deleteTarget) return
      if (event.altKey || event.metaKey) return
      if ((event.target as HTMLElement)?.closest("input, textarea, select, [contenteditable=true]")) return
      if (isTimelineMode) {
        if (event.key === "Escape" || event.key === "ArrowLeft") {
          event.preventDefault()
          setIsTimelineMode(false)
        }
        return
      }
      if (event.key.toLowerCase() === "c" && !editingId) {
        event.preventDefault()
        setCalendarSelection(null)
        setIsCalendarMode((prev) => !prev)
        return
      }
      if (isCalendarMode) {
        if (event.key === "Escape") {
          event.preventDefault()
          setCalendarSelection(null)
          if(initialCalendarTaskId)onBack();else setIsCalendarMode(false)
          return
        }
        if (event.key === "ArrowRight") {
          event.preventDefault()
          setCalendarDate(
            (prev) => new Date(prev.getFullYear(), prev.getMonth() + 1, 1),
          )
        } else if (event.key === "ArrowLeft") {
          event.preventDefault()
          setCalendarDate(
            (prev) => new Date(prev.getFullYear(), prev.getMonth() - 1, 1),
          )
        }
        return
      }
      if (event.key.toLowerCase() === "i" && !editingId) {
        event.preventDefault()
        if (isEventMode) {
          setIsEventMode(false)
        } else {
          const tasks = tables
            .flatMap((table, tableIndex) =>
              table.tasks.filter(task => !task.archivedAt).map((task) => ({
                task,
                tableTitle: table.title,
                tableIndex,
                daysRemaining:
                  typeof task.days === "number"
                    ? task.days
                    : Math.max(task.denominator - task.numerator, 0),
              })),
            )
            .sort((a, b) => a.daysRemaining - b.daysRemaining)
          setEventTasks(tasks)
          setEventIndex(0)
          setIsEventMode(true)
        }
        return
      }
      if (isEventMode) {
        if (event.ctrlKey && (event.key === "+" || event.key === "=")) {
          event.preventDefault()
          setEventZoom((prev) => Math.min(prev + 0.1, 3))
        } else if (event.ctrlKey && (event.key === "-" || event.key === "_")) {
          event.preventDefault()
          setEventZoom((prev) => Math.max(prev - 0.1, 0.5))
        } else if (event.ctrlKey && event.key === "0") {
          event.preventDefault()
          setEventZoom(2)
        } else if (event.key === "ArrowRight") {
          event.preventDefault()
          setEventIndex((prev) =>
            eventTasks.length ? (prev + 1) % eventTasks.length : 0,
          )
        } else if (event.key === "ArrowLeft") {
          event.preventDefault()
          setEventIndex((prev) =>
            eventTasks.length
              ? (prev - 1 + eventTasks.length) % eventTasks.length
              : 0,
          )
        }
        return
      }

      if (event.key === "ArrowLeft") {
        event.preventDefault()
        onBack()
      } else if (event.key === "ArrowRight") {
        event.preventDefault()
        return
      }
    }

    window.addEventListener("keydown", handleKeyDown)
    return () => window.removeEventListener("keydown", handleKeyDown)
  }, [isEventMode, editingId, tables, eventTasks, isCalendarMode, isTimelineMode, onBack, active, selectedTopicBoard, deleteTarget, initialCalendarTaskId])

  const currentTable = { ...tables[currentTableIndex], tasks: tables[currentTableIndex].tasks.filter(task => Boolean(task.archivedAt) === showArchived) }
  const getProgressPercentage = (numerator: number, denominator: number) => {
    if (denominator === 0) return 0
    return Math.min((numerator / denominator) * 100, 100)
  }

  const getIconAndColor = (daysRemaining: number) => {
    if (importantCountdownStyle(daysRemaining).kind === "urgent") {
      return {
        icon: Flame,
        bgColor: "from-orange-500 to-red-500",
        iconColor: "text-yellow-200",
      }
    } else if (importantCountdownStyle(daysRemaining).kind === "calm") {
      return {
        icon: TreePine,
        bgColor: "from-green-500 to-emerald-600",
        iconColor: "text-green-100",
      }
    } else {
      return {
        icon: Sun,
        bgColor: "from-yellow-400 to-orange-400",
        iconColor: "text-yellow-100",
      }
    }
  }

  const renderCalendarCells = () => {
    const year = calendarDate.getFullYear()
    const month = calendarDate.getMonth()
    const daysInMonth = new Date(year, month + 1, 0).getDate()
    const startDay = new Date(year, month, 1).getDay()
    const cells = []
    const today = new Date()
    const selectedDate = selectedCalendarTask?.dueDate || null
    const isSelectingDate = Boolean(calendarSelection)

    for (let i = 0; i < startDay; i++) {
      cells.push(<div key={`empty-${i}`} />)
    }

    for (let day = 1; day <= daysInMonth; day++) {
      const dateKey = formatDateForStorage(new Date(year, month, day))
      const mark = calendarMarks[dateKey]
      const dayEvents = calendarEvents.filter(
        (e) =>
          e.date.getFullYear() === year &&
          e.date.getMonth() === month &&
          e.date.getDate() === day,
      )
      const isToday =
        year === today.getFullYear() &&
        month === today.getMonth() &&
        day === today.getDate()
      const isSelected =
        selectedDate !== null &&
        selectedDate.getFullYear() === year &&
        selectedDate.getMonth() === month &&
        selectedDate.getDate() === day

      cells.push(
        <div key={dateKey} className="relative min-w-0">
        <button
          type="button"
          title={mark}
          data-calendar-date={dateKey}
          onPointerDown={event => {
            if(isNativeReadOnly() || !rootHandle || !loaded.current || !event.isPrimary || event.button !== 0)return
            cancelDayHold(); heldDay.current = null
            dayOrigin.current = { x: event.clientX, y: event.clientY }
            event.currentTarget.setPointerCapture(event.pointerId)
            dayHold.current = setTimeout(() => {
              dayHold.current = null; heldDay.current = dateKey
              setMarkDraft({ date: dateKey, name: mark ?? '' })
            }, 650)
          }}
          onPointerMove={event => { if(Math.hypot(event.clientX-dayOrigin.current.x,event.clientY-dayOrigin.current.y)>12)cancelDayHold() }}
          onPointerUp={cancelDayHold} onPointerCancel={cancelDayHold} onLostPointerCapture={cancelDayHold} onPointerLeave={cancelDayHold}
          onContextMenu={event => event.preventDefault()}
          onClick={() => {
            if(heldDay.current === dateKey){heldDay.current = null;return}
            if (isSelectingDate) {
              void handleCalendarDateSelection(new Date(year, month, day))
            }
          }}
          className={`relative border h-24 w-full p-1 overflow-hidden text-left select-none transition-colors ${
            isToday ? "bg-blue-200 dark:bg-blue-900" : ""
          } ${isSelected ? "ring-2 ring-blue-500" : ""} ${
            isSelectingDate ? "cursor-pointer hover:border-blue-500" : "cursor-default"
          }`}
        >
          <div className="text-[10px] font-bold">{day}</div>
          {mark && <span data-calendar-mark={dateKey} aria-label={`Marca: ${mark}`} className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 text-3xl font-normal leading-none text-red-500">X</span>}
          <div className="space-y-1 mt-1">
            {dayEvents.map((ev, idx) => (
              <div
                key={idx}
                className={`text-[9px] text-white px-1 rounded ${ev.color}`}
              >
                {ev.label}
              </div>
            ))}
          </div>
        </button>
        {markDraft?.date === dateKey && <input
          autoFocus aria-label="Nombre de la marca" placeholder="Nombre…" maxLength={120}
          style={{ width: 'calc(100% - 0.5rem)' }}
          value={markDraft.name} onChange={event => setMarkDraft({ date: dateKey, name: event.target.value })}
          className="absolute left-1 right-1 top-7 z-10 min-w-0 rounded border border-gray-300 bg-white px-1 py-0.5 text-xs text-black shadow-sm outline-none focus:border-blue-500"
          onBlur={() => setMarkDraft(null)}
          onPointerDown={event => event.stopPropagation()}
          onKeyDown={event => {
            event.stopPropagation()
            if(event.key === 'Escape'){event.preventDefault();setMarkDraft(null)}
            if(event.key !== 'Enter' || event.nativeEvent.isComposing)return
            event.preventDefault()
            const name = markDraft.name.trim()
            setMarkDraft(null)
            if(!name || !rootHandle || isNativeReadOnly())return
            void writeCalendarMark(rootHandle,dateKey,name).then(marks => {setCalendarMarks(marks);setStorageError('')}).catch(error => setStorageError(String(error)))
          }}
        />}
        </div>,
      )
    }
    return cells
  }

  if (isLoading) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <div className="text-center">
          <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-600 mx-auto mb-4"></div>
          <p className="text-muted-foreground">Cargando progreso...</p>
        </div>
      </div>
    )
  }

  if (isCalendarMode) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <CalendarGestures onMonthChange={moveCalendarMonth}>
          {initialCalendarTaskId&&<Button variant="ghost" onClick={onBack}>Volver a la pizarra</Button>}
          {initialCalendarTaskId && !isLoading && !storageError && !tables[0].tasks.some(task => task.id === initialCalendarTaskId) && <p role="status" className="mb-3 rounded border p-3 text-sm">
            No se encontró {initialCalendarTaskSnapshot ? `“${initialCalendarTaskSnapshot.text}” (${initialCalendarTaskSnapshot.dueDate})` : `la tarea ${initialCalendarTaskId}`} en los Importantes de la carpeta abierta. La pizarra conserva la referencia. Revisá que hayas conectado la carpeta correcta o si la tarea fue eliminada.
          </p>}
          <div className="flex items-center justify-between mb-4 gap-2">
            <Button
              variant="ghost"
              size="icon"
              onClick={() =>
                setCalendarDate(
                  (prev) => new Date(prev.getFullYear(), prev.getMonth() - 1, 1),
                )
              }
              aria-label="Mes anterior"
            >
              <ChevronLeft className="h-4 w-4" />
            </Button>
            <div className="flex-1 text-center">
              <h2 className="text-xl font-bold capitalize">
                {calendarDate.toLocaleString("es-ES", { month: "long" })}{" "}
                {calendarDate.getFullYear()}
              </h2>
              {calendarSelection && selectedCalendarTask && (
                <p className="text-xs text-muted-foreground mt-1">
                  Selecciona la fecha del evento para {" "}
                  <span className="font-semibold">
                    {selectedCalendarTask.task.text}
                  </span>
                  {selectedCalendarTask.tableTitle
                    ? ` (${selectedCalendarTask.tableTitle})`
                    : ""}
                </p>
              )}
            </div>
            <div className="flex items-center gap-2">
              <Button
                variant="ghost"
                size="icon"
                onClick={() =>
                  setCalendarDate(
                    (prev) =>
                      new Date(prev.getFullYear(), prev.getMonth() + 1, 1),
                  )
                }
                aria-label="Mes siguiente"
              >
                <ChevronRight className="h-4 w-4" />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                onClick={() => {
                  setCalendarSelection(null)
                  if(initialCalendarTaskId)onBack();else setIsCalendarMode(false)
                }}
                aria-label="Cerrar calendario"
              >
                <X className="h-4 w-4" />
              </Button>
            </div>
          </div>
          <div className="grid grid-cols-7 gap-2 text-xs text-center mb-2">
            {["Dom", "Lun", "Mar", "Mié", "Jue", "Vie", "Sáb"].map((d) => (
              <div key={d} className="font-semibold">
                {d}
              </div>
            ))}
            {renderCalendarCells()}
          </div>
          {storageError && <p role="alert" className="mt-1 text-xs text-red-500">{storageError}</p>}
          {calendarSelection && (
            <p className="text-xs text-muted-foreground text-center">
              Haz clic en una fecha para asignar los días restantes de este evento.
            </p>
          )}
        </CalendarGestures>
      </div>
    )
  }

  if (isEventMode && eventTasks.length > 0) {
    const current = eventTasks[eventIndex]
    const { task, tableTitle, tableIndex, daysRemaining } = current
    const { icon: IconComponent, bgColor, iconColor } = getIconAndColor(daysRemaining)
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <div
          className={`relative overflow-hidden bg-card border rounded-lg shadow-sm w-full max-w-md`}
          style={{ transform: `scale(${eventZoom})`, transformOrigin: "center" }}
        >
          <div
            className={`absolute top-0 right-0 z-20 flex items-center gap-1 bg-gradient-to-r ${bgColor} text-white px-2 py-1 rounded-bl-lg text-xs font-bold shadow-lg`}
          >
            <IconComponent className={`h-3 w-3 ${iconColor}`} />
            <span>{daysRemaining}d</span>
          </div>

          <div
            className="absolute inset-0 bg-gradient-to-r from-green-200 to-green-400 transition-all duration-300 ease-out"
            style={{ width: `${getProgressPercentage(task.numerator, task.denominator)}%` }}
          />

          <div className="relative z-10 flex items-center gap-4 p-6">
            <div className="flex-1 p-3 text-foreground">{task.text}</div>
            <div className="text-sm text-muted-foreground font-medium shrink-0 w-12 text-right">
              {Math.round(getProgressPercentage(task.numerator, task.denominator))}%
            </div>
          </div>
          <div className="absolute bottom-2 left-3 text-xs text-muted-foreground">
            {tableTitle}
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-background p-6 relative">
      {selectedTopicBoard && rootHandle && <TopicBoardOverlay {...selectedTopicBoard} rootHandle={rootHandle} onClose={closeTopicBoard} />}
      <AlertDialog open={deleteTarget !== null} onOpenChange={open => { if (!open) setDeleteTarget(null) }}>
        <AlertDialogContent className="progress-original">
          <AlertDialogHeader>
            <AlertDialogTitle>{deleteTarget?.kind === "task" ? "¿Borrar esta fila?" : "¿Borrar este tema?"}</AlertDialogTitle>
            <AlertDialogDescription>{deleteTarget?.label || "Sin nombre"}{deleteTarget?.kind === "task" ? ". Se quitarán la fila y sus temas." : ". Se quitará el tema de esta fila."}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            {deleteTarget?.kind === "task" && !showArchived && <AlertDialogAction onClick={() => { archiveTask(deleteTarget.taskId); setDeleteTarget(null) }}>Archivar</AlertDialogAction>}
            {deleteTarget?.kind === "task" && showArchived && <AlertDialogAction onClick={() => { changeTask(deleteTarget.taskId, { archivedAt: undefined, autoArchive: false }); setDeleteTarget(null) }}>Pasar a activo</AlertDialogAction>}
            <AlertDialogAction onClick={() => {
              if (!deleteTarget) return
              if (deleteTarget.kind === "task") removeImportantTask(deleteTarget.taskId)
              else {
                const task = tables[0].tasks.find(task => task.id === deleteTarget.taskId)
                const index = task?.topicBoardIds?.indexOf(deleteTarget.boardId) ?? -1
                if (index >= 0) removeTopic(deleteTarget.taskId, index)
              }
              setDeleteTarget(null)
            }}>Confirmar</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      {storageError && <p role="alert" className="text-red-600">{storageError}</p>}
      <div className={`${isTimelineMode ? "max-w-7xl" : "max-w-4xl"} mx-auto`}>
        <div className="relative pr-24 max-w-4xl mx-auto">
        <h1
          className={`text-3xl font-bold mb-8 text-center transition-all duration-300 ${isTransitioning ? "opacity-0 transform scale-95" : "opacity-100 transform scale-100"}`}
        >
          {showArchived ? "Importantes archivados" : currentTable.title}
        </h1>
        <Button type="button" variant="ghost" size="icon" className="absolute right-0 top-0" aria-pressed={isTimelineMode} aria-label={isTimelineMode ? "Volver a las tarjetas" : "Ver líneas de eventos importantes"} title={isTimelineMode ? "Volver a las tarjetas" : "Ver líneas de eventos importantes"} onClick={() => setIsTimelineMode(value => !value)}>
          {isTimelineMode ? <CalendarDays className="h-5 w-5" /> : <ChartNoAxesGantt className="h-5 w-5" />}
        </Button>
        </div>

        {isTimelineMode ? (isLoading ? <p role="status">Cargando eventos…</p> : <ImportantTimeline tasks={currentTable.tasks} readOnly={isNativeReadOnly()} onAlias={(id, alias) => changeTask(id, { alias })} />) : <>

        <div
          className={`space-y-3 transition-all duration-300 ${isTransitioning ? "opacity-0 transform translate-x-4" : "opacity-100 transform translate-x-0"}`}
        >
          {!currentTable.tasks.length && <p role="status" className="py-8 text-center text-muted-foreground">{showArchived ? "No hay importantes archivados." : "No hay importantes activos."}</p>}
          {currentTable.tasks.map((task) => {
            const daysRemaining =
              typeof task.days === "number"
                ? task.days
                : Math.max(task.denominator - task.numerator, 0)
            const { icon: IconComponent, bgColor, iconColor } = getIconAndColor(daysRemaining)
            return (
              <HoldableTaskRow
                onTopicDrop={event => dropTopic(event, task.id)}
                key={task.id}
                label={task.text || "Sin nombre"}
                onHold={() => setDeleteTarget({ kind: "task", taskId: task.id, label: task.text })}
              >
                <div
                  className={`absolute top-0 right-0 z-20 flex items-center gap-1 bg-gradient-to-r ${bgColor} text-white px-2 py-1 rounded-bl-lg text-xs font-bold shadow-lg cursor-pointer`}
                  data-row-activation-stop="true"
                  draggable={currentTable.title === "Importantes" && !isNativeReadOnly()}
                  title="Arrastrar a la pizarra"
                  onDragStart={event=>{event.stopPropagation();event.dataTransfer.effectAllowed='copy';event.dataTransfer.setData('application/x-cursado-important',JSON.stringify({taskId:task.id,taskSnapshot:{text:task.text,startDate:task.startDate,dueDate:task.dueDate}}))}}
                  onClick={() => {
                    const today = new Date()
                    today.setHours(0, 0, 0, 0)
                    let initialDate = new Date(
                      today.getFullYear(),
                      today.getMonth(),
                      1,
                    )

                    if (currentTable.title === "Importantes") {
                      if (typeof task.days === "number") {
                        const dueDate = parseDateInput(task.dueDate) ?? new Date(today.getFullYear(), today.getMonth(), today.getDate() + task.days)
                        initialDate = new Date(
                          dueDate.getFullYear(),
                          dueDate.getMonth(),
                          1,
                        )
                      }
                    } else {
                      const subject = subjectSchedules.find(
                        (item) => item.name === task.text,
                      )
                      const rawDate =
                        currentTable.title === "Teoría"
                          ? subject?.theoryDate
                          : subject?.practiceDate
                      const parsedDate = parseDateInput(rawDate)
                      if (parsedDate) {
                        initialDate = new Date(
                          parsedDate.getFullYear(),
                          parsedDate.getMonth(),
                          1,
                        )
                      }
                    }

                    setCalendarDate(initialDate)
                    setCalendarSelection({
                      taskId: task.id,
                      tableIndex: currentTableIndex,
                    })
                    setIsCalendarMode(true)
                  }}
                >
                  <IconComponent className={`h-3 w-3 ${iconColor}`} />
                  <span>{daysRemaining}d</span>
                </div>

                <div
                  className="absolute inset-0 bg-gradient-to-r from-green-200 to-green-400 transition-all duration-300 ease-out"
                  style={{
                    width: `${getProgressPercentage(task.numerator, task.denominator)}%`,
                  }}
                />

                <div className="relative z-10 grid min-h-[6.5rem] grid-cols-1 gap-3 p-3 pr-6 sm:grid-cols-[minmax(10rem,1fr)_minmax(0,2fr)] sm:items-center sm:gap-5 sm:pr-16">
                  <div className="flex min-w-0 flex-col items-start gap-2">
                  <div className="flex-1">
                    {editingId === task.id ? (
                      <Input
                        value={editText}
                        onChange={(e) => setEditText(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            saveTask(task.id)
                          }
                        }}
                        onBlur={() => saveTask(task.id)}
                        placeholder="Escribe tu tarea..."
                        className="bg-transparent border-none shadow-none focus-visible:ring-0 w-auto min-w-[8rem]"
                        data-row-activation-stop="true"
                        autoFocus
                      />
                    ) : (
                      <button
                        type="button"
                        className="inline-flex min-h-[2.5rem] items-center rounded px-2 text-left text-foreground transition-colors hover:text-muted-foreground"
                        data-row-activation-stop="true"
                        onClick={(event) => {
                          if (isNativeReadOnly()) return
                          event.preventDefault()
                          setEditingId(task.id)
                          setEditText(task.text)
                        }}
                      >
                        <span className="whitespace-pre-wrap">{task.text || "Haz clic para escribir..."}</span>
                      </button>
                    )}
                  </div>

                  {addingTopicId === task.id ? <Input
                    autoFocus
                    value={topicInputs[task.id] || ""}
                    onChange={(e) =>
                      setTopicInputs((prev) => ({ ...prev, [task.id]: e.target.value }))
                    }
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        addTopic(task.id, topicInputs[task.id] || "")
                        setTopicInputs((prev) => ({ ...prev, [task.id]: "" }))
                        setAddingTopicId(null)
                      }
                      if (e.key === "Escape") setAddingTopicId(null)
                    }}
                    onBlur={() => setAddingTopicId(null)}
                    placeholder="Agregar tema..."
                    className="w-32 h-7 bg-white/80 backdrop-blur-sm text-xs"
                    data-row-activation-stop="true"
                  /> : <button data-workspace-write={isNativeReadOnly() || undefined}
                    type="button"
                    aria-label="Agregar tema"
                    title="Agregar tema"
                    className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-slate-200 bg-white text-slate-500 shadow-sm transition-colors hover:bg-slate-50 hover:text-slate-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                    data-row-activation-stop="true"
                    onClick={() => setAddingTopicId(task.id)}
                  ><Plus className="h-4 w-4" /></button>}
                  </div>
                  <div className="grid min-w-0 grid-cols-2 gap-3 sm:grid-cols-3">
                  {(task.topics || []).map((topic, index) => (
                    <TopicChip key={task.topicBoardIds?.[index] ?? index} topic={topic} onRename={name => {
                      const id = task.topicBoardIds?.[index]
                      if (!id || isNativeReadOnly()) return
                      setTables(previous => [{ ...previous[0], tasks: previous[0].tasks.map(row => row.id !== task.id ? row : { ...row, topics: row.topics?.map((value, position) => row.topicBoardIds?.[position] === id ? name : value) }) }])
                    }} taskId={task.id} boardId={task.topicBoardIds?.[index]} onRemove={() => setDeleteTarget({ kind: "topic", taskId: task.id, boardId: task.topicBoardIds?.[index] ?? "", label: topic })} onOpen={() => {
                      const boardId = task.topicBoardIds?.[index]
                      if (boardId) {
                        const due = parseDateInput(task.dueDate) ?? new Date()
                        setStudyBoardRouteHint(boardId, { subject: task.text, week: String(getWeekNumberForDate(due)), name: topic })
                        setSelectedTopicBoard({ ...task.topicBoardContexts?.[boardId], boardId, name: `${task.text} · ${topic}` })
                      }
                    }} />
                  ))}
                  </div>
                </div>
              </HoldableTaskRow>
            )
          })}
        </div>
        </>}

        {currentTable.title === "Importantes" && (
          <div className="flex justify-center gap-3 mt-8">
            <Button data-workspace-write={isNativeReadOnly() || undefined} onClick={addImportantTask} className="bg-blue-500 hover:bg-blue-600">
              Agregar
            </Button>
            <Button type="button" variant="outline" aria-pressed={showArchived} onClick={() => setShowArchived(value => !value)}>
              {showArchived ? "Ver activos" : `Archivados (${tables[0].tasks.filter(task => task.archivedAt).length})`}
            </Button>
          </div>
        )}

        {toast && (
          <div
            className={`fixed top-4 right-4 px-4 py-2 rounded shadow text-white transition-opacity duration-300 ${toast.type === "success" ? "bg-green-600" : "bg-red-600"}`}
            role="status"
            aria-live="polite"
          >
            {toast.message}
          </div>
        )}

      </div>
    </div>
  )
}
