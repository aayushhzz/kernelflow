import type { SubtaskHandle } from "../runtime/subtaskPool.js";
import type {
  MutationMode,
  MutationResult,
  Policy,
  PostAssertion,
} from "../types.js";
import type { AuditLogger } from "./auditLogger.js";
import { buildMutationPreview } from "./diffPreview.js";
import type { PolicyEngine } from "./policyEngine.js";

const MUTATING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

export interface ExecuteMutationInput {
  subtask: SubtaskHandle;
  auditLogger: AuditLogger;
  intent: string;
  method: string;
  url: string;
  before?: unknown;
  payload: unknown;
  mode: MutationMode;
  policy?: Policy;
  postAssertion?: PostAssertion;
  approvalId?: string;
}

interface FetchExecResult {
  ok: boolean;
  status: number;
  bodyText: string;
  error?: string;
}

async function dispatchInPageMutation(
  subtask: SubtaskHandle,
  method: string,
  url: string,
  payload: unknown,
): Promise<FetchExecResult> {
  return subtask.page.evaluate<FetchExecResult>(
    async (raw) => {
      const { reqMethod, reqUrl, reqPayload } = raw as {
        reqMethod: string;
        reqUrl: string;
        reqPayload: unknown;
      };
      try {
        const init: RequestInit = {
          method: reqMethod,
          credentials: "include",
          headers: { "content-type": "application/json" },
        };
        if (reqPayload !== undefined && reqMethod !== "GET" && reqMethod !== "HEAD") {
          init.body = typeof reqPayload === "string" ? reqPayload : JSON.stringify(reqPayload);
        }
        const res = await fetch(reqUrl, init);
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
    { reqMethod: method.toUpperCase(), reqUrl: url, reqPayload: payload },
  );
}

function tryParseJson(text: string): unknown {
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

export class MutationGate {
  private readonly policyEngine: PolicyEngine;

  constructor(policyEngine: PolicyEngine) {
    this.policyEngine = policyEngine;
  }

  async execute(input: ExecuteMutationInput): Promise<MutationResult> {
    const method = input.method.toUpperCase();
    const preview = buildMutationPreview({
      method,
      url: input.url,
      before: input.before,
      after: input.payload,
      denyFields: input.policy?.denyFields,
    });

    // 1. read_only subtasks always block mutating methods before dispatch
    if (input.subtask.mode === "read_only" && MUTATING_METHODS.has(method)) {
      const auditId = await input.auditLogger.record({
        subtaskId: input.subtask.id,
        intent: input.intent,
        preview,
        status: "blocked",
        payload: input.payload,
        denyFields: input.policy?.denyFields,
        reason: "read_only_subtask",
      });
      return { status: "blocked", preview, auditId, reason: "read_only_subtask" };
    }

    // 2. dry_run returns preview + diff with zero server dispatch
    if (input.mode === "dry_run") {
      const auditId = await input.auditLogger.record({
        subtaskId: input.subtask.id,
        intent: input.intent,
        preview,
        status: "previewed",
        payload: input.payload,
        denyFields: input.policy?.denyFields,
      });
      return { status: "previewed", preview, auditId };
    }

    // 3. Policy evaluation
    const decision = this.policyEngine.evaluate({
      method,
      url: input.url,
      payload: input.payload,
      preview,
      policy: input.policy,
      approvalId: input.approvalId,
    });

    if (decision.action === "deny") {
      const auditId = await input.auditLogger.record({
        subtaskId: input.subtask.id,
        intent: input.intent,
        preview,
        status: "blocked",
        payload: input.payload,
        denyFields: input.policy?.denyFields,
        reason: decision.reason,
      });
      return { status: "blocked", preview, auditId, reason: decision.reason };
    }

    if (decision.action === "hold_for_approval") {
      const auditId = await input.auditLogger.record({
        subtaskId: input.subtask.id,
        intent: input.intent,
        preview,
        status: "held_for_approval",
        payload: input.payload,
        denyFields: input.policy?.denyFields,
        reason: decision.reason,
      });
      return {
        status: "held_for_approval",
        preview,
        auditId,
        approvalId: decision.approvalId,
        reason: decision.reason,
      };
    }

    // 4. Enforce: dispatch in-page fetch
    const res = await dispatchInPageMutation(input.subtask, method, input.url, input.payload);
    const responseData = tryParseJson(res.bodyText);

    if (res.error || (!res.ok && input.postAssertion?.status === undefined)) {
      const reason = res.error ?? `http_${res.status}`;
      const auditId = await input.auditLogger.record({
        subtaskId: input.subtask.id,
        intent: input.intent,
        preview,
        status: "failed",
        payload: input.payload,
        denyFields: input.policy?.denyFields,
        verified: false,
        reason,
      });
      return { status: "failed", preview, auditId, verified: false, reason, responseData };
    }

    // 5. Post-assertion verification
    let verified = true;
    let failureReason: string | undefined;

    if (input.postAssertion) {
      if (
        input.postAssertion.status !== undefined &&
        res.status !== input.postAssertion.status
      ) {
        verified = false;
        failureReason = `expected_status_${input.postAssertion.status}_got_${res.status}`;
      }

      if (verified && input.postAssertion.stateQuery) {
        const stateRes = await dispatchInPageMutation(
          input.subtask,
          "GET",
          input.postAssertion.stateQuery,
          undefined,
        );
        const stateData = tryParseJson(stateRes.bodyText);
        if (!stateRes.ok) {
          verified = false;
          failureReason = `state_query_http_${stateRes.status}`;
        } else if (
          input.postAssertion.expect !== undefined &&
          JSON.stringify(stateData) !== JSON.stringify(input.postAssertion.expect)
        ) {
          verified = false;
          failureReason = "state_query_expect_mismatch";
        }
      } else if (
        verified &&
        input.postAssertion.expect !== undefined &&
        JSON.stringify(responseData) !== JSON.stringify(input.postAssertion.expect)
      ) {
        verified = false;
        failureReason = "response_expect_mismatch";
      }
    }

    const finalStatus = verified ? "committed" : "failed";
    const auditId = await input.auditLogger.record({
      subtaskId: input.subtask.id,
      intent: input.intent,
      preview,
      status: finalStatus,
      payload: input.payload,
      denyFields: input.policy?.denyFields,
      verified,
      reason: failureReason,
    });

    return {
      status: finalStatus,
      preview,
      auditId,
      verified,
      reason: failureReason,
      responseData,
    };
  }
}
