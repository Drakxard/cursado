import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import { addText, BranchIndex, objectsMap } from "@komuboard/shared";
import { BranchLayer, type BranchRect } from "./branch-layer";

function fixture() {
  const doc = new Y.Doc();
  const bounds = new Map<string, BranchRect>([
    ["root", { x: 0, y: 100, width: 100, height: 100 }],
    ["entropy", { x: 280, y: 100, width: 120, height: 30 }],
    ["length", { x: 280, y: 300, width: 160, height: 65 }],
    ["note", { x: 530, y: 80, width: 315, height: 105 }],
  ]);
  for (const [id, rect] of bounds) addText(doc, {
    id, type: "text", ...rect, runs: [{ text: id }], fontSize: 24,
    fontFamily: "Arial", align: "left", authorId: "test",
    ...(id === "note" ? { branchEnabled: true } : {}),
    ...(id === "entropy" || id === "length" ? { branchParent: "root" } : {}),
    ...(id === "root" ? { branchArea: { x: 200, y: -60, width: 800, height: 500 } } : {}),
  });
  // Geometry and document logic do not require rendering the DOM chrome.
  const layer = Object.assign(Object.create(BranchLayer.prototype), {
    host: { doc, bounds: (id: string) => bounds.get(id) ?? null },
    index: new BranchIndex(doc), folded: new Set(), expanded: new Set(), searchExpanded: new Set(),
    dragMoving: new Set(),
  }) as BranchLayer;
  const drop = (rect: BranchRect) => {
    bounds.set("note", rect);
    layer.index = new BranchIndex(doc);
    layer.dragOver({ x: rect.x, y: rect.y }, new Set(["note"]), rect, "note");
    layer.associate("note");
    return new BranchIndex(doc).parents.get("note");
  };
  return { doc, bounds, layer, drop };
}

