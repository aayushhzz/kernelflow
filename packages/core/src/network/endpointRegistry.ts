import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { z } from "zod";
import type { CapturedExchange, EndpointEntry, JsonSchemaLike } from "../types.js";

const JsonSchemaLikeSchema: z.ZodType<JsonSchemaLike> = z.lazy(() =>
  z.object({
    type: z.enum(["string", "number", "boolean", "null", "array", "object", "unknown"]),
    properties: z.record(z.string(), JsonSchemaLikeSchema).optional(),
    required: z.array(z.string()).optional(),
    items: JsonSchemaLikeSchema.optional(),
  }),
);

const EndpointEntrySchema = z.object({
  key: z.string(),
  method: z.string(),
  urlTemplate: z.string(),
  sampleUrl: z.string(),
  gqlOperation: z.string().nullable(),
  intentTags: z.array(z.string()),
  schema: JsonSchemaLikeSchema,
  samples: z.number().int().nonnegative(),
  lastOkAt: z.number(),
  failures: z.number().int().nonnegative(),
});

const PersistedRegistrySchema = z.object({
  profileId: z.string(),
  entries: z.array(EndpointEntrySchema),
});

function mergeSchemas(a: JsonSchemaLike, b: JsonSchemaLike): JsonSchemaLike {
  if (a.type === "unknown" || b.type === "unknown") return { type: "unknown" };
  if (a.type !== b.type) return { type: "unknown" };
  if (a.type === "object" && b.type === "object") {
    const propsA = a.properties ?? {};
    const propsB = b.properties ?? {};
    const mergedProps: Record<string, JsonSchemaLike> = { ...propsA };
    for (const [k, v] of Object.entries(propsB)) {
      mergedProps[k] = k in mergedProps ? mergeSchemas(mergedProps[k]!, v) : v;
    }
    const reqB = new Set(b.required ?? []);
    const mergedReq = (a.required ?? []).filter((k) => reqB.has(k));
    return { type: "object", properties: mergedProps, required: mergedReq };
  }
  if (a.type === "array" && b.type === "array") {
    if (!a.items) return { type: "array", items: b.items };
    if (!b.items) return { type: "array", items: a.items };
    return {
      type: "array",
      items: mergeSchemas(a.items, b.items),
    };
  }
  return a;
}

export function inferSchema(value: unknown): JsonSchemaLike {
  if (value === null) return { type: "null" };
  if (Array.isArray(value)) {
    if (value.length === 0) return { type: "array" };
    let itemSchema = inferSchema(value[0]);
    for (let i = 1; i < value.length; i++) {
      itemSchema = mergeSchemas(itemSchema, inferSchema(value[i]));
    }
    return { type: "array", items: itemSchema };
  }
  switch (typeof value) {
    case "string":
      return { type: "string" };
    case "number":
      return { type: "number" };
    case "boolean":
      return { type: "boolean" };
    case "object": {
      const obj = value as Record<string, unknown>;
      const properties: Record<string, JsonSchemaLike> = {};
      for (const [k, v] of Object.entries(obj)) {
        properties[k] = inferSchema(v);
      }
      return { type: "object", properties, required: [] };
    }
    default:
      return { type: "unknown" };
  }
}

export function validateAgainstSchema(
  value: unknown,
  schema: JsonSchemaLike,
): { ok: boolean; reason?: string } {
  if (schema.type === "unknown") return { ok: true };
  if (schema.type === "null") {
    return value === null ? { ok: true } : { ok: false, reason: "expected null" };
  }
  if (schema.type === "array") {
    if (!Array.isArray(value)) return { ok: false, reason: "expected array" };
    if (schema.items && schema.items.type !== "unknown") {
      for (let i = 0; i < value.length; i++) {
        const res = validateAgainstSchema(value[i], schema.items);
        if (!res.ok) return { ok: false, reason: `[${i}]: ${res.reason}` };
      }
    }
    return { ok: true };
  }
  if (schema.type === "object") {
    if (typeof value !== "object" || value === null || Array.isArray(value)) {
      return { ok: false, reason: "expected object" };
    }
    const obj = value as Record<string, unknown>;
    for (const reqKey of schema.required ?? []) {
      if (!(reqKey in obj)) {
        return { ok: false, reason: `missing required property "${reqKey}"` };
      }
    }
    if (schema.properties) {
      for (const [k, propSchema] of Object.entries(schema.properties)) {
        if (k in obj) {
          const res = validateAgainstSchema(obj[k], propSchema);
          if (!res.ok) return { ok: false, reason: `${k}: ${res.reason}` };
        }
      }
    }
    return { ok: true };
  }
  if (typeof value !== schema.type) {
    return { ok: false, reason: `expected ${schema.type}, got ${typeof value}` };
  }
  return { ok: true };
}

