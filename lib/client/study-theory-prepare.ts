'use client'
import { readFile } from './cooperation-files'
import { downloadStudyPdf } from '../study-board-pdf'
import type { BoardPdfReference } from '../board-library-contract'
import { getReadyInscreenConfigToken } from '../local-workspace-client'
import { parsePdfExtraction } from '../subject-pdf-search'
import { theorySections, validateTheoryTree, type TheorySource, type TheoryTree } from '../study-theory'
import { splitPdfBatches, pdfHash } from './subject-pdf-files'
import { TheoryStorage } from './study-theory-storage'

async function json(response: Response) {
  const value = await response.json()
  if (!response.ok) throw new Error(value.error || `Error HTTP ${response.status}`)
  return value
}
async function headers(root: FileSystemDirectoryHandle): Promise<Record<string, string>> {
  try {
    const saved = JSON.parse(await (await (await root.getFileHandle('User.Datalab')).getFile()).text())
    if (saved.version === 1 && saved.token) return { 'x-datalab-config-token': String(saved.token) }
  } catch (error) { if (!(error instanceof DOMException && error.name === 'NotFoundError')) throw error }
  const token = getReadyInscreenConfigToken()
  return token ? { 'x-inscreen-config-token': token } : {}
}
export async function prepareTheory(storage: TheoryStorage, reference: BoardPdfReference, signal: AbortSignal, progress: (text: string) => void) {
  await storage.check()
  let source = await storage.read<TheorySource | null>('source.json', null)
  if (!source) {
    progress('Leyendo PDF…')
    let file = reference.workspaceFileId ? await readFile(storage.root, reference.workspaceFileId.slice(12)) : null
    if (!file) {
      const path = await downloadStudyPdf(storage.root, reference, () => {}, signal)
      file = await readFile(storage.root, path.slice(12))
    }
    if (!file) throw new Error('No se encontró el PDF original en la carpeta de Estudio.')
    const hash = await pdfHash(file), datalabHeaders = await headers(storage.root)
    const batches: TheorySource['batches'] = [], blocks: TheorySource['blocks'] = []
    for await (const batch of splitPdfBatches(new File([file], reference.fileName, { type: 'application/pdf' }), signal)) {
      if ('error' in batch) throw new Error(batch.error)
      progress(`Datalab · páginas ${batch.pages[0] + 1}–${batch.pages.at(-1)! + 1}…`)
      const key = `extraction/${hash}-${batch.pages[0]}.json`
      let saved = await storage.read<{ token?: string; payload?: Record<string, unknown> }>(key, {})
      if (!saved.payload) {
        if (!saved.token) {
          const body = new FormData(); body.set('file', batch.file)
          saved = await json(await fetch('/api/subject-voice/pdf-extraction', { method: 'POST', headers: datalabHeaders, body, signal }))
          await storage.put(key, saved)
        }
        while (!saved.payload) {
          signal.throwIfAborted()
          const response = await fetch(`/api/subject-voice/pdf-extraction?token=${encodeURIComponent(saved.token!)}`, { headers: datalabHeaders, signal })
          if (response.status === 410) { await storage.put(key, {}); throw new Error('Venció el seguimiento de Datalab. Reintentá la preparación.') }
          if (response.status === 502) {
            const failure = await response.clone().json().catch(() => ({}))
            if (/no pudo completar/i.test(failure.error ?? '')) await storage.put(key, {})
          }
          const result = await json(response)
          if (result.status === 'complete') { saved.payload = result.payload; await storage.put(key, saved); break }
          await new Promise<void>((resolve, reject) => {
            const abort = () => { clearTimeout(timer); reject(signal.reason) }
            const timer = setTimeout(() => { signal.removeEventListener('abort', abort); resolve() }, 1500)
            signal.addEventListener('abort', abort, { once: true })
          })
        }
      }
      const pages = batch.pages.map(p => p + 1), extraction = parsePdfExtraction(saved.payload!, pages)
      if (extraction.failedPages.length) { await storage.put(key, {}); throw new Error(`Datalab no pudo procesar las páginas ${extraction.failedPages.join(', ')}. Reintentá.`) }
      batches.push({ pages, payload: saved.payload! }); blocks.push(...extraction.blocks)
    }
    source = { version: 1, hash, fileName: reference.fileName, blocks, batches }
    await storage.put('source.json', source)
    // The JSON retains unmodified provider geometry; this companion is easy to read outside the app.
  }
  const { writeVerified } = await import('../subject-voice-images')
  await writeVerified(storage.root, `${storage.prefix}/source.txt`, new Blob([source.blocks.map(b => `[Página ${b.page}]\n${b.text}`).join('\n\n')], { type: 'text/plain;charset=utf-8' }))
  const allowed = new Set(source.blocks.map(b => b.id))
  const stored = await storage.read<TheoryTree | null>('tree.json', null)
  if (stored) return validateTheoryTree(stored, allowed)
  const token = getReadyInscreenConfigToken()
  const request = async (blocks: { id: string; text: string }[]) => json(await fetch('/api/study-theory', {
    method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { 'x-inscreen-config-token': token } : {}) },
    body: JSON.stringify({ fileName: source!.fileName, blocks }), signal,
  }))
  const sections = theorySections(source.blocks), trees: TheoryTree[] = []
  for (let i = 0; i < sections.length; i++) {
    progress(`Temas · sección ${i + 1}/${sections.length}…`)
    const key = `outlines/${source.hash}-${i}.json`
    let tree = await storage.read<TheoryTree | null>(key, null)
    if (!tree) { tree = validateTheoryTree(await request(sections[i]), new Set(sections[i].map(b => b.id))); await storage.put(key, tree) }
    trees.push(validateTheoryTree(tree, allowed))
  }
  if (!trees.length) throw new Error('El PDF no contiene texto para construir temas.')
  let tree = trees[0]
  if (trees.length > 1) {
    progress('Consolidando temas y subtemas…')
    // Condense section outlines by original block ID, retaining every reference in the merge prompt.
    const labels = new Map<string, string[]>()
    for (const part of trees) {
      const byId = new Map(part.nodes.map(n => [n.id, n]))
      for (const node of part.nodes) {
        const path = [node.title]; let parent = node.parentId
        while (parent) { const n = byId.get(parent)!; path.unshift(n.title); parent = n.parentId }
        for (const id of node.blockIds) labels.set(id, [...(labels.get(id) ?? []), path.join(' > ')])
      }
    }
    const blocks = [...labels].map(([id, paths]) => ({ id, text: [...new Set(paths)].join('\n') }))
    // Explicit failure preserves every cached section instead of truncating a large document.
    if (JSON.stringify(blocks).length > 140000) throw new Error('El esquema completo supera el tamaño de consolidación. Se conservaron todas las secciones; dividí el PDF en unidades de estudio.')
    tree = validateTheoryTree(await request(blocks), allowed)
  }
  await storage.put('tree.json', tree)
  return tree
}
