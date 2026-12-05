import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { appendFile, mkdir, readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { z } from "zod";
import type { MutationPreview, MutationStatus } from "../types.js";

const SECRET_KEY_RE = /(?:password|passwd|secret|token|api_?key|authorization|cookie|csrf|ssn|credit_?card)/i;

const AuditEntrySchema = z.object({
  auditId: z.string(),
  ts: z.number(),
  profileId: z.string(),
  subtaskId: z.string(),
  intent: z.string(),
  method: z.string(),
  url: z.string(),
  status: z.enum(["previewed", "held_for_approval", "committed", "blocked", "failed"]),
  riskLevel: z.enum(["low", "medium", "high"]),
  verified: z.boolean().optional(),
  reason: z.string().optional(),
  payload: z.unknown(),
});

export type AuditEntry = z.infer<typeof AuditEntrySchema>;

export function redactSensitiveFields(value: unknown, denyFields: string[] = []): unknown {
  const denySet = new Set(denyFields.map((f) => f.toLowerCase()));

  function walk(node: unknown): unknown {
    if (Array.isArray(node)) {
      return node.map(walk);
    }
    if (typeof node === "object" && node !== null) {
      const out: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
        if (denySet.has(k.toLowerCase()) || SECRET_KEY_RE.test(k)) {
          out[k] = "[REDACTED]";
        } else {
          out[k] = walk(v);
        }
      }
      return out;
    }
    return node;
  }

  return walk(value);
}

export interface AuditLoggerOptions {
  dataDir: string;
  profileId: string;
}

export class AuditLogger {
  readonly profileId: string;
  readonly filePath: string;

  constructor(opts: AuditLoggerOptions) {
    this.profileId = opts.profileId;
    this.filePath = join(opts.dataDir, opts.profileId, "audit.jsonl");
  }

  async record(opts: {
    subtaskId: string;
    intent: string;
    preview: MutationPreview;
    status: MutationStatus;
    payload: unknown;
    denyFields?: string[];
    verified?: boolean;
    reason?: string;
  }): Promise<string> {
    const auditId = `aud-${randomUUID()}`;
    const entry: AuditEntry = AuditEntrySchema.parse({
      auditId,
      ts: Date.now(),
      profileId: this.profileId,
      subtaskId: opts.subtaskId,
      intent: opts.intent,
      method: opts.preview.method,
      url: opts.preview.url,
      status: opts.status,
      riskLevel: opts.preview.riskLevel,
      verified: opts.verified,
      reason: opts.reason,
      payload: redactSensitiveFields(opts.payload, opts.denyFields),
    });

    await mkdir(dirname(this.filePath), { recursive: true });
    await appendFile(this.filePath, `${JSON.stringify(entry)}\n`, "utf8");
    return auditId;
  }

  async readAll(): Promise<AuditEntry[]> {
    if (!existsSync(this.filePath)) return [];
    const raw = await readFile(this.filePath, "utf8");
    return raw
      .split("\n")
      .filter((l) => l.trim().length > 0)
      .map((l) => AuditEntrySchema.parse(JSON.parse(l)));
  }
}
