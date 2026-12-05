import type { CapturedExchange, NetworkResponseEvent, PageHandle } from "../types.js";
import { CapturedExchangeSchema } from "../types.js";
import { graphqlOperation, normalizePath } from "./normalizer.js";

const REDACTED_EXACT_HEADERS = new Set(["authorization", "cookie", "set-cookie"]);

export function isRedactedHeader(name: string): boolean {
  const lower = name.toLowerCase();
  return REDACTED_EXACT_HEADERS.has(lower) || lower.startsWith("x-csrf-");
}

export function redactHeaders(headers: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(headers)) {
    if (!isRedactedHeader(k)) {
      out[k] = v;
    }
  }
  return out;
}

function getHeaderCaseInsensitive(headers: Record<string, string>, name: string): string {
  const target = name.toLowerCase();
  for (const [k, v] of Object.entries(headers)) {
    if (k.toLowerCase() === target) return v;
  }
  return "";
}

function isJsonOrGraphqlResponse(res: NetworkResponseEvent): boolean {
  const contentType = getHeaderCaseInsensitive(res.responseHeaders, "content-type").toLowerCase();
  if (contentType.includes("application/json") || contentType.includes("+json")) {
    return true;
  }
  if (res.url.toLowerCase().includes("/graphql")) {
    return true;
  }
  return false;
}

function tryParseJson(raw: string | null): unknown {
  if (raw === null || raw.length === 0) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return raw;
  }
}

export class NetworkTap {
  private readonly exchanges: CapturedExchange[] = [];
  private readonly unsubscribe: () => void;

  constructor(page: PageHandle) {
    this.unsubscribe = page.onResponse((res) => this.handleResponse(res));
  }

  private async handleResponse(res: NetworkResponseEvent): Promise<void> {
    if (!isJsonOrGraphqlResponse(res)) return;

    let rawBody: string;
    try {
      rawBody = await res.body();
    } catch {
      return;
    }

    let responseJson: unknown;
    try {
      responseJson = JSON.parse(rawBody);
    } catch {
      return;
    }

    // Explicitly drop sensitive headers; CapturedExchange never stores auth headers.
    redactHeaders(res.requestHeaders);

    const requestBody = tryParseJson(res.requestBody);
    const exchange: CapturedExchange = CapturedExchangeSchema.parse({
      method: res.method.toUpperCase(),
      url: res.url,
      urlTemplate: normalizePath(res.url),
      gqlOperation: graphqlOperation(requestBody),
      status: res.status,
      requestBody,
      responseJson,
      ts: Date.now(),
    });

    this.exchanges.push(exchange);
  }

  getExchanges(): CapturedExchange[] {
    return [...this.exchanges];
  }

  clear(): void {
    this.exchanges.length = 0;
  }

  detach(): void {
    this.unsubscribe();
  }
}
