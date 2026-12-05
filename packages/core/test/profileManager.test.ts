import { describe, expect, it, vi } from "vitest";
import { MockProvider } from "../src/runtime/mockProvider.js";
import { ProfileManager } from "../src/runtime/profileManager.js";

describe("ProfileManager", () => {
  it("profile lifecycle", async () => {
    const provider = new MockProvider();
    const openSpy = vi.spyOn(provider, "openSession");
    const closeSpy = vi.spyOn(provider, "closeSession");

    const manager = new ProfileManager(provider);

    const p1 = await manager.openProfile({ profileId: "acct-main" });
    const p2 = await manager.openProfile({ profileId: "acct-main" });

    expect(openSpy).toHaveBeenCalledTimes(1);
    expect(p1.session.id).toBe(p2.session.id);

    const subtask = await manager.spawnSubtask("acct-main", { mode: "read_only" });
    await manager.closeSubtask(subtask.id, { flushProfile: true });

    expect(closeSpy).toHaveBeenCalledTimes(1);
    expect(closeSpy).toHaveBeenCalledWith(p1.session, { saveChanges: true });

    // Closing again does not double-save
    await manager.closeProfile("acct-main", { saveChanges: true });
    expect(closeSpy).toHaveBeenCalledTimes(1);
  });
});
