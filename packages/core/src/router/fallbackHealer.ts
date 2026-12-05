import type { ExecutionTier } from "../types.js";

const TIER_ORDER: Record<ExecutionTier, number> = {
  tier1_api_fetch: 1,
  tier2_trajectory: 2,
  tier3_semantic_ui: 3,
};

export interface EscalationRecord {
  from: ExecutionTier;
  to: ExecutionTier;
  reason: string;
}

export class FallbackHealer {
  private readonly maxEscalations: number;
  private readonly visited = new Set<ExecutionTier>();
  private readonly records: EscalationRecord[] = [];
  private currentTier: ExecutionTier | null = null;

  constructor(maxEscalations = 2) {
    this.maxEscalations = maxEscalations;
  }

  enter(tier: ExecutionTier): boolean {
    if (this.visited.has(tier)) return false;
    if (this.currentTier && TIER_ORDER[tier] <= TIER_ORDER[this.currentTier]) {
      return false;
    }
    this.visited.add(tier);
    this.currentTier = tier;
    return true;
  }

  escalate(to: ExecutionTier, reason: string): boolean {
    if (this.records.length >= this.maxEscalations) return false;
    if (this.visited.has(to)) return false;
    if (!this.currentTier) {
      return this.enter(to);
    }
    if (TIER_ORDER[to] <= TIER_ORDER[this.currentTier]) {
      return false;
    }
    const from = this.currentTier;
    this.visited.add(to);
    this.currentTier = to;
    this.records.push({ from, to, reason });
    return true;
  }

  escalationCount(): number {
    return this.records.length;
  }

  history(): EscalationRecord[] {
    return [...this.records];
  }
}
