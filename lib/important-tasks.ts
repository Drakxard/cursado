import { withWorkspaceFileLock } from './workspace-file-lock.ts'
import { mergeCooperation, type Json } from './cooperation-model.ts'
import { importantLinkDays } from './important-task-link.ts'
import { parseBoardLinkDrag, type BoardLinkReference } from './board-library-contract.ts'
export { importantCountdownStyle } from './important-task-link.ts'
export type ImportantTask = {
  cooperation?: { shareId: string; deliveryId: string }
  id: string
  text: string
  alias?: string
  archivedAt?: string
  autoArchive?: boolean
  startDate: string
  dueDate: string
  url: string
  topics: string[]
  topicBoardIds?: string[]
  topicBoardContexts?: Record<string, NonNullable<BoardLinkReference['topic']>>
}

export function archiveExpiredImportantTask(task: ImportantTask, today = new Date()): ImportantTask {
  if (task.archivedAt || task.autoArchive === false) return task
  const [year, month, date] = task.dueDate.split("-").map(Number)
  const now = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate())
  if (now - Date.UTC(year, month - 1, date) < 2 * 86400000) return task
  return { ...task, archivedAt: today.toISOString() }
}

export function importantTaskProgress(task: ImportantTask, today = new Date()) {
  const day = (value: string) => {
    const [year, month, date] = value.split("-").map(Number)
    return Date.UTC(year, month - 1, date)
  }
  const total = Math.max(1, Math.round((day(task.dueDate) - day(task.startDate)) / 86400000))
  const remaining = importantLinkDays(task.dueDate, today)
  const elapsed = Math.max(0, Math.min(total, total - remaining))
  return { total, remaining, elapsed, percentage: Math.round(elapsed / total * 100) }
}

export async function readImportantTasks(root: FileSystemDirectoryHandle, requirePublished = false): Promise<ImportantTask[]> {
  let text: string
  try {
    const directory = await root.getDirectoryHandle("progreso")
    text = await (await (await directory.getFileHandle("importantes.json")).getFile()).text()
  } catch (error) {
    if (error instanceof DOMException && error.name === "NotFoundError") {
      if (requirePublished) throw new Error("Importantes todavía no está en esta publicación. Abrí la web con tu carpeta, sincronizá los dispositivos y luego actualizá los archivos en InScreen.")
      return []
    }
    throw error
  }
  const data = JSON.parse(text)
  if (data.version !== 1 || !Array.isArray(data.tasks) || !data.tasks.every((task: ImportantTask) =>
    task && typeof task.id === "string" && typeof task.text === "string" &&
    (task.alias === undefined || typeof task.alias === "string") &&
    (task.autoArchive === undefined || typeof task.autoArchive === "boolean") &&
    (task.archivedAt === undefined || (typeof task.archivedAt === "string" && Number.isFinite(Date.parse(task.archivedAt)))) &&
    /^\d{4}-\d{2}-\d{2}$/.test(task.startDate) && /^\d{4}-\d{2}-\d{2}$/.test(task.dueDate) &&
    typeof task.url === "string" && Array.isArray(task.topics) && task.topics.every(topic => typeof topic === "string") &&
    (task.cooperation === undefined || (!!task.cooperation && /^[a-f0-9-]{36}$/.test(task.cooperation.shareId) && /^[a-f0-9-]{36}$/.test(task.cooperation.deliveryId))) &&
    (task.topicBoardIds === undefined || (Array.isArray(task.topicBoardIds) && task.topicBoardIds.length === task.topics.length && task.topicBoardIds.every(id => /^[a-zA-Z0-9-]{1,100}$/.test(id)))) &&
    (task.topicBoardContexts === undefined || (!!task.topicBoardContexts && !Array.isArray(task.topicBoardContexts) && typeof task.topicBoardContexts === 'object' && Object.entries(task.topicBoardContexts).every(([id, topic]) => parseBoardLinkDrag(JSON.stringify({ boardId: `local:important-${id}`, name: '', topic })))))
  )) throw new Error("El archivo de importantes no tiene un formato válido.")
  return data.tasks
}

export async function writeImportantTasks(root: FileSystemDirectoryHandle, tasks: ImportantTask[], baseline?: ImportantTask[]) {
 return withWorkspaceFileLock('important-tasks', async () => {
  if (baseline) tasks = mergeCooperation(baseline as unknown as Json, tasks as unknown as Json, await readImportantTasks(root) as unknown as Json) as unknown as ImportantTask[]
  const directory = await root.getDirectoryHandle("progreso", { create: true })
  const file = await directory.getFileHandle("importantes.json", { create: true })
  const writer = await file.createWritable()
  await writer.write(JSON.stringify({ version: 1, tasks }, null, 2))
  await writer.close()
  if (typeof window !== "undefined") window.dispatchEvent(new Event("cursado-workspace-saved"))
  return tasks
 })
}

/** Associate the existing document; its board ID and contents never change. */
export async function assignImportantBoard(root: FileSystemDirectoryHandle, taskId: string, board: BoardLinkReference) {
  if (!parseBoardLinkDrag(JSON.stringify(board))) throw new Error('Pizarra inválida.')
  const id = board.boardId.replace(/^local:important-/, '')
  if (!board.boardId.startsWith('local:important-') || !/^[a-zA-Z0-9-]{1,100}$/.test(id)) throw new Error('Pizarra inválida.')
  const previous = await readImportantTasks(root)
  if (!previous.some(task => task.id === taskId)) throw new Error('El importante seleccionado ya no existe.')
  const tasks = previous.map(task => {
    if (task.id !== taskId || task.topicBoardIds?.includes(id)) return task
    return { ...task, topics: [...task.topics, board.name], topicBoardIds: [...(task.topicBoardIds ?? task.topics.map(() => crypto.randomUUID())), id],
      topicBoardContexts: { ...task.topicBoardContexts, [id]: board.topic ?? {} } }
  })
  await writeImportantTasks(root, tasks, previous)
  if (typeof window !== 'undefined') window.dispatchEvent(new Event('cursado-important-board-assigned'))
}
