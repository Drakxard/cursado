"use client"

import { createContext, useContext, useEffect, useMemo, useRef, useState } from "react"
import { usePathname } from "next/navigation"
import QRCode from "qrcode"
import { ServicesEditor } from "@/components/services-editor"
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog"
import { SERVICE_GROUPS, emptyServicesDraft, type ServiceGroup, type ServicesDraft, type ServicesStatus } from "@/lib/services-config"
import { FILE_CLOUD_SYNC_ENABLED, LOCAL_FILES_MESSAGE } from '@/lib/file-sync-policy'

import { LocalFetchInterceptor } from "@/components/local-fetch-interceptor"
import { AzureWorkspaceSyncControls, useAzureWorkspaceSync } from "@/components/azure-workspace-sync"
import {
  clearLegacyInscreenBrowserHalf,
  ensureWorkspaceSubdirectories,
  loadInscreenFileHalf,
  loadDriveFileHalf,
  loadServicesFile,
  loadWorkspaceHandle,
  getWorkspacePersistenceError,
  workspaceAccessIssue,
  type WorkspaceAccessIssue,
  pickWorkspaceRootHandle,
  queryWorkspacePermission,
  requestWorkspacePermission,
  persistServicesFile,
  removeLegacyServiceFiles,
  removeServicesFile,
  setReadyInscreenConfigToken,
  getReadyInscreenConfigToken,
  setReadyDriveConfigToken,
  getReadyDriveConfigToken,
  setReadyWorkspaceHandle,
  supportsWorkspacePicker,
} from "@/lib/local-workspace-client"
import { applyLocalDriveDuplicateCleanup, enqueueAllLocalMaterialsForDrive, getLocalDriveReferencedFileIds, getLocalDriveSyncSummary, getLocalWidgetTargetSyncSummary, processLocalDriveSyncQueue, processLocalWidgetTargetSyncQueue, refreshAllLocalMaterialWidgetTargets } from "@/lib/local-workspace-data"

type LocalWorkspaceContextValue = {
  isReady: boolean
  rootHandle: FileSystemDirectoryHandle | null
  permissionState: PermissionState | "unsupported"
  reselectWorkspace: () => Promise<void>
}

type LocalWorkspaceBootState = "checking" | "prompt" | "recover" | "unsupported" | "configure" | "ready"

type DriveStatus = { connected: boolean; email?: string; rootFolderName?: string; rootFolderLink?: string; error?: string }
type DriveSummary = { synced: number; pending: number; failed: number; errors: string[] }
type WidgetTargetSummary = { pending: number; failed: number; errors: string[]; revision: number; lastPublishedAt: string }
type ApiStatus = ServicesStatus

type InscreenConfigValues = ServicesDraft
const EMPTY_INSCREEN_CONFIG = emptyServicesDraft()

const INSCREEN_CONFIG_SKIPPED_KEY = "inscreen.config-skipped.v1"

function isInscreenConfigurationSkipped() {
  try {
    return window.localStorage.getItem(INSCREEN_CONFIG_SKIPPED_KEY) === "1"
  } catch {
    return false
  }
}

function setInscreenConfigurationSkipped(skipped: boolean) {
  try {
    if (skipped) window.localStorage.setItem(INSCREEN_CONFIG_SKIPPED_KEY, "1")
    else window.localStorage.removeItem(INSCREEN_CONFIG_SKIPPED_KEY)
  } catch {}
}

const LocalWorkspaceContext = createContext<LocalWorkspaceContextValue | null>(null)

function WorkspaceModal({
  bootState,
  error,
  canRecover,
  authorizing,
  accessIssue,
  retrying,
  onRetry,
  onRecover,
  onSelect,
}: {
  bootState: Exclude<LocalWorkspaceBootState, "ready">
  error: string
  canRecover: boolean
  authorizing: boolean
  accessIssue: WorkspaceAccessIssue
  retrying: boolean
  onRetry: () => void
  onRecover: () => Promise<void>
  onSelect: () => Promise<void>
}) {
  const isRecovering = bootState === "recover"
  const isUnsupported = bootState === "unsupported"
  const unavailable = accessIssue === "unavailable"
  if (bootState === "checking") return null

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/15 px-5">
      <div role="dialog" aria-modal="true" aria-labelledby="workspace-title" className="w-full max-w-sm rounded-xl border border-slate-200 bg-white p-5 text-slate-900 shadow-lg">
        <h2 id="workspace-title" className="text-base font-medium">
          {isUnsupported ? "Navegador no compatible" : isRecovering ? unavailable ? "Carpeta no disponible" : "Sin acceso a la carpeta" : "Selecciona tu carpeta"}
        </h2>
        <p className="mt-2 text-sm text-slate-600">
          {isUnsupported ? "Abre Cursado en una versión actual de Chrome o Edge, también en Linux Mint. Este navegador no permite leer y guardar directamente en tu carpeta." : isRecovering && unavailable ? "La carpeta sigue guardada. Si está en otra partición, abre ese disco en Archivos para montarlo. Cursado volverá a comprobar el acceso automáticamente. Para evitarlo al reiniciar Linux, configura el montaje al inicio en Discos, conservando la misma ruta." : isRecovering && accessIssue === "permission" && canRecover ? "Chrome necesita confirmar el permiso de la carpeta guardada. Si ya elegiste «Permitir en cada visita», comprueba también que el disco esté montado en la misma ruta." : isRecovering ? "No se pudo comprobar el acceso a tu carpeta. Puedes reintentarlo sin volver a seleccionarla." : "Elige la carpeta de tus materiales."}
        </p>
        {error ? <p role="alert" className="mt-2 text-sm text-red-700">{error}</p> : null}
        <div className="mt-4 flex flex-wrap gap-2">
          {isRecovering ? <button type="button" disabled={retrying} onClick={onRetry} className="rounded-lg border border-slate-300 px-3 py-2 text-sm disabled:opacity-50">{retrying ? "Comprobando acceso…" : "Reintentar acceso"}</button> : null}
          {isRecovering && canRecover && accessIssue === "permission" ? (
            <button type="button" disabled={authorizing} onClick={() => void onRecover()} className="rounded-lg bg-slate-900 px-3 py-2 text-sm text-white disabled:opacity-50">
              {authorizing ? "Esperando permiso…" : "Recuperar permiso"}
            </button>
          ) : null}
          {!isUnsupported ? (
            <button type="button" onClick={() => void onSelect()} disabled={!supportsWorkspacePicker()} className="rounded-lg border border-slate-300 px-3 py-2 text-sm disabled:opacity-50">
              {isRecovering ? "Cambiar carpeta" : "Seleccionar carpeta"}
            </button>
          ) : null}
        </div>
      </div>
    </div>
  )
}

