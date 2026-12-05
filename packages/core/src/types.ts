import { z } from "zod";

export type SubtaskMode = "read_only" | "mutate_gated";
export type ExecutionTier = "tier1_api_fetch" | "tier2_trajectory" | "tier3_semantic_ui";

export type KernelFlowErrorCode =
  | "AUTH_REFRESH_FAILED"
  | "MUTATION_BLOCKED"
  | "PROFILE_NOT_FOUND"
  | "SUBTASK_NOT_FOUND"
  | "PROVIDER_ERROR"
  | "INVALID_INPUT"
  | "STALE_REF";

export class KernelFlowError extends Error {
  readonly code: KernelFlowErrorCode;

  constructor(code: KernelFlowErrorCode, message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = "KernelFlowError";
    this.code = code;
  }
}

export class StaleRefError extends KernelFlowError {
  readonly ref: RefId;

  constructor(ref: RefId, message?: string) {
    super("STALE_REF", message ?? `Element ref ${ref} is stale and could not be re-resolved`);
    this.name = "StaleRefError";
    this.ref = ref;
  }
}

export interface InterceptedRequest {
  url: string;
  method: string;
  headers: Record<string, string>;
  postData: string | null;
  resourceType?: string;
}

export interface NetworkResponseEvent {
  url: string;
  method: string;
  status: number;
  requestHeaders: Record<string, string>;
  requestBody: string | null;
  responseHeaders: Record<string, string>;
  body(): Promise<string>;
}

export type RequestRouteDecision = "continue" | "abort";
export type RequestInterceptor = (
  req: InterceptedRequest,
) => RequestRouteDecision | Promise<RequestRouteDecision>;
export type ResponseListener = (res: NetworkResponseEvent) => void | Promise<void>;

export interface PageHandle {
  readonly id: string;
  url(): string;
  goto(url: string): Promise<void>;
  evaluate<T>(fn: string | ((arg?: unknown) => T | Promise<T>), arg?: unknown): Promise<T>;
  addRequestInterceptor(interceptor: RequestInterceptor): Promise<() => Promise<void>>;
  onResponse(listener: ResponseListener): () => void;
  close(): Promise<void>;
}

export interface SessionHandle {
  readonly id: string;
  readonly profileName: string;
  readonly cdpWsUrl?: string;
}

export interface OpenSessionOptions {
  profileName: string;
  proxyCountry?: string;
  timeoutMinutes?: number;
}

export interface BrowserProvider {
  openSession(opts: OpenSessionOptions): Promise<SessionHandle>;
  newPage(session: SessionHandle): Promise<PageHandle>;
  closeSession(session: SessionHandle, opts: { saveChanges: boolean }): Promise<void>;
}

export const CapturedExchangeSchema = z.object({
  method: z.string(),
  url: z.string().optional(),
  urlTemplate: z.string(),
  gqlOperation: z.string().nullable(),
  status: z.number().int(),
  requestBody: z.unknown(),
  responseJson: z.unknown(),
  ts: z.number(),
});

export interface CapturedExchange {
  method: string;
  url?: string;
  urlTemplate: string;
  gqlOperation: string | null;
  status: number;
  requestBody: unknown;
  responseJson: unknown;
  ts: number;
}

export type JsonSchemaType =
  | "string"
  | "number"
  | "boolean"
  | "null"
  | "array"
  | "object"
  | "unknown";

export interface JsonSchemaLike {
  type: JsonSchemaType;
  properties?: Record<string, JsonSchemaLike>;
  required?: string[];
  items?: JsonSchemaLike;
}

export interface EndpointEntry {
  key: string;
  method: string;
  urlTemplate: string;
  sampleUrl: string;
  gqlOperation: string | null;
  intentTags: string[];
  schema: JsonSchemaLike;
  samples: number;
  lastOkAt: number;
  failures: number;
}

export type RefId = `@e${number}`;

export interface RefTarget {
  ref: RefId;
  role: string;
  name: string;
  selector?: string;
  value?: string;
}

export interface AxNode {
  role: string;
  name?: string;
  value?: string;
  selector?: string;
  children?: AxNode[];
}

export interface Snapshot {
  handle: string;
  refs: Record<RefId, RefTarget>;
  text: string;
  tokensEst: number;
}

export interface Delta {
  added: string[];
  removed: string[];
  changed: string[];
  text: string;
}

export type UiAction =
  | { type: "click"; ref: RefId }
  | { type: "fill"; ref: RefId; value: string }
  | { type: "goto"; url: string };

export type MutationMode = "dry_run" | "enforce";
export type MutationStatus =
  | "previewed"
  | "held_for_approval"
  | "committed"
  | "blocked"
  | "failed";
export type RiskLevel = "low" | "medium" | "high";

export interface FieldDiff {
  path: string;
  before: unknown;
  after: unknown;
}

export interface MutationPreview {
  method: string;
  url: string;
  payloadDiff: FieldDiff[];
  riskLevel: RiskLevel;
}

export interface Policy {
  allowDomains?: string[];
  denyMethods?: string[];
  denyFields?: string[];
  requireApprovalAbove?: "low" | "medium";
}

export interface PostAssertion {
  status?: number;
  stateQuery?: string;
  expect?: unknown;
}

export interface MutationResult {
  status: MutationStatus;
  preview: MutationPreview;
  auditId?: string;
  verified?: boolean;
  approvalId?: string;
  reason?: string;
  responseData?: unknown;
}

export interface TrajectoryAssertion {
  urlIncludes?: string;
  textIncludes?: string;
  selectorExists?: string;
}

export interface TrajectoryStep {
  action: UiAction;
  assertion?: TrajectoryAssertion;
}

export interface Trajectory {
  id: string;
  site: string;
  intent: string;
  steps: TrajectoryStep[];
  createdAt: number;
  lastOkAt: number;
  failures: number;
}
