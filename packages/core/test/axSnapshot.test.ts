import { describe, expect, it } from "vitest";
import { buildPrunedSnapshot, captureDomAxTree, resolveRefWithRecovery } from "../src/snapshot/axSnapshot.js";
import { ArtifactStore } from "../src/snapshot/artifactStore.js";
import { StaleRefError, type AxNode, type PageHandle } from "../src/types.js";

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

  it("captureDomAxTree skips hidden DOM subtrees", async () => {
    type StubEl = {
      tagName: string;
      id: string;
      textContent: string;
      attrs: Record<string, string>;
      display?: string;
      visibility?: string;
      children: StubEl[];
      getAttribute: (k: string) => string | null;
      hasAttribute: (k: string) => boolean;
      setAttribute: (k: string, v: string) => void;
    };

    const makeEl = (
      tagName: string,
      opts: {
        id?: string;
        text?: string;
        attrs?: Record<string, string>;
        display?: string;
        visibility?: string;
        children?: StubEl[];
      } = {},
    ): StubEl => {
      const attrs = { ...(opts.attrs ?? {}) };
      return {
        tagName,
        id: opts.id ?? "",
        textContent: opts.text ?? "",
        attrs,
        display: opts.display,
        visibility: opts.visibility,
        children: opts.children ?? [],
        getAttribute: (k) => (k in attrs ? attrs[k]! : null),
        hasAttribute: (k) => k in attrs,
        setAttribute: (k, v) => {
          attrs[k] = v;
        },
      };
    };

    const body = makeEl("BODY", {
      children: [
        makeEl("BUTTON", { id: "visible-btn", text: "Visible" }),
        makeEl("DIV", {
          display: "none",
          children: [makeEl("BUTTON", { id: "none-btn", text: "HiddenDisplay" })],
        }),
        makeEl("DIV", {
          visibility: "hidden",
          children: [makeEl("BUTTON", { id: "vis-btn", text: "HiddenVis" })],
        }),
        makeEl("BUTTON", { id: "attr-hidden", text: "HiddenAttr", attrs: { hidden: "" } }),
        makeEl("BUTTON", { id: "aria-hidden", text: "AriaHidden", attrs: { "aria-hidden": "true" } }),
        makeEl("SCRIPT", { text: "console.log(1)" }),
        makeEl("TEMPLATE", { children: [makeEl("BUTTON", { id: "tpl-btn", text: "TemplateBtn" })] }),
      ],
    });

    const prevDoc = (globalThis as Record<string, unknown>).document;
    const prevWin = (globalThis as Record<string, unknown>).window;
    (globalThis as Record<string, unknown>).document = { title: "Test", body };
    (globalThis as Record<string, unknown>).window = {
      getComputedStyle: (el: StubEl) => ({
        display: el.display ?? "block",
        visibility: el.visibility ?? "visible",
      }),
    };

    try {
      const page: PageHandle = {
        id: "page-hidden-test",
        url: () => "https://example.com",
        goto: async () => {},
        evaluate: async <T>(
          fn: string | ((arg?: unknown) => T | Promise<T>),
          arg?: unknown,
        ): Promise<T> => {
          if (typeof fn === "string") throw new Error("string evaluate unsupported in test");
          return await fn(arg);
        },
        addRequestInterceptor: async () => async () => {},
        onResponse: () => () => {},
        close: async () => {},
      };
      const tree = await captureDomAxTree(page);
      const snap = buildPrunedSnapshot(tree, new ArtifactStore());
      expect(Object.values(snap.refs)).toHaveLength(1);
      expect(snap.refs["@e1"]?.name).toBe("Visible");
    } finally {
      (globalThis as Record<string, unknown>).document = prevDoc;
      (globalThis as Record<string, unknown>).window = prevWin;
    }
  });
});
