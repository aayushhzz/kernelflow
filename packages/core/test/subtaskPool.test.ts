import { describe, expect, it } from "vitest";
import { MockProvider } from "../src/runtime/mockProvider.js";
import { SubtaskPool } from "../src/runtime/subtaskPool.js";

describe("SubtaskPool", () => {
  it("read_only aborts mutating requests", async () => {
    const provider = new MockProvider();
    const session = await provider.openSession({ profileName: "ro-test" });
    const pool = new SubtaskPool(provider);

    const subtask = await pool.spawn(session, { mode: "read_only" });
    const mockPage = provider.getMockPage(subtask.page.id);

    const getResult = await mockPage.simulateRequest({
      url: "https://app.example.com/api/items/1",
      method: "GET",
      headers: {},
      responseStatus: 200,
      responseHeaders: { "content-type": "application/json" },
      responseBody: JSON.stringify({ ok: true }),
    });
    expect(getResult.aborted).toBe(false);
    expect(getResult.dispatched).toBe(true);

    const postResult = await mockPage.simulateRequest({
      url: "https://app.example.com/api/items",
      method: "POST",
      headers: { "content-type": "application/json" },
      postData: JSON.stringify({ name: "new" }),
      responseStatus: 201,
      responseHeaders: { "content-type": "application/json" },
      responseBody: JSON.stringify({ id: 2 }),
    });
    expect(postResult.aborted).toBe(true);
    expect(postResult.dispatched).toBe(false);

    const gqlMutationResult = await mockPage.simulateRequest({
      url: "https://app.example.com/graphql",
      method: "POST",
      headers: { "content-type": "application/json" },
      postData: JSON.stringify({
        operationName: "DeleteItem",
        query: "mutation DeleteItem($id: ID!) { deleteItem(id: $id) }",
      }),
      responseStatus: 200,
      responseHeaders: { "content-type": "application/json" },
      responseBody: JSON.stringify({ data: { deleteItem: true } }),
    });
    expect(gqlMutationResult.aborted).toBe(true);
    expect(gqlMutationResult.dispatched).toBe(false);

    const getGqlMutationResult = await mockPage.simulateRequest({
      url: "https://app.example.com/graphql?query=mutation%20DoIt%20%7B%20doIt%20%7D",
      method: "GET",
      headers: {},
      responseStatus: 200,
      responseHeaders: { "content-type": "application/json" },
      responseBody: JSON.stringify({ data: { doIt: true } }),
    });
    expect(getGqlMutationResult.aborted).toBe(true);
    expect(getGqlMutationResult.dispatched).toBe(false);

    await pool.close(subtask.id);
  });

  it("aborts PUT/PATCH/DELETE in read_only and allows POST in mutate_gated", async () => {
    const provider = new MockProvider();
    const session = await provider.openSession({ profileName: "methods-test" });
    const pool = new SubtaskPool(provider);

    const ro = await pool.spawn(session, { mode: "read_only" });
    const roPage = provider.getMockPage(ro.page.id);
    for (const method of ["PUT", "PATCH", "DELETE"]) {
      const res = await roPage.simulateRequest({
        url: "https://app.example.com/api/items/1",
        method,
      });
      expect(res.aborted).toBe(true);
      expect(res.dispatched).toBe(false);
    }

    const mg = await pool.spawn(session, { mode: "mutate_gated" });
    const mgPage = provider.getMockPage(mg.page.id);
    const postRes = await mgPage.simulateRequest({
      url: "https://app.example.com/api/items",
      method: "POST",
      postData: JSON.stringify({ name: "ok" }),
    });
    expect(postRes.aborted).toBe(false);
    expect(postRes.dispatched).toBe(true);

    await pool.close(ro.id);
    await pool.close(mg.id);
  });
});
