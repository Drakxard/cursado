export type ImportantTaskSnapshot = { text: string; startDate: string; dueDate: string }

export function importantLinkDays(dueDate: string, today = new Date()) {
  return Math.max(0, Math.ceil((Date.parse(`${dueDate}T00:00:00Z`) - Date.UTC(today.getFullYear(), today.getMonth(), today.getDate())) / 86400000))
}

export function importantCountdownStyle(days: number) {
  return days === 1 ? {kind:'urgent' as const,from:'#f97316',to:'#ef4444'}
    : days >= 3 ? {kind:'calm' as const,from:'#22c55e',to:'#059669'}
    : {kind:'soon' as const,from:'#facc15',to:'#fb923c'}
}

export function importantTaskSnapshot(value: unknown): ImportantTaskSnapshot | undefined {
  if (!value || typeof value !== 'object') return
  const task = value as ImportantTaskSnapshot
  const date = (value: string) => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    Number.isFinite(Date.parse(`${value}T12:00:00Z`)) && new Date(`${value}T12:00:00Z`).toISOString().slice(0, 10) === value
  if (typeof task.text !== 'string' || task.text.length > 10000 || !date(task.startDate) || !date(task.dueDate)) return
  return { text: task.text, startDate: task.startDate, dueDate: task.dueDate }
}

export function importantLinkPresentation(snapshot: ImportantTaskSnapshot | undefined, missing: boolean, taskId: string, fallback = 'Tarea del calendario', today = new Date()) {
  const name = snapshot?.text || fallback
  const detail = `${name}${snapshot ? ` · ${snapshot.dueDate}` : ''}`
  return {
    label: snapshot ? `${importantLinkDays(snapshot.dueDate, today)}d` : missing ? 'Sin tarea' : 'Cargando…',
    title: missing
      ? `${detail}. Esta tarea no está en los Importantes de la carpeta abierta. Referencia conservada: ${taskId}.`
      : `${detail}. Abrir en el calendario.`,
  }
}
