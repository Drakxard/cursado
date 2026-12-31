export type StudyBoardView = { x: number; y: number; zoom: number; updatedAt: number }

export function studyBoardView(value: unknown): StudyBoardView | null {
  if (!value || typeof value !== 'object') return null
  const view = value as StudyBoardView
  return [view.x, view.y, view.zoom, view.updatedAt].every(number => typeof number === 'number' && Number.isFinite(number)) &&
    view.zoom > 0 && view.zoom <= 5 && view.updatedAt >= 0 ? { x: view.x, y: view.y, zoom: view.zoom, updatedAt: view.updatedAt } : null
}

// The folder is portable; this small synchronous copy covers closing before its final write finishes.
export function rememberStudyBoardView(roomId: string, view: StudyBoardView) {
  try { localStorage.setItem(`study-board-view:${roomId}`, JSON.stringify(view)) } catch { /* The folder still saves the view. */ }
}

export function latestStudyBoardView(roomId: string, saved: unknown): StudyBoardView | null {
  const disk = studyBoardView(saved)
  let cached: StudyBoardView | null = null
  try { cached = studyBoardView(JSON.parse(localStorage.getItem(`study-board-view:${roomId}`) || 'null')) } catch { /* Browser cache is optional. */ }
  return cached && (!disk || cached.updatedAt > disk.updatedAt) ? cached : disk
}
