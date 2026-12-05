import { describe, expect, it } from "vitest";
import { buildMutationPreview } from "../src/mutation/diffPreview.js";
import { PolicyEngine } from "../src/mutation/policyEngine.js";

describe("PolicyEngine", () => {
  it("hitl hold and approve", () => {
    const engine = new PolicyEngine();
    const payload = { id: 42 };
    const preview = buildMutationPreview({
      method: "DELETE",
      url: "https://app.example.com/api/items/42",
      after: payload,
    });
    expect(preview.riskLevel).toBe("high");

    const decision = engine.evaluate({
      method: "DELETE",
      url: "https://app.example.com/api/items/42",
      payload,
      preview,
      policy: { requireApprovalAbove: "medium" },
    });
    expect(decision.action).toBe("hold_for_approval");
    expect(decision.approvalId).toBeDefined();

    // Before approval, cannot consume
    expect(
      engine.consumeApproval(
        decision.approvalId!,
        "DELETE",
        "https://app.example.com/api/items/42",
        payload,
      ),
    ).toBe(false);

    // Approve, then tampered payload must still fail hash check
    engine.approve(decision.approvalId!);
    expect(
      engine.consumeApproval(
        decision.approvalId!,
        "DELETE",
        "https://app.example.com/api/items/42",
        { id: 999 },
      ),
    ).toBe(false);

    // Exact payload succeeds
    expect(
      engine.consumeApproval(
        decision.approvalId!,
        "DELETE",
        "https://app.example.com/api/items/42",
        payload,
      ),
    ).toBe(true);
  });
});
