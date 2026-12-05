export {
  CapturedExchangeSchema,
  KernelFlowError,
  StaleRefError,
  type AxNode,
  type BrowserProvider,
  type CapturedExchange,
  type Delta,
  type EndpointEntry,
  type ExecutionTier,
  type FieldDiff,
  type InterceptedRequest,
  type JsonSchemaLike,
  type JsonSchemaType,
  type KernelFlowErrorCode,
  type MutationMode,
  type MutationPreview,
  type MutationResult,
  type MutationStatus,
  type NetworkResponseEvent,
  type OpenSessionOptions,
  type PageHandle,
  type Policy,
  type PostAssertion,
  type RefId,
  type RefTarget,
  type RequestInterceptor,
  type RequestRouteDecision,
  type ResponseListener,
  type RiskLevel,
  type SessionHandle,
  type Snapshot,
  type SubtaskMode,
  type Trajectory,
  type TrajectoryAssertion,
  type TrajectoryStep,
  type UiAction,
} from "./types.js";

export {
  KernelFlowClient,
  type KernelFlowClientOptions,
  type MutateInput,
  type ObserveAndActInput,
  type QueryInput,
} from "./client.js";

export { AuthMutex } from "./runtime/authMutex.js";
export { KernelProvider, type KernelProviderOptions } from "./runtime/kernelClient.js";
export {
  LocalCdpProvider,
  wrapPlaywrightPage,
  type LocalCdpProviderOptions,
} from "./runtime/localCdpProvider.js";
export {
  MockPageHandle,
  MockProvider,
  type SimulatedRequest,
  type SimulatedRequestResult,
} from "./runtime/mockProvider.js";
export {
  ProfileManager,
  type CloseProfileOptions,
  type CloseSubtaskOptions,
  type OpenProfileOptions,
  type ProfileHandle,
} from "./runtime/profileManager.js";
export {
  createProvider,
  type CreateProviderOptions,
  type ProviderKind,
} from "./runtime/provider.js";
export {
  SubtaskPool,
  isBlockedResource,
  type SpawnSubtaskOptions,
  type SubtaskHandle,
} from "./runtime/subtaskPool.js";

export {
  EndpointRegistry,
  buildEndpointKey,
  inferSchema,
  validateAgainstSchema,
  type EndpointRegistryOptions,
} from "./network/endpointRegistry.js";
export {
  NetworkTap,
  isRedactedHeader,
  redactHeaders,
} from "./network/networkTap.js";
export {
  graphqlOperation,
  isGraphqlMutation,
  normalizePath,
} from "./network/normalizer.js";

export { ArtifactStore } from "./snapshot/artifactStore.js";
export {
  buildPrunedSnapshot,
  captureDomAxTree,
  formatRefLine,
  resolveRefWithRecovery,
  type ResolveRefOptions,
} from "./snapshot/axSnapshot.js";
export { diffSnapshots } from "./snapshot/deltaDiff.js";

export { FallbackHealer, type EscalationRecord } from "./router/fallbackHealer.js";
export {
  ThreeTierRouter,
  type QueryResult,
  type RouterQueryInput,
} from "./router/threeTierRouter.js";
export {
  TrajectoryStore,
  type TrajectoryReplayExecutor,
  type TrajectoryReplayResult,
  type TrajectoryStoreOptions,
} from "./router/trajectoryStore.js";

export {
  AuditLogger,
  redactSensitiveFields,
  type AuditEntry,
  type AuditLoggerOptions,
} from "./mutation/auditLogger.js";
export {
  buildMutationPreview,
  classifyRisk,
  computePayloadDiff,
} from "./mutation/diffPreview.js";
export { MutationGate, type ExecuteMutationInput } from "./mutation/mutationGate.js";
export {
  PolicyEngine,
  type ApprovalRecord,
  type PolicyEvaluationResult,
} from "./mutation/policyEngine.js";
