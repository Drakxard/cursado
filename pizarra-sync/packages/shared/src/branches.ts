import type * as Y from "yjs";
import { objectsMap, type BranchNode } from "./schema";

export type BranchMode = NonNullable<BranchNode["branchMode"]>;

/** Derived forest: no visibility flags or connector geometry are stored on children. */
export class BranchIndex {
  readonly parents = new Map<string, string>();
  readonly children = new Map<string, string[]>();
  readonly hidden = new Set<string>();
  readonly enabled = new Set<string>();
  readonly collapsed = new Set<string>();
  /** Spatial contents follow the tree but remain freely arranged within their area. */
  readonly spatial = new Set<string>();
  /** Persistent groups occupy one tree row while retaining their original objects. */
  readonly groupRoots = new Map<string, string>();
  readonly groupMembers = new Map<string, string[]>();
  private readonly modes = new Map<string, BranchMode>();

  constructor(doc: Y.Doc, folded: Iterable<string> = [], expanded: Iterable<string> = []) {
    const objects = objectsMap(doc);
    const groups = new Map<string, string[]>();
    for (const [id, map] of objects) {
      const group = map.get("groupId");
      if (typeof group === "string" && group) groups.set(group, [...(groups.get(group) ?? []), id]);
    }
    for (const members of groups.values()) {
      if (members.length < 2 || members.every(id => objects.get(id)?.get("type") === "connector")) continue;
      members.sort((a, b) => Number(objects.get(a)?.get("type") === "connector") - Number(objects.get(b)?.get("type") === "connector") || (a < b ? -1 : a > b ? 1 : 0));
      this.groupMembers.set(members[0]!, members);
      for (const id of members) this.groupRoots.set(id, members[0]!);
    }
    for (const [id, map] of objects) {
      if (map.get("type") === "connector") continue;
      if (map.get("branchEnabled") === true) this.enabled.add(id);
      if (map.get("branchCollapsed") === true) this.collapsed.add(id);
      const parent = map.get("branchParent"),
        mode = map.get("branchMode");
      if (
        typeof parent === "string" &&
        parent !== id &&
        objects.has(parent) &&
        objects.get(parent)?.get("type") !== "connector" &&
        objects.get(parent)?.get("type") !== "stroke"
      )
        this.parents.set(id, parent);
      if (mode === "block" || mode === "implication") this.modes.set(id, mode);
    }
    for (const id of folded) this.collapsed.add(id);
    for (const id of expanded) this.collapsed.delete(id);
    // Areas are relative to their host. Membership is derived, including ink drawn later,
    // so there is no need to attach every individual stroke to a parent.
    const areas = [...objects].flatMap(([id, map]) => {
      if (map.get("type") === "stroke" || map.get("type") === "connector") return [];
      const area = map.get("branchArea") as BranchNode["branchArea"];
      const x = map.get("x"), y = map.get("y");
      return area && typeof x === "number" && typeof y === "number" &&
        [area.x, area.y, area.width, area.height].every(Number.isFinite) && area.width > 0 && area.height > 0
        ? [{ id, x: x + area.x, y: y + area.y, width: area.width, height: area.height }] : [];
    }).map(area => {
      // Old documents may contain a rectangle that grew indefinitely. Limit
      // acquisition to the current recorded contents before examining free items.
      const contents = objects.get(area.id)?.get("branchAreaContents");
      if (!Array.isArray(contents) || !contents.length || this.collapsed.has(area.id)) return area;
      const members = new Set([...contents, ...[...this.parents].filter(([, parent]) => parent === area.id).map(([id]) => id)]);
      const rows = [...members].flatMap(id => {
        const map = objects.get(id);
        if (!map || (this.parents.has(id) && this.parents.get(id) !== area.id)) return [];
        const excluded = map.get("branchDetachedFrom");
        if (Array.isArray(excluded) && excluded.includes(area.id)) return [];
        const points = map.get("points");
        if (Array.isArray(points) && points.length >= 2 && points.every(Number.isFinite)) {
          const xs = points.filter((_, i) => i % 2 === 0), ys = points.filter((_, i) => i % 2 === 1);
          return [{ x: Math.min(...xs), y: Math.min(...ys), right: Math.max(...xs), bottom: Math.max(...ys) }];
        }
        const x = map.get("x"), y = map.get("y"), width = map.get("width"), height = map.get("height");
        // Text is measured by the client; keep its saved rectangle until then.
        if (typeof x !== "number" || typeof y !== "number" || typeof width !== "number" || typeof height !== "number" ||
          ![x, y, width, height].every(Number.isFinite)) return [null];
        return [{ x, y, right: x + width, bottom: y + height }];
      });
      if (!rows.length || rows.some(row => row === null)) return area;
      const rects = rows.filter(row => row !== null);
      const x = Math.min(...rects.map(row => row.x)) - 48, y = Math.min(...rects.map(row => row.y)) - 48;
      return { id: area.id, x, y, width: Math.max(...rects.map(row => row.right)) + 48 - x,
        height: Math.max(...rects.map(row => row.bottom)) + 48 - y };
    }).sort((a, b) => a.width * a.height - b.width * b.height || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    // Saved contents establish ownership before testing geometry. Moving or
    // resizing a member must not hand it to another overlapping branch area.
    const owners = new Map<string, typeof areas>();
    for (const area of areas) {
      const contents = objects.get(area.id)?.get("branchAreaContents");
      if (!Array.isArray(contents)) continue;
      for (const id of contents) if (typeof id === "string" && id !== area.id) {
        const saved = owners.get(id) ?? [];
        saved.push(area); owners.set(id, saved);
      }
    }
    const independentTrees = new Set([...areas.map(area => area.id), ...this.parents.values()]);
    for (const [id, map] of objects) {
      if (this.parents.has(id) || map.get("type") === "connector") continue;
      const points = map.get("points"), excluded = map.get("branchDetachedFrom");
      const allowed = (owner: string) => !(Array.isArray(excluded) && excluded.includes(owner));
      const owner = owners.get(id)?.find(area => allowed(area.id));
      if (owner) { this.parents.set(id, owner.id); this.spatial.add(id); continue; }
      // A free leaf can be area content even if it previously showed a tree
      // arrow. Trees with their own contents or area remain independent.
      if (independentTrees.has(id)) continue;
      let x = map.get("x"), y = map.get("y");
      let startX = x, startY = y;
      if (Array.isArray(points) && points.length >= 2 && points.every(Number.isFinite)) {
        startX = points[0]; startY = points[1];
        let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
        for (let i = 0; i + 1 < points.length; i += 2) {
          left = Math.min(left, points[i]); right = Math.max(right, points[i]);
          top = Math.min(top, points[i + 1]); bottom = Math.max(bottom, points[i + 1]);
        }
        x = (left + right) / 2; y = (top + bottom) / 2;
      } else {
        const width = map.get("width"), height = map.get("height");
        if (typeof x === "number") x += typeof width === "number" ? width / 2 : 0;
        if (typeof y === "number") y += typeof height === "number" ? height / 2 : 0;
      }
      if (typeof x !== "number" || typeof y !== "number") continue;
      const candidates = areas.filter(a => {
        const contents = objects.get(a.id)?.get("branchAreaContents");
        const folded = objects.get(a.id)?.get("branchCollapsed") === true;
        return a.id !== id && allowed(a.id) &&
          (!folded || (Array.isArray(contents) && contents.includes(id))) &&
          ((x >= a.x && x <= a.x + a.width && y >= a.y && y <= a.y + a.height) ||
            (typeof startX === "number" && typeof startY === "number" &&
              startX >= a.x && startX <= a.x + a.width && startY >= a.y && startY <= a.y + a.height));
      });
      const area = candidates[0];
      if (area) { this.parents.set(id, area.id); this.spatial.add(id); }
    }
    for (const [root, members] of this.groupMembers) {
      const parent = members.map(id => this.parents.get(id)).find(id => id && !members.includes(id));
      if (parent) this.parents.set(root, this.groupRoots.get(parent) ?? parent);
      else this.parents.delete(root);
      for (const id of members) if (id !== root) this.parents.set(id, root);
    }
    for (const [id, parent] of this.parents) {
      if (!this.groupRoots.has(id)) this.parents.set(id, this.groupRoots.get(parent) ?? parent);
    }
    // Concurrent reparenting can produce a cycle. Every peer breaks the same edge,
    // without writing repair transactions into the collaborative document.
    const done = new Set<string>();
    for (const id of this.parents.keys()) {
      const path: string[] = [],
        seen = new Map<string, number>();
      let at: string | undefined = id;
      while (at && !done.has(at)) {
        const cycle = seen.get(at);
        if (cycle !== undefined) {
          this.parents.delete(path.slice(cycle).sort()[0]!);
          break;
        }
        seen.set(at, path.length);
        path.push(at);
        at = this.parents.get(at);
      }
      for (const node of path) done.add(node);
    }
    for (const [id, parent] of this.parents) {
      if (this.groupRoots.get(id) === parent) continue;
      const children = this.children.get(parent) ?? [];
      children.push(id);
      this.children.set(parent, children);
      this.enabled.add(parent);
      if (!this.spatial.has(id)) this.enabled.add(id);
    }
    for (const [id, root] of this.groupRoots) if (id !== root) this.enabled.delete(id);
    const stack: [string, boolean][] = [...objects.keys()]
      .filter((id) => !this.parents.has(id))
      .map((id) => [id, false]);
    while (stack.length) {
      const [id, hidden] = stack.pop()!;
      if (hidden) this.hidden.add(id);
      for (const member of this.groupMembers.get(id) ?? []) if (member !== id) stack.push([member, hidden]);
      for (const child of this.children.get(id) ?? [])
        stack.push([child, hidden || this.collapsed.has(id)]);
    }
    // Ordinary bound connectors and attached stickers follow the visibility of their hosts.
    for (const [id, map] of objects) {
      const attached = map.get("attachedTo");
      if (typeof attached === "string" && this.hidden.has(attached)) this.hidden.add(id);
      if (map.get("type") === "connector") {
        const from = map.get("from") as { shapeId?: string } | undefined;
        const to = map.get("to") as { shapeId?: string } | undefined;
        if (
          (from?.shapeId && this.hidden.has(from.shapeId)) ||
          (to?.shapeId && this.hidden.has(to.shapeId))
        )
          this.hidden.add(id);
      }
    }
  }

  descendants(id: string): Set<string> {
    const result = new Set<string>(),
      queue = [...(this.children.get(id) ?? []), ...(this.groupMembers.get(id) ?? []).filter(member => member !== id)];
    while (queue.length) {
      const child = queue.pop()!;
      if (child === id || result.has(child)) continue;
      result.add(child);
      queue.push(...(this.children.get(child) ?? []), ...(this.groupMembers.get(child) ?? []).filter(id => id !== child));
    }
    return result;
  }

  mode(id: string): BranchMode {
    let at: string | undefined = id;
    while (at) {
      const mode = this.modes.get(at);
      if (mode) return mode;
      at = this.parents.get(at);
    }
    return "block";
  }
}

export function setBranchParent(doc: Y.Doc, id: string, parent?: string): boolean {
  const objects = objectsMap(doc), index = new BranchIndex(doc);
  id = index.groupRoots.get(id) ?? id;
  if (parent) parent = index.groupRoots.get(parent) ?? parent;
  const node = objects.get(id), members = index.groupMembers.get(id) ?? [id];
  if (members.some(member => objects.get(member)?.get("locked") === true)) return false;
  if (!node || node.get("locked") === true || node.get("type") === "connector") return false;
  if (parent) {
    const target = objects.get(parent);
    if (
      !target ||
      target.get("locked") === true ||
      (index.groupMembers.get(parent) ?? []).some(member => objects.get(member)?.get("locked") === true) ||
      target.get("type") === "connector" ||
      target.get("type") === "stroke" ||
      parent === id ||
      new BranchIndex(doc).descendants(id).has(parent)
    )
      return false;
  }
  doc.transact(() => {
    if (parent !== index.parents.get(id)) for (const node of [id, ...index.descendants(id)]) {
      const map = objects.get(node);
      if (map?.get("locked") !== true) map?.delete("branchLayoutShifts");
    }
    for (const member of members) if (member !== id) objects.get(member)?.delete("branchParent");
    if (parent) {
      node.set("branchParent", parent);
      node.set("branchEnabled", true);
      objects.get(parent)!.set("branchEnabled", true);
      const excluded = node.get("branchDetachedFrom");
      if (Array.isArray(excluded)) node.set("branchDetachedFrom", excluded.filter(id => id !== parent));
    } else {
      const oldParent = index.parents.get(id);
      const ancestors: string[] = [];
      let at = oldParent;
      while (at) { ancestors.push(at); at = index.parents.get(at); }
      const areas = [...objects].filter(([, map]) => map.get("branchArea") &&
        map.get("type") !== "stroke" && map.get("type") !== "connector").map(([id]) => id);
      for (const member of members) {
        const map = objects.get(member)!;
        const excluded = map.get("branchDetachedFrom");
        const next = [...new Set([...(Array.isArray(excluded) ? excluded : []), ...ancestors, ...areas])];
        if (next.length) map.set("branchDetachedFrom", next);
      }
      node.delete("branchParent");
    }
  });
  return true;
}

export function detachBranchChildren(doc: Y.Doc, id: string): void {
  doc.transact(() => {
    for (const child of new BranchIndex(doc).children.get(id) ?? []) setBranchParent(doc, child);
  });
}
