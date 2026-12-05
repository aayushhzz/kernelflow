import { describe, expect, it } from "vitest";
import { buildMutationPreview, classifyRisk, computePayloadDiff } from "../src/mutation/diffPreview.js";

describe("diffPreview", () => {
  it("risk classification", () => {
    // DELETE -> high
    expect(classifyRisk({ method: "DELETE", payload: { id: 1 } })).toBe("high");

    // denyFields -> high
    expect(
      classifyRisk({
        method: "POST",
        payload: { user: { apiKey: "abc" } },
        denyFields: ["apiKey"],
      }),
    ).toBe("high");

    // PUT/PATCH on price/role/permission/email-like fields -> medium
    expect(classifyRisk({ method: "PATCH", payload: { price: 99 } })).toBe("medium");
    expect(classifyRisk({ method: "PUT", payload: { role: "admin" } })).toBe("medium");
    expect(classifyRisk({ method: "PATCH", payload: { email: "a@b.com" } })).toBe("medium");
    expect(classifyRisk({ method: "PATCH", payload: { permissions: ["write"] } })).toBe("medium");

    // Otherwise -> low
    expect(classifyRisk({ method: "POST", payload: { title: "Hello" } })).toBe("low");
    expect(classifyRisk({ method: "PATCH", payload: { note: "Updated" } })).toBe("low");

    const diff = computePayloadDiff({ name: "Old", count: 1 }, { name: "New", count: 1, tag: "a" });
    expect(diff).toEqual([
      { path: "name", before: "Old", after: "New" },
      { path: "tag", before: undefined, after: "a" },
    ]);
  });

  it("redacts secrets and denyFields in buildMutationPreview payloadDiff", () => {
    const preview = buildMutationPreview({
      method: "POST",
      url: "https://api.example.com/auth",
      before: { password: "old-secret", customSecret: "old-deny", name: "Alice" },
      after: { password: "new-secret", api_key: "tok-123", customSecret: "new-deny", name: "Bob" },
      denyFields: ["customSecret"],
    });

    const serialized = JSON.stringify(preview.payloadDiff);
    expect(serialized).not.toContain("old-secret");
    expect(serialized).not.toContain("new-secret");
    expect(serialized).not.toContain("tok-123");
    expect(serialized).not.toContain("old-deny");
    expect(serialized).not.toContain("new-deny");
    expect(serialized).toContain("[REDACTED]");
    expect(preview.payloadDiff).toContainEqual({ path: "name", before: "Alice", after: "Bob" });
  });
});
