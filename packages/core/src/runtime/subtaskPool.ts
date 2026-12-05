import { NetworkTap } from "../network/networkTap.js";
import { isGraphqlMutation } from "../network/normalizer.js";
import {
  KernelFlowError,
  type BrowserProvider,
  type InterceptedRequest,
  type PageHandle,
  type SessionHandle,
  type SubtaskMode,
} from "../types.js";

const MUTATING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

function isMutatingRequest(req: InterceptedRequest): boolean {
  if (MUTATING_METHODS.has(req.method.toUpperCase())) {
    return true;
  }
  if (req.postData && isGraphqlMutation(req.postData)) {
    return true;
  }
  try {
    const parsedUrl = new URL(req.url);
    const queryParam = parsedUrl.searchParams.get("query");
    if (queryParam && isGraphqlMutation(queryParam)) {
      return true;
    }
  } catch {
    // Ignore unparseable relative URLs
  }
  return false;
}

export interface SpawnSubtaskOptions {
  mode: SubtaskMode;
}

export interface SubtaskHandle {
  readonly id: string;
  readonly sessionId: string;
  readonly mode: SubtaskMode;
  readonly page: PageHandle;
  readonly tap: NetworkTap;
}

interface InternalSubtask extends SubtaskHandle {
  removeInterceptor?: () => Promise<void>;
}

export class SubtaskPool {
  private readonly provider: BrowserProvider;
  private readonly subtasks = new Map<string, InternalSubtask>();
  private seq = 0;

  constructor(provider: BrowserProvider) {
    this.provider = provider;
  }

  async spawn(session: SessionHandle, opts: SpawnSubtaskOptions): Promise<SubtaskHandle> {
    const page = await this.provider.newPage(session);
    let removeInterceptor: (() => Promise<void>) | undefined;

    if (opts.mode === "read_only") {
      removeInterceptor = await page.addRequestInterceptor((req) =>
        isMutatingRequest(req) ? "abort" : "continue",
      );
    }

    const tap = new NetworkTap(page);
    const id = `subtask-${++this.seq}`;
    const handle: InternalSubtask = {
      id,
      sessionId: session.id,
      mode: opts.mode,
      page,
      tap,
      removeInterceptor,
    };

    this.subtasks.set(id, handle);
    return handle;
  }

  get(subtaskId: string): SubtaskHandle | undefined {
    return this.subtasks.get(subtaskId);
  }

  listBySession(sessionId: string): SubtaskHandle[] {
    return [...this.subtasks.values()].filter((s) => s.sessionId === sessionId);
  }

  async close(subtaskId: string): Promise<void> {
    const handle = this.subtasks.get(subtaskId);
    if (!handle) {
      throw new KernelFlowError("SUBTASK_NOT_FOUND", `Subtask not found: ${subtaskId}`);
    }
    this.subtasks.delete(subtaskId);
    handle.tap.detach();
    if (handle.removeInterceptor) {
      await handle.removeInterceptor();
    }
    await handle.page.close();
  }
}
