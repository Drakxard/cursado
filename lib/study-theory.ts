export type TheoryNode = { id: string; parentId: string | null; title: string; blockIds: string[] }
export type TheoryTree = { version: 1; nodes: TheoryNode[] }
export type TheorySource = { version: 1; hash: string; fileName: string; blocks: { id: string; text: string; page: number; bbox: number[] | null; region: { page: number; rotation: number; x1: number; y1: number; x2: number; y2: number } | null }[]; batches: { pages: number[]; payload: Record<string, unknown> }[] }
export type TheoryTake = { version: 1; id: string; nodeId: string; state: 'draft' | 'confirmed'; mimeType: string; audioPath?: string; chunks: string[]; transcript: string; transcriptionComplete: boolean; createdAt: string; updatedAt: string }
export type TheoryManifest = { version: 1; takes: Record<string, TheoryTake>; drafts: Record<string, TheoryTake> }

export function theorySegment(id: string) {
  if (!id || id.length > 300) throw new Error('Identificador de teoría inválido.')
  return encodeURIComponent(id).replace(/\./g, '%2E')
}
export const theoryPrefix = (boardId: string, pdfId: string) => `progreso/pizarra-sync/teoria/${theorySegment(boardId)}/${theorySegment(pdfId)}`

/** Model responses are flat so cycles and missing parents can be checked before touching Yjs. */
export function validateTheoryTree(value: unknown, allowedBlocks: Set<string>): TheoryTree {
  const raw = value as TheoryTree
  if (!raw || raw.version !== 1 || !Array.isArray(raw.nodes) || !raw.nodes.length || raw.nodes.length > 2000) throw new Error('El árbol de temas no es válido.')
  const ids = new Set<string>()
  const nodes = raw.nodes.map(node => {
    if (!node || typeof node.id !== 'string' || !/^[\w-]{1,120}$/.test(node.id) || ids.has(node.id) ||
      !(node.parentId === null || typeof node.parentId === 'string') || typeof node.title !== 'string' || !node.title.trim() || node.title.length > 500 ||
      !Array.isArray(node.blockIds) || !node.blockIds.length || node.blockIds.some(id => typeof id !== 'string' || !allowedBlocks.has(id))) throw new Error('La respuesta contiene temas o referencias inválidos.')
    ids.add(node.id)
    return { id: node.id, parentId: node.parentId, title: node.title.trim(), blockIds: [...new Set(node.blockIds)] }
  })
  const byId = new Map(nodes.map(node => [node.id, node]))
  for (const node of nodes) {
    const seen = new Set([node.id]); let parent = node.parentId
    while (parent !== null) {
      if (seen.has(parent) || !byId.has(parent)) throw new Error('El árbol contiene ciclos o padres inexistentes.')
      seen.add(parent); parent = byId.get(parent)!.parentId
    }
  }
  return { version: 1, nodes }
}

export function theoryBreadthFirst(root: string, children: ReadonlyMap<string, readonly string[]>): string[] {
  const queue = [root], seen = new Set(queue)
  for (let i = 0; i < queue.length; i++) for (const id of children.get(queue[i]!) ?? []) {
    if (!seen.has(id)) { seen.add(id); queue.push(id) }
  }
  return queue
}

/** Split every block, including a single oversized paragraph; never silently drop the tail. */
export function theorySections(blocks: { id: string; text: string }[], limit = 30000) {
  const sections: { id: string; text: string }[][] = []; let current: { id: string; text: string }[] = [], size = 0
  for (const block of blocks) for (let at = 0; at < block.text.length; at += limit - 500) {
    const text = block.text.slice(at, at + limit - 500), length = text.length + block.id.length + 30
    if (size + length > limit && current.length) { sections.push(current); current = []; size = 0 }
    current.push({ id: block.id, text }); size += length
  }
  if (current.length) sections.push(current)
  return sections
}
