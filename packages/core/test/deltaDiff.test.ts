import { describe, expect, it } from "vitest";
import { buildPrunedSnapshot } from "../src/snapshot/axSnapshot.js";
import { ArtifactStore } from "../src/snapshot/artifactStore.js";
import { diffSnapshots } from "../src/snapshot/deltaDiff.js";

describe("deltaDiff", () => {
  it("tree delta", () => {
    const store = new ArtifactStore();
    const prev = buildPrunedSnapshot(
      {
        role: "WebArea",
        children: [
          { role: "button", name: "Save" },
          { role: "textbox", name: "Title", value: "Draft" },
          { role: "link", name: "Old Link" },
        ],
      },
      store,
    );

    const next = buildPrunedSnapshot(
      {
        role: "WebArea",
        children: [
          { role: "button", name: "Save" },
          { role: "textbox", name: "Title", value: "Published" },
          { role: "alert", name: "Saved!" },
        ],
      },
      store,
    );

    const delta = diffSnapshots(prev, next);
    expect(delta.added.some((l) => l.includes('alert') && l.includes("Saved!"))).toBe(true);
    expect(delta.removed.some((l) => l.includes("Old Link"))).toBe(true);
    expect(delta.changed.some((l) => l.includes("Title") && l.includes("Published"))).toBe(true);
    expect(delta.text).toContain("+ ");
    expect(delta.text).toContain("- ");
    expect(delta.text).toContain("~ ");
  });
});
