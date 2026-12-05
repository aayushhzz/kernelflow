import type { ZodTypeAny } from "zod";
import type { EndpointRegistry } from "../network/endpointRegistry.js";
import type { AuthMutex } from "../runtime/authMutex.js";
import type { SubtaskHandle } from "../runtime/subtaskPool.js";
import type { EndpointEntry, ExecutionTier } from "../types.js";
import { FallbackHealer } from "./fallbackHealer.js";
import type { TrajectoryReplayExecutor, TrajectoryStore } from "./trajectoryStore.js";

export interface QueryResult {
  data: unknown;
  tier: ExecutionTier;
  fallbackReason?: string;
}

export interface RouterQueryInput {
  subtask: SubtaskHandle;
  profileId: string;
  registry: EndpointRegistry;
  trajectoryStore?: TrajectoryStore;
  trajectoryExecutor?: TrajectoryReplayExecutor;
  intent: string;
  params?: Record<string, unknown>;
  schema?: ZodTypeAny;
  tier3Fallback: () => Promise<unknown>;
  onAuthRefresh?: () => Promise<void>;
}

interface InPageFetchResult {
  ok: boolean;
  status: number;
  bodyText: string;
  error?: string;
}

function buildReplayUrl(entry: EndpointEntry, params?: Record<string, unknown>): string {
  let targetUrl = entry.sampleUrl;
  if (!params || Object.keys(params).length === 0) return targetUrl;

  try {
    const parsed = new URL(targetUrl);
    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined && v !== null) {
        parsed.searchParams.set(k, String(v));
      }
    }
    targetUrl = parsed.toString();
  } catch {
    // Keep sampleUrl as-is if relative
  }
  return targetUrl;
}

async function runInPageFetch(
  subtask: SubtaskHandle,
  url: string,
  method: string,
  body?: unknown,
): Promise<InPageFetchResult> {
  return subtask.page.evaluate<InPageFetchResult>(
    async (rawArgs) => {
      const { fetchUrl, fetchMethod, fetchBody } = rawArgs as {
        fetchUrl: string;
        fetchMethod: string;
        fetchBody: unknown;
      };
      try {
        const init: RequestInit = {
          method: fetchMethod,
          credentials: "include",
        };
        if (fetchBody !== undefined && fetchMethod !== "GET" && fetchMethod !== "HEAD") {
          init.headers = { "content-type": "application/json" };
          init.body = typeof fetchBody === "string" ? fetchBody : JSON.stringify(fetchBody);
        }
        let res: Response;
        try {
          res = await fetch(fetchUrl, init);
        } catch (firstErr) {
          let isCrossOrigin = false;
          try {
            isCrossOrigin =
              typeof window !== "undefined" &&
              new URL(fetchUrl, window.location.href).origin !== window.location.origin;
          } catch {
            isCrossOrigin = false;
          }
          if (!isCrossOrigin) throw firstErr;
          res = await fetch(fetchUrl, { ...init, credentials: "same-origin" });
        }
        const bodyText = await res.text();
        return { ok: res.ok, status: res.status, bodyText };
      } catch (err) {
        return {
          ok: false,
          status: 0,
          bodyText: "",
          error: err instanceof Error ? err.message : String(err),
        };
      }
    },
    { fetchUrl: url, fetchMethod: method, fetchBody: body },
  );
}

function shouldFallbackStatus(status: number): boolean {
  return status === 401 || status === 403 || status === 422 || status >= 500 || status === 0;
}

function extractSite(url: string): string {
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return url;
  }
}

export class ThreeTierRouter {
  private readonly authMutex: AuthMutex;

  constructor(authMutex: AuthMutex) {
    this.authMutex = authMutex;
  }

