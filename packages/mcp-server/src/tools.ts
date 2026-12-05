import { type KernelFlowClient, type RefId, type UiAction } from "@kernelflow/core";
import { z } from "zod";

const RefIdSchema = z.string().regex(/^@e\d+$/) as z.ZodType<RefId>;

const UiActionSchema: z.ZodType<UiAction> = z.discriminatedUnion("type", [
  z.object({ type: z.literal("click"), ref: RefIdSchema }),
  z.object({ type: z.literal("fill"), ref: RefIdSchema, value: z.string() }),
  z.object({ type: z.literal("goto"), url: z.string().min(1) }),
]);

const PolicySchema = z.object({
  allowDomains: z.array(z.string()).optional(),
  denyMethods: z.array(z.string()).optional(),
  denyFields: z.array(z.string()).optional(),
  requireApprovalAbove: z.enum(["low", "medium"]).optional(),
});

const PostAssertionSchema = z.object({
  status: z.number().int().optional(),
  stateQuery: z.string().optional(),
  expect: z.unknown().optional(),
});

export const SpawnSubtaskInputSchema = z.object({
  profileId: z.string().min(1),
  mode: z.enum(["read_only", "mutate_gated"]),
  visual: z.boolean().optional(),
  proxyCountry: z.string().optional(),
  timeoutMinutes: z.number().positive().optional(),
});

export const QueryInputSchema = z.object({
  subtaskId: z.string().min(1),
  intent: z.string().min(1),
  params: z.record(z.string(), z.unknown()).optional(),
});

export const MutateInputSchema = z.object({
  subtaskId: z.string().min(1),
  intent: z.string().min(1),
  method: z.string().min(1).optional(),
  url: z.string().min(1).optional(),
  before: z.unknown().optional(),
  payload: z.unknown(),
  mode: z.enum(["dry_run", "enforce"]),
  policy: PolicySchema.optional(),
  postAssertion: PostAssertionSchema.optional(),
  approvalId: z.string().min(1).optional(),
});

export const ObserveInputSchema = z.object({
  subtaskId: z.string().min(1),
  goal: z.string().optional(),
  action: UiActionSchema.optional(),
});

export const ApproveMutationInputSchema = z.object({
  approvalId: z.string().min(1),
});

export const CloseSubtaskInputSchema = z.object({
  subtaskId: z.string().min(1),
  flushProfile: z.boolean().optional(),
});

export interface McpToolSpec {
  name: string;
  description: string;
  inputSchema: {
    type: "object";
    properties: Record<string, unknown>;
    required?: string[];
  };
}

export const MCP_TOOL_SPECS: McpToolSpec[] = [
  {
    name: "spawn_subtask",
    description: "Open a profile (idempotently) and spawn an isolated subtask tab.",
    inputSchema: {
      type: "object",
      properties: {
        profileId: { type: "string", minLength: 1 },
        mode: { type: "string", enum: ["read_only", "mutate_gated"] },
        visual: { type: "boolean" },
        proxyCountry: { type: "string" },
        timeoutMinutes: { type: "number" },
      },
      required: ["profileId", "mode"],
    },
  },
  {
    name: "query",
    description: "Query data using the 3-tier router (Tier 1 fetch -> Tier 2 trajectory -> Tier 3 UI).",
    inputSchema: {
      type: "object",
      properties: {
        subtaskId: { type: "string", minLength: 1 },
        intent: { type: "string", minLength: 1 },
        params: { type: "object" },
      },
      required: ["subtaskId", "intent"],
    },
  },
  {
    name: "mutate",
    description: "Run a guardrailed state mutation in dry_run or enforce mode.",
    inputSchema: {
      type: "object",
      properties: {
        subtaskId: { type: "string", minLength: 1 },
        intent: { type: "string", minLength: 1 },
        method: { type: "string" },
        url: { type: "string" },
        before: {},
        payload: {},
        mode: { type: "string", enum: ["dry_run", "enforce"] },
        policy: { type: "object" },
        postAssertion: { type: "object" },
        approvalId: { type: "string" },
      },
      required: ["subtaskId", "intent", "mode"],
    },
  },
  {
    name: "observe",
    description: "Capture a pruned AX snapshot or execute a UI action and return the delta.",
    inputSchema: {
      type: "object",
      properties: {
        subtaskId: { type: "string", minLength: 1 },
        goal: { type: "string" },
        action: { type: "object" },
      },
      required: ["subtaskId"],
    },
  },
  {
    name: "approve_mutation",
    description: "Approve a held high-risk mutation by approvalId (hash-bound, 15m TTL).",
    inputSchema: {
      type: "object",
      properties: {
        approvalId: { type: "string", minLength: 1 },
      },
      required: ["approvalId"],
    },
  },
  {
    name: "close_subtask",
    description: "Close a subtask tab and optionally flush profile state.",
    inputSchema: {
      type: "object",
      properties: {
        subtaskId: { type: "string", minLength: 1 },
        flushProfile: { type: "boolean" },
      },
      required: ["subtaskId"],
    },
  },
];