function InscreenConfigModal({
  step,
  values,
  error,
  saving,
  onChange,
  onBack,
  onNext,
  onSave,
  onSkip,
  qrDataUrl,
  pairingExpiresAt,
  devices,
  onRegenerateQr,
  onRevokeDevice,
  onFinish,
}: {
  step: number
  values: InscreenConfigValues
  error: string
  saving: boolean
  onChange: (field: keyof InscreenConfigValues, value: string) => void
  onBack: () => void
  onNext: () => void
  onSave: () => void
  onSkip: () => void
  qrDataUrl: string
  pairingExpiresAt: string
  devices: Array<{ deviceId: string; enabled: boolean; createdAt: string }>
  onRegenerateQr: () => void
  onRevokeDevice: (deviceId: string) => void
  onFinish: () => void
}) {
  const inputClass = "mt-2 h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900 outline-none transition focus:border-sky-500 focus:ring-2 focus:ring-sky-100"
  const secretField = (field: keyof InscreenConfigValues, label: string, placeholder = "") => (
    <label className="block text-sm font-medium text-slate-700">
      {label}
      <input type="password" autoComplete="off" value={values[field]} placeholder={placeholder} onChange={(event) => onChange(field, event.target.value)} className={inputClass} />
    </label>
  )

  return (
    <div className="fixed inset-0 z-[110] flex items-center justify-center bg-slate-900/25 px-6 backdrop-blur-sm">
      <div className="w-full max-w-xl rounded-3xl border border-slate-200 bg-white p-7 text-slate-900 shadow-2xl">
        <div className="flex items-center justify-between gap-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.24em] text-sky-700">Configuración InScreen</p>
            <h2 className="mt-2 text-2xl font-semibold">Conecta tus servicios</h2>
          </div>
          <span className="rounded-full bg-sky-50 px-3 py-1 text-sm font-medium text-sky-700">{step === 0 ? "Groq" : "Cloudflare R2"}</span>
        </div>
        <p className="mt-3 text-sm leading-6 text-slate-600">
          Tus credenciales se cifran en el servidor y se guardan como sobres opacos dentro de `User.Services`. El archivo puede compartirse entre tus dos sistemas operativos y nunca contiene claves en texto plano.
        </p>
        <div className="mt-6 space-y-4">
          {step === 0 ? (
            <>
              <h3 className="text-lg font-semibold">Groq</h3>
              <p className="text-sm text-slate-600">Se usa para traducir el texto seleccionado en PDF.js.</p>
              {secretField("GROQ_API_KEY", "GROQ_API_KEY")}
            </>
          ) : null}
          {step === 1 ? (
            <>
              <h3 className="text-lg font-semibold">Cloudflare R2</h3>
              <div className="grid gap-4 sm:grid-cols-2">
                <label className="block text-sm font-medium text-slate-700">R2_BUCKET_NAME<input value={values.R2_BUCKET_NAME} onChange={(event) => onChange("R2_BUCKET_NAME", event.target.value)} className={inputClass} /></label>
                <label className="block text-sm font-medium text-slate-700">R2_ENDPOINT<input type="url" value={values.R2_ENDPOINT} placeholder="https://...r2.cloudflarestorage.com" onChange={(event) => onChange("R2_ENDPOINT", event.target.value)} className={inputClass} /></label>
                {secretField("R2_ACCESS_KEY_ID", "R2_ACCESS_KEY_ID")}
                {secretField("R2_SECRET_ACCESS_KEY", "R2_SECRET_ACCESS_KEY")}
              </div>
            </>
          ) : null}
          {step === 3 ? (
            <>
              <h3 className="text-lg font-semibold">Vincular telefono</h3>
              <p className="text-sm text-slate-600">Abri InScreen en Android y escanea este QR. Vence en cinco minutos y no contiene credenciales legibles.</p>
              <div className="flex min-h-64 items-center justify-center rounded-2xl border border-slate-200 bg-slate-50 p-4">
                {qrDataUrl ? <img src={qrDataUrl} alt="QR para vincular InScreen Android" className="h-60 w-60" /> : <p className="text-sm text-slate-500">Generando QR seguro...</p>}
              </div>
              {pairingExpiresAt ? <p className="text-center text-xs text-slate-500">Valido hasta {new Date(pairingExpiresAt).toLocaleTimeString()}</p> : null}
              <button type="button" onClick={onRegenerateQr} disabled={saving} className="h-10 w-full rounded-xl border border-slate-300 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40">Generar otro QR</button>
              {devices.length ? <div className="space-y-2">
                <p className="text-sm font-semibold text-slate-700">Dispositivos</p>
                {devices.map((device) => <div key={device.deviceId} className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 px-3 py-2 text-xs">
                  <span>{device.deviceId.slice(0, 8)} · {device.enabled ? "Activo" : "Revocado"}</span>
                  {device.enabled ? <button type="button" onClick={() => onRevokeDevice(device.deviceId)} className="font-semibold text-red-600">Revocar</button> : null}
                </div>)}
              </div> : null}
            </>
          ) : null}
        </div>
        {error ? <p className="mt-5 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p> : null}
        <div className="mt-7 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            {step < 2 ? <button type="button" onClick={onBack} disabled={saving} className="h-11 rounded-xl border border-slate-300 px-5 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40">Volver a servicios</button> : null}
          </div>
          {step < 2 ? (
            <button type="button" onClick={onSave} disabled={saving} className="h-11 rounded-xl bg-sky-600 px-6 text-sm font-semibold text-white hover:bg-sky-500 disabled:opacity-50">{saving ? "Protegiendo..." : "Guardar"}</button>
          ) : step === 2 ? (
            <button type="button" onClick={onSave} disabled={saving} className="h-11 rounded-xl bg-sky-600 px-6 text-sm font-semibold text-white hover:bg-sky-500 disabled:opacity-50">Guardar</button>
          ) : <button type="button" onClick={onFinish} disabled={saving} className="h-11 rounded-xl bg-sky-600 px-6 text-sm font-semibold text-white hover:bg-sky-500 disabled:opacity-50">Finalizar</button>}
        </div>
      </div>
    </div>
  )
}

function ServicesPanel({ apis, drive, azure, summary, widgetSummary, servicesFileMessage, busy, error, driveCleanupMessage, onConfigureGroq, onConfigureR2, onConfigureService, onPair, onConnect, onDisconnect, onSync, onCleanupDrive, onRetryWidgets, onClose }: {
  apis: ApiStatus
  drive: DriveStatus
  azure: ReturnType<typeof useAzureWorkspaceSync>
  summary: DriveSummary
  widgetSummary: WidgetTargetSummary
  servicesFileMessage: string
  busy: boolean
  error: string
  driveCleanupMessage: string
  onConfigureGroq: () => void
  onConfigureR2: () => void
  onConfigureService: (group: ServiceGroup) => void
  onPair: () => void
  onConnect: () => void
  onDisconnect: () => void
  onSync: () => void
  onCleanupDrive: () => void
  onRetryWidgets: () => void
  onClose: () => void
}) {
  return <Dialog open onOpenChange={open => { if (!open && !busy) onClose() }}>
    <DialogContent className="max-h-[85dvh] max-w-[calc(100%-2rem)] overflow-y-auto rounded-2xl bg-white p-5 text-slate-900 sm:max-w-xl">
      <DialogTitle>Servicios</DialogTitle>
      <DialogDescription>User.Services guarda tus conexiones cifradas.</DialogDescription>
      <div className="grid grid-cols-2 gap-2">
        {SERVICE_GROUPS.map(group => <button key={group.id} type="button" disabled={busy}
          onClick={() => group.id === 'groq' ? onConfigureGroq() : group.id === 'r2' ? onConfigureR2() : onConfigureService(group.id)}
          className="rounded-xl border border-slate-200 p-3 text-left hover:bg-slate-50 focus-visible:ring-2 focus-visible:ring-sky-500">
          <span className="block text-sm font-medium">{group.name}</span>
          <span className={apis[group.id] ? 'text-xs text-emerald-700' : 'text-xs text-slate-500'}>{apis[group.id] ? 'Configurado' : 'Agregar'}</span>
        </button>)}
      </div>
      {servicesFileMessage ? <p className="text-xs text-emerald-700">{servicesFileMessage}</p> : null}
      {FILE_CLOUD_SYNC_ENABLED ? <details className="rounded-xl border p-3 text-sm">
        <summary className="cursor-pointer font-medium">Sincronizacion y dispositivos</summary>
        <div className="mt-3 space-y-3">
          {azure.status?.configured ? <AzureWorkspaceSyncControls sync={azure} /> : <div>
            <p className="text-xs">Google Drive: {drive.connected ? `${drive.email} - ${summary.synced} sincronizados, ${summary.pending} pendientes` : 'Sin cuenta conectada'}</p>
            <div className="mt-2 flex flex-wrap gap-2">
              <button type="button" onClick={onConnect} disabled={busy} className="rounded-lg border px-3 py-2">{drive.connected ? 'Cambiar cuenta' : 'Conectar Google Drive'}</button>
              {drive.connected ? <><button type="button" onClick={onSync} disabled={busy} className="rounded-lg border px-3 py-2">Sincronizar existentes</button><button type="button" onClick={onCleanupDrive} disabled={busy} className="rounded-lg border px-3 py-2">Limpiar duplicados</button><button type="button" onClick={onDisconnect} disabled={busy} className="rounded-lg border px-3 py-2">Desconectar</button></> : null}
            </div>
            {drive.rootFolderLink ? <a href={drive.rootFolderLink} target="_blank" rel="noreferrer" className="mt-2 block text-xs underline">Abrir carpeta de Drive</a> : null}
            {summary.errors.map((message,index) => <p className="text-xs text-amber-800" key={index}>{message}</p>)}
          </div>}
          <p className="text-xs">Widgets InScreen: {widgetSummary.pending} pendientes, {widgetSummary.failed} con error</p>
          {widgetSummary.errors.map((message,index) => <p className="text-xs text-amber-800" key={index}>{message}</p>)}
          <p className="text-xs text-slate-600">R2 revision {widgetSummary.revision} · {widgetSummary.pending} pendientes · {widgetSummary.failed} con error</p>
          <div className="flex gap-2"><button type="button" onClick={onPair} disabled={busy || !apis.r2} className="rounded-lg border px-3 py-2 disabled:opacity-50">Vincular telefono</button>{widgetSummary.pending > 0 || widgetSummary.failed > 0 ? <button type="button" onClick={onRetryWidgets} disabled={busy} className="rounded-lg border px-3 py-2">Reintentar widgets</button> : null}</div>
        </div>
      </details> : <p className="rounded-xl border p-3 text-sm">{LOCAL_FILES_MESSAGE}</p>}
      {driveCleanupMessage ? <p className="text-xs text-emerald-700">{driveCleanupMessage}</p> : null}
      {error ? <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p> : null}
      <div className="flex justify-end"><button type="button" onClick={onClose} disabled={busy} className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white">Cerrar</button></div>
    </DialogContent>
  </Dialog>
}

async function unlockWorkspaceServices(handle: FileSystemDirectoryHandle, validate = true): Promise<{ ok: boolean; missing?: boolean; error: string; migrated?: boolean }> {
  if (validate) await clearLegacyInscreenBrowserHalf()
  const services = await loadServicesFile(handle)
  if (services) {
    setReadyInscreenConfigToken(services.inscreenToken)
    setReadyDriveConfigToken(services.driveToken)
    if (!validate) return { ok: true, error: "" }
    const failures: string[] = []
    if (services.inscreenToken) {
      const response = await fetch("/api/inscreen/config/status", { cache: "no-store", headers: { "x-inscreen-config-token": services.inscreenToken } })
      const payload = await response.json().catch(() => null) as { configured?: boolean; seedFingerprint?: string; error?: string } | null
      if (!response.ok || !payload?.configured) failures.push(
        services.seedFingerprint && payload?.seedFingerprint && services.seedFingerprint !== payload.seedFingerprint
          ? "User.Services/InScreen: INSCREEN_CONFIG_SEED no coincide con la usada para crear el archivo."
          : `User.Services/InScreen: ${payload?.error || "no se pudo validar"}`
      )
    }
    if (services.driveToken) {
      const response = await fetch("/api/google/drive/status", { cache: "no-store", headers: { "x-drive-config-token": services.driveToken } })
      const payload = await response.json().catch(() => null) as (DriveStatus & { seedFingerprint?: string }) | null
      if (!response.ok || !payload?.connected) failures.push(
        services.seedFingerprint && payload?.seedFingerprint && services.seedFingerprint !== payload.seedFingerprint
          ? "User.Services/Drive: INSCREEN_CONFIG_SEED no coincide con la usada para crear el archivo."
          : `User.Services/Drive: ${payload?.error || "no se pudo validar"}`
      )
    }
    return { ok: true, error: failures.join(" · ") }
  }

  // Legacy service migration is an explicit Services action, not folder access.
  if (!validate) return { ok: false, missing: true, error: "" }

  let inscreenToken = ""
  let driveToken = ""
  let seedFingerprint = ""
  const errors: string[] = []
  const inscreenHalf = await loadInscreenFileHalf(handle)
  if (inscreenHalf) {
    const response = await fetch("/api/inscreen/config/unlock", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ fileHalf: inscreenHalf }) })
    const payload = await response.json().catch(() => null) as { token?: string; seedFingerprint?: string; error?: string } | null
    if (response.ok && payload?.token) { inscreenToken = payload.token; seedFingerprint = payload.seedFingerprint || "" }
    else errors.push(`InScreen: ${payload?.error || "no se pudo migrar"}`)
  }
  const driveHalf = await loadDriveFileHalf(handle)
  if (driveHalf) {
    const response = await fetch("/api/google/drive/migrate", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ fileHalf: driveHalf }) })
    const payload = await response.json().catch(() => null) as { driveToken?: string; seedFingerprint?: string; error?: string } | null
    if (response.ok && payload?.driveToken) { driveToken = payload.driveToken; seedFingerprint ||= payload.seedFingerprint || "" }
    else errors.push(`Drive: ${payload?.error || "no se pudo migrar"}`)
  }
  if (!inscreenToken && !driveToken) {
    setReadyInscreenConfigToken("")
    setReadyDriveConfigToken("")
    return { ok: false, missing: !inscreenHalf && !driveHalf, error: errors.join(" · ") || "No se encontro User.Services. Configura los servicios para crearlo." }
  }
  const saved = await persistServicesFile(handle, { inscreenToken, driveToken, seedFingerprint, validatedAt: new Date().toISOString() })
  setReadyInscreenConfigToken(saved.inscreenToken)
  setReadyDriveConfigToken(saved.driveToken)
  let inscreenVerified = false
  let driveVerified = false
  if (inscreenToken) {
    const response = await fetch("/api/inscreen/config/status", { cache: "no-store", headers: { "x-inscreen-config-token": inscreenToken } })
    const payload = await response.json().catch(() => null) as { configured?: boolean; error?: string } | null
    inscreenVerified = response.ok && payload?.configured === true
    if (!inscreenVerified) errors.push(`InScreen migrado sin verificacion final: ${payload?.error || "error desconocido"}`)
  }
  if (driveToken) {
    const response = await fetch("/api/google/drive/status", { cache: "no-store", headers: { "x-drive-config-token": driveToken } })
    const payload = await response.json().catch(() => null) as DriveStatus | null
    driveVerified = response.ok && payload?.connected === true
    if (!driveVerified) errors.push(`Drive migrado sin verificacion final: ${payload?.error || "error desconocido"}`)
  }
  await Promise.all([
    inscreenVerified ? fetch("/api/inscreen/config/unlock", { method: "DELETE" }) : Promise.resolve(),
    driveVerified ? fetch("/api/google/drive/migrate", { method: "DELETE" }) : Promise.resolve(),
  ])
  await removeLegacyServiceFiles(handle, { inscreen: inscreenVerified, drive: driveVerified })
  return { ok: true, error: errors.join(" · "), migrated: true }
}