  async query(input: RouterQueryInput): Promise<QueryResult> {
    const {
      subtask,
      profileId,
      registry,
      trajectoryStore,
      trajectoryExecutor,
      intent,
      params,
      schema,
      tier3Fallback,
      onAuthRefresh,
    } = input;

    const healer = new FallbackHealer(2);
    let fallbackReason: string | undefined;

    // Tier 1: in-page fetch() replay of promoted endpoint
    const entry = registry.matchIntent(intent);
    if (entry && healer.enter("tier1_api_fetch")) {
      const replayUrl = buildReplayUrl(entry, params);
      let fetchRes = await runInPageFetch(subtask, replayUrl, entry.method);

      if (fetchRes.status === 401 && onAuthRefresh) {
        try {
          await this.authMutex.run(profileId, onAuthRefresh);
          fetchRes = await runInPageFetch(subtask, replayUrl, entry.method);
        } catch {
          fallbackReason = "auth_refresh_failed";
          registry.recordFailure(entry.key);
        }
      }

      if (!fallbackReason) {
        if (fetchRes.error) {
          fallbackReason = "network_error";
          registry.recordFailure(entry.key);
        } else if (shouldFallbackStatus(fetchRes.status)) {
          fallbackReason = `http_${fetchRes.status}`;
          registry.recordFailure(entry.key);
        } else {
          let parsedData: unknown;
          try {
            parsedData = JSON.parse(fetchRes.bodyText);
          } catch {
            fallbackReason = "invalid_json";
            registry.recordFailure(entry.key);
          }

          if (!fallbackReason) {
            const regCheck = registry.validateResponse(entry.key, parsedData);
            if (!regCheck.ok) {
              fallbackReason = "schema_mismatch";
            } else if (schema) {
              const zodCheck = schema.safeParse(parsedData);
              if (!zodCheck.success) {
                registry.recordFailure(entry.key);
                fallbackReason = "schema_mismatch";
              } else {
                registry.recordSuccess(entry.key);
                await registry.save();
                return { data: zodCheck.data, tier: "tier1_api_fetch" };
              }
            } else {
              registry.recordSuccess(entry.key);
              await registry.save();
              return { data: parsedData, tier: "tier1_api_fetch" };
            }
          }
        }
      }
      await registry.save();
    }

    // Tier 2: cached UI trajectory replay (escalates to Tier 3 on first assertion drift)
    if (trajectoryStore && trajectoryExecutor) {
      const site = extractSite(subtask.page.url());
      const trajectory = trajectoryStore.match(site, intent);
      if (trajectory && healer.escalate("tier2_trajectory", fallbackReason ?? "no_tier1_endpoint")) {
        const beforeCount = subtask.tap.getExchanges().length;
        const replay = await trajectoryStore.replay(trajectory, trajectoryExecutor);
        await subtask.tap.flush();
        await trajectoryStore.save();
        if (replay.ok) {
          const captured = subtask.tap
            .getExchanges()
            .slice(beforeCount)
            .reverse()
            .find((ex) => ex.status >= 200 && ex.status < 300);
          return {
            data: captured ? captured.responseJson : { replayed: true },
            tier: "tier2_trajectory",
            ...(fallbackReason ? { fallbackReason } : {}),
          };
        }
        fallbackReason = replay.reason ?? "trajectory_drift";
      }
    }

    // Tier 3: UI fallback + capture & promote new endpoint
    healer.escalate("tier3_semantic_ui", fallbackReason ?? "no_cached_plan");
    const beforeCount = subtask.tap.getExchanges().length;
    const data = await tier3Fallback();
    await subtask.tap.flush();
    const afterExchanges = subtask.tap.getExchanges().slice(beforeCount);

    const promotable = [...afterExchanges]
      .reverse()
      .find((ex) => ex.status >= 200 && ex.status < 300);
    if (promotable) {
      registry.promote(promotable, { intent, sampleUrl: promotable.url });
      await registry.save();
    }

    return fallbackReason
      ? { data, tier: "tier3_semantic_ui", fallbackReason }
      : { data, tier: "tier3_semantic_ui" };
  }
}
