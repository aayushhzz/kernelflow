import type { Delta, RefTarget, Snapshot } from "../types.js";

function identityKey(target: RefTarget): string {
  return `${target.role}::${target.name}`;
}

function describeTarget(target: RefTarget): string {
  const val =
    target.value !== undefined && target.value !== "" ? ` value=${JSON.stringify(target.value)}` : "";
  return `[${target.role}] ${JSON.stringify(target.name)}${val}`;
}

export function diffSnapshots(prev: Snapshot, next: Snapshot): Delta {
  const prevMap = new Map<string, RefTarget>();
  for (const target of Object.values(prev.refs)) {
    prevMap.set(identityKey(target), target);
  }

  const nextMap = new Map<string, RefTarget>();
  for (const target of Object.values(next.refs)) {
    nextMap.set(identityKey(target), target);
  }

  const added: string[] = [];
  const removed: string[] = [];
  const changed: string[] = [];

  for (const [key, nextTarget] of nextMap.entries()) {
    const prevTarget = prevMap.get(key);
    if (!prevTarget) {
      added.push(`${nextTarget.ref} ${describeTarget(nextTarget)}`);
    } else if ((prevTarget.value ?? "") !== (nextTarget.value ?? "")) {
      changed.push(
        `${nextTarget.ref} ${describeTarget(nextTarget)} (was ${JSON.stringify(prevTarget.value ?? "")})`,
      );
    }
  }

  for (const [key, prevTarget] of prevMap.entries()) {
    if (!nextMap.has(key)) {
      removed.push(`${prevTarget.ref} ${describeTarget(prevTarget)}`);
    }
  }

  const lines = [
    ...added.map((l) => `+ ${l}`),
    ...removed.map((l) => `- ${l}`),
    ...changed.map((l) => `~ ${l}`),
  ];

  return {
    added,
    removed,
    changed,
    text: lines.join("\n"),
  };
}