export function LocalWorkspaceProvider({
  enabled,
  children,
}: {
  enabled: boolean
  children: React.ReactNode
}) {
  const pathname = usePathname()
  const [bootState, setBootState] = useState<LocalWorkspaceBootState>(enabled ? "checking" : "ready")
  const [rootHandle, setRootHandle] = useState<FileSystemDirectoryHandle | null>(null)
  const [storedHandle, setStoredHandle] = useState<FileSystemDirectoryHandle | null>(null)
  const [permissionState, setPermissionState] = useState<PermissionState | "unsupported">(
    enabled ? "prompt" : "granted"
  )
  const [error, setError] = useState("")
  const [persistenceWarning, setPersistenceWarning] = useState("")
  const [authorizing, setAuthorizing] = useState(false)
  const workspaceAction = useRef(0)
  const [accessIssue, setAccessIssue] = useState<WorkspaceAccessIssue>("check")
  const [bootstrapAttempt, setBootstrapAttempt] = useState(0)
  const [retrying, setRetrying] = useState(false)
  const [apiReloadOpen, setApiReloadOpen] = useState(false)
  const [recoveryDismissed, setRecoveryDismissed] = useState(false)
  const [replacingServices, setReplacingServices] = useState(false)
  const [replacementProvider, setReplacementProvider] = useState<"azure" | "groq">("azure")
  const [replacementApi, setReplacementApi] = useState("")
  const [replacementEndpoint, setReplacementEndpoint] = useState("")
  const [replacementDeployment, setReplacementDeployment] = useState("gpt-5-mini")
  const needsSeed = /semilla|INSCREEN_CONFIG_SEED|No se pudo desbloquear User\.Drive/i.test(error)
  useEffect(() => {
    const openRecovery = () => { setRecoveryDismissed(false); setApiReloadOpen(true) }
    const onMessage = (event: MessageEvent) => {
      if (event.origin === window.location.origin && event.data?.type === "cursado-services-recovery-required" && Array.from(document.querySelectorAll("iframe")).some(frame => frame.contentWindow === event.source)) openRecovery()
    }
    window.addEventListener("message", onMessage)
    window.addEventListener("cursado-services-recovery-required", openRecovery)
    return () => {
      window.removeEventListener("message", onMessage)
      window.removeEventListener("cursado-services-recovery-required", openRecovery)
    }
  }, [])
  const dismissApiReload = () => { setRecoveryDismissed(true); setApiReloadOpen(false); setReplacementApi("") }
  const [configStep, setConfigStep] = useState(0)
  const [selectedService, setSelectedService] = useState<ServiceGroup>("azureStorage")
  const [configValues, setConfigValues] = useState<InscreenConfigValues>(EMPTY_INSCREEN_CONFIG)
  const [savingConfig, setSavingConfig] = useState(false)
  const [qrDataUrl, setQrDataUrl] = useState("")
  const [pairingExpiresAt, setPairingExpiresAt] = useState("")
  const [providerDevices, setProviderDevices] = useState<Array<{ deviceId: string; enabled: boolean; createdAt: string }>>([])
  const [driveStatus, setDriveStatus] = useState<DriveStatus>({ connected: false })
  const [apiStatus, setApiStatus] = useState<ApiStatus>({ groq: false, r2: false })
  const [driveSummary, setDriveSummary] = useState<DriveSummary>({ synced: 0, pending: 0, failed: 0, errors: [] })
  const [driveCleanupMessage, setDriveCleanupMessage] = useState("")
  const [servicesFileMessage, setServicesFileMessage] = useState("")
  const [widgetTargetSummary, setWidgetTargetSummary] = useState<WidgetTargetSummary>({ pending: 0, failed: 0, errors: [], revision: 0, lastPublishedAt: "" })
  const isReady = !enabled || ((bootState === "ready" || bootState === "configure") && Boolean(rootHandle) && permissionState === "granted")
  const canRenderBeforeWorkspaceReady = enabled && pathname === "/practice/viewer"
  const azure = useAzureWorkspaceSync(rootHandle, enabled && permissionState === "granted", isReady)

  useEffect(() => {
    if (!enabled) {
      setBootState("ready")
      return
    }

    let cancelled = false
    const action = ++workspaceAction.current
    const stopped = () => cancelled || action !== workspaceAction.current
    setAuthorizing(false)
    setRetrying(true)
    setReadyWorkspaceHandle(null)
    if (!bootstrapAttempt) setBootState("checking")
    setError("")

    const timeout = window.setTimeout(() => {
      if (stopped()) return
      cancelled = true
      setReadyWorkspaceHandle(null)
      setRootHandle(null)
      setError("La recuperación de la carpeta tardó demasiado. Puedes recuperar el permiso o seleccionar otra carpeta.")
      setAccessIssue("check")
      setRetrying(false)
      setBootState("recover")
    }, 45_000)

    const bootstrap = async () => {
      if (!supportsWorkspacePicker()) {
        if (stopped()) return
        setReadyWorkspaceHandle(null)
        setPermissionState("unsupported")
        setBootState("unsupported")
        return
      }

      try {
        const storedHandle = await loadWorkspaceHandle()
        if (!storedHandle) {
          if (stopped()) return
          setStoredHandle(null)
          setPermissionState("prompt")
          setBootState("prompt")
          return
        }

        if (stopped()) return
        setStoredHandle(storedHandle)

        const permission = await queryWorkspacePermission(storedHandle)
        if (stopped()) return
        if (permission !== "granted") {
          if (stopped()) return
          setReadyWorkspaceHandle(null)
          setRootHandle(null)
          setPermissionState(permission)
          setAccessIssue("permission")
          setError("La carpeta local ya esta guardada, pero el navegador necesita recuperar el permiso.")
          setBootState("recover")
          return
        }

        await ensureWorkspaceSubdirectories(storedHandle)
        if (stopped()) return
        const unlocked = await unlockWorkspaceServices(storedHandle, false).catch(() => ({ ok: false, error: "No se pudo leer User.Services." }))
        if (stopped()) return
        if (!unlocked.ok || unlocked.error) setError(unlocked.error)
        if (isInscreenConfigurationSkipped()) setReadyInscreenConfigToken("")
        setReadyWorkspaceHandle(storedHandle)
        setRootHandle(storedHandle)
        setPermissionState("granted")
        setBootState("ready")
      } catch (workspaceError) {
        if (stopped()) return
        setReadyWorkspaceHandle(null)
        setRootHandle(null)
        setAccessIssue(workspaceAccessIssue(workspaceError))
        setError(workspaceError instanceof Error ? workspaceError.message : "No se pudo restaurar la carpeta local.")
        setBootState("recover")
      }
    }

    void bootstrap().finally(() => { window.clearTimeout(timeout); if (!stopped()) setRetrying(false) })

    return () => {
      cancelled = true
      window.clearTimeout(timeout)
    }
  }, [enabled, bootstrapAttempt])

  useEffect(() => {
    if (!enabled || bootState !== "recover" || accessIssue !== "unavailable" || retrying) return
    const retry = () => { if (document.visibilityState === "visible") setBootstrapAttempt(attempt => attempt + 1) }
    const timer = window.setTimeout(retry, 5_000)
    window.addEventListener("focus", retry)
    return () => { window.clearTimeout(timer); window.removeEventListener("focus", retry) }
  }, [enabled, bootState, accessIssue, retrying])

  useEffect(() => {
    if (!enabled || !rootHandle) return

    let cancelled = false

    const validatePermission = async () => {
      // A failed/timed-out query is not a revocation. Keep the editor mounted
      // and leave the next focus or actual filesystem operation to retry.
      let restoredPermission: PermissionState
      try { restoredPermission = await queryWorkspacePermission(rootHandle) } catch { return }
      if (restoredPermission === "granted") return

      if (cancelled) return
      setReadyWorkspaceHandle(null)
      setRootHandle(null)
      setStoredHandle(rootHandle)
      setPermissionState(restoredPermission)
      setAccessIssue("permission")
      setBootState("recover")
      setError("Se perdio el permiso de la carpeta local. Recupera el permiso para continuar.")
    }

    const handleFocus = () => {
      void validatePermission()
    }

    window.addEventListener("focus", handleFocus)
    return () => {
      cancelled = true
      window.removeEventListener("focus", handleFocus)
    }
  }, [enabled, rootHandle])

  useEffect(() => {
    if (!enabled || pathname !== "/estudio" || bootState !== "ready" || !rootHandle || permissionState !== "granted") return

    const reopenConfiguration = async (event: KeyboardEvent) => {
      if (event.key !== "|" || event.repeat) return
      const target = event.target
      if (target instanceof Element && target.closest("input, textarea, select, [contenteditable='true']")) return
      event.preventDefault()
      event.stopPropagation()
      setInscreenConfigurationSkipped(false)
      setConfigValues(EMPTY_INSCREEN_CONFIG)
      setQrDataUrl("")
      setPairingExpiresAt("")
      setError("")

      const unlocked = await unlockWorkspaceServices(rootHandle)
      if (unlocked.ok) {
        setError(unlocked.error)
        setConfigStep(4)
        setBootState("configure")
        const [statusResponse, inscreenStatusResponse, summary, widgetSummary] = await Promise.all([
          fetch("/api/google/drive/status", { cache: "no-store" }),
          fetch("/api/inscreen/config/status", { cache: "no-store", headers: { "x-inscreen-config-token": getReadyInscreenConfigToken() } }),
          getLocalDriveSyncSummary(),
          getLocalWidgetTargetSyncSummary(),
        ])
        setDriveStatus(await statusResponse.json().catch(() => ({ connected: false })))
        const inscreenStatus = await inscreenStatusResponse.json().catch(() => null) as { services?: ApiStatus } | null
        setApiStatus(inscreenStatus?.services ?? { groq: false, r2: false })
        setDriveSummary(summary)
        setWidgetTargetSummary(widgetSummary)
        return
      }

      setApiStatus({ groq: false, r2: false })
      setConfigStep(4)
      setError(unlocked.missing ? "" : unlocked.error)
      setBootState("configure")
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      void reopenConfiguration(event).catch(configurationError => {
        setError(configurationError instanceof Error ? configurationError.message : "No se pudo abrir User.Services.")
        setConfigStep(4)
        setBootState("configure")
      })
    }

    window.addEventListener("keydown", handleKeyDown)
    return () => window.removeEventListener("keydown", handleKeyDown)
  }, [bootState, enabled, pathname, permissionState, rootHandle])

  useEffect(() => {
    if (!FILE_CLOUD_SYNC_ENABLED || !enabled || bootState !== "ready" || !rootHandle) return
    let cancelled = false
    const run = async () => {
      if (!getReadyDriveConfigToken()) return
      const statusResponse = await fetch("/api/google/drive/status", { cache: "no-store" })
      const status = await statusResponse.json().catch(() => ({ connected: false })) as DriveStatus
      if (!cancelled) setDriveStatus(status)
      if (!status.connected) return
      const summary = await processLocalDriveSyncQueue()
      if (!cancelled) setDriveSummary(summary)
    }
    void run()
    return () => { cancelled = true }
  }, [bootState, enabled, rootHandle])

  useEffect(() => {
    if (!FILE_CLOUD_SYNC_ENABLED || !enabled || bootState !== "ready" || !rootHandle || !getReadyInscreenConfigToken()) return
    void processLocalWidgetTargetSyncQueue().then(setWidgetTargetSummary)
  }, [bootState, enabled, rootHandle])

  const reselectWorkspace = async (startIn?: FileSystemDirectoryHandle) => {
    const action = ++workspaceAction.current
    setRetrying(false)
    setAuthorizing(false)
    try {
      setError("")
      setBootState("checking")
      const handle = await pickWorkspaceRootHandle(startIn)
      if (action !== workspaceAction.current) return
      setPersistenceWarning(getWorkspacePersistenceError())
      setReadyWorkspaceHandle(null)
      setReadyInscreenConfigToken("")
      setRootHandle(handle)
      setStoredHandle(handle)
      setPermissionState("granted")
      const unlocked = await unlockWorkspaceServices(handle, false).catch(() => ({ ok: false, error: "No se pudo leer User.Services." }))
      if (action !== workspaceAction.current) return
      if (!unlocked.ok || unlocked.error) setError(unlocked.error)
      setReadyWorkspaceHandle(handle)
      setBootState("ready")
    } catch (workspaceError) {
      if (action !== workspaceAction.current) return
      setReadyWorkspaceHandle(null)
      setReadyInscreenConfigToken("")
      setReadyDriveConfigToken("")
      setRootHandle(null)
      setAccessIssue(workspaceAccessIssue(workspaceError))
      setPermissionState("prompt")
      setBootState(supportsWorkspacePicker() ? (storedHandle ? "recover" : "prompt") : "unsupported")
      setError(workspaceError instanceof DOMException && workspaceError.name === "AbortError" ? "" : workspaceError instanceof Error ? workspaceError.message : "No se pudo abrir la carpeta. Intenta seleccionarla de nuevo.")
    }
  }

  const recoverWorkspacePermission = async () => {
    if (!storedHandle || authorizing) return
    const action = ++workspaceAction.current
    setAuthorizing(true)
    setError("")
    try {
      // This must run in the click, before IndexedDB or any other await. On a
      // restored handle Chrome can offer persistent access on every visit.
      const permission = await requestWorkspacePermission(storedHandle)
      if (action !== workspaceAction.current) return
      setPermissionState(permission)
      if (permission !== "granted") {
        setAccessIssue("permission")
        setError("El navegador no concedió acceso. Puedes volver a intentarlo o usar «Cambiar carpeta» para seleccionar la misma carpeta nuevamente.")
        return
      }
      await ensureWorkspaceSubdirectories(storedHandle)
      const unlocked = await unlockWorkspaceServices(storedHandle, false).catch(() => ({ ok: false, error: "No se pudo leer User.Services." }))
      if (action !== workspaceAction.current) return
      setError(unlocked.error)
      setReadyWorkspaceHandle(storedHandle)
      setRootHandle(storedHandle)
      setBootState("ready")
    } catch (workspaceError) {
      if (action !== workspaceAction.current) return
      setAccessIssue(workspaceAccessIssue(workspaceError))
      setError(workspaceError instanceof Error ? workspaceError.message : "No se pudo abrir la carpeta guardada. Intenta seleccionarla nuevamente.")
    } finally {
      if (action === workspaceAction.current) setAuthorizing(false)
    }
  }

  const nextConfigStep = () => {
    if (!Object.values(configValues).some(value => value.trim())) {
      setError("Ingresa al menos un dato para guardar.")
      return false
    }
    setError("")
    return true
  }

  const loadProviderDevices = async () => {
    const response = await fetch("/api/inscreen/provider/devices", { cache: "no-store" })
    const payload = await response.json().catch(() => null) as { devices?: Array<{ deviceId: string; enabled: boolean; createdAt: string }> } | null
    if (response.ok) setProviderDevices(payload?.devices ?? [])
  }

  const createPairingQr = async () => {
    setSavingConfig(true)
    setError("")
    try {
      const response = await fetch("/api/inscreen/provider/pairing/create", { method: "POST" })
      const payload = await response.json().catch(() => null) as { pairingUri?: string; expiresAt?: string; error?: string } | null
      if (!response.ok || !payload?.pairingUri || !payload.expiresAt) throw new Error(payload?.error || "No se pudo crear el QR.")
      setQrDataUrl(await QRCode.toDataURL(payload.pairingUri, { width: 480, margin: 2, errorCorrectionLevel: "M" }))
      setPairingExpiresAt(payload.expiresAt)
      await loadProviderDevices()
    } catch (pairingError) {
      setQrDataUrl("")
      setError(pairingError instanceof Error ? pairingError.message : "No se pudo crear el QR.")
    } finally {
      setSavingConfig(false)
    }
  }

  const saveInscreenConfiguration = async (fresh = false) => {
    const draft = fresh ? {
      ...EMPTY_INSCREEN_CONFIG,
      ...(replacementProvider === "azure"
        ? { gpt5mini: replacementApi.trim(), conexiongpt5mini: replacementEndpoint.trim(), AZURE_OPENAI_DEPLOYMENT: replacementDeployment.trim() || "gpt-5-mini" }
        : { GROQ_API_KEY: replacementApi.trim() }),
    } : configValues
    if (!rootHandle || (fresh ? !replacementApi.trim() || (replacementProvider === "azure" && !replacementEndpoint.trim()) : !nextConfigStep())) return
    if (fresh) {
      setReplacingServices(true)
      setReadyInscreenConfigToken("")
      setReadyDriveConfigToken("")
    }
    try {
      setSavingConfig(true)
      setError("")
      const sealedResponse = await fetch("/api/inscreen/config/seal", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(getReadyInscreenConfigToken() ? { "x-inscreen-config-token": getReadyInscreenConfigToken() } : {}) },
        body: JSON.stringify(draft),
      })
      const sealedPayload = await sealedResponse.json().catch(() => null) as { token?: string; seedFingerprint?: string; validatedAt?: string; services?: ApiStatus; error?: string } | null
      if (!sealedResponse.ok || !sealedPayload?.token) {
        throw new Error(sealedPayload?.error || "No se pudo proteger la configuracion.")
      }
      const statusResponse = await fetch("/api/inscreen/config/status", { cache: "no-store", headers: { "x-inscreen-config-token": sealedPayload.token } })
      const status = await statusResponse.json().catch(() => null) as { configured?: boolean; services?: ApiStatus; error?: string } | null
      if (!statusResponse.ok || !status?.configured) throw new Error(status?.error || "No se pudo verificar el archivo cifrado.")
      const current = await loadServicesFile(rootHandle)
      const saved = await persistServicesFile(rootHandle, {
        inscreenToken: sealedPayload.token,
        driveToken: fresh || replacingServices ? "" : current?.driveToken || getReadyDriveConfigToken(),
        seedFingerprint: sealedPayload.seedFingerprint || current?.seedFingerprint || "",
        validatedAt: sealedPayload.validatedAt || new Date().toISOString(),
      })
      setReadyInscreenConfigToken(saved.inscreenToken)
      setReadyDriveConfigToken(saved.driveToken)
      setReplacingServices(false)
      setError("")
      dismissApiReload()
      if (fresh) { setDriveStatus({ connected: false }); setBootState("ready") }
      setInscreenConfigurationSkipped(false)
      setReadyWorkspaceHandle(rootHandle)
      setApiStatus(status.services ?? sealedPayload.services ?? { groq: false, r2: false })
      setServicesFileMessage(`User.Services creado y verificado · ${new Date(saved.validatedAt || saved.savedAt).toLocaleString()}`)
      if (status.services?.r2 || sealedPayload.services?.r2) void processLocalWidgetTargetSyncQueue().then(setWidgetTargetSummary).catch(() => {})
      setConfigValues(EMPTY_INSCREEN_CONFIG)
      setConfigStep(4)
      window.dispatchEvent(new Event("cursado-services-changed"))
      document.querySelectorAll('iframe').forEach(frame => frame.contentWindow?.postMessage({ type: 'cursado-services-changed' }, window.location.origin))
    } catch (configError) {
      setError(configError instanceof Error ? configError.message : "No se pudo guardar la configuracion InScreen.")
    } finally {
      setSavingConfig(false)
    }
  }

  const skipInscreenConfiguration = () => {
    if (!rootHandle) return
    setInscreenConfigurationSkipped(true)
    setReadyInscreenConfigToken("")
    setConfigValues(EMPTY_INSCREEN_CONFIG)
    setConfigStep(0)
    setError("")
    setReadyWorkspaceHandle(rootHandle)
    setBootState("ready")
  }

  const finishInscreenConfiguration = () => {
    setConfigValues(EMPTY_INSCREEN_CONFIG)
    setQrDataUrl("")
    setPairingExpiresAt("")
    setError("")
    setBootState("ready")
  }

  const revokeProviderDevice = async (deviceId: string) => {
    setSavingConfig(true)
    setError("")
    try {
      const response = await fetch(`/api/inscreen/provider/devices/${encodeURIComponent(deviceId)}`, { method: "DELETE" })
      const payload = await response.json().catch(() => null) as { error?: string } | null
      if (!response.ok) throw new Error(payload?.error || "No se pudo revocar el dispositivo.")
      await loadProviderDevices()
    } catch (revokeError) {
      setError(revokeError instanceof Error ? revokeError.message : "No se pudo revocar el dispositivo.")
    } finally {
      setSavingConfig(false)
    }
  }

  const connectDrive = () => {
    if (!rootHandle) return
    setSavingConfig(true)
    setError("")
    const popup = window.open("/api/google/oauth/start", "connect-google-drive", "popup,width=560,height=720")
    if (!popup) { setSavingConfig(false); setError("El navegador bloqueo la ventana de Google."); return }
    const handleMessage = async (event: MessageEvent) => {
      if (event.origin !== window.location.origin || event.data?.type !== "drive-oauth") return
      window.removeEventListener("message", handleMessage)
      try {
        if (!event.data.ok || !event.data.driveToken) throw new Error(event.data.error || "No se pudo conectar Google Drive.")
        const current = await loadServicesFile(rootHandle)
        const saved = await persistServicesFile(rootHandle, {
          inscreenToken: current?.inscreenToken || getReadyInscreenConfigToken(),
          driveToken: String(event.data.driveToken),
          seedFingerprint: String(event.data.seedFingerprint || current?.seedFingerprint || ""),
          validatedAt: new Date().toISOString(),
        })
        setReadyDriveConfigToken(saved.driveToken)
        const response = await fetch("/api/google/drive/status", { cache: "no-store" })
        setDriveStatus(await response.json())
        setServicesFileMessage(`User.Services actualizado y Drive verificado · ${new Date(saved.validatedAt || saved.savedAt).toLocaleString()}`)
        setDriveSummary(await getLocalDriveSyncSummary())
      } catch (driveError) { setError(driveError instanceof Error ? driveError.message : "No se pudo guardar la conexion.") }
      finally { setSavingConfig(false) }
    }
    window.addEventListener("message", handleMessage)
  }

  const disconnectDrive = async () => {
    if (!rootHandle) return
    setSavingConfig(true)
    await fetch("/api/google/drive/status", { method: "DELETE" }).catch(() => undefined)
    const current = await loadServicesFile(rootHandle)
    if (current?.inscreenToken) await persistServicesFile(rootHandle, {
      inscreenToken: current.inscreenToken,
      driveToken: "",
      seedFingerprint: current.seedFingerprint,
      validatedAt: new Date().toISOString(),
    })
    else await removeServicesFile(rootHandle)
    setReadyDriveConfigToken("")
    setDriveStatus({ connected: false })
    setSavingConfig(false)
  }

  const syncDrive = async () => {
    setSavingConfig(true)
    setError("")
    try {
      await enqueueAllLocalMaterialsForDrive()
      setDriveSummary(await processLocalDriveSyncQueue())
      await refreshAllLocalMaterialWidgetTargets()
      setWidgetTargetSummary(await processLocalWidgetTargetSyncQueue())
    } catch (driveError) { setError(driveError instanceof Error ? driveError.message : "No se pudo sincronizar Drive.") }
    finally { setSavingConfig(false) }
  }

  const cleanupDriveDuplicates = async () => {
    if (!window.confirm("Se conservara un PDF por nombre en cada carpeta de Cursado2026. Las copias sobrantes se enviaran a la papelera de Drive. ¿Continuar?")) return
    setSavingConfig(true)
    setError("")
    setDriveCleanupMessage("")
    try {
      const referencedFileIds = await getLocalDriveReferencedFileIds()
      const response = await fetch("/api/google/drive/cleanup-duplicates", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ referencedFileIds }),
      })
      const result = await response.json().catch(() => null) as { scannedFolders?: number; scannedPdfs?: number; duplicateGroups?: number; trashedFiles?: number; groups?: Array<{ keptFileId: string; trashedFileIds: string[] }>; error?: string } | null
      if (!response.ok) throw new Error(result?.error || "No se pudieron limpiar los duplicados de Drive.")
      await applyLocalDriveDuplicateCleanup(result?.groups ?? [])
      setDriveCleanupMessage(`Limpieza completa: ${result?.scannedPdfs ?? 0} PDF revisados en ${result?.scannedFolders ?? 0} carpetas; ${result?.trashedFiles ?? 0} duplicados enviados a la papelera.`)
    } catch (driveError) {
      setError(driveError instanceof Error ? driveError.message : "No se pudieron limpiar los duplicados de Drive.")
    } finally {
      setSavingConfig(false)
    }
  }

  const retryWidgets = async () => {
    setSavingConfig(true)
    setError("")
    try { setWidgetTargetSummary(await processLocalWidgetTargetSyncQueue()) }
    catch (widgetError) { setError(widgetError instanceof Error ? widgetError.message : "No se pudieron reintentar los widgets.") }
    finally { setSavingConfig(false) }
  }

  const value = useMemo<LocalWorkspaceContextValue>(
    () => ({
      isReady,
      rootHandle,
      permissionState,
      reselectWorkspace,
    }),
    [isReady, permissionState, rootHandle]
  )

  return (
    <LocalWorkspaceContext.Provider value={value}>
      {enabled ? <LocalFetchInterceptor /> : null}
      {!enabled || isReady || canRenderBeforeWorkspaceReady ? children : null}
      {enabled && isReady && persistenceWarning ? <div role="alert" className="fixed bottom-4 left-4 right-4 z-[100] rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950 sm:left-auto sm:max-w-md">{persistenceWarning}<button type="button" className="ml-2 underline" onClick={() => setPersistenceWarning("")}>Cerrar</button></div> : null}
      {enabled && rootHandle && apiReloadOpen && !recoveryDismissed ? (
        <Dialog open onOpenChange={open => { if (!open && !savingConfig) dismissApiReload() }}>
          <DialogContent className="z-[150] max-h-[85dvh] overflow-y-auto rounded-2xl sm:max-w-2xl">
            <DialogTitle>¿Cargamos tu API?</DialogTitle>
            <DialogDescription className="sr-only">Configurar la API para PDF.js.</DialogDescription>
            <form className="grid grid-cols-1 gap-x-4 gap-y-3 sm:grid-cols-2" onSubmit={event => { event.preventDefault(); void saveInscreenConfiguration(true) }}>
              <label className="block text-sm">Proveedor
                <select value={replacementProvider} disabled={savingConfig} onChange={event => { setReplacementProvider(event.target.value as "azure" | "groq"); setReplacementApi(""); setError("") }} className="mt-1 w-full rounded-lg border bg-background px-3 py-2">
                  <option value="azure">Microsoft Azure</option><option value="groq">Groq</option>
                </select>
              </label>
              <label className="block text-sm">API key
                <input type="password" autoComplete="off" spellCheck={false} maxLength={4096} value={replacementApi} onChange={event => setReplacementApi(event.target.value)} disabled={savingConfig} placeholder="Pegá tu clave" className="mt-1 w-full rounded-lg border bg-background px-3 py-2" />
              </label>
              {replacementProvider === "azure" ? <>
                <label className="block text-sm">Modelo (nombre del despliegue)
                  <input value={replacementDeployment} onChange={event => setReplacementDeployment(event.target.value)} disabled={savingConfig} placeholder="gpt-5-mini" className="mt-1 w-full rounded-lg border bg-background px-3 py-2" />
                </label>
                <label className="block text-sm">Endpoint de Azure
                  <input type="url" value={replacementEndpoint} onChange={event => setReplacementEndpoint(event.target.value)} disabled={savingConfig} placeholder="https://tu-recurso.openai.azure.com" className="mt-1 w-full rounded-lg border bg-background px-3 py-2" />
                </label>
              </> : null}
              {!needsSeed && error ? <p role="alert" className="text-sm text-red-600 sm:col-span-2">{error}</p> : null}
              <div className="flex justify-end gap-2 pt-1 sm:col-span-2">
                <button type="button" disabled={savingConfig} onClick={dismissApiReload} className="rounded-lg px-4 py-2 text-sm text-muted-foreground">Ahora no</button>
                <button type="submit" disabled={savingConfig || !replacementApi.trim() || (replacementProvider === "azure" && !replacementEndpoint.trim())} className="rounded-lg bg-primary px-4 py-2 text-sm text-primary-foreground disabled:opacity-50">{savingConfig ? "Guardando..." : "Guardar"}</button>
              </div>
            </form>
          </DialogContent>
        </Dialog>
      ) : null}
      {enabled && bootState === "configure" && configStep === 4 ? (
        <ServicesPanel apis={apiStatus} drive={driveStatus} azure={azure} summary={driveSummary} widgetSummary={widgetTargetSummary} servicesFileMessage={servicesFileMessage} busy={savingConfig} error={error} driveCleanupMessage={driveCleanupMessage} onConfigureGroq={() => { setSelectedService("groq"); setConfigValues(EMPTY_INSCREEN_CONFIG); setConfigStep(0) }} onConfigureR2={() => { setConfigValues(EMPTY_INSCREEN_CONFIG); setConfigStep(1) }} onConfigureService={group => { setSelectedService(group); setConfigValues(EMPTY_INSCREEN_CONFIG); setError(""); setConfigStep(0) }} onPair={() => { setConfigStep(3); void createPairingQr() }} onConnect={connectDrive} onDisconnect={() => { void disconnectDrive() }} onSync={() => { void syncDrive() }} onCleanupDrive={() => { void cleanupDriveDuplicates() }} onRetryWidgets={() => { void retryWidgets() }} onClose={finishInscreenConfiguration} />
      ) : enabled && bootState === "configure" && configStep < 2 ? (
        <ServicesEditor replacingServices={replacingServices} values={configValues} status={apiStatus} initialGroup={configStep === 1 ? "r2" : selectedService} busy={savingConfig} error={error}
          onChange={(field, value) => { setConfigValues(current => ({ ...current, [field]: value })); setError("") }} onSave={() => { void saveInscreenConfiguration() }}
          onClose={() => { setConfigValues(EMPTY_INSCREEN_CONFIG); setError(""); setConfigStep(4) }} />
      ) : enabled && bootState === "configure" ? (
        <InscreenConfigModal
          step={configStep}
          values={configValues}
          error={error}
          saving={savingConfig}
          onChange={(field, value) => {
            setConfigValues((current) => ({ ...current, [field]: value }))
            setError("")
          }}
          onBack={() => {
            setError("")
            setConfigStep(4)
          }}
          onNext={() => { nextConfigStep() }}
          onSave={() => { void saveInscreenConfiguration() }}
          onSkip={skipInscreenConfiguration}
          qrDataUrl={qrDataUrl}
          pairingExpiresAt={pairingExpiresAt}
          devices={providerDevices}
          onRegenerateQr={() => { void createPairingQr() }}
          onRevokeDevice={(deviceId) => { void revokeProviderDevice(deviceId) }}
          onFinish={finishInscreenConfiguration}
        />
      ) : null}
      {enabled && bootState !== "ready" && bootState !== "configure" ? (
        <WorkspaceModal
          bootState={bootState}
          error={error}
          canRecover={Boolean(storedHandle)}
          authorizing={authorizing}
          accessIssue={accessIssue}
          retrying={retrying}
          onRetry={() => setBootstrapAttempt(attempt => attempt + 1)}
          onRecover={recoverWorkspacePermission}
          onSelect={() => reselectWorkspace(storedHandle ?? undefined)}
        />
      ) : null}
    </LocalWorkspaceContext.Provider>
  )
}

export function useLocalWorkspace() {
  const context = useContext(LocalWorkspaceContext)
  if (!context) {
    throw new Error("useLocalWorkspace must be used within LocalWorkspaceProvider.")
  }
  return context
}

// Native readers already own a validated revision. They must never execute the
// browser boot sequence (folder setup, credential unlock, repair or upload).
export function NativeWorkspaceProvider({ rootHandle, children }: { rootHandle: FileSystemDirectoryHandle; children: React.ReactNode }) {
  return <LocalWorkspaceContext.Provider value={{ isReady: true, rootHandle, permissionState: "granted", reselectWorkspace: async () => {} }}>{children}</LocalWorkspaceContext.Provider>
}

// An embedded library uses the folder explicitly supplied by its owning board.
export function EmbeddedWorkspaceProvider({rootHandle,children}:{rootHandle:FileSystemDirectoryHandle;children:React.ReactNode}) {
  return <NativeWorkspaceProvider rootHandle={rootHandle}><LocalFetchInterceptor />{children}</NativeWorkspaceProvider>
}
