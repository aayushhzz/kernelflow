import { existsSync } from "node:fs";
import { chromium } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { LocalCdpProvider } from "../src/runtime/localCdpProvider.js";
import { ProfileManager } from "../src/runtime/profileManager.js";
import { startFixtureApp, type FixtureApp } from "./fixtures/app.js";

const hasChromium = existsSync(chromium.executablePath());

describe.skipIf(!hasChromium)("LocalCdpProvider integration", () => {
  let app: FixtureApp;

  beforeAll(async () => {
    app = await startFixtureApp();
  });

  afterAll(async () => {
    await app?.close();
  });

  it("enforces read_only pre-dispatch abort and captures JSON only in real Chromium", async () => {
    const provider = new LocalCdpProvider({ headless: true });
    const manager = new ProfileManager(provider);

    await manager.openProfile({ profileId: "int-profile" });
    const ro = await manager.spawnSubtask("int-profile", { mode: "read_only", visual: true });

    try {
      await ro.page.goto(app.baseUrl);

      // GET JSON succeeds and is captured by NetworkTap
      const getStatus = await ro.page.evaluate<number>(async (base) => {
        const res = await fetch(`${base as string}/api/items/42`, {
          headers: {
            Authorization: "Bearer real-browser-secret",
            "X-CSRF-Token": "real-csrf-secret",
          },
        });
        return res.status;
      }, app.baseUrl);
      expect(getStatus).toBe(200);

      // Image request is ignored by NetworkTap
      await ro.page.evaluate(async (base) => {
        await fetch(`${base as string}/logo.png`);
      }, app.baseUrl);

      // POST /api/items is aborted pre-dispatch (fetch rejects and server never receives it)
      const postFailed = await ro.page.evaluate<boolean>(async (base) => {
        try {
          await fetch(`${base as string}/api/items`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ name: "blocked" }),
          });
          return false;
        } catch {
          return true;
        }
      }, app.baseUrl);
      expect(postFailed).toBe(true);

      // GraphQL mutation is aborted pre-dispatch
      const gqlFailed = await ro.page.evaluate<boolean>(async (base) => {
        try {
          await fetch(`${base as string}/graphql`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              operationName: "DropTable",
              query: "mutation DropTable { drop }",
            }),
          });
          return false;
        } catch {
          return true;
        }
      }, app.baseUrl);
      expect(gqlFailed).toBe(true);
      expect(app.receivedMutations).toHaveLength(0);

      // Wait briefly for async response body reading in NetworkTap
      await new Promise((r) => setTimeout(r, 100));
      const exchanges = ro.tap.getExchanges();
      expect(exchanges).toHaveLength(1);
      expect(exchanges[0]).toMatchObject({
        method: "GET",
        urlTemplate: "/api/items/{id}",
        status: 200,
        responseJson: { id: 42, name: "Item 42" },
      });
      const dumped = JSON.stringify(exchanges).toLowerCase();
      expect(dumped).not.toContain("real-browser-secret");
      expect(dumped).not.toContain("real-csrf-secret");

      // mutate_gated subtask allows POST through
      const mg = await manager.spawnSubtask("int-profile", { mode: "mutate_gated" });
      await mg.page.goto(app.baseUrl);
      const postStatus = await mg.page.evaluate<number>(async (base) => {
        const res = await fetch(`${base as string}/api/items`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ name: "allowed" }),
        });
        return res.status;
      }, app.baseUrl);
      expect(postStatus).toBe(201);
      expect(app.receivedMutations).toHaveLength(1);
    } finally {
      await manager.closeProfile("int-profile", { saveChanges: false });
    }
  }, 30_000);
});