export interface ToolCallOutput {
  content: Array<{ type: "text"; text: string }>;
  isError?: boolean;
}

function okResult(data: unknown): ToolCallOutput {
  return {
    content: [{ type: "text", text: JSON.stringify(data) }],
  };
}

function errResult(code: string, message: string, details?: unknown): ToolCallOutput {
  return {
    isError: true,
    content: [{ type: "text", text: JSON.stringify({ error: code, message, details }) }],
  };
}

export async function dispatchToolCall(
  client: KernelFlowClient,
  name: string,
  rawArgs: unknown,
): Promise<ToolCallOutput> {
  try {
    switch (name) {
      case "spawn_subtask": {
        const parsed = SpawnSubtaskInputSchema.safeParse(rawArgs);
        if (!parsed.success) {
          return errResult("INVALID_INPUT", "Invalid spawn_subtask arguments", parsed.error.issues);
        }
        await client.openProfile({
          profileId: parsed.data.profileId,
          proxyCountry: parsed.data.proxyCountry,
          timeoutMinutes: parsed.data.timeoutMinutes,
        });
        const sub = await client.spawnSubtask(parsed.data.profileId, {
          mode: parsed.data.mode,
          visual: parsed.data.visual,
        });
        return okResult({
          subtaskId: sub.id,
          sessionId: sub.sessionId,
          mode: sub.mode,
          visual: sub.visual,
        });
      }

      case "query": {
        const parsed = QueryInputSchema.safeParse(rawArgs);
        if (!parsed.success) {
          return errResult("INVALID_INPUT", "Invalid query arguments", parsed.error.issues);
        }
        const res = await client.query(parsed.data);
        return okResult(res);
      }

      case "mutate": {
        const parsed = MutateInputSchema.safeParse(rawArgs);
        if (!parsed.success) {
          return errResult("INVALID_INPUT", "Invalid mutate arguments", parsed.error.issues);
        }
        const res = await client.mutate(parsed.data);
        return okResult(res);
      }

      case "observe": {
        const parsed = ObserveInputSchema.safeParse(rawArgs);
        if (!parsed.success) {
          return errResult("INVALID_INPUT", "Invalid observe arguments", parsed.error.issues);
        }
        const res = await client.observeAndAct(parsed.data);
        return okResult(res);
      }

      case "approve_mutation": {
        const parsed = ApproveMutationInputSchema.safeParse(rawArgs);
        if (!parsed.success) {
          return errResult(
            "INVALID_INPUT",
            "Invalid approve_mutation arguments",
            parsed.error.issues,
          );
        }
        const record = client.approveMutation(parsed.data.approvalId);
        return okResult({
          approvalId: record.approvalId,
          approved: record.approved,
          expiresAt: record.expiresAt,
        });
      }

      case "close_subtask": {
        const parsed = CloseSubtaskInputSchema.safeParse(rawArgs);
        if (!parsed.success) {
          return errResult("INVALID_INPUT", "Invalid close_subtask arguments", parsed.error.issues);
        }
        await client.closeSubtask(parsed.data.subtaskId, {
          flushProfile: parsed.data.flushProfile,
        });
        return okResult({ closed: true, subtaskId: parsed.data.subtaskId });
      }

      default:
        return errResult("UNKNOWN_TOOL", `Unknown tool: ${name}`);
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return errResult("TOOL_EXECUTION_ERROR", message);
  }
}
