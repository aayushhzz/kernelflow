import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { parseCliArgs } from "../src/index.js";

describe("README quickstart", () => {
  it("readme commands parse", () => {
    const repoRoot = resolve(fileURLToPath(import.meta.url), "../../../..");
    const readme = readFileSync(joinPath(repoRoot, "README.md"), "utf8");

    const commands = readme
      .split("\n")
      .map((l) => l.trim())
      .filter((l) => l.startsWith("kernelflow "));

    expect(commands.length).toBeGreaterThanOrEqual(4);

    for (const cmd of commands) {
      // Split shell-like tokens preserving quoted strings
      const tokens =
        cmd
          .replace(/^kernelflow\s+/, "")
          .match(/(?:[^\s"]+|"[^"]*")+/g)
          ?.map((t) => t.replace(/^"|"$/g, "")) ?? [];
      const parsed = parseCliArgs(tokens);
      expect(parsed.ok, `failed to parse README command: ${cmd}`).toBe(true);
    }
  });
});

function joinPath(a: string, b: string): string {
  return resolve(a, b);
}
