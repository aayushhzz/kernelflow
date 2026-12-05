import {
  StaleRefError,
  type AxNode,
  type PageHandle,
  type RefId,
  type RefTarget,
  type Snapshot,
} from "../types.js";
import type { ArtifactStore } from "./artifactStore.js";

const INTERACTIVE_ROLES = new Set([
  "button",
  "link",
  "textbox",
  "searchbox",
  "combobox",
  "listbox",
  "option",
  "checkbox",
  "radio",
  "switch",
  "tab",
  "menuitem",
  "slider",
  "spinbutton",
]);

const LABELLED_ROLES = new Set(["heading", "img", "alert", "status", "dialog"]);

function shouldKeepNode(node: AxNode): boolean {
  const role = node.role.toLowerCase();
  if (INTERACTIVE_ROLES.has(role)) return true;
  if (LABELLED_ROLES.has(role) && typeof node.name === "string" && node.name.trim().length > 0) {
    return true;
  }
  return false;
}

export function formatRefLine(target: RefTarget): string {
  const valPart =
    target.value !== undefined && target.value !== "" ? ` value=${JSON.stringify(target.value)}` : "";
  return `${target.ref} [${target.role}] ${JSON.stringify(target.name)}${valPart}`;
}

export function buildPrunedSnapshot(root: AxNode, store: ArtifactStore): Snapshot {
  const handle = store.put(root);
  const refs: Record<RefId, RefTarget> = {};
  const lines: string[] = [];
  let seq = 0;

  function walk(node: AxNode): void {
    if (shouldKeepNode(node)) {
      const ref: RefId = `@e${++seq}`;
      const target: RefTarget = {
        ref,
        role: node.role.toLowerCase(),
        name: (node.name ?? "").trim(),
        selector: node.selector,
        value: node.value,
      };
      refs[ref] = target;
      lines.push(formatRefLine(target));
    }
    if (node.children) {
      for (const child of node.children) {
        walk(child);
      }
    }
  }

  walk(root);
  const text = lines.join("\n");
  const tokensEst = Math.max(1, Math.ceil(text.length / 4));
  return { handle, refs, text, tokensEst };
}

export async function captureDomAxTree(page: PageHandle): Promise<AxNode> {
  return page.evaluate<AxNode>(() => {
    let counter = 0;

    function inferRole(el: Element): string {
      const explicit = el.getAttribute("role");
      if (explicit) return explicit.toLowerCase();
      const tag = el.tagName.toLowerCase();
      if (tag === "button") return "button";
      if (tag === "a" && el.hasAttribute("href")) return "link";
      if (tag === "textarea") return "textbox";
      if (tag === "select") return "combobox";
      if (tag === "input") {
        const t = (el.getAttribute("type") ?? "text").toLowerCase();
        if (t === "button" || t === "submit" || t === "reset") return "button";
        if (t === "checkbox") return "checkbox";
        if (t === "radio") return "radio";
        if (t === "search") return "searchbox";
        return "textbox";
      }
      if (/^h[1-6]$/.test(tag)) return "heading";
      if (tag === "img") return "img";
      return "generic";
    }

    function inferName(el: Element): string {
      const aria = el.getAttribute("aria-label");
      if (aria) return aria.trim();
      const alt = el.getAttribute("alt");
      if (alt) return alt.trim();
      const placeholder = el.getAttribute("placeholder");
      if (placeholder) return placeholder.trim();
      return (el.textContent ?? "").replace(/\s+/g, " ").trim();
    }

    function isHidden(el: Element): boolean {
      const tag = el.tagName.toLowerCase();
      if (tag === "script" || tag === "style" || tag === "noscript" || tag === "template") {
        return true;
      }
      if (el.hasAttribute("hidden") || el.getAttribute("aria-hidden") === "true") {
        return true;
      }
      if (typeof window !== "undefined" && typeof window.getComputedStyle === "function") {
        const style = window.getComputedStyle(el);
        if (
          style.display === "none" ||
          style.visibility === "hidden" ||
          style.visibility === "collapse"
        ) {
          return true;
        }
      }
      return false;
    }

    function build(el: Element): AxNode | null {
      if (isHidden(el)) return null;
      const role = inferRole(el);
      const name = inferName(el);
      let selector: string | undefined;
      if (el.id) {
        selector = `#${el.id}`;
      } else {
        const kfId = `kf-${++counter}`;
        el.setAttribute("data-kf-id", kfId);
        selector = `[data-kf-id="${kfId}"]`;
      }
      const value =
        "value" in el && typeof (el as HTMLInputElement).value === "string"
          ? (el as HTMLInputElement).value
          : undefined;
      const children: AxNode[] = [];
      for (const child of Array.from(el.children)) {
        const built = build(child);
        if (built) children.push(built);
      }
      return { role, name, value, selector, children };
    }

    const body = document.body;
    if (!body) return { role: "WebArea", name: document.title, children: [] };
    const children: AxNode[] = [];
    for (const child of Array.from(body.children)) {
      const built = build(child);
      if (built) children.push(built);
    }
    return {
      role: "WebArea",
      name: document.title,
      children,
    };
  });
}

export interface ResolveRefOptions {
  ref: RefId;
  currentSnapshot: Snapshot;
  checkPresent: (target: RefTarget) => Promise<boolean>;
  resnapshot: () => Promise<Snapshot>;
}

export async function resolveRefWithRecovery(
  opts: ResolveRefOptions,
): Promise<{ target: RefTarget; snapshot: Snapshot; recovered: boolean }> {
  const original = opts.currentSnapshot.refs[opts.ref];
  if (!original) {
    throw new StaleRefError(opts.ref);
  }

  const present = await opts.checkPresent(original);
  if (present) {
    return { target: original, snapshot: opts.currentSnapshot, recovered: false };
  }

  // Re-snapshot once and re-resolve by role + name
  const refreshed = await opts.resnapshot();
  const match = Object.values(refreshed.refs).find(
    (candidate) => candidate.role === original.role && candidate.name === original.name,
  );
  if (!match) {
    throw new StaleRefError(opts.ref);
  }

  const matchPresent = await opts.checkPresent(match);
  if (!matchPresent) {
    throw new StaleRefError(opts.ref);
  }

  return { target: match, snapshot: refreshed, recovered: true };
}
