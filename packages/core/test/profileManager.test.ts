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

  it("coalesces concurrent openProfile calls and keeps session open when flushProfile is false", async () => {
    const provider = new MockProvider();
    const openSpy = vi.spyOn(provider, "openSession");
    const closeSpy = vi.spyOn(provider, "closeSession");

    const manager = new ProfileManager(provider);
    const [a, b] = await Promise.all([
      manager.openProfile({ profileId: "concurrent-prof" }),
      manager.openProfile({ profileId: "concurrent-prof" }),
    ]);

    expect(openSpy).toHaveBeenCalledTimes(1);
    expect(a.session.id).toBe(b.session.id);

    const s1 = await manager.spawnSubtask("concurrent-prof", { mode: "read_only" });
    const s2 = await manager.spawnSubtask("concurrent-prof", { mode: "read_only" });

    await manager.closeSubtask(s1.id, { flushProfile: false });
    expect(closeSpy).toHaveBeenCalledTimes(0);
    expect(manager.getProfile("concurrent-prof")).toBeDefined();

    await manager.closeProfile("concurrent-prof", { saveChanges: false });
    expect(closeSpy).toHaveBeenCalledTimes(1);
    expect(provider.getMockPage(s2.page.id).isClosed()).toBe(true);
  });
});
