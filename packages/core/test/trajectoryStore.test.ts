import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { TrajectoryStore } from "../src/router/trajectoryStore.js";

describe("TrajectoryStore", () => {
  const dirs: string[] = [];

  afterEach(async () => {
    while (dirs.length) {
      await rm(dirs.pop()!, { recursive: true, force: true });
    }
  });

  it("replay and abort on drift", async () => {
    const dataDir = await mkdtemp(join(tmpdir(), "kf-traj-"));
    dirs.push(dataDir);

    const store = new TrajectoryStore({ dataDir, profileId: "p1" });
    const traj = store.record({
      site: "app.example.com",
      intent: "open settings",
      steps: [
        { action: { type: "click", ref: "@e1" }, assertion: { urlIncludes: "/settings" } },
        { action: { type: "click", ref: "@e2" }, assertion: { textIncludes: "Saved" } },
      ],
    });
    await store.save();

    // Round-trip from disk
    const reloaded = new TrajectoryStore({ dataDir, profileId: "p1" });
    await reloaded.load();
    const matched = reloaded.match("app.example.com", "open settings");
    expect(matched?.id).toBe(traj.id);

    // Deterministic replay succeeds when all assertions hold
    const runAction = vi.fn(async () => {});
    const okResult = await reloaded.replay(matched!, {
      runAction,
      checkAssertion: async () => true,
    });
    expect(okResult.ok).toBe(true);
    expect(runAction).toHaveBeenCalledTimes(2);

    // Drift: first assertion fails -> aborts immediately before step 2
    const driftAction = vi.fn(async () => {});
    const failResult = await reloaded.replay(matched!, {
      runAction: driftAction,
      checkAssertion: async (a) => a.urlIncludes !== "/settings",
    });
    expect(failResult.ok).toBe(false);
    expect(failResult.failedStep).toBe(0);
    expect(driftAction).toHaveBeenCalledTimes(1);
    expect(matched!.failures).toBe(1);
  });
});