export function buildEndpointKey(
  exchange: Pick<CapturedExchange, "method" | "urlTemplate" | "gqlOperation">,
): string {
  const base = `${exchange.method.toUpperCase()} ${exchange.urlTemplate}`;
  return exchange.gqlOperation ? `${base} ${exchange.gqlOperation}` : base;
}

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length > 0);
}

export interface EndpointRegistryOptions {
  dataDir: string;
  profileId: string;
}

export class EndpointRegistry {
  readonly profileId: string;
  readonly filePath: string;
  private readonly entries = new Map<string, EndpointEntry>();

  constructor(opts: EndpointRegistryOptions) {
    this.profileId = opts.profileId;
    this.filePath = join(opts.dataDir, opts.profileId, "endpoints.json");
  }

  async load(): Promise<void> {
    if (!existsSync(this.filePath)) return;
    const raw = await readFile(this.filePath, "utf8");
    const parsed = PersistedRegistrySchema.parse(JSON.parse(raw));
    this.entries.clear();
    for (const entry of parsed.entries) {
      this.entries.set(entry.key, entry);
    }
  }

  async save(): Promise<void> {
    await mkdir(dirname(this.filePath), { recursive: true });
    const payload = {
      profileId: this.profileId,
      entries: [...this.entries.values()],
    };
    await writeFile(this.filePath, JSON.stringify(payload, null, 2), "utf8");
  }

  promote(
    exchange: CapturedExchange,
    opts: { intent: string; sampleUrl?: string },
  ): EndpointEntry {
    const key = buildEndpointKey(exchange);
    const existing = this.entries.get(key);
    const normalizedIntent = opts.intent.trim().toLowerCase();
    const tags = new Set<string>(existing?.intentTags ?? []);
    if (normalizedIntent) tags.add(normalizedIntent);
    for (const tok of tokenize(normalizedIntent)) tags.add(tok);

    const entry: EndpointEntry = {
      key,
      method: exchange.method.toUpperCase(),
      urlTemplate: exchange.urlTemplate,
      sampleUrl: opts.sampleUrl ?? exchange.url ?? exchange.urlTemplate,
      gqlOperation: exchange.gqlOperation,
      intentTags: [...tags],
      schema: existing
        ? mergeSchemas(existing.schema, inferSchema(exchange.responseJson))
        : inferSchema(exchange.responseJson),
      samples: (existing?.samples ?? 0) + 1,
      lastOkAt: Date.now(),
      failures: existing?.failures ?? 0,
    };

    this.entries.set(key, entry);
    return entry;
  }

  get(key: string): EndpointEntry | undefined {
    return this.entries.get(key);
  }

  list(): EndpointEntry[] {
    return [...this.entries.values()];
  }

  matchIntent(intent: string): EndpointEntry | null {
    const normalized = intent.trim().toLowerCase();
    if (!normalized) return null;

    // Exact intent phrase match wins first
    for (const entry of this.entries.values()) {
      if (entry.intentTags.includes(normalized)) {
        return entry;
      }
    }

    // Fallback to highest keyword overlap (require >=2 tokens for multi-token queries)
    const tokens = tokenize(normalized);
    if (tokens.length === 0) return null;
    const minRequired = tokens.length === 1 ? 1 : Math.max(2, Math.ceil(tokens.length / 2));

    let best: EndpointEntry | null = null;
    let bestScore = 0;
    for (const entry of this.entries.values()) {
      const tagSet = new Set(entry.intentTags);
      let score = 0;
      for (const t of tokens) {
        if (tagSet.has(t)) score += 1;
      }
      if (score >= minRequired && score > bestScore) {
        bestScore = score;
        best = entry;
      }
    }
    return best;
  }

  recordSuccess(key: string): void {
    const entry = this.entries.get(key);
    if (!entry) return;
    entry.samples += 1;
    entry.lastOkAt = Date.now();
  }

  recordFailure(key: string): EndpointEntry | undefined {
    const entry = this.entries.get(key);
    if (!entry) return undefined;
    entry.failures += 1;
    return entry;
  }

  validateResponse(key: string, data: unknown): { ok: boolean; reason?: string } {
    const entry = this.entries.get(key);
    if (!entry) return { ok: false, reason: "endpoint_not_found" };
    const result = validateAgainstSchema(data, entry.schema);
    if (!result.ok) {
      entry.failures += 1;
    }
    return result;
  }
}
