// Immutable, content-addressed board assets live beside the existing Yjs draft.
// Both the hosted web app and the local desktop origin can read this folder.
let root: FileSystemDirectoryHandle | null = null
const urls = new Map<string, string>()
const pending = new Map<string, Promise<void>>()
const validKey = (key: string) => /^[a-f0-9]{64}\.(?:png|jpg|jpeg|webp|gif|svg|avif|file)$/.test(key)

async function directory(create: boolean) {
  if (!root) return null
  let dir = root
  for (const name of ['progreso', 'pizarra-sync', 'assets']) dir = await dir.getDirectoryHandle(name, { create })
  return dir
}

export async function initializeStudyAssets() {
  for (const url of urls.values()) URL.revokeObjectURL(url)
  urls.clear()
  // Read the same serialized handle as Estudio. Never open a picker from an iframe.
  root = await new Promise<FileSystemDirectoryHandle | null>(resolve => {
    const request = indexedDB.open('local-workspace', 1)
    request.onupgradeneeded = () => { request.transaction?.abort(); resolve(null) }
    request.onerror = () => resolve(null)
    request.onsuccess = () => {
      const db = request.result
      if (!db.objectStoreNames.contains('workspace')) { db.close(); resolve(null); return }
      const read = db.transaction('workspace').objectStore('workspace').get('root-handle')
      read.onsuccess = () => { db.close(); resolve(read.result?.handle ?? null) }
      read.onerror = () => { db.close(); resolve(null) }
    }
  })
  try {
    const dir = await directory(false)
    if (dir) for await (const [key, handle] of (dir as FileSystemDirectoryHandle & { entries(): AsyncIterableIterator<[string, FileSystemHandle]> }).entries()) if (handle.kind === 'file' && validKey(key)) {
      const file = await (handle as FileSystemFileHandle).getFile()
      if (file.size) urls.set(key, URL.createObjectURL(file))
    }
  } catch (error) {
    if (!(error instanceof DOMException && error.name === 'NotFoundError')) root = null
  }
}

export function studyAssetUrl(key: string) { return urls.get(key) }
export function canStoreStudyAssets() { return Boolean(root) }

export async function saveStudyAsset(key: string, blob: Blob) {
  if (!validKey(key)) throw new Error('Identificador de archivo local inválido.')
  if (urls.has(key)) return
  if (pending.has(key)) return pending.get(key)
  const write = (async () => {
    const dir = await directory(true)
    if (!dir) throw new Error('Conectá la carpeta de Estudio para guardar este archivo sin internet.')
    const file = await dir.getFileHandle(key, { create: true })
    const writer = await file.createWritable()
    try { await writer.write(blob); await writer.close() }
    catch (error) { await writer.abort().catch(() => {}); throw error }
    urls.set(key, URL.createObjectURL(blob))
  })()
  pending.set(key, write)
  try { await write } finally { pending.delete(key) }
}

export async function localStudyUpload(blob: Blob, extension: string) {
  const digest = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer())
  const key = [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('') + '.' + extension
  await saveStudyAsset(key, blob)
  return key
}
