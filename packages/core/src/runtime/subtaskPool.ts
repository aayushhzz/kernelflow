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
const BLOCKED_RESOURCE_TYPES = new Set(["image", "font", "media"]);
const BLOCKED_EXTENSIONS = /\.(?:png|jpe?g|gif|webp|svg|ico|bmp|avif|woff2?|ttf|otf|eot|mp4|webm|mp3|ogg|wav)(?:\?|$)/i;
const KNOWN_AD_HOSTS = [
  "doubleclick.net",
  "googlesyndication.com",
  "google-analytics.com",
  "adservice.google.com",
  "ads.twitter.com",
  "googletagmanager.com",
];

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

export function isBlockedResource(req: InterceptedRequest): boolean {
  if (req.resourceType && BLOCKED_RESOURCE_TYPES.has(req.resourceType.toLowerCase())) {
    return true;
  }
  try {
    const parsed = new URL(req.url);
    if (BLOCKED_EXTENSIONS.test(parsed.pathname)) {
      return true;
    }
    const host = parsed.hostname.toLowerCase();
    if (KNOWN_AD_HOSTS.some((ad) => host === ad || host.endsWith(`.${ad}`))) {
      return true;
    }
  } catch {
    if (BLOCKED_EXTENSIONS.test(req.url)) return true;
  }
  return false;
}

export interface SpawnSubtaskOptions {
  mode: SubtaskMode;
  visual?: boolean;
}

export interface SubtaskHandle {
  readonly id: string;
  readonly sessionId: string;
  readonly mode: SubtaskMode;
  readonly visual: boolean;
  readonly page: PageHandle;
  readonly tap: NetworkTap;
}

interface InternalSubtask extends SubtaskHandle {
  removeInterceptors: Array<() => Promise<void>>;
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
    const visual = opts.visual ?? false;
    const removeInterceptors: Array<() => Promise<void>> = [];

    if (!visual) {
      const removeResBlock = await page.addRequestInterceptor((req) =>
        isBlockedResource(req) ? "abort" : "continue",
      );
      removeInterceptors.push(removeResBlock);
    }

    if (opts.mode === "read_only") {
      const removeReadOnly = await page.addRequestInterceptor((req) =>
        isMutatingRequest(req) ? "abort" : "continue",
      );
      removeInterceptors.push(removeReadOnly);
    }

    const tap = new NetworkTap(page);
    const id = `subtask-${++this.seq}`;
    const handle: InternalSubtask = {
      id,
      sessionId: session.id,
      mode: opts.mode,
      visual,
      page,
      tap,
      removeInterceptors,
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
    for (const remove of handle.removeInterceptors) {
      await remove();
    }
    await handle.page.close();
  }
}
