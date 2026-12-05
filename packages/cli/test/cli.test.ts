import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { runCli } from "../src/index.js";

describe("kernelflow CLI", () => {
  const dirs: string[] = [];

  afterEach(async () => {
    while (dirs.length) {
      await rm(dirs.pop()!, { recursive: true, force: true });
    }
  });

  it("dry-run prints diff", async () => {
    const dir = await mkdtemp(join(tmpdir(), "kf-cli-"));
    dirs.push(dir);
    const payloadPath = join(dir, "payload.json");
    await writeFile(payloadPath, JSON.stringify({ name: "Widget", price: 49 }), "utf8");

    const lines: string[] = [];
    const code = await runCli(
      [
        "mutate",
        "--subtask",
        "sub-1",
        "--intent",
        "update item",
        "--payload",
        payloadPath,
        "--dry-run",
        "--data-dir",
        dir,
      ],
      { stdout: (s) => lines.push(s) },
    );

    expect(code).toBe(0);
    const out = lines.join("\n");
    expect(out).toContain("previewed");
    expect(out).toContain("payloadDiff");
    expect(out).toContain("Widget");
  });

  it("audit tail handles --limit 0 and rejects non-numeric --limit", async () => {
    const dir = await mkdtemp(join(tmpdir(), "kf-cli-audit-"));
    dirs.push(dir);
    const payloadPath = join(dir, "payload.json");
    await writeFile(payloadPath, JSON.stringify({ name: "Widget" }), "utf8");

    await runCli(
      [
        "mutate",
        "--profile",
        "p1",
        "--subtask",
        "sub-1",
        "--intent",
        "create item",
        "--payload",
        payloadPath,
        "--dry-run",
        "--data-dir",
        dir,
      ],
      { stdout: () => {} },
    );

    const zeroLines: string[] = [];
    const zeroCode = await runCli(
      ["audit", "tail", "--profile", "p1", "--limit", "0", "--data-dir", dir],
      { stdout: (s) => zeroLines.push(s) },
    );
    expect(zeroCode).toBe(0);
    expect(JSON.parse(zeroLines.join("\n"))).toEqual([]);

    const badErrors: string[] = [];
    const badCode = await runCli(
      ["audit", "tail", "--profile", "p1", "--limit", "abc", "--data-dir", dir],
      { stderr: (s) => badErrors.push(s) },
    );
    expect(badCode).toBe(1);
    expect(badErrors.join("\n")).toContain("non-negative integer");
  });
});
