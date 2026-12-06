import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import { BranchIndex, setBranchParent, detachBranchChildren } from "./branches";
import {
  addObject,
  addText,
  cloneObject,
  deleteObject,
  objectsMap,
  orderArray,
  readObject,
  translateObjects,
  type TextObject,
} from "./schema";

const row = (id: string, parent?: string): TextObject => ({
  id,
  type: "text",
  x: 100,
  y: 100,
  runs: [{ text: id }],
  fontSize: 24,
  fontFamily: "Arial",
  align: "left",
  authorId: "test",
  branchEnabled: true,
  ...(parent ? { branchParent: parent } : {}),
});
function fixture() {
  const doc = new Y.Doc();
  for (const item of [row("root"), row("a", "root"), row("b", "root"), row("aa", "a")])
    addText(doc, item);
  return doc;
}

describe("editable outline branches", () => {
  it("round-trips branch fields without changing old objects", () => {
    const doc = new Y.Doc();
    addText(doc, { ...row("a"), branchMode: "implication", branchCollapsed: true });
    const copy = new Y.Doc();
    Y.applyUpdate(copy, Y.encodeStateAsUpdate(doc));
    expect(readObject(objectsMap(copy).get("a")!)).toMatchObject({
      branchEnabled: true,
      branchMode: "implication",
      branchCollapsed: true,
    });
    addText(doc, { ...row("old"), branchEnabled: undefined });
    expect(readObject(objectsMap(doc).get("old")!)).not.toHaveProperty("branchEnabled");
  });
  it("restores nested fold states and inherits modes except explicit overrides", () => {
    const doc = fixture(),
      map = objectsMap(doc);
    map.get("a")!.set("branchCollapsed", true);
    map.get("root")!.set("branchCollapsed", true);
    expect([...new BranchIndex(doc).hidden].sort()).toEqual(["a", "aa", "b"]);
    map.get("root")!.set("branchCollapsed", false);
    expect([...new BranchIndex(doc).hidden]).toEqual(["aa"]);
    map.get("root")!.set("branchMode", "implication");
    map.get("b")!.set("branchMode", "block");
    const index = new BranchIndex(doc);
    expect(index.mode("aa")).toBe("implication");
    expect(index.mode("b")).toBe("block");
  });
  it("deleting a folded parent releases visible children, preserving their branches", () => {
    const doc = fixture(),
      map = objectsMap(doc);
    map.get("root")!.set("branchCollapsed", true);
    deleteObject(doc, "root");
    const index = new BranchIndex(doc);
    expect(index.hidden.size).toBe(0);
    expect(index.parents.has("a")).toBe(false);
    expect(index.parents.get("aa")).toBe("a");
    deleteObject(doc, "aa");
    expect(new BranchIndex(doc).children.has("a")).toBe(false);
  });
  it("detaches edges without deleting contents and rejects cycles and locked targets", () => {
    const doc = fixture();
    expect(setBranchParent(doc, "root", "aa")).toBe(false);
    expect(setBranchParent(doc, "a", "a")).toBe(false);
    objectsMap(doc).get("b")!.set("locked", true);
    expect(setBranchParent(doc, "a", "b")).toBe(false);
    detachBranchChildren(doc, "root");
    expect(objectsMap(doc).size).toBe(4);
    expect(new BranchIndex(doc).parents.get("aa")).toBe("a");
  });
  it("breaks concurrent cycles deterministically without hiding everything", () => {
    const doc = fixture(),
      map = objectsMap(doc);
    map.get("root")!.set("branchParent", "aa");
    const other = new Y.Doc();
    Y.applyUpdate(other, Y.encodeStateAsUpdate(doc));
    const a = new BranchIndex(doc),
      b = new BranchIndex(other);
    expect([...a.parents]).toEqual([...b.parents]);
    expect(a.parents.has("a")).toBe(false);
    expect(a.descendants("a").size).toBe(3);
  });
  it("copies internal relationships and releases objects copied without their parent", () => {
    const doc = fixture();
    const object = readObject(objectsMap(doc).get("a")!)!;
    expect(cloneObject(object, "new", "me", 10, 20).branchParent).toBeUndefined();
    const copy = cloneObject(object, "new", "me", 10, 20, new Map([["root", "new-root"]]));
    expect(copy.branchParent).toBe("new-root");
    addObject(doc, copy);
    expect(new BranchIndex(doc).enabled.has("new")).toBe(true);
  });
  it("moves, collapses and detaches in one undo step; undo restores all geometry and relations", () => {
    const doc = fixture(),
      undo = new Y.UndoManager([objectsMap(doc), orderArray(doc)], { captureTimeout: 0 });
    doc.transact(() => {
      objectsMap(doc).get("a")!.set("branchCollapsed", true);
      translateObjects(doc, ["a", "aa"], 450, 100);
      setBranchParent(doc, "a");
    });
    expect(objectsMap(doc).get("aa")!.get("x")).toBe(550);
    undo.undo();
    expect(new BranchIndex(doc).parents.get("a")).toBe("root");
    expect(objectsMap(doc).get("aa")!.get("x")).toBe(100);
    expect(new BranchIndex(doc).collapsed.has("a")).toBe(false);
    undo.redo();
    expect(new BranchIndex(doc).parents.has("a")).toBe(false);
  });
  it("merges independent geometry, parent and mode edits between peers", () => {
    const a = fixture(),
      b = new Y.Doc();
    Y.applyUpdate(b, Y.encodeStateAsUpdate(a));
    const va = Y.encodeStateVector(a),
      vb = Y.encodeStateVector(b);
    objectsMap(a).get("root")!.set("branchMode", "implication");
    translateObjects(b, ["a"], 20, 30);
    setBranchParent(b, "b");
    const ua = Y.encodeStateAsUpdate(a, vb),
      ub = Y.encodeStateAsUpdate(b, va);
    Y.applyUpdate(a, ub);
    Y.applyUpdate(b, ua);
    expect(objectsMap(a).toJSON()).toEqual(objectsMap(b).toJSON());
    expect(new BranchIndex(a).mode("aa")).toBe("implication");
    expect(new BranchIndex(a).parents.has("b")).toBe(false);
  });
  it("folded hosts also hide manually bound connectors and attached stickers", () => {
    const doc = fixture();
    addObject(doc, {
      id: "wire",
      type: "connector",
      kind: "line",
      from: { x: 0, y: 0, shapeId: "a", side: "left" },
      to: { x: 100, y: 100 },
      startCap: "none",
      endCap: "none",
      color: "#000000",
      width: 2,
      style: "solid",
      authorId: "test",
    });
    addObject(doc, {
      id: "sticker",
      type: "stamp",
      x: 100,
      y: 100,
      size: 24,
      src: "emoji:2705",
      authorId: "test",
      attachedTo: "a",
    });
    objectsMap(doc).get("root")!.set("branchCollapsed", true);
    const index = new BranchIndex(doc);
    expect(index.hidden.has("wire")).toBe(true);
    expect(index.hidden.has("sticker")).toBe(true);
    objectsMap(doc).get("root")!.set("branchCollapsed", false);
    const preview = new BranchIndex(doc, ["root"]);
    expect(preview.hidden.has("wire")).toBe(true);
    expect(preview.hidden.has("sticker")).toBe(true);
    expect(objectsMap(doc).get("root")!.get("branchCollapsed")).toBe(false);
    deleteObject(doc, "root");
    expect(new BranchIndex(doc).hidden.has("wire")).toBe(false);
    expect(new BranchIndex(doc).hidden.has("sticker")).toBe(false);
  });
});
