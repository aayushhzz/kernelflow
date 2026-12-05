import { describe, expect, it } from "vitest";
import { classifyRisk, computePayloadDiff } from "../src/mutation/diffPreview.js";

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
});
