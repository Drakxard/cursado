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
  it("strokes cannot receive nodes explicitly or through a saved area", () => {
    const doc = new Y.Doc();
    addObject(doc, { id: "ink", type: "stroke", points: [0, 0, 100, 100], color: "#000",
      width: 3, style: "solid", opacity: 1, authorId: "test", branchEnabled: true,
      branchArea: { x: 0, y: 0, width: 500, height: 500 } });
    // Include legacy coordinates to ensure an old saved area cannot capture nodes.
    objectsMap(doc).get("ink")!.set("x", 0);
    objectsMap(doc).get("ink")!.set("y", 0);
    addText(doc, { ...row("note"), branchEnabled: undefined });
    expect(setBranchParent(doc, "note", "ink")).toBe(false);
    expect(new BranchIndex(doc).parents.has("note")).toBe(false);
    objectsMap(doc).get("note")!.set("branchParent", "ink");
    expect(new BranchIndex(doc).parents.has("note")).toBe(false);
    // Ink can still belong to a text node's contents.
    expect(setBranchParent(doc, "ink", "note")).toBe(true);
    expect(new BranchIndex(doc).parents.get("ink")).toBe("note");
    doc.destroy();
  });

  it("mixed groups form one navigable tree node and carry their children", () => {
    const doc = fixture();
    objectsMap(doc).get('a')!.set('groupId', 'mixed');
    addObject(doc, { id:'a-ink', type:'stroke', points:[300,100,400,100], color:'#000', width:3, style:'solid', opacity:1, authorId:'test', groupId:'mixed' });
    let index = new BranchIndex(doc);
    expect(index.groupRoots.get('a-ink')).toBe('a');
    expect(index.children.get('root')).toEqual(['a','b']);
    expect(index.children.get('a')).toEqual(['aa']);
    objectsMap(doc).get('root')!.set('branchCollapsed',true);
    index = new BranchIndex(doc);
    expect(['a','a-ink','aa'].every(id=>index.hidden.has(id))).toBe(true);
    expect(setBranchParent(doc,'root','a-ink')).toBe(false);
    doc.destroy();
  });
  it("image groups form one tree row, carry their members and detach as one unit", () => {
    const doc = fixture();
    for (const id of ["image-a", "image-b"]) addObject(doc, {
      id, type: "image", src: "test.png", x: 400, y: id === "image-a" ? 100 : 200,
      width: 120, height: 80, authorId: "test", groupId: "images",
    });
    expect(setBranchParent(doc, "image-b", "root")).toBe(true);
    let index = new BranchIndex(doc);
    expect(index.children.get("root")).toContain("image-a");
    expect(index.children.get("root")).not.toContain("image-b");
    expect(index.descendants("image-a").has("image-b")).toBe(true);
    objectsMap(doc).get("root")!.set("branchCollapsed", true);
    index = new BranchIndex(doc);
    expect(index.hidden.has("image-a")).toBe(true);
    expect(index.hidden.has("image-b")).toBe(true);
    expect(setBranchParent(doc, "root", "image-b")).toBe(false);
    expect(setBranchParent(doc, "image-b")).toBe(true);
    index = new BranchIndex(doc);
    expect(index.parents.has("image-a")).toBe(false);
    expect(index.hidden.has("image-b")).toBe(false);
  });
  it("previews expanded paths without modifying the saved document", () => {
    const doc = fixture();
    objectsMap(doc).get("root")!.set("branchCollapsed", true);
    objectsMap(doc).get("a")!.set("branchCollapsed", true);
    const before = objectsMap(doc).toJSON();
    const preview = new BranchIndex(doc, [], ["root", "a"]);
    expect(preview.hidden.has("aa")).toBe(false);
    expect(preview.enabled.has("aa")).toBe(true);
    expect(new BranchIndex(doc).hidden.has("aa")).toBe(true);
    expect(objectsMap(doc).toJSON()).toEqual(before);
  });

  it("keeps each topic's source position through saving and remaps the PDF when copying a tree", () => {
    const doc = fixture();
    objectsMap(doc).get("a")!.set("branchPdfPosition", {pdfId:"root",hash:"#page=2&zoom=125,0,420",anchor:{version:1,page:2,x:.1,y:.4}});
    objectsMap(doc).get("b")!.set("branchPdfPosition", {pdfId:"root",hash:"#page=5&zoom=100,0,180"});
    const saved = new Y.Doc(); Y.applyUpdate(saved,Y.encodeStateAsUpdate(doc));
    expect(readObject(objectsMap(saved).get("a")!)?.branchPdfPosition?.hash).toBe("#page=2&zoom=125,0,420");
    expect(readObject(objectsMap(saved).get("b")!)?.branchPdfPosition?.hash).toBe("#page=5&zoom=100,0,180");
    const object = readObject(objectsMap(saved).get("a")!)!;
    const clone = cloneObject(object,"copy-a","test",0,0,new Map([["root","copy-pdf"]]));
    expect(clone.branchPdfPosition).toEqual({pdfId:"copy-pdf",hash:"#page=2&zoom=125,0,420",anchor:{version:1,page:2,x:.1,y:.4}});
    expect(cloneObject(object,"isolated","test",0,0).branchPdfPosition).toBeUndefined();
    const imported = new Y.Doc();addObject(imported,clone);
    expect(readObject(objectsMap(imported).get("copy-a")!)?.branchPdfPosition).toEqual(clone.branchPdfPosition);
  });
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


