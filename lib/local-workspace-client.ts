"use client"

import { isNativeReadOnly } from './native-workspace.ts'
import { withWorkspaceFileLock } from './workspace-file-lock.ts'

const WORKSPACE_DB_NAME = "local-workspace"
const WORKSPACE_DB_VERSION = 1
const WORKSPACE_STORE_NAME = "workspace"
const WORKSPACE_ROOT_KEY = "root-handle"
const WORKSPACE_STORAGE_TIMEOUT_MS = 10_000
export const WORKSPACE_IDENTITY_FILE = ".cursado-workspace.json"
export type WorkspaceAccessIssue = "permission" | "unavailable" | "mismatch" | "storage" | "check"

export class WorkspaceAccessError extends Error {
  readonly issue: WorkspaceAccessIssue
  constructor(issue: WorkspaceAccessIssue, message: string, options?: ErrorOptions) {
    super(message, options)
    this.issue = issue
    this.name = "WorkspaceAccessError"
  }
}

export function workspaceAccessIssue(error: unknown): WorkspaceAccessIssue {
  if (error instanceof WorkspaceAccessError) return error.issue
  const name = error instanceof Error ? error.name : ""
  if (["NotAllowedError", "SecurityError"].includes(name)) return "permission"
  if (["NotFoundError", "NotReadableError", "NoModificationAllowedError"].includes(name)) return "unavailable"
  return "check"
}
const LEGACY_INSCREEN_BROWSER_HALF_KEY = "inscreen-config-half"
export const INSCREEN_CONFIG_FILE_NAME = "User.InScreen"
export const DRIVE_CONFIG_FILE_NAME = "User.Drive"
export const SERVICES_FILE_NAME = "User.Services"
export const SERVICES_BACKUP_FILE_NAME = "User.Services.backup"

export type ServicesFileV1 = {
  version: 1
  inscreenToken: string
  driveToken: string
  seedFingerprint: string
  savedAt: string
  validatedAt: string
}

type WorkspaceRecord = {
  id: string
  handle: FileSystemDirectoryHandle
  workspaceId?: string
}

const workspaceIdentities = new WeakMap<FileSystemDirectoryHandle, string>()
const restoredHandles = new WeakSet<FileSystemDirectoryHandle>()

async function readWorkspaceIdentity(handle: FileSystemDirectoryHandle): Promise<string> {
  const file = await (await handle.getFileHandle(WORKSPACE_IDENTITY_FILE)).getFile()
  if (file.size > 1_024) throw new WorkspaceAccessError("mismatch", "La identificación de la carpeta no es válida.")
  let identity: { version?: number; id?: string }
  try { identity = JSON.parse(await file.text()) } catch (cause) {
    throw new WorkspaceAccessError("mismatch", "No se pudo leer la identificación de la carpeta.", { cause })
  }
  if (identity?.version !== 1 || typeof identity.id !== "string" || !/^[a-f0-9-]{36}$/i.test(identity.id)) {
    throw new WorkspaceAccessError("mismatch", "La identificación de la carpeta no es válida.")
  }
  return identity.id
}

async function bindWorkspaceIdentity(handle: FileSystemDirectoryHandle) {
  return withWorkspaceFileLock("workspace-identity", async () => {
    let id: string
    try { id = await readWorkspaceIdentity(handle) } catch (error) {
      if (!(error instanceof DOMException && error.name === "NotFoundError")) throw error
      id = crypto.randomUUID()
      await writeTextFile(handle, WORKSPACE_IDENTITY_FILE, JSON.stringify({ version: 1, id }))
      if (await readWorkspaceIdentity(handle) !== id) throw new WorkspaceAccessError("mismatch", "No se pudo verificar la identificación de la carpeta.")
    }
    workspaceIdentities.set(handle, id)
    return id
  })
}

// A granted browser permission does not mean that a secondary Linux partition
// is mounted. Validate the saved identity before creating any directories.
export async function verifyWorkspaceRoot(handle: FileSystemDirectoryHandle) {
  const expected = workspaceIdentities.get(handle)
  if (!expected && !restoredHandles.has(handle)) return
  try {
    const actual = await readWorkspaceIdentity(handle)
    if (expected && actual !== expected) throw new WorkspaceAccessError("mismatch", "La ruta guardada contiene otra carpeta. Selecciona la carpeta correcta para continuar.")
    workspaceIdentities.set(handle, actual)
  } catch (error) {
    if (!(error instanceof DOMException && error.name === "NotFoundError")) throw error
    if (expected) throw new WorkspaceAccessError("unavailable", "No se encontró la carpeta guardada. Si está en otra partición, monta ese disco en la misma ruta y vuelve a intentar.", { cause: error })
    // Legacy records have no identity yet. Require existing workspace folders;
    // an empty mount point must never be initialized during automatic startup.
    try { await handle.getDirectoryHandle("manifests") } catch (cause) {
      if (!(cause instanceof DOMException && cause.name === "NotFoundError")) throw cause
      throw new WorkspaceAccessError("unavailable", "La carpeta guardada no está disponible. Monta la partición o selecciona nuevamente tu carpeta.", { cause })
    }
  }
}

