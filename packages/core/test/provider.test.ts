import { afterEach, describe, expect, it, vi } from "vitest";
import { KernelFlowError } from "../src/types.js";

const mockCreate = vi.fn();
const mockExecute = vi.fn();
const mockSaveProfile = vi.fn();
const mockDeleteByID = vi.fn();

vi.mock("@onkernel/sdk", () => {
  class MockKernel {
    browsers = {
      create: mockCreate,
      playwright: { execute: mockExecute },
      saveProfile: mockSaveProfile,
      deleteByID: mockDeleteByID,
    };
  }
  return { default: MockKernel };
});

import { KernelProvider } from "../src/runtime/kernelClient.js";
import { LocalCdpProvider } from "../src/runtime/localCdpProvider.js";
import { MockProvider } from "../src/runtime/mockProvider.js";
import { createProvider } from "../src/runtime/provider.js";

describe("createProvider & KernelProvider", () => {
  const origKey = process.env["KERNEL_API_KEY"];

  afterEach(() => {
    vi.clearAllMocks();
    if (origKey === undefined) {
      delete process.env["KERNEL_API_KEY"];
    } else {
      process.env["KERNEL_API_KEY"] = origKey;
    }
  });

  it("selects KernelProvider only when KERNEL_API_KEY is set", () => {
    delete process.env["KERNEL_API_KEY"];
    expect(createProvider()).toBeInstanceOf(LocalCdpProvider);
    expect(createProvider({ kind: "mock" })).toBeInstanceOf(MockProvider);
    expect(() => createProvider({ kind: "kernel" })).toThrow(KernelFlowError);

    process.env["KERNEL_API_KEY"] = "test-key";
    expect(createProvider()).toBeInstanceOf(KernelProvider);
    expect(createProvider({ kind: "local" })).toBeInstanceOf(LocalCdpProvider);
  });

  it("wraps @onkernel/sdk session lifecycle and playwright.execute", async () => {
    mockCreate.mockResolvedValue({
      session_id: "ksess-1",
      cdp_ws_url: "wss://kernel.invalid/cdp/ksess-1",
    });
    mockExecute.mockResolvedValue({ success: true, result: { title: "Home" } });
    mockSaveProfile.mockResolvedValue({ id: "prof-1" });
    mockDeleteByID.mockResolvedValue(undefined);

    const provider = new KernelProvider({ apiKey: "test-key" });
    const session = await provider.openSession({ profileName: "work", timeoutMinutes: 5 });

    expect(mockCreate).toHaveBeenCalledWith({
      profile: { name: "work", save_changes: true },
      headless: true,
      timeout_seconds: 300,
    });
    expect(session).toEqual({
      id: "ksess-1",
      profileName: "work",
      cdpWsUrl: "wss://kernel.invalid/cdp/ksess-1",
    });

    const out = await provider.executePlaywright(session, "return { title: 'Home' }", {
      executor: "tab-1",
      timeoutSec: 15,
    });
    expect(out).toEqual({ title: "Home" });
    expect(mockExecute).toHaveBeenCalledWith("ksess-1", {
      code: "return { title: 'Home' }",
      executor: "tab-1",
      timeout_sec: 15,
    });

    await provider.closeSession(session, { saveChanges: true });
    expect(mockSaveProfile).toHaveBeenCalledWith("ksess-1", { name: "work" });
    expect(mockDeleteByID).toHaveBeenCalledWith("ksess-1");
  });

  it("skips saveProfile when saveChanges is false and surfaces execute errors", async () => {
    mockCreate.mockResolvedValue({
      session_id: "ksess-2",
      cdp_ws_url: "wss://kernel.invalid/cdp/ksess-2",
    });
    mockExecute.mockResolvedValue({ success: false, error: "boom" });
    mockDeleteByID.mockResolvedValue(undefined);

    const provider = new KernelProvider({ apiKey: "test-key" });
    const session = await provider.openSession({ profileName: "ephemeral" });

    await expect(provider.executePlaywright(session, "throw 1")).rejects.toThrow(KernelFlowError);

    await provider.closeSession(session, { saveChanges: false });
    expect(mockSaveProfile).not.toHaveBeenCalled();
    expect(mockDeleteByID).toHaveBeenCalledWith("ksess-2");
  });
});
