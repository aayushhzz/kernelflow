import { z } from "zod";

const NUMERIC_ID = /^\d+$/;
const UUID_SEGMENT =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const HEX_HASH = /^[0-9a-f]{16,}$/i;
const BASE64_SHAPE = /^[A-Za-z0-9+/_-]{16,}={0,2}$/;

const GraphqlBodySchema = z.object({
  operationName: z.string().nullable().optional(),
  query: z.string().optional(),
});

function isDynamicIdSegment(seg: string): boolean {
  if (!seg) return false;
  if (NUMERIC_ID.test(seg) || UUID_SEGMENT.test(seg) || HEX_HASH.test(seg)) {
    return true;
  }
  if (!BASE64_SHAPE.test(seg)) return false;
  // Distinguish opaque base64/hash tokens from long English words or kebab-case slugs.
  const hasDigit = /\d/.test(seg);
  const hasUpperAndLower = /[A-Z]/.test(seg) && /[a-z]/.test(seg);
  const hasBase64Punct = /[+/=]/.test(seg);
  return hasDigit || hasBase64Punct || (hasUpperAndLower && !seg.includes("-"));
}

function normalizeSegment(seg: string): string {
  if (!seg) return seg;
  if (isDynamicIdSegment(seg)) return "{id}";
  const dotIdx = seg.lastIndexOf(".");
  if (dotIdx > 0) {
    const stem = seg.slice(0, dotIdx);
    const ext = seg.slice(dotIdx);
    if (
      /^\.[a-z0-9]{1,8}$/i.test(ext) &&
      (NUMERIC_ID.test(stem) || UUID_SEGMENT.test(stem) || HEX_HASH.test(stem))
    ) {
      return `{id}${ext}`;
    }
  }
  return seg;
}

export function normalizePath(path: string): string {
  let pathname = path;
  if (/^https?:\/\//i.test(path)) {
    try {
      pathname = new URL(path).pathname;
    } catch {
      pathname = path;
    }
  } else {
    const qIdx = path.indexOf("?");
    if (qIdx !== -1) pathname = path.slice(0, qIdx);
  }

  return pathname.split("/").map(normalizeSegment).join("/");
}

function parseGraphqlPayload(body: unknown): { operationName?: string | null; query?: string } | null {
  let raw: unknown = body;
  if (typeof raw === "string") {
    try {
      raw = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  const parsed = GraphqlBodySchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

export function graphqlOperation(body: unknown): string | null {
  const payload = parseGraphqlPayload(body);
  if (!payload) return null;

  if (typeof payload.operationName === "string" && payload.operationName.trim().length > 0) {
    return payload.operationName.trim();
  }

  if (typeof payload.query === "string") {
    const match = payload.query.match(
      /\b(?:query|mutation|subscription)\s+([A-Za-z_][A-Za-z0-9_]*)\b/,
    );
    if (match?.[1]) return match[1];
  }

  return null;
}

export function isGraphqlMutation(body: unknown): boolean {
  const payload = parseGraphqlPayload(body);
  const query = payload?.query ?? (typeof body === "string" ? body : null);
  if (!query) return false;
  return /^\s*(?:#[^\n]*\n\s*)*mutation\b/.test(query);
}
