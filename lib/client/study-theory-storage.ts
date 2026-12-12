'use client'
import { readWorkspaceJson, writeWorkspaceJson } from '../workspace-json'
import { withWorkspaceFileLock } from '../workspace-file-lock'
import { writeVerified } from '../subject-voice-images'
import { theoryPrefix, theorySegment, type TheoryManifest, type TheoryTake } from '../study-theory'

export class TheoryStorage {
  readonly prefix: string
  constructor(readonly root: FileSystemDirectoryHandle, boardId: string, pdfId: string, scope: string[] = []) {
    this.prefix = [theoryPrefix(boardId, pdfId), ...scope.map(theorySegment)].join('/')
  }
  async check() {
    // OPFS test handles have no permission methods. Actual directory handles do.
    if (this.root.queryPermission && await this.root.queryPermission({ mode: 'readwrite' }) !== 'granted') throw new Error('Autorizá la carpeta de Estudio para guardar la práctica.')
    await this.put('access.json', { version: 1 })
  }
  read<T>(name: string, fallback: T) { return readWorkspaceJson(this.root, `${this.prefix}/${name}`, fallback) }
  async put(name: string, value: unknown) {
    const path = `${this.prefix}/${name}`
    await writeWorkspaceJson(this.root, path, value)
    if (await (await this.file(path)).text() !== JSON.stringify(value, null, 2)) throw new Error('No se pudo verificar el archivo de teoría guardado.')
  }
  async file(path: string) {
    if (!path.startsWith(this.prefix + '/') || path.split('/').some(p => !p || p === '.' || p === '..' || p.includes('\\'))) throw new Error('Ruta de audio inválida.')
    let dir = this.root; const parts = path.split('/')
    for (const part of parts.slice(0, -1)) dir = await dir.getDirectoryHandle(part)
    return (await dir.getFileHandle(parts.at(-1)!)).getFile()
  }
  private async remove(path: string) {
    await this.file(path) // validate before removal
    let dir = this.root; const parts = path.split('/')
    for (const part of parts.slice(0, -1)) dir = await dir.getDirectoryHandle(part)
    await dir.removeEntry(parts.at(-1)!)
  }
  async manifest(): Promise<TheoryManifest> {
    const value = await this.read<TheoryManifest>('takes.json', { version: 1, takes: {}, drafts: {} })
    if (value.version !== 1 || !value.takes || !value.drafts) throw new Error('El registro de grabaciones no es válido.')
    return value
  }
  async draft(take: TheoryTake, chunks: Blob[]) {
    return withWorkspaceFileLock(`theory:${this.prefix}`, async () => {
      const saved = await this.manifest(), prior = saved.drafts[take.nodeId]
      const paths = chunks.map((_, i) => `${this.prefix}/audio/${theorySegment(take.id)}-${i}.part`)
      for (let i = prior?.id === take.id ? prior.chunks.length : 0; i < chunks.length; i++) await writeVerified(this.root, paths[i], chunks[i])
      saved.drafts[take.nodeId] = { ...take, chunks: paths }
      await this.put('takes.json', saved)
    })
  }
  async finish(take: TheoryTake, chunks: Blob[]) {
    return withWorkspaceFileLock(`theory:${this.prefix}`, async () => {
      const saved = await this.manifest(), old = saved.takes[take.nodeId], draft = saved.drafts[take.nodeId]
      if (!chunks.some(chunk => chunk.size > 0) && !take.transcript.trim()) {
        // A denied microphone or a crash before the first chunk must preserve the prior take.
        if (draft?.id === take.id) { delete saved.drafts[take.nodeId]; await this.put('takes.json', saved) }
        return
      }
      const extension = take.mimeType.includes('mp4') ? 'm4a' : take.mimeType.includes('ogg') ? 'ogg' : 'webm'
      const audioPath = `${this.prefix}/audio/${theorySegment(take.id)}.${extension}`
      await writeVerified(this.root, audioPath, new Blob(chunks, { type: take.mimeType }))
      await writeVerified(this.root, `${this.prefix}/audio/${theorySegment(take.id)}.txt`, new Blob([take.transcript], { type: 'text/plain;charset=utf-8' }))
      saved.takes[take.nodeId] = { ...take, audioPath, chunks: [] }
      delete saved.drafts[take.nodeId]
      await this.put('takes.json', saved)
      // Only the committed manifest makes the replacement authoritative.
      const obsolete = [...(old?.chunks ?? []), ...(draft?.chunks ?? []), ...(old?.audioPath && old.id !== take.id ? [old.audioPath, `${this.prefix}/audio/${theorySegment(old.id)}.txt`] : [])]
      for (const path of obsolete) await this.remove(path).catch(() => {})
    })
  }
  async audio(nodeId: string) {
    const saved = await this.manifest(), take = saved.drafts[nodeId] ?? saved.takes[nodeId]
    if (!take) return null
    return take.audioPath ? this.file(take.audioPath) : new Blob(await Promise.all(take.chunks.map(p => this.file(p))), { type: take.mimeType })
  }
  async recover(nodeId: string) {
    const draft = (await this.manifest()).drafts[nodeId]
    if (draft) await this.finish({ ...draft, state: 'draft', transcriptionComplete: false }, await Promise.all(draft.chunks.map(path => this.file(path))))
  }
}
