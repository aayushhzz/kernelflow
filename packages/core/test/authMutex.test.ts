import { describe, expect, it, vi } from "vitest";
import { AuthMutex } from "../src/runtime/authMutex.js";

describe("AuthMutex", () => {
  it("coalesces concurrent 401 refreshes", async () => {
    const mutex = new AuthMutex();
    let resolveRefresh!: (token: string) => void;
    const refresh = vi.fn(
      () =>
        new Promise<string>((resolve) => {
          resolveRefresh = resolve;
        }),
    );

    const callers = Array.from({ length: 10 }, () => mutex.run("profile-a", refresh));
    expect(refresh).toHaveBeenCalledTimes(1);

    resolveRefresh("fresh-token-123");
    const results = await Promise.all(callers);

    expect(refresh).toHaveBeenCalledTimes(1);
    expect(results).toEqual(Array(10).fill("fresh-token-123"));
  });

  it("failed refresh does not poison the lock", async () => {
    const mutex = new AuthMutex();
    let rejectFirst!: (err: Error) => void;
    const failingRefresh = vi.fn(
      () =>
        new Promise<string>((_resolve, reject) => {
          rejectFirst = reject;
        }),
    );

    const waiters = [
      mutex.run("profile-a", failingRefresh),
      mutex.run("profile-a", failingRefresh),
      mutex.run("profile-a", failingRefresh),
    ];

    rejectFirst(new Error("upstream 503"));
    const settled = await Promise.allSettled(waiters);
    expect(settled.every((r) => r.status === "rejected")).toBe(true);

    const retryRefresh = vi.fn(async () => "recovered-token");
    const token = await mutex.run("profile-a", retryRefresh);
    expect(retryRefresh).toHaveBeenCalledTimes(1);
    expect(token).toBe("recovered-token");
  });

  it("isolates profiles", async () => {
    const mutex = new AuthMutex();
    let resolveA!: (v: string) => void;
    let resolveB!: (v: string) => void;

    const refreshA = vi.fn(() => new Promise<string>((r) => (resolveA = r)));
    const refreshB = vi.fn(() => new Promise<string>((r) => (resolveB = r)));

    const pA = mutex.run("profile-a", refreshA);
    const pB = mutex.run("profile-b", refreshB);

    expect(refreshA).toHaveBeenCalledTimes(1);
    expect(refreshB).toHaveBeenCalledTimes(1);

    resolveB("token-b");
    expect(await pB).toBe("token-b");

    resolveA("token-a");
    expect(await pA).toBe("token-a");
  });
});
