import { importantTaskSnapshot, type ImportantTaskSnapshot } from './important-task-link.ts'

export const BOARD_PDF_MIME = 'application/x-cursado-board-pdf'
export type BoardPdfReference = {
  materialId: number
  subjectId: string
  fileName: string
  workspaceFileId: string | null
  sharedFileId?: string
  sharedPdf?: { roomId: string; hash: string; size: number }
}
export function boardPdfReference(value: unknown): BoardPdfReference | null {
  if (!value || typeof value !== 'object') return null
  const v = value as BoardPdfReference
  if (!Number.isSafeInteger(v.materialId) || v.materialId < 1 ||
    typeof v.subjectId !== 'string' || !v.subjectId || v.subjectId.length > 200 ||
    typeof v.fileName !== 'string' || v.fileName.length > 500 || !/\.pdf$/i.test(v.fileName) ||
    !(v.workspaceFileId === null || (typeof v.workspaceFileId === 'string' &&
      v.workspaceFileId.startsWith('workspace://') && v.workspaceFileId.length <= 2000 &&
      !/[\\\x00-\x1f]/.test(v.workspaceFileId) && !v.workspaceFileId.slice(12).split('/').some(p=>!p || p==='.' || p==='..')))) return null
  if(v.sharedFileId!==undefined && !/^[a-zA-Z0-9_-]{1,200}$/.test(v.sharedFileId))return null
  if(v.sharedPdf && (!/^study-[a-f0-9-]{36}$/.test(v.sharedPdf.roomId) || !/^[a-f0-9]{64}$/.test(v.sharedPdf.hash) || !Number.isSafeInteger(v.sharedPdf.size) || v.sharedPdf.size < 1 || v.sharedPdf.size > 100*1024*1024)) return null
  return { materialId:v.materialId, subjectId:v.subjectId, fileName:v.fileName, workspaceFileId:v.workspaceFileId, ...(v.sharedFileId?{sharedFileId:v.sharedFileId}:{}), ...(v.sharedPdf ? {sharedPdf:{roomId:v.sharedPdf.roomId,hash:v.sharedPdf.hash,size:v.sharedPdf.size}} : {}) }
}
export function parseBoardPdfDrag(value: string): BoardPdfReference | null {
  try { return boardPdfReference(JSON.parse(value)) } catch { return null }
}

export const BOARD_IMPORTANT_MIME = 'application/x-cursado-important'
export const BOARD_LINK_MIME = 'application/x-cursado-board-link'
export type BoardLinkReference = {
  boardId: string
  name: string
  topic?: { cooperationSubjectId?: string; cooperationWeekNumber?: number; pdfReferences?: BoardPdfReference[] }
}
export function parseBoardLinkDrag(text: string): BoardLinkReference | null {
  try {
    const value = JSON.parse(text)
    if (!value || typeof value.boardId !== 'string' || !value.boardId || value.boardId.length > 200 || typeof value.name !== 'string' || value.name.length > 500) return null
    const result: BoardLinkReference = { boardId: value.boardId, name: value.name }
    if (value.topic !== undefined) {
      const topic = value.topic
      if (!value.boardId.startsWith('local:important-') || !/^[a-zA-Z0-9-]{1,100}$/.test(value.boardId.slice(16)) || !topic || typeof topic !== 'object') return null
      if (topic.cooperationSubjectId !== undefined && (typeof topic.cooperationSubjectId !== 'string' || !topic.cooperationSubjectId || topic.cooperationSubjectId.length > 200)) return null
      if (topic.cooperationWeekNumber !== undefined && (!Number.isSafeInteger(topic.cooperationWeekNumber) || topic.cooperationWeekNumber < 1 || topic.cooperationWeekNumber > 1000)) return null
      if (topic.pdfReferences !== undefined && (!Array.isArray(topic.pdfReferences) || topic.pdfReferences.length > 2000 || topic.pdfReferences.some((item: unknown) => !boardPdfReference(item)))) return null
      result.topic = { cooperationSubjectId: topic.cooperationSubjectId, cooperationWeekNumber: topic.cooperationWeekNumber, ...(topic.pdfReferences ? { pdfReferences: topic.pdfReferences.map(boardPdfReference) } : {}) }
    }
    return result
  } catch { return null }
}
export function parseImportantDrag(text:string):{taskId:string; taskSnapshot?:ImportantTaskSnapshot}|null {
  try {
    const value=JSON.parse(text)
    if(typeof value.taskId!=='string'||!value.taskId.length||value.taskId.length>200)return null
    const taskSnapshot=importantTaskSnapshot(value.taskSnapshot)
    return {taskId:value.taskId,...(taskSnapshot?{taskSnapshot}:{})}
  } catch{return null}
}

export const BOARD_SHORTCUT_MIME = 'application/x-cursado-shortcut'
export function parseBoardShortcutDrag(text: string): { name: string; url: string } | null {
  try {
    const value = JSON.parse(text)
    if (typeof value.name !== 'string' || !value.name.trim() || value.name.length > 500 || typeof value.url !== 'string' || value.url.length > 4000) return null
    const url = new URL(value.url)
    if (!['https:', 'http:'].includes(url.protocol)) return null
    return { name: value.name, url: url.href }
  } catch { return null }
}