describe("saved branch areas", () => {
  it("ignores distant free objects in an oversized historical area and protects folded contents", () => {
    const doc = new Y.Doc();
    addText(doc, { ...row("root"), branchArea: { x: 100, y: -60, width: 3000, height: 2000 },
      branchAreaContents: ["image"] });
    addObject(doc, { id: "image", type: "image", x: 350, y: 120, width: 120, height: 200,
      src: "image.png", authorId: "test" });
    addText(doc, { ...row("near"), x: 480, y: 150, width: 20, height: 20, branchEnabled: undefined });
    addText(doc, { ...row("far"), x: 1800, y: 700, branchEnabled: undefined });
    addText(doc, { ...row("compact"), x: 400, y: 150, branchCollapsed: true,
      branchArea: { x: 0, y: 0, width: 200, height: 200 }, branchAreaContents: ["hidden-image"] });
    addObject(doc, { id: "hidden-image", type: "image", x: 400, y: 150, width: 80, height: 100,
      src: "image.png", authorId: "test" });
    const index = new BranchIndex(doc);
    expect(index.parents.get("near")).toBe("root");
    expect(index.parents.has("far")).toBe(false);
    expect(index.parents.get("hidden-image")).toBe("compact");
    expect(index.hidden.has("hidden-image")).toBe(true);
    doc.destroy();
  });

  it("captures free images in an existing area and keeps independent trees separate", () => {
    const { doc, root } = areaFixture();
    addObject(doc, { id: "image", type: "image", x: 350, y: 120, width: 120, height: 200,
      src: "image.png", authorId: "test", branchEnabled: true });
    addText(doc, { ...row("independent"), x: 400, y: 160 });
    addText(doc, { ...row("independent-child", "independent"), x: 450, y: 180 });
    let index = new BranchIndex(doc);
    expect(index.parents.get("image")).toBe("root");
    expect(index.parents.has("independent")).toBe(false);
    expect(index.parents.get("independent-child")).toBe("independent");
    root.set("branchAreaContents", [...index.children.get("root") ?? []]);
    root.set("branchCollapsed", true);
    index = new BranchIndex(doc);
    expect(index.hidden.has("image")).toBe(true);
    expect(index.hidden.has("independent")).toBe(false);
    doc.destroy();
  });

  it("saved ownership survives geometry changes, overlapping areas, folding and reload", () => {
    const { doc, root } = areaFixture();
    addText(doc, { ...row("owned"), x: 1600, y: 1000, branchEnabled: undefined });
    root.set("branchAreaContents", ["owned", "ink"]);
    addText(doc, { ...row("other"), x: 1400, y: 900,
      branchArea: { x: 0, y: 0, width: 500, height: 400 } });
    for (const collapsed of [false, true]) {
      root.set("branchCollapsed", collapsed);
      const saved = new Y.Doc(); Y.applyUpdate(saved, Y.encodeStateAsUpdate(doc));
      const index = new BranchIndex(saved);
      expect(index.parents.get("owned")).toBe("root");
      expect(index.hidden.has("owned")).toBe(collapsed);
      expect(index.descendants("other").has("owned")).toBe(false);
      saved.destroy();
    }
    doc.destroy();
  });

  it("explicit detach keeps content free from all overlapping areas until reassigned", () => {
    const { doc, root } = areaFixture();
    root.set("branchAreaContents", ["ink"]);
    addText(doc, { ...row("other"), branchArea: { x: 100, y: -60, width: 800, height: 600 } });
    expect(new BranchIndex(doc).parents.get("ink")).toBe("root");
    expect(setBranchParent(doc, "ink")).toBe(true);
    expect(new BranchIndex(doc).parents.has("ink")).toBe(false);
    expect(setBranchParent(doc, "ink", "other")).toBe(true);
    expect(new BranchIndex(doc).parents.get("ink")).toBe("other");
    doc.destroy();
  });

  for (const collapsed of [false, true]) it(`preserves ${collapsed ? "folded" : "open"} spatial contents when a new node overlaps them`, () => {
    const doc = new Y.Doc();
    addText(doc, { ...row("existing"), branchArea: { x: 200, y: -60, width: 600, height: 400 },
      branchAreaContents: ["ink", "note"], branchCollapsed: collapsed });
    addObject(doc, { id: "ink", type: "stroke", points: [350, 120, 390, 140],
      color: "#000", width: 2, opacity: 1, style: "solid", authorId: "test" });
    addText(doc, { ...row("note"), x: 350, y: 120, branchEnabled: undefined });
    addText(doc, { ...row("new"), branchArea: { x: 220, y: -10, width: 200, height: 150 } });
    addText(doc, { ...row("free"), x: 410, y: 160, branchEnabled: undefined });
    const saved = new Y.Doc();
    Y.applyUpdate(saved, Y.encodeStateAsUpdate(doc));
    const index = new BranchIndex(saved);
    for (const id of ["ink", "note"]) {
      expect(index.parents.get(id)).toBe("existing");
      expect(index.hidden.has(id)).toBe(collapsed);
      expect(index.descendants("new").has(id)).toBe(false);
    }
    expect(index.parents.get("free")).toBe("new");
    objectsMap(saved).get("existing")!.set("branchCollapsed", false);
    expect(new BranchIndex(saved).parents.get("ink")).toBe("existing");
    expect(setBranchParent(saved, "note", "new")).toBe(true);
    expect(new BranchIndex(saved).parents.get("note")).toBe("new");
    doc.destroy(); saved.destroy();
  });

  function areaFixture() {
    const doc = fixture(), root = objectsMap(doc).get("root")!;
    root.set("branchArea", { x: 200, y: -60, width: 400, height: 300 });
    const ink = (id: string, x: number, y: number) => addObject(doc, {
      id, type: "stroke", points: [x, y, x + 20, y + 10], color: "#000",
      width: 2, opacity: 1, style: "solid", authorId: "test",
    });
    ink("ink", 350, 120);
    return { doc, root, ink };
  }
  it("captures new ink spatially without writing parent links or adding node controls", () => {
    const { doc } = areaFixture(), before = objectsMap(doc).toJSON();
    const index = new BranchIndex(doc);
    expect(index.parents.get("ink")).toBe("root");
    expect(index.descendants("root").has("ink")).toBe(true);
    expect(index.enabled.has("ink")).toBe(false);
    expect(objectsMap(doc).toJSON()).toEqual(before);
    translateObjects(doc, ["root", ...index.descendants("root")], 500, 200);
    expect(new BranchIndex(doc).parents.get("ink")).toBe("root");
    expect(objectsMap(doc).get("root")!.get("branchArea")).toEqual({ x: 200, y: -60, width: 400, height: 300 });
  });
  it("keeps the whole stroke or element when it starts inside and extends beyond the area", () => {
    const { doc } = areaFixture();
    objectsMap(doc).get("ink")!.set("points", [350, 120, 1400, 900]);
    addObject(doc, {
      id: "wide", type: "text", x: 350, y: 120, width: 1200, height: 40,
      runs: [{ text: "Wide element" }], fontSize: 24, fontFamily: "Arial", align: "left", authorId: "test",
    });
    const index = new BranchIndex(doc);
    expect(index.parents.get("ink")).toBe("root");
    expect(index.parents.get("wide")).toBe("root");
    translateObjects(doc, ["root", ...index.descendants("root")], 500, 200);
    expect(objectsMap(doc).get("ink")!.get("points")).toEqual([850, 320, 1900, 1100]);
    expect(new BranchIndex(doc).parents.get("ink")).toBe("root");
    objectsMap(doc).get("root")!.set("branchAreaContents", [...index.children.get("root") ?? []]);
    objectsMap(doc).get("root")!.set("branchCollapsed", true);
    expect(new BranchIndex(doc).hidden.has("ink")).toBe(true);
    expect(new BranchIndex(doc).hidden.has("wide")).toBe(true);
    setBranchParent(doc, "ink");
    expect(new BranchIndex(doc).parents.has("ink")).toBe(false);
  });
  it("freezes folded contents, round-trips areas and keeps ink drawn outside a closed branch visible", () => {
    const { doc, root, ink } = areaFixture();
    root.set("branchAreaContents", [...new BranchIndex(doc).children.get("root") ?? []]);
    root.set("branchCollapsed", true);
    ink("new-ink", 360, 130);
    const saved = new Y.Doc(); Y.applyUpdate(saved, Y.encodeStateAsUpdate(doc));
    const index = new BranchIndex(saved);
    expect(index.hidden.has("ink")).toBe(true);
    expect(index.hidden.has("new-ink")).toBe(false);
    expect(readObject(objectsMap(saved).get("root")!)?.branchArea).toEqual(root.get("branchArea"));
    expect(readObject(objectsMap(saved).get("root")!)?.branchAreaContents).toContain("ink");
  });
  it("explicit detach survives spatial capture and undo restores membership", () => {
    const { doc } = areaFixture();
    const undo = new Y.UndoManager(objectsMap(doc), { captureTimeout: 0 });
    expect(setBranchParent(doc, "ink")).toBe(true);
    expect(new BranchIndex(doc).parents.has("ink")).toBe(false);
    undo.undo();
    expect(new BranchIndex(doc).parents.get("ink")).toBe("root");
    undo.redo();
    expect(new BranchIndex(doc).parents.has("ink")).toBe(false);
  });
  it("copies relative areas and remaps frozen contents and exclusions", () => {
    const { doc } = areaFixture();
    objectsMap(doc).get("root")!.set("branchAreaContents", ["ink"]);
    const copy = cloneObject(readObject(objectsMap(doc).get("root")!)!, "copy", "test", 800, 300,
      new Map([["ink", "copy-ink"]]));
    expect(copy.branchAreaContents).toEqual(["copy-ink"]);
    expect(copy.branchArea).toEqual({ x: 200, y: -60, width: 400, height: 300 });
  });
});


it("round-trips reversible expansion shifts and remaps their sources on copy", () => {
  const doc = fixture();
  objectsMap(doc).get("b")!.set("branchLayoutShifts", { a: { dx: 40, dy: 180 } });
  const saved = new Y.Doc(); Y.applyUpdate(saved, Y.encodeStateAsUpdate(doc));
  const node = readObject(objectsMap(saved).get("b")!)!;
  expect(node.branchLayoutShifts).toEqual({ a: { dx: 40, dy: 180 } });
  expect(cloneObject(node, "copy-b", "test", 0, 0, new Map([["a", "copy-a"]])).branchLayoutShifts)
    .toEqual({ "copy-a": { dx: 40, dy: 180 } });
  expect(cloneObject(node, "copy-b", "test", 0, 0).branchLayoutShifts).toEqual({});
});
