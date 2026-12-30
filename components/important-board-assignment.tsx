"use client"

import { useState, type ReactNode } from 'react'
import { useLocalWorkspace } from './local-workspace-provider'
import { ContextMenu, ContextMenuTrigger, ContextMenuContent, ContextMenuItem } from './ui/context-menu'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from './ui/dialog'
import { assignImportantBoard, readImportantTasks, type ImportantTask } from '@/lib/important-tasks'
import type { BoardLinkReference } from '@/lib/board-library-contract'
import { isNativeReadOnly } from '@/lib/native-workspace'

export function ImportantBoardAssignment({ board, children }: { board: BoardLinkReference; children: ReactNode }) {
  const { rootHandle } = useLocalWorkspace()
  const [open, setOpen] = useState(false)
  const [tasks, setTasks] = useState<ImportantTask[]>([])
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  return <>
    <ContextMenu><ContextMenuTrigger asChild>{children}</ContextMenuTrigger>
      <ContextMenuContent onClick={event => event.stopPropagation()}><ContextMenuItem disabled={!rootHandle || !board.boardId || isNativeReadOnly()} onSelect={() => {
        if (!rootHandle) return
        setOpen(true); setError(''); setLoading(true)
        void readImportantTasks(rootHandle).then(setTasks).catch(error => setError(String(error))).finally(() => setLoading(false))
      }}>Agregar a Importante</ContextMenuItem></ContextMenuContent>
    </ContextMenu>
    <Dialog open={open} onOpenChange={value => { if (!saving) setOpen(value) }}><DialogContent onClick={event => event.stopPropagation()}>
      <DialogHeader><DialogTitle>Agregar a Importante</DialogTitle><DialogDescription>Elegí dónde agregar «{board.name}».</DialogDescription></DialogHeader>
      {error && <p role="alert">{error}</p>}
      {loading ? <p>Cargando…</p> : <div className="grid max-h-80 gap-2 overflow-y-auto">
        {tasks.filter(task => !task.archivedAt).map(task => <button type="button" className="rounded-lg border p-3 text-left hover:bg-muted" key={task.id} disabled={saving} onClick={() => {
          if (!rootHandle) return
          setSaving(true); setError('')
          void assignImportantBoard(rootHandle, task.id, board).then(() => setOpen(false)).catch(error => setError(String(error))).finally(() => setSaving(false))
        }}>{task.text || 'Sin nombre'} · {task.dueDate}</button>)}
        {!tasks.some(task => !task.archivedAt) && <p>Creá primero una fila en Importantes.</p>}
      </div>}
    </DialogContent></Dialog>
  </>
}
