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

  it("disambiguates duplicate role::name entries when reporting value changes", () => {
    const store = new ArtifactStore();
    const prev = buildPrunedSnapshot(
      {
        role: "WebArea",
        children: [
          { role: "searchbox", name: "Search Wikipedia", value: "", selector: "#searchInput" },
          { role: "searchbox", name: "Search Wikipedia", value: "", selector: "[data-kf-id=\"kf-2\"]" },
        ],
      },
      store,
    );

    const next = buildPrunedSnapshot(
      {
        role: "WebArea",
        children: [
          { role: "searchbox", name: "Search Wikipedia", value: "Chromium", selector: "#searchInput" },
          { role: "searchbox", name: "Search Wikipedia", value: "", selector: "[data-kf-id=\"kf-2\"]" },
        ],
      },
      store,
    );

    const delta = diffSnapshots(prev, next);
    expect(delta.changed).toHaveLength(1);
    expect(delta.changed[0]).toContain("Chromium");
  });
});
