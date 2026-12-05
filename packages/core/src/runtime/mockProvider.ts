import {
  KernelFlowError,
  type BrowserProvider,
  type InterceptedRequest,
  type NetworkResponseEvent,
  type OpenSessionOptions,
  type PageHandle,
  type RequestInterceptor,
  type ResponseListener,
  type SessionHandle,
} from "../types.js";

export interface SimulatedRequest {
  url: string;
  method: string;
  headers?: Record<string, string>;
  postData?: string | null;
  responseStatus?: number;
  responseHeaders?: Record<string, string>;
  responseBody?: string;
}

export interface SimulatedRequestResult {
  aborted: boolean;
  dispatched: boolean;
}

export class MockPageHandle implements PageHandle {
  readonly id: string;
  private currentUrl = "about:blank";
  private closed = false;
  private readonly interceptors = new Set<RequestInterceptor>();
  private readonly responseListeners = new Set<ResponseListener>();

  constructor(id: string) {
    this.id = id;
  }

  url(): string {
    return this.currentUrl;
  }

  async goto(url: string): Promise<void> {
    this.currentUrl = url;
  }

  async evaluate<T>(fn: string | ((arg?: unknown) => T | Promise<T>), arg?: unknown): Promise<T> {
    if (typeof fn === "function") {
      return await fn(arg);
    }
    throw new KernelFlowError(
      "PROVIDER_ERROR",
      "MockPageHandle does not evaluate raw string expressions",
    );
  }

  async addRequestInterceptor(interceptor: RequestInterceptor): Promise<() => Promise<void>> {
    this.interceptors.add(interceptor);
    return async () => {
      this.interceptors.delete(interceptor);
    };
  }

  onResponse(listener: ResponseListener): () => void {
    this.responseListeners.add(listener);
    return () => {
      this.responseListeners.delete(listener);
    };
  }

  async close(): Promise<void> {
    this.closed = true;
    this.interceptors.clear();
    this.responseListeners.clear();
  }

  isClosed(): boolean {
    return this.closed;
  }

  async simulateRequest(sim: SimulatedRequest): Promise<SimulatedRequestResult> {
    const req: InterceptedRequest = {
      url: sim.url,
      method: sim.method.toUpperCase(),
      headers: sim.headers ?? {},
      postData: sim.postData ?? null,
    };

    for (const interceptor of this.interceptors) {
      const decision = await interceptor(req);
      if (decision === "abort") {
        return { aborted: true, dispatched: false };
      }
    }

    const res: NetworkResponseEvent = {
      url: req.url,
      method: req.method,
      status: sim.responseStatus ?? 200,
      requestHeaders: req.headers,
      requestBody: req.postData,
      responseHeaders: sim.responseHeaders ?? { "content-type": "application/json" },
      body: async () => sim.responseBody ?? "{}",
    };

    for (const listener of this.responseListeners) {
      await listener(res);
    }

    return { aborted: false, dispatched: true };
  }
}

export class MockProvider implements BrowserProvider {
  private sessionSeq = 0;
  private pageSeq = 0;
  private readonly sessions = new Map<string, SessionHandle>();
  private readonly pages = new Map<string, MockPageHandle>();
  readonly closedSessions: Array<{ session: SessionHandle; saveChanges: boolean }> = [];

  async openSession(opts: OpenSessionOptions): Promise<SessionHandle> {
    const id = `mock-session-${++this.sessionSeq}`;
    const handle: SessionHandle = { id, profileName: opts.profileName };
    this.sessions.set(id, handle);
    return handle;
  }

  async newPage(session: SessionHandle): Promise<MockPageHandle> {
    if (!this.sessions.has(session.id)) {
      throw new KernelFlowError("PROVIDER_ERROR", `Session not open: ${session.id}`);
    }
    const id = `mock-page-${++this.pageSeq}`;
    const page = new MockPageHandle(id);
    this.pages.set(id, page);
    return page;
  }

  async closeSession(session: SessionHandle, opts: { saveChanges: boolean }): Promise<void> {
    this.sessions.delete(session.id);
    this.closedSessions.push({ session, saveChanges: opts.saveChanges });
  }

  getMockPage(pageId: string): MockPageHandle {
    const page = this.pages.get(pageId);
    if (!page) {
      throw new KernelFlowError("PROVIDER_ERROR", `Mock page not found: ${pageId}`);
    }
    return page;
  }
}
