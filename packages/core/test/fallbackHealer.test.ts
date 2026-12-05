import { describe, expect, it } from "vitest";
import { FallbackHealer } from "../src/router/fallbackHealer.js";

describe("FallbackHealer", () => {
  it("bounded escalation", () => {
    const healer = new FallbackHealer();

    expect(healer.enter("tier1_api_fetch")).toBe(true);
    // Cannot revisit tier1
    expect(healer.enter("tier1_api_fetch")).toBe(false);

    // Escalation 1: tier1 -> tier2
    expect(healer.escalate("tier2_trajectory", "http_500")).toBe(true);
    expect(healer.escalationCount()).toBe(1);

    // Cannot go backwards tier2 -> tier1
    expect(healer.escalate("tier1_api_fetch", "retry")).toBe(false);

    // Escalation 2: tier2 -> tier3
    expect(healer.escalate("tier3_semantic_ui", "drift")).toBe(true);
    expect(healer.escalationCount()).toBe(2);

    // Max 2 escalations reached; cannot escalate further or revisit
    expect(healer.escalate("tier3_semantic_ui", "again")).toBe(false);
    expect(healer.escalationCount()).toBe(2);
    expect(healer.history()).toEqual([
      { from: "tier1_api_fetch", to: "tier2_trajectory", reason: "http_500" },
      { from: "tier2_trajectory", to: "tier3_semantic_ui", reason: "drift" },
    ]);
  });
});
