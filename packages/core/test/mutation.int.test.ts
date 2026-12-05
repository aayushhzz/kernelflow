import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright-core";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { KernelFlowClient } from "../src/client.js";
import { LocalCdpProvider } from "../src/runtime/localCdpProvider.js";
import { startFixtureApp, type FixtureApp } from "./fixtures/app.js";

const hasChromium = existsSync(chromium.executablePath());

describe.skipIf(!hasChromium)("MutationGate integration", () => {
  let app: FixtureApp;
  const tempDirs: string[] = [];

  beforeAll(async () => {
    app = await startFixtureApp();
  });

  afterAll(async () => {
    await app?.close();
  });

  afterEach(async () => {
    app.receivedMutations.length = 0;
    while (tempDirs.length) {
      await rm(tempDirs.pop()!, { recursive: true, force: true });
    }
  });

  it("read_only blocks writes", async () => {
    const dataDir = await mkdtemp(join(tmpdir(), "kf-mut-"));
    tempDirs.push(dataDir);

    const client = new KernelFlowClient({
      provider: new LocalCdpProvider({ headless: true }),
      dataDir,
    });
    await client.openProfile({ profileId: "mut-ro" });
    const sub = await client.spawnSubtask("mut-ro", { mode: "read_only" });

    try {
      await sub.page.goto(app.baseUrl);
      for (const method of ["POST", "PATCH", "DELETE"] as const) {
        const res = await client.mutate({
          subtaskId: sub.id,
          intent: `write via ${method}`,
          method,
          url: `${app.baseUrl}/api/items`,
          payload: { name: "blocked" },
          mode: "enforce",
        });
        expect(res.status).toBe("blocked");
        expect(res.auditId).toBeDefined();
      }
      expect(app.receivedMutations).toHaveLength(0);
    } finally {
      await client.closeProfile("mut-ro", { saveChanges: false });
    }
  }, 30_000);

  it("dry_run previews without mutating", async () => {
    const dataDir = await mkdtemp(join(tmpdir(), "kf-mut-"));
    tempDirs.push(dataDir);

    const client = new KernelFlowClient({
      provider: new LocalCdpProvider({ headless: true }),
      dataDir,
    });
    await client.openProfile({ profileId: "mut-dry" });
    const sub = await client.spawnSubtask("mut-dry", { mode: "mutate_gated" });

    try {
      await sub.page.goto(app.baseUrl);
      const res = await client.mutate({
        subtaskId: sub.id,
        intent: "create item",
        method: "POST",
        url: `${app.baseUrl}/api/items`,
        before: { name: "Old" },
        payload: { name: "New" },
        mode: "dry_run",
      });
      expect(res.status).toBe("previewed");
      expect(res.preview.payloadDiff).toEqual([{ path: "name", before: "Old", after: "New" }]);
      expect(app.receivedMutations).toHaveLength(0);
    } finally {
      await client.closeProfile("mut-dry", { saveChanges: false });
    }
  }, 30_000);

  it("enforce commits verifies and audits", async () => {
    const dataDir = await mkdtemp(join(tmpdir(), "kf-mut-"));
    tempDirs.push(dataDir);

    const client = new KernelFlowClient({
      provider: new LocalCdpProvider({ headless: true }),
      dataDir,
    });
    await client.openProfile({ profileId: "mut-enf" });
    const sub = await client.spawnSubtask("mut-enf", { mode: "mutate_gated" });

    try {
      await sub.page.goto(app.baseUrl);
      const res = await client.mutate({
        subtaskId: sub.id,
        intent: "create item",
        method: "POST",
        url: `${app.baseUrl}/api/items`,
        payload: { name: "Created", secretToken: "top-secret-123" },
        mode: "enforce",
        postAssertion: { status: 201 },
      });
      expect(res.status).toBe("committed");
      expect(res.verified).toBe(true);
      expect(res.auditId).toBeDefined();
      expect(app.receivedMutations).toHaveLength(1);

      const audit = await client.getAuditLogger("mut-enf").readAll();
      expect(audit).toHaveLength(1);
      expect(audit[0]?.auditId).toBe(res.auditId);
      expect(JSON.stringify(audit)).not.toContain("top-secret-123");
    } finally {
      await client.closeProfile("mut-enf", { saveChanges: false });
    }
  }, 30_000);

  it("post-assertion failure is not success", async () => {
    const dataDir = await mkdtemp(join(tmpdir(), "kf-mut-"));
    tempDirs.push(dataDir);

    const client = new KernelFlowClient({
      provider: new LocalCdpProvider({ headless: true }),
      dataDir,
    });
    await client.openProfile({ profileId: "mut-fail" });
    const sub = await client.spawnSubtask("mut-fail", { mode: "mutate_gated" });

    try {
      await sub.page.goto(app.baseUrl);
      const res = await client.mutate({
        subtaskId: sub.id,
        intent: "create item expecting wrong status",
        method: "POST",
        url: `${app.baseUrl}/api/items`,
        payload: { name: "Mismatch" },
        mode: "enforce",
        postAssertion: { status: 200 }, // server returns 201
      });
      expect(res.status).toBe("failed");
      expect(res.verified).toBe(false);
      expect(res.status).not.toBe("committed");
    } finally {
      await client.closeProfile("mut-fail", { saveChanges: false });
    }
  }, 30_000);
});