let cachedWorkspaceHandle: FileSystemDirectoryHandle | null = null
let workspaceHandleLoad: Promise<FileSystemDirectoryHandle | null> | null = null
let readyWorkspaceHandle: FileSystemDirectoryHandle | null = null
let readyInscreenConfigToken = ""
let readyDriveConfigToken = ""
let workspacePersistenceError = ""

export function getWorkspacePersistenceError() { return workspacePersistenceError }

function normalizeServicesFile(value: unknown): ServicesFileV1 {
  const input = value && typeof value === "object" ? value as Record<string, unknown> : {}
  if (input.version !== 1) throw new Error("User.Services tiene una version no compatible.")
  const result: ServicesFileV1 = {
    version: 1,
    inscreenToken: String(input.inscreenToken || "").trim(),
    driveToken: String(input.driveToken || "").trim(),
    seedFingerprint: String(input.seedFingerprint || "").trim(),
    savedAt: String(input.savedAt || "").trim(),
    validatedAt: String(input.validatedAt || "").trim(),
  }
  if (!result.inscreenToken && !result.driveToken) throw new Error("User.Services no contiene ningun servicio.")
  if (result.inscreenToken.length > 12_000 || result.driveToken.length > 12_000) throw new Error("User.Services excede el tamano permitido.")
  if (!Number.isFinite(Date.parse(result.savedAt))) throw new Error("User.Services no tiene una fecha valida.")
  return result
}

async function readServicesFileByName(rootHandle: FileSystemDirectoryHandle, name: string) {
  const handle = await rootHandle.getFileHandle(name)
  return normalizeServicesFile(JSON.parse(await (await handle.getFile()).text()))
}

export async function loadServicesFile(rootHandle: FileSystemDirectoryHandle) {
  try {
    return await readServicesFileByName(rootHandle, SERVICES_FILE_NAME)
  } catch (error) {
    try { return await readServicesFileByName(rootHandle, SERVICES_BACKUP_FILE_NAME) }
    catch (backupError) {
      if (error instanceof DOMException && error.name === "NotFoundError" && backupError instanceof DOMException && backupError.name === "NotFoundError") return null
      throw error
    }
  }
}

async function writeTextFile(rootHandle: FileSystemDirectoryHandle, name: string, contents: string) {
  const handle = await rootHandle.getFileHandle(name, { create: true })
  const writable = await handle.createWritable()
  try { await writable.write(contents) } finally { await writable.close() }
}

export async function persistServicesFile(rootHandle: FileSystemDirectoryHandle, input: Omit<ServicesFileV1, "version" | "savedAt"> & { savedAt?: string }) {
  const current = await readServicesFileByName(rootHandle, SERVICES_FILE_NAME).catch(() => null)
  if (current) await writeTextFile(rootHandle, SERVICES_BACKUP_FILE_NAME, JSON.stringify(current, null, 2))
  const next = normalizeServicesFile({ ...input, version: 1, savedAt: input.savedAt || new Date().toISOString() })
  await writeTextFile(rootHandle, SERVICES_FILE_NAME, JSON.stringify(next, null, 2))
  const verified = await readServicesFileByName(rootHandle, SERVICES_FILE_NAME)
  if (JSON.stringify(verified) !== JSON.stringify(next)) throw new Error("User.Services se escribio, pero no pudo verificarse.")
  return verified
}

export async function removeLegacyServiceFiles(rootHandle: FileSystemDirectoryHandle, services: { inscreen: boolean; drive: boolean }) {
  const names = [services.inscreen ? INSCREEN_CONFIG_FILE_NAME : "", services.drive ? DRIVE_CONFIG_FILE_NAME : ""].filter(Boolean)
  for (const name of names) {
    try { await rootHandle.removeEntry(name) } catch (error) {
      if (!(error instanceof DOMException && error.name === "NotFoundError")) throw error
    }
  }
}

export async function removeServicesFile(rootHandle: FileSystemDirectoryHandle) {
  try { await rootHandle.removeEntry(SERVICES_FILE_NAME) } catch (error) {
    if (!(error instanceof DOMException && error.name === "NotFoundError")) throw error
  }
}

