#!/usr/bin/env node
// Spec-driven development gate. Enforces: numbered append-only specs, INDEX in sync,
// required sections, every acceptance criterion names a test, and "done" specs' tests exist.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const STATUSES = ["draft", "approved", "in_progress", "done"];
export const REQUIRED_SECTIONS = ["Objective", "Scope", "Acceptance Criteria", "Verify", "Out of Scope", "Open Questions"];
const FILE_RE = /^(\d{4})-[a-z0-9-]+\.md$/;

export function lintSpecs(specDir, repoRoot = resolve(specDir, "..")) {
  const errors = [];
  const files = readdirSync(specDir).filter((f) => FILE_RE.test(f)).sort();
  const stray = readdirSync(specDir).filter((f) => f.endsWith(".md") && !FILE_RE.test(f) && !["INDEX.md", "_TEMPLATE.md"].includes(f));
  for (const f of stray) errors.push(`${f}: spec files must be named NNNN-kebab-slug.md`);

  files.forEach((f, i) => {
    const n = Number(f.slice(0, 4));
    if (n !== i) errors.push(`${f}: expected number ${String(i).padStart(4, "0")} (specs are append-only and contiguous)`);
  });

  const statusOf = {};
  for (const f of files) {
    const text = readFileSync(join(specDir, f), "utf8");
    const num = f.slice(0, 4);
    if (!new RegExp(`^# Spec ${num}: \\S`, "m").test(text)) errors.push(`${f}: first heading must be "# Spec ${num}: <title>"`);
    const status = text.match(/^Status:\s*(\S+)/m)?.[1];
    if (!status || !STATUSES.includes(status)) errors.push(`${f}: needs "Status: ${STATUSES.join("|")}"`);
    statusOf[f] = status;
    for (const s of REQUIRED_SECTIONS) {
      if (!new RegExp(`^## ${s}\\s*$`, "m").test(text)) errors.push(`${f}: missing section "## ${s}"`);
    }
    const ac = text.split(/^## Acceptance Criteria\s*$/m)[1]?.split(/^## /m)[0] ?? "";
    const items = ac.split("\n").filter((l) => /^\s*- \[[ x]\]/.test(l));
    if (items.length === 0) errors.push(`${f}: Acceptance Criteria needs at least one "- [ ]" item`);
    for (const l of items) if (!l.includes("(test: ")) errors.push(`${f}: criterion without "(test: ...)": ${l.trim().slice(0, 80)}`);
    if (status === "done") {
      for (const l of items) {
        if (!/^\s*- \[x\]/.test(l)) errors.push(`${f}: status done but unchecked: ${l.trim().slice(0, 80)}`);
        const p = l.match(/\(test: ([^\s›)]+)/)?.[1];
        if (p && !existsSync(join(repoRoot, p))) errors.push(`${f}: status done but test file missing: ${p}`);
      }
    }
  }

  const indexPath = join(specDir, "INDEX.md");
  if (!existsSync(indexPath)) return [...errors, "INDEX.md missing"];
  const rows = readFileSync(indexPath, "utf8")
    .split("\n")
    .map((l) => l.match(/^\|\s*(\d{4})\s*\|.*\]\(([^)]+)\)\s*\|\s*(\S+)\s*\|/))
    .filter(Boolean);
  if (rows.length !== files.length) errors.push(`INDEX.md: ${rows.length} rows but ${files.length} spec files`);
  rows.forEach(([, num, link, status], i) => {
    const f = files[i];
    if (!f || link !== f || num !== f.slice(0, 4)) errors.push(`INDEX.md row ${i + 1}: expected ${f ?? "(none)"} in order, got ${link}`);
    else if (statusOf[f] !== status) errors.push(`INDEX.md row ${num}: status "${status}" != spec file status "${statusOf[f]}"`);
  });
  return errors;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = resolve(fileURLToPath(import.meta.url), "../..");
  const errors = lintSpecs(join(root, "specs"), root);
  if (errors.length) {
    for (const e of errors) console.error(`SPEC: ${e}`);
    process.exit(1);
  }
  console.log("specs ok");
}
