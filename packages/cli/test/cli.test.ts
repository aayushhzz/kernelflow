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
});
