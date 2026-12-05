import { createHash, randomUUID } from "node:crypto";
import {
  KernelFlowError,
  type MutationPreview,
  type Policy,
  type RiskLevel,
} from "../types.js";

const RISK_RANK: Record<RiskLevel, number> = {
  low: 1,
  medium: 2,
  high: 3,
};

const DEFAULT_APPROVAL_TTL_MS = 15 * 60 * 1000;

export interface ApprovalRecord {
  readonly approvalId: string;
  readonly method: string;
  readonly url: string;
  readonly payloadHash: string;
  readonly preview: MutationPreview;
  readonly expiresAt: number;
  approved: boolean;
  consumed: boolean;
}

export interface PolicyEvaluationResult {
  action: "allow" | "deny" | "hold_for_approval";
  reason?: string;
  approvalId?: string;
}

function hashMutation(method: string, url: string, payload: unknown): string {
  const canonical = JSON.stringify({ method: method.toUpperCase(), url, payload: payload ?? null });
  return createHash("sha256").update(canonical).digest("hex");
}

function domainAllowed(url: string, allowDomains: string[]): boolean {
  try {
    const host = new URL(url).hostname.toLowerCase();
    return allowDomains.some((d) => {
      const target = d.trim().toLowerCase();
      return host === target || host.endsWith(`.${target}`);
    });
  } catch {
    return false;
  }
}

export class PolicyEngine {
  private readonly approvals = new Map<string, ApprovalRecord>();

  evaluate(opts: {
    method: string;
    url: string;
    payload: unknown;
    preview: MutationPreview;
    policy?: Policy;
    approvalId?: string;
    ttlMs?: number;
  }): PolicyEvaluationResult {
    const method = opts.method.toUpperCase();
    const policy = opts.policy;

    if (policy?.allowDomains && policy.allowDomains.length > 0) {
      if (!domainAllowed(opts.url, policy.allowDomains)) {
        return { action: "deny", reason: "domain_not_allowed" };
      }
    }

    if (policy?.denyMethods?.some((m) => m.toUpperCase() === method)) {
      return { action: "deny", reason: "method_denied" };
    }

    if (policy?.requireApprovalAbove) {
      const threshold = RISK_RANK[policy.requireApprovalAbove];
      const current = RISK_RANK[opts.preview.riskLevel];
      if (current > threshold) {
        if (
          opts.approvalId &&
          this.consumeApproval(opts.approvalId, method, opts.url, opts.payload)
        ) {
          return { action: "allow" };
        }
        const approvalId = this.hold({
          method,
          url: opts.url,
          payload: opts.payload,
          preview: opts.preview,
          ttlMs: opts.ttlMs,
        });
        return {
          action: "hold_for_approval",
          reason: `risk_${opts.preview.riskLevel}_exceeds_${policy.requireApprovalAbove}`,
          approvalId,
        };
      }
    }

    return { action: "allow" };
  }

  hold(opts: {
    method: string;
    url: string;
    payload: unknown;
    preview: MutationPreview;
    ttlMs?: number;
  }): string {
    const approvalId = `appr-${randomUUID()}`;
    const record: ApprovalRecord = {
      approvalId,
      method: opts.method.toUpperCase(),
      url: opts.url,
      payloadHash: hashMutation(opts.method, opts.url, opts.payload),
      preview: opts.preview,
      expiresAt: Date.now() + (opts.ttlMs ?? DEFAULT_APPROVAL_TTL_MS),
      approved: false,
      consumed: false,
    };
    this.approvals.set(approvalId, record);
    return approvalId;
  }

  approve(approvalId: string): ApprovalRecord {
    const record = this.approvals.get(approvalId);
    if (!record) {
      throw new KernelFlowError("INVALID_INPUT", `Approval not found: ${approvalId}`);
    }
    if (Date.now() > record.expiresAt) {
      this.approvals.delete(approvalId);
      throw new KernelFlowError("INVALID_INPUT", `Approval expired: ${approvalId}`);
    }
    record.approved = true;
    return record;
  }

  consumeApproval(approvalId: string, method: string, url: string, payload: unknown): boolean {
    const record = this.approvals.get(approvalId);
    if (!record || !record.approved || record.consumed) return false;
    if (Date.now() > record.expiresAt) {
      this.approvals.delete(approvalId);
      return false;
    }
    const expectedHash = hashMutation(method, url, payload);
    if (record.payloadHash !== expectedHash) return false;
    record.consumed = true;
    return true;
  }
}