function openWorkspaceDb() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = window.indexedDB.open(WORKSPACE_DB_NAME, WORKSPACE_DB_VERSION)
    let expired = false
    const timeout = window.setTimeout(() => {
      expired = true
      reject(new Error("El navegador no pudo abrir la carpeta guardada a tiempo. Cierra otras pestañas de Cursado e intenta de nuevo."))
    }, WORKSPACE_STORAGE_TIMEOUT_MS)

    request.onupgradeneeded = () => {
      const database = request.result
      if (!database.objectStoreNames.contains(WORKSPACE_STORE_NAME)) {
        database.createObjectStore(WORKSPACE_STORE_NAME, { keyPath: "id" })
      }
    }

    request.onsuccess = () => {
      window.clearTimeout(timeout)
      if (expired) request.result.close()
      else {
        request.result.onversionchange = () => request.result.close()
        resolve(request.result)
      }
    }
    request.onerror = () => {
      window.clearTimeout(timeout)
      reject(request.error ?? new Error("No se pudo abrir IndexedDB."))
    }
    request.onblocked = () => {
      window.clearTimeout(timeout)
      expired = true
      reject(new Error("Otra pestaña está bloqueando el acceso a la carpeta guardada. Cierra las otras pestañas de Cursado e intenta de nuevo."))
    }
  })
}

async function withStore<T>(mode: IDBTransactionMode, handler: (store: IDBObjectStore) => void | Promise<T>) {
  const database = await openWorkspaceDb()

  try {
    return await new Promise<T>((resolve, reject) => {
      const transaction = database.transaction(WORKSPACE_STORE_NAME, mode)
      const store = transaction.objectStore(WORKSPACE_STORE_NAME)
      let result: T
      const timeout = window.setTimeout(() => {
        reject(new Error("No se pudo recuperar la carpeta guardada. Selecciona la carpeta para continuar."))
        try { transaction.abort() } catch {}
      }, WORKSPACE_STORAGE_TIMEOUT_MS)
      transaction.oncomplete = () => { window.clearTimeout(timeout); resolve(result) }
      transaction.onerror = () => { window.clearTimeout(timeout); reject(transaction.error ?? new Error("No se pudo completar la transaccion.")) }
      transaction.onabort = () => { window.clearTimeout(timeout); reject(transaction.error ?? new Error("La transaccion fue abortada.")) }
      Promise.resolve(handler(store))
        .then((value) => {
          result = value as T
        })
        .catch(error => { window.clearTimeout(timeout); reject(error) })
    })
  } finally {
    database.close()
  }
}

export function supportsWorkspacePicker() {
  return typeof window !== "undefined" && "showDirectoryPicker" in window
}

export async function loadWorkspaceHandle() {
  if (cachedWorkspaceHandle) return cachedWorkspaceHandle
  if (workspaceHandleLoad) return workspaceHandleLoad

  workspaceHandleLoad = withStore<FileSystemDirectoryHandle | null>("readonly", (store) => {
    return new Promise<FileSystemDirectoryHandle | null>((resolve, reject) => {
      const request = store.get(WORKSPACE_ROOT_KEY)
      request.onsuccess = () => {
        const record = request.result as WorkspaceRecord | undefined
        if (record?.handle) {
          restoredHandles.add(record.handle)
          if (record.workspaceId) workspaceIdentities.set(record.handle, record.workspaceId)
        }
        resolve(record?.handle ?? null)
      }
      request.onerror = () => reject(request.error ?? new Error("No se pudo leer la carpeta guardada."))
    })
  })

  try {
    cachedWorkspaceHandle = await workspaceHandleLoad
    return cachedWorkspaceHandle
  } finally {
    workspaceHandleLoad = null
  }
}

export async function persistWorkspaceHandle(handle: FileSystemDirectoryHandle) {
  const workspaceId = await bindWorkspaceIdentity(handle)
  await withStore<void>("readwrite", (store) => {
    store.put({
      id: WORKSPACE_ROOT_KEY,
      handle,
      workspaceId,
    } satisfies WorkspaceRecord)
  })
  cachedWorkspaceHandle = handle
  workspacePersistenceError = ""
  // Storage persistence protects IndexedDB from eviction. Folder permission is
  // separate and remains controlled by requestPermission and the browser.
  try { void navigator.storage?.persist?.().catch(() => {}) } catch {}
}

export async function clearLegacyInscreenBrowserHalf() {
  await withStore<void>("readwrite", (store) => {
    store.delete(LEGACY_INSCREEN_BROWSER_HALF_KEY)
  })
}

export async function loadInscreenFileHalf(rootHandle: FileSystemDirectoryHandle) {
  try {
    const handle = await rootHandle.getFileHandle(INSCREEN_CONFIG_FILE_NAME)
    const file = await handle.getFile()
    const parsed = JSON.parse(await file.text()) as { version?: number; half?: string }
    return parsed.version === 2 ? String(parsed.half || "") : ""
  } catch (error) {
    if (error instanceof DOMException && error.name === "NotFoundError") return ""
    throw error
  }
}

