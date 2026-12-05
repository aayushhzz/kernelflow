import { z } from "zod";

export type SubtaskMode = "read_only" | "mutate_gated";
export type ExecutionTier = "tier1_api_fetch" | "tier2_trajectory" | "tier3_semantic_ui";

export type KernelFlowErrorCode =
  | "AUTH_REFRESH_FAILED"
  | "MUTATION_BLOCKED"
  | "PROFILE_NOT_FOUND"
  | "SUBTASK_NOT_FOUND"
  | "PROVIDER_ERROR"
  | "INVALID_INPUT";

export class KernelFlowError extends Error {
  readonly code: KernelFlowErrorCode;

  constructor(code: KernelFlowErrorCode, message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = "KernelFlowError";
    this.code = code;
  }
}

export interface InterceptedRequest {
  url: string;
  method: string;
  headers: Record<string, string>;
  postData: string | null;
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
  urlTemplate: z.string(),
  gqlOperation: z.string().nullable(),
  status: z.number().int(),
  requestBody: z.unknown(),
  responseJson: z.unknown(),
  ts: z.number(),
});

export interface CapturedExchange {
  method: string;
  urlTemplate: string;
  gqlOperation: string | null;
  status: number;
  requestBody: unknown;
  responseJson: unknown;
  ts: number;
}
