import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { EndpointRegistry } from "../src/network/endpointRegistry.js";

describe("EndpointRegistry", () => {
  const dirs: string[] = [];

  afterEach(async () => {
    while (dirs.length) {
      const d = dirs.pop()!;
      await rm(d, { recursive: true, force: true });
    }
  });

  it("schema mismatch triggers fallback", async () => {
    const dataDir = await mkdtemp(join(tmpdir(), "kf-reg-"));
    dirs.push(dataDir);

    const reg = new EndpointRegistry({ dataDir, profileId: "p1" });
    const entry = reg.promote(
      {
        method: "GET",
        urlTemplate: "/api/items/{id}",
        gqlOperation: null,
        status: 200,
        requestBody: null,
        responseJson: { id: 42, name: "Widget" },
        ts: Date.now(),
      },
      { intent: "get item details", sampleUrl: "http://127.0.0.1/api/items/42" },
    );

    expect(reg.validateResponse(entry.key, { id: 99, name: "Other" }).ok).toBe(true);

    const bad = reg.validateResponse(entry.key, { id: "not-a-number" });
    expect(bad.ok).toBe(false);
    expect(reg.get(entry.key)?.failures).toBe(1);
  });

  it("persists per profile", async () => {
    const dataDir = await mkdtemp(join(tmpdir(), "kf-reg-"));
    dirs.push(dataDir);

    const regA = new EndpointRegistry({ dataDir, profileId: "alice" });
    regA.promote(
      {
        method: "GET",
        urlTemplate: "/api/orders",
        gqlOperation: null,
        status: 200,
        requestBody: null,
        responseJson: [{ id: 1 }],
        ts: Date.now(),
      },
      { intent: "list orders", sampleUrl: "http://127.0.0.1/api/orders" },
    );
    await regA.save();

    const regAReloaded = new EndpointRegistry({ dataDir, profileId: "alice" });
    await regAReloaded.load();
    expect(regAReloaded.matchIntent("list orders")?.urlTemplate).toBe("/api/orders");

    const regB = new EndpointRegistry({ dataDir, profileId: "bob" });
    await regB.load();
    expect(regB.matchIntent("list orders")).toBeNull();
  });

  it("merges optional fields across array items without false schema mismatches", async () => {
    const dataDir = await mkdtemp(join(tmpdir(), "kf-reg-"));
    dirs.push(dataDir);

    const reg = new EndpointRegistry({ dataDir, profileId: "hf" });
    const entry = reg.promote(
      {
        method: "GET",
        urlTemplate: "/api/models",
        gqlOperation: null,
        status: 200,
        requestBody: null,
        responseJson: [
          { id: "m1", likes: 10, pipeline_tag: "image-text-to-text" },
          { id: "m2", likes: 5 },
        ],
        ts: Date.now(),
      },
      { intent: "search models", sampleUrl: "https://huggingface.co/api/models" },
    );

    expect(reg.validateResponse(entry.key, [{ id: "m3", likes: 1 }]).ok).toBe(true);
    expect(reg.validateResponse(entry.key, [{ id: "m4", likes: "bad" }]).ok).toBe(false);
  });
});
