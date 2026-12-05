import { describe, expect, it } from "vitest";
import { graphqlOperation, normalizePath } from "../src/network/normalizer.js";

describe("normalizer", () => {
  it("path normalization", () => {
    expect(normalizePath("/items/123")).toBe("/items/{id}");
    expect(normalizePath("/api/v2/users/550e8400-e29b-41d4-a716-446655440000/orders/98765")).toBe(
      "/api/v2/users/{id}/orders/{id}",
    );
    expect(normalizePath("/docs/a1b2c3d4e5f67890")).toBe("/docs/{id}");
    expect(normalizePath("/tokens/YWJjZGVmZ2hpamtsbW5vcA==")).toBe("/tokens/{id}");
    expect(normalizePath("/api/v1/organization-settings/internationalization")).toBe(
      "/api/v1/organization-settings/internationalization",
    );
    expect(normalizePath("/v2/projects/my-project?page=2")).toBe("/v2/projects/my-project");
    expect(normalizePath("https://hacker-news.firebaseio.com/v0/item/50772169.json")).toBe(
      "/v0/item/{id}.json",
    );
    expect(normalizePath("https://hacker-news.firebaseio.com/v0/topstories.json")).toBe(
      "/v0/topstories.json",
    );
  });

  it("graphql operation extraction", () => {
    expect(
      graphqlOperation({
        operationName: "GetUserOrders",
        query: "query GetUserOrders { orders { id } }",
      }),
    ).toBe("GetUserOrders");

    expect(
      graphqlOperation({
        query: "  mutation UpdateCart($id: ID!) { updateCart(id: $id) { ok } }",
      }),
    ).toBe("UpdateCart");

    expect(
      graphqlOperation(
        JSON.stringify({
          query: "subscription OnMessage { messageAdded { id } }",
        }),
      ),
    ).toBe("OnMessage");

    expect(graphqlOperation({ query: "{ viewer { id } }" })).toBeNull();
    expect(graphqlOperation(null)).toBeNull();
    expect(graphqlOperation("not-json")).toBeNull();
  });
});