export async function persistInscreenFileHalf(rootHandle: FileSystemDirectoryHandle, half: string) {
  const handle = await rootHandle.getFileHandle(INSCREEN_CONFIG_FILE_NAME, { create: true })
  const writable = await handle.createWritable()
  try {
    await writable.write(JSON.stringify({ version: 2, half }, null, 2))
  } finally {
    await writable.close()
  }
}

export async function loadDriveFileHalf(rootHandle: FileSystemDirectoryHandle) {
  try {
    const handle = await rootHandle.getFileHandle(DRIVE_CONFIG_FILE_NAME)
    const parsed = JSON.parse(await (await handle.getFile()).text()) as { version?: number; half?: string }
    return parsed.version === 1 ? String(parsed.half || "") : ""
  } catch (error) {
    if (error instanceof DOMException && error.name === "NotFoundError") return ""
    throw error
  }
}

export async function persistDriveFileHalf(rootHandle: FileSystemDirectoryHandle, half: string) {
  const handle = await rootHandle.getFileHandle(DRIVE_CONFIG_FILE_NAME, { create: true })
  const writable = await handle.createWritable()
  try { await writable.write(JSON.stringify({ version: 1, half }, null, 2)) } finally { await writable.close() }
}

export async function removeDriveFileHalf(rootHandle: FileSystemDirectoryHandle) {
  try { await rootHandle.removeEntry(DRIVE_CONFIG_FILE_NAME) } catch (error) {
    if (!(error instanceof DOMException && error.name === "NotFoundError")) throw error
  }
}

export function getReadyWorkspaceHandle() {
  return readyWorkspaceHandle
}

export function setReadyWorkspaceHandle(handle: FileSystemDirectoryHandle | null) {
  readyWorkspaceHandle = handle
  if (handle) cachedWorkspaceHandle = handle
  else {
    readyInscreenConfigToken = ""
    readyDriveConfigToken = ""
  }
}

export function getReadyInscreenConfigToken() {
  return readyInscreenConfigToken
}

export function setReadyInscreenConfigToken(value: string) {
  readyInscreenConfigToken = String(value || "")
}

export function getReadyDriveConfigToken() { return readyDriveConfigToken }
export function setReadyDriveConfigToken(value: string) { readyDriveConfigToken = String(value || "") }

export async function queryWorkspacePermission(handle: FileSystemDirectoryHandle, mode: FileSystemPermissionMode = "readwrite") {
  let timeout: ReturnType<typeof setTimeout> | undefined
  try {
    return await Promise.race([
      handle.queryPermission({ mode }),
      new Promise<PermissionState>((_, reject) => { timeout = setTimeout(() => reject(new WorkspaceAccessError("check", "Chrome no respondió al consultar el permiso de la carpeta. Reintenta el acceso; esto no significa que hayas perdido el permiso.")), 10_000) }),
    ])
  } finally {
    clearTimeout(timeout)
  }
}

export async function requestWorkspacePermission(handle: FileSystemDirectoryHandle, mode: FileSystemPermissionMode = "readwrite") {
  try {
    return await handle.requestPermission({ mode })
  } catch {
    return "denied" as PermissionState
  }
}

export async function ensureWorkspaceSubdirectories(rootHandle: FileSystemDirectoryHandle) {
  if (isNativeReadOnly()) return
  await verifyWorkspaceRoot(rootHandle)
  await Promise.all(
    ["cronograma", "teoria", "practica", "audio", "manifests"].map((directoryName) =>
      rootHandle.getDirectoryHandle(directoryName, { create: true })
    )
  )
}

export async function pickWorkspaceRootHandle(startIn?: FileSystemDirectoryHandle) {
  // Invoke the native prompt directly in the click, before any asynchronous work.
  // Selecting with readwrite already grants permission; do not request it twice.
  const handle = await window.showDirectoryPicker({ id: "cursado-workspace", mode: "readwrite", ...(startIn ? { startIn } : {}) })
  await bindWorkspaceIdentity(handle)
  await ensureWorkspaceSubdirectories(handle)
  // A blocked browser database must not invalidate a folder the user just allowed.
  try { await persistWorkspaceHandle(handle) } catch {
    cachedWorkspaceHandle = handle
    workspacePersistenceError = "La carpeta funciona en esta sesión, pero el navegador no pudo recordarla. Revisa que no estés en modo privado y que se permita guardar datos del sitio. Al volver a abrir Cursado puede pedirte seleccionarla otra vez."
  }
  setReadyWorkspaceHandle(handle)
  return handle
}

