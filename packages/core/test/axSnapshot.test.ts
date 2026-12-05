import { describe, expect, it } from "vitest";
import { buildPrunedSnapshot, resolveRefWithRecovery } from "../src/snapshot/axSnapshot.js";
import { ArtifactStore } from "../src/snapshot/artifactStore.js";
import { StaleRefError, type AxNode } from "../src/types.js";

describe("axSnapshot", () => {
  it("prunes and assigns refs", () => {
    const tree: AxNode = {
      role: "WebArea",
      name: "Dashboard",
      children: [
        {
          role: "generic",
          children: [
            { role: "none", children: [{ role: "StaticText", name: "decorative" }] },
            { role: "heading", name: "Orders" },
            { role: "button", name: "Refresh", selector: "#refresh-btn" },
            { role: "textbox", name: "Search", value: "", selector: "#search-input" },
          ],
        },
      ],
    };

    const store = new ArtifactStore();
    const snap = buildPrunedSnapshot(tree, store);

    expect(store.has(snap.handle)).toBe(true);
    expect(Object.keys(snap.refs)).toEqual(["@e1", "@e2", "@e3"]);
    expect(snap.refs["@e1"]).toMatchObject({ role: "heading", name: "Orders" });
    expect(snap.refs["@e2"]).toMatchObject({ role: "button", name: "Refresh" });
    expect(snap.refs["@e3"]).toMatchObject({ role: "textbox", name: "Search" });
    expect(snap.text).not.toContain("decorative");
    expect(snap.text).toContain('@e2 [button] "Refresh"');
    expect(snap.tokensEst).toBeGreaterThan(0);
  });

  it("stale ref recovery", async () => {
    const store = new ArtifactStore();
    const initial = buildPrunedSnapshot(
      {
        role: "WebArea",
        children: [{ role: "button", name: "Submit", selector: "#btn-v1" }],
      },
      store,
    );

    const rerendered = buildPrunedSnapshot(
      {
        role: "WebArea",
        children: [
          { role: "heading", name: "Banner" },
          { role: "button", name: "Submit", selector: "#btn-v2" },
        ],
      },
      store,
    );

    // First: stale ref recovers on single re-snapshot
    const recovered = await resolveRefWithRecovery({
      ref: "@e1",
      currentSnapshot: initial,
      checkPresent: async (t) => t.selector === "#btn-v2",
      resnapshot: async () => rerendered,
    });
    expect(recovered.recovered).toBe(true);
    expect(recovered.target.selector).toBe("#btn-v2");
    expect(recovered.target.ref).toBe("@e2");

    // Second: missing after re-snapshot throws StaleRefError
    const emptySnap = buildPrunedSnapshot({ role: "WebArea", children: [] }, store);
    await expect(
      resolveRefWithRecovery({
        ref: "@e1",
        currentSnapshot: initial,
        checkPresent: async () => false,
        resnapshot: async () => emptySnap,
      }),
    ).rejects.toThrow(StaleRefError);
  });
});
