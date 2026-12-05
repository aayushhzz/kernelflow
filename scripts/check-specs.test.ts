import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
// @ts-expect-error plain .mjs gate script, no types
import { lintSpecs } from "./check-specs.mjs";

const spec = (n: string, status: string, ac = "- [ ] does a thing (test: packages/core/test/x.test.ts)") =>
  `# Spec ${n}: T\n\nStatus: ${status}\n\n## Objective\nx\n## Scope\nx\n## Acceptance Criteria\n${ac}\n## Verify\nx\n## Out of Scope\nx\n## Open Questions\nx\n`;

function repo(files: Record<string, string>) {
  const root = mkdtempSync(join(tmpdir(), "specs-"));
  mkdirSync(join(root, "specs"));
  for (const [k, v] of Object.entries(files)) writeFileSync(join(root, "specs", k), v);
  return root;
}
const index = (...rows: string[]) => `| # | Spec | Status |\n|---|---|---|\n${rows.join("\n")}\n`;

describe("check-specs", () => {
  it("accepts a well-formed spec set", () => {
    const r = repo({ "0000-a.md": spec("0000", "draft"), "INDEX.md": index("| 0000 | [a](0000-a.md) | draft |") });
    expect(lintSpecs(join(r, "specs"), r)).toEqual([]);
  });
  it("rejects gaps in numbering and out-of-order INDEX", () => {
    const r = repo({
      "0000-a.md": spec("0000", "draft"),
      "0002-b.md": spec("0002", "draft"),
      "INDEX.md": index("| 0002 | [b](0002-b.md) | draft |", "| 0000 | [a](0000-a.md) | draft |"),
    });
    const errs = lintSpecs(join(r, "specs"), r).join("\n");
    expect(errs).toMatch(/expected number 0001/);
    expect(errs).toMatch(/INDEX.md row 1/);
  });
  it("rejects criteria without a named test and done specs with missing tests", () => {
    const r = repo({
      "0000-a.md": spec("0000", "done", "- [x] works (test: packages/nope.test.ts)\n- [x] vague"),
      "INDEX.md": index("| 0000 | [a](0000-a.md) | done |"),
    });
    const errs = lintSpecs(join(r, "specs"), r).join("\n");
    expect(errs).toMatch(/without "\(test: /);
    expect(errs).toMatch(/test file missing/);
  });
});
