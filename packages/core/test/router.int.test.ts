import { existsSync } from "node:fs";
import { createServer } from "node:http";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright-core";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { KernelFlowClient } from "../src/client.js";
import { LocalCdpProvider } from "../src/runtime/localCdpProvider.js";
import { startFixtureApp, type FixtureApp } from "./fixtures/app.js";

const hasChromium = existsSync(chromium.executablePath());

describe.skipIf(!hasChromium)("ThreeTierRouter integration", () => {
  let app: FixtureApp;
  const tempDirs: string[] = [];

  beforeAll(async () => {
    app = await startFixtureApp();
  });

  afterAll(async () => {
    await app?.close();
  });

  afterEach(async () => {
    while (tempDirs.length) {
      const d = tempDirs.pop()!;
      await rm(d, { recursive: true, force: true });
    }
  });

  it("second query replays via tier1", async () => {
    const dataDir = await mkdtemp(join(tmpdir(), "kf-router-"));
    tempDirs.push(dataDir);

    const client = new KernelFlowClient({
      provider: new LocalCdpProvider({ headless: true }),
      dataDir,
    });

    await client.openProfile({ profileId: "router-p1" });
    const sub = await client.spawnSubtask("router-p1", { mode: "read_only" });

    try {
      await sub.page.goto(app.baseUrl);

      let uiActions = 0;
      const tier3Load = async () => {
        uiActions += 1;
        // Trigger UI button click that fetches /api/items/42
        const snap = await client.observeAndAct({ subtaskId: sub.id });
        const btnRef =
          "refs" in snap
            ? (Object.values(snap.refs).find((r) => r.role === "button" && r.name === "Load Item")
                ?.ref as `@e${number}` | undefined)
            : undefined;
        if (!btnRef) throw new Error("Load Item button not found in snapshot");
        await client.observeAndAct({ subtaskId: sub.id, action: { type: "click", ref: btnRef } });
        await new Promise((r) => setTimeout(r, 150));
        return { loaded: true };
      };

      const first = await client.query({
        subtaskId: sub.id,
        intent: "fetch item 42",
        tier3Fallback: tier3Load,
      });
      expect(first.tier).toBe("tier3_semantic_ui");
      expect(uiActions).toBe(1);

      const second = await client.query({
        subtaskId: sub.id,
        intent: "fetch item 42",
        tier3Fallback: tier3Load,
      });
      expect(second.tier).toBe("tier1_api_fetch");
      expect(second.data).toMatchObject({ id: 42, name: "Item 42" });
      expect(uiActions).toBe(1); // zero additional UI actions
    } finally {
      await client.closeProfile("router-p1", { saveChanges: false });
    }
  }, 30_000);

  it("403 falls back to tier3", async () => {
    const dataDir = await mkdtemp(join(tmpdir(), "kf-router-"));
    tempDirs.push(dataDir);

    const client = new KernelFlowClient({
      provider: new LocalCdpProvider({ headless: true }),
      dataDir,
    });

    await client.openProfile({ profileId: "router-403" });
    const sub = await client.spawnSubtask("router-403", { mode: "read_only" });

    try {
      await sub.page.goto(app.baseUrl);

      // Seed registry with an endpoint that returns 403
      const registry = await client.getRegistry("router-403");
      registry.promote(
        {
          method: "GET",
          urlTemplate: "/api/forbidden",
          gqlOperation: null,
          status: 200,
          requestBody: null,
          responseJson: { secret: true },
          ts: Date.now(),
        },
        { intent: "read forbidden resource", sampleUrl: `${app.baseUrl}/api/forbidden` },
      );

      const res = await client.query({
        subtaskId: sub.id,
        intent: "read forbidden resource",
        tier3Fallback: async () => ({ recoveredViaUi: true }),
      });

      expect(res.tier).toBe("tier3_semantic_ui");
      expect(res.fallbackReason).toBe("http_403");
      expect(res.data).toEqual({ recoveredViaUi: true });
    } finally {
      await client.closeProfile("router-403", { saveChanges: false });
    }
  }, 30_000);

  it("resource blocking", async () => {
    const dataDir = await mkdtemp(join(tmpdir(), "kf-router-"));
    tempDirs.push(dataDir);

    const client = new KernelFlowClient({
      provider: new LocalCdpProvider({ headless: true }),
      dataDir,
    });

    await client.openProfile({ profileId: "router-res" });
    const defaultSub = await client.spawnSubtask("router-res", { mode: "read_only" });
    const visualSub = await client.spawnSubtask("router-res", {
      mode: "read_only",
      visual: true,
    });

    try {
      await defaultSub.page.goto(app.baseUrl);
      const blockedImg = await defaultSub.page.evaluate<boolean>(async (base) => {
        try {
          await fetch(`${base as string}/logo.png`);
          return false;
        } catch {
          return true;
        }
      }, app.baseUrl);
      expect(blockedImg).toBe(true);

      await visualSub.page.goto(app.baseUrl);
      const allowedStatus = await visualSub.page.evaluate<number>(async (base) => {
        const res = await fetch(`${base as string}/logo.png`);
        return res.status;
      }, app.baseUrl);
      expect(allowedStatus).toBe(200);
    } finally {
      await client.closeProfile("router-res", { saveChanges: false });
    }
  }, 30_000);

  it("tier1 replays cross-origin Access-Control-Allow-Origin: * endpoints without CORS credential failure", async () => {
    const corsServer = createServer((_req, res) => {
      res.writeHead(200, {
        "content-type": "application/json",
        "access-control-allow-origin": "*",
      });
      res.end(JSON.stringify({ ok: true, source: "wildcard-cors" }));
    });
    await new Promise<void>((resolve) => corsServer.listen(0, "127.0.0.1", resolve));
    const addr = corsServer.address();
    const corsPort = typeof addr === "object" && addr ? addr.port : 0;
    const corsUrl = `http://127.0.0.1:${corsPort}/public.json`;

    const dataDir = await mkdtemp(join(tmpdir(), "kf-router-cors-"));
    tempDirs.push(dataDir);

    const client = new KernelFlowClient({
      provider: new LocalCdpProvider({ headless: true }),
      dataDir,
    });
    await client.openProfile({ profileId: "router-cors" });
    const sub = await client.spawnSubtask("router-cors", { mode: "read_only" });

    try {
      await sub.page.goto(app.baseUrl);
      const first = await client.query({
        subtaskId: sub.id,
        intent: "fetch public cors json",
        tier3Fallback: async () =>
          sub.page.evaluate(async (u) => {
            const r = await fetch(u as string);
            return r.json();
          }, corsUrl),
      });
      expect(first.tier).toBe("tier3_semantic_ui");

      const second = await client.query({
        subtaskId: sub.id,
        intent: "fetch public cors json",
        tier3Fallback: async () => {
          throw new Error("should not fall back to tier3");
        },
      });
      expect(second.tier).toBe("tier1_api_fetch");
      expect(second.data).toEqual({ ok: true, source: "wildcard-cors" });
    } finally {
      await client.closeProfile("router-cors", { saveChanges: false });
      await new Promise<void>((resolve) => corsServer.close(() => resolve()));
    }
  }, 30_000);
});