describe("horizontal branch association", () => {
  it("uses the cursor to choose each of three rows covered by the same tall object", () => {
    for (const [parent, y] of [["entropy", 115], ["length", 332], ["root", 520]] as const) {
      const { doc, bounds, layer } = fixture();
      bounds.set("root", { x: 280, y: 500, width: 100, height: 40 });
      const rect = { x: 500, y: 0, width: 600, height: 900 };
      bounds.set("note", rect);
      const moving = new Set(["note"]);
      for (const cursorY of [115, 332, 520, y]) {
        layer.dragOver({ x: 550, y: cursorY }, moving, rect, "note");
      }
      expect((layer as unknown as { dropTarget?: string }).dropTarget).toBe(parent);
      layer.associate("note");
      expect(objectsMap(doc).get("note")!.get("branchParent")).toBe(parent);
      doc.destroy();
    }
  });

  it("attaches ordinary content beside a tree or inside its open area", () => {
    for (const [rect, parent] of [
      [{ x: 530, y: 80, width: 315, height: 105 }, "entropy"],
      [{ x: 620, y: 100, width: 315, height: 105 }, "root"],
    ] as const) {
      const { doc, layer, drop } = fixture();
      objectsMap(doc).get("note")!.set("x", 1500);
      objectsMap(doc).get("note")!.delete("branchEnabled");
      expect(drop(rect)).toBe(parent);
      expect((layer as unknown as { dropTarget?: string }).dropTarget).toBe(parent);
      expect(objectsMap(doc).get("note")!.get("branchParent")).toBe(parent);
      expect(objectsMap(doc).get("note")!.get("branchEnabled")).toBe(true);
      doc.destroy();
    }
  });

  it("does not turn an ordinary destination into a tree", () => {
    const { doc, bounds, layer, drop } = fixture();
    objectsMap(doc).get("entropy")!.delete("branchParent");
    // Keep the ordinary row outside the root's spatial contents.
    bounds.set("entropy", { x: 1800, y: 100, width: 120, height: 30 });
    expect(drop({ x: 2030, y: 80, width: 315, height: 105 })).toBeUndefined();
    expect((layer as unknown as { dropTarget?: string }).dropTarget).toBeUndefined();
    expect(objectsMap(doc).get("entropy")!.get("branchEnabled")).toBeUndefined();
    doc.destroy();
  });

  it("accepts touching and nearby closed titles and opens only on drop", () => {
    for (const gap of [0, 2, 6, 90, 180]) {
      const { doc, bounds, layer, drop } = fixture();
      objectsMap(doc).get("entropy")!.set("branchCollapsed", true);
      layer.sync();
      const rect = { x: 400 + gap, y: 80, width: 315, height: 105 };
      bounds.set("note", rect);
      layer.dragOver({ x: rect.x, y: rect.y }, new Set(["note"]), rect);
      expect(objectsMap(doc).get("entropy")!.get("branchCollapsed")).toBe(true);
      expect(drop(rect)).toBe("entropy");
      expect(objectsMap(doc).get("entropy")!.get("branchCollapsed")).toBe(false);
      doc.destroy();
    }
  });

  it("does not use the hidden area of a distant closed title", () => {
    const { doc, drop } = fixture();
    objectsMap(doc).get("entropy")!.set("branchCollapsed", true);
    objectsMap(doc).get("entropy")!.set("branchArea", { x: 150, y: -60, width: 800, height: 500 });
    expect(drop({ x: 620, y: 80, width: 315, height: 105 })).toBe("root");
    expect(objectsMap(doc).get("entropy")!.get("branchCollapsed")).toBe(true);
    doc.destroy();
  });

  it("associates a multiline note with the nearby aligned title", () => {
    const { doc, drop } = fixture();
    expect(drop({ x: 530, y: 80, width: 315, height: 105 })).toBe("entropy");
    doc.destroy();
  });

  it("keeps a bound note in its existing branch even beside another title", () => {
    const { doc, layer, drop } = fixture();
    objectsMap(doc).get("note")!.set("branchParent", "length");
    expect(drop({ x: 530, y: 80, width: 315, height: 105 })).toBe("length");
    expect((layer as unknown as { dropTarget?: string }).dropTarget).toBeUndefined();
    doc.destroy();
  });

  it("keeps spatial contents in their current branch while rearranging", () => {
    const { doc, layer, drop } = fixture();
    objectsMap(doc).get("note")!.delete("branchEnabled");
    expect(drop({ x: 530, y: 80, width: 315, height: 105 })).toBe("root");
    expect((layer as unknown as { dropTarget?: string }).dropTarget).toBeUndefined();
    expect(objectsMap(doc).get("note")!.get("branchParent")).toBeUndefined();
    doc.destroy();
  });

  it("does not associate an aligned note when it overlaps a neighboring object", () => {
    const { doc, bounds, drop } = fixture();
    bounds.set("length", { x: 600, y: 120, width: 160, height: 65 });
    expect(drop({ x: 530, y: 80, width: 315, height: 105 })).toBe("root");
    doc.destroy();
  });

  it("uses the parent area when the title is distant or the note overlaps another row", () => {
    for (const rect of [
      { x: 620, y: 100, width: 315, height: 105 },
      { x: 430, y: 290, width: 315, height: 105 },
    ]) {
      const { doc, drop } = fixture();
      expect(drop(rect)).toBe("root");
      doc.destroy();
    }
  });

  it("excludes strokes, folded, locked, moving and hidden rows", () => {
    for (const state of ["stroke", "folded", "locked", "moving", "hidden"]) {
      const { doc, bounds, layer } = fixture();
      if (state === "stroke") objectsMap(doc).get("entropy")!.set("type", "stroke");
      if (state === "folded") layer.folded.add("entropy");
      if (state === "locked") objectsMap(doc).get("entropy")!.set("locked", true);
      if (state === "hidden") layer.index.hidden.add("entropy");
      const moving = new Set(["note", ...(state === "moving" ? ["entropy"] : [])]);
      layer.dragOver({ x: 530, y: 80 }, moving, bounds.get("note"), "note");
      layer.associate("note");
      expect(new BranchIndex(doc).parents.get("note")).toBe(state === "moving" ? undefined : "root");
      doc.destroy();
    }
  });
});
