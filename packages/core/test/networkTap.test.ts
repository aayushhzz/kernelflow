import { describe, expect, it } from "vitest";
import { NetworkTap } from "../src/network/networkTap.js";
import { MockProvider } from "../src/runtime/mockProvider.js";

describe("NetworkTap", () => {
  it("captures json only, redacts auth", async () => {
    const provider = new MockProvider();
    const session = await provider.openSession({ profileName: "tap-test" });
    const page = await provider.newPage(session);

    const tap = new NetworkTap(page);

    await page.simulateRequest({
      url: "https://app.example.com/api/v2/items/42",
      method: "GET",
      headers: {
        Authorization: "Bearer super-secret-jwt",
        Cookie: "session=secret-cookie",
        "Set-Cookie": "sid=xyz",
        "X-CSRF-Token": "csrf-secret",
        Accept: "application/json",
      },
      responseStatus: 200,
      responseHeaders: { "content-type": "application/json; charset=utf-8" },
      responseBody: JSON.stringify({ id: 42, name: "Widget" }),
    });

    await page.simulateRequest({
      url: "https://app.example.com/graphql",
      method: "POST",
      headers: {
        authorization: "Bearer gql-secret",
        "content-type": "application/json",
      },
      postData: JSON.stringify({
        operationName: "ListProjects",
        query: "query ListProjects { projects { id } }",
      }),
      responseStatus: 200,
      responseHeaders: { "content-type": "application/graphql-response+json" },
      responseBody: JSON.stringify({ data: { projects: [{ id: "1" }] } }),
    });

    await page.simulateRequest({
      url: "https://app.example.com/logo.png",
      method: "GET",
      headers: {},
      responseStatus: 200,
      responseHeaders: { "content-type": "image/png" },
      responseBody: "PNGDATA",
    });

    await page.simulateRequest({
      url: "https://app.example.com/index.html",
      method: "GET",
      headers: {},
      responseStatus: 200,
      responseHeaders: { "content-type": "text/html" },
      responseBody: "<html><body>hi</body></html>",
    });

    const exchanges = tap.getExchanges();
    expect(exchanges).toHaveLength(2);

    expect(exchanges[0]).toMatchObject({
      method: "GET",
      urlTemplate: "/api/v2/items/{id}",
      gqlOperation: null,
      status: 200,
      responseJson: { id: 42, name: "Widget" },
    });

    expect(exchanges[1]).toMatchObject({
      method: "POST",
      urlTemplate: "/graphql",
      gqlOperation: "ListProjects",
      status: 200,
      responseJson: { data: { projects: [{ id: "1" }] } },
    });

    const serialized = JSON.stringify(exchanges).toLowerCase();
    expect(serialized).not.toContain("super-secret-jwt");
    expect(serialized).not.toContain("secret-cookie");
    expect(serialized).not.toContain("csrf-secret");
    expect(serialized).not.toContain("gql-secret");
    expect(serialized).not.toContain("authorization");
    expect(serialized).not.toContain("set-cookie");
    expect(serialized).not.toContain("x-csrf");

    tap.detach();
  });

  it("flush() waits for slow in-flight res.body() before getExchanges()", async () => {
    const tap = new NetworkTap({
      id: "page-slow",
      url: () => "https://app.example.com",
      goto: async () => {},
      evaluate: async () => {
        throw new Error("unused");
      },
      addRequestInterceptor: async () => async () => {},
      onResponse: (listener) => {
        void listener({
          url: "https://app.example.com/api/slow",
          method: "GET",
          status: 200,
          requestHeaders: {},
          requestBody: null,
          responseHeaders: { "content-type": "application/json" },
          body: async () => {
            await new Promise((r) => setTimeout(r, 40));
            return JSON.stringify({ ok: true });
          },
        });
        return () => {};
      },
      close: async () => {},
    });

    expect(tap.getExchanges()).toHaveLength(0);
    await tap.flush();
    expect(tap.getExchanges()).toHaveLength(1);
    expect(tap.getExchanges()[0]?.responseJson).toEqual({ ok: true });
    tap.detach();
  });
});
