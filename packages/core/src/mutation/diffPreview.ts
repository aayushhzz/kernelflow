import type { FieldDiff, MutationPreview, RiskLevel } from "../types.js";
import { redactSensitiveFields } from "./auditLogger.js";

const MEDIUM_RISK_FIELD_RE = /(?:price|amount|cost|role|permission|perm|email|owner|admin)/i;

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

export function computePayloadDiff(
  before: unknown,
  after: unknown,
  prefix = "",
): FieldDiff[] {
  if (isPlainObject(before) && isPlainObject(after)) {
    const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
    const diffs: FieldDiff[] = [];
    for (const k of keys) {
      const path = prefix ? `${prefix}.${k}` : k;
      const bVal = before[k];
      const aVal = after[k];
      if (isPlainObject(bVal) && isPlainObject(aVal)) {
        diffs.push(...computePayloadDiff(bVal, aVal, path));
      } else if (JSON.stringify(bVal) !== JSON.stringify(aVal)) {
        diffs.push({ path, before: bVal, after: aVal });
      }
    }
    return diffs;
  }

  if (before === undefined && isPlainObject(after)) {
    return Object.entries(after).map(([k, v]) => ({
      path: prefix ? `${prefix}.${k}` : k,
      before: undefined,
      after: v,
    }));
  }

  if (JSON.stringify(before) !== JSON.stringify(after)) {
    return [{ path: prefix || "$", before, after }];
  }
  return [];
}

function collectFieldNames(payload: unknown, prefix = ""): string[] {
  if (!isPlainObject(payload)) return [];
  const out: string[] = [];
  for (const [k, v] of Object.entries(payload)) {
    const path = prefix ? `${prefix}.${k}` : k;
    out.push(k, path);
    if (isPlainObject(v)) {
      out.push(...collectFieldNames(v, path));
    }
  }
  return out;
}

export function classifyRisk(opts: {
  method: string;
  payload: unknown;
  denyFields?: string[];
}): RiskLevel {
  const method = opts.method.toUpperCase();
  if (method === "DELETE") return "high";

  const fieldNames = collectFieldNames(opts.payload);
  const denySet = new Set((opts.denyFields ?? []).map((f) => f.toLowerCase()));
  if (denySet.size > 0 && fieldNames.some((f) => denySet.has(f.toLowerCase()))) {
    return "high";
  }

  if (
    (method === "PUT" || method === "PATCH") &&
    fieldNames.some((f) => MEDIUM_RISK_FIELD_RE.test(f))
  ) {
    return "medium";
  }

  return "low";
}

export function buildMutationPreview(opts: {
  method: string;
  url: string;
  before?: unknown;
  after: unknown;
  denyFields?: string[];
}): MutationPreview {
  const method = opts.method.toUpperCase();
  const safeBefore =
    opts.before === undefined ? undefined : redactSensitiveFields(opts.before, opts.denyFields);
  const safeAfter = redactSensitiveFields(opts.after, opts.denyFields);
  return {
    method,
    url: opts.url,
    payloadDiff: computePayloadDiff(safeBefore, safeAfter),
    riskLevel: classifyRisk({ method, payload: opts.after, denyFields: opts.denyFields }),
  };
}
