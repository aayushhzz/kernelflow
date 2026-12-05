import { chromium, type Browser, type BrowserContext, type Page, type Route } from "playwright-core";
import {
  KernelFlowError,
  type BrowserProvider,
  type OpenSessionOptions,
  type PageHandle,
  type RequestInterceptor,
  type ResponseListener,
  type SessionHandle,
} from "../types.js";

export function wrapPlaywrightPage(page: Page, id: string): PageHandle {
  return {
    id,
    url: () => page.url(),
    goto: async (url: string) => {
      await page.goto(url);
    },
    evaluate: async <T>(fn: string | ((arg?: unknown) => T | Promise<T>), arg?: unknown): Promise<T> => {
      if (typeof fn === "string") {
        return (await page.evaluate(fn)) as T;
      }
      return (await page.evaluate(fn as (a: unknown) => T | Promise<T>, arg)) as T;
    },
    addRequestInterceptor: async (interceptor: RequestInterceptor) => {
      const handler = async (route: Route): Promise<void> => {
        const req = route.request();
        const decision = await interceptor({
          url: req.url(),
          method: req.method().toUpperCase(),
          headers: req.headers(),
          postData: req.postData(),
          resourceType: req.resourceType(),
        });
        if (decision === "abort") {
          await route.abort("blockedbyclient");
        } else {
          await route.fallback();
        }
      };
      await page.route("**/*", handler);
      return async () => {
        await page.unroute("**/*", handler);
      };
    },
    onResponse: (listener: ResponseListener) => {
      const handler = (response: import("playwright-core").Response) => {
        const req = response.request();
        void listener({
          url: response.url(),
          method: req.method().toUpperCase(),
          status: response.status(),
          requestHeaders: req.headers(),
          requestBody: req.postData(),
          responseHeaders: response.headers(),
          body: () => response.text(),
        });
      };
      page.on("response", handler);
      return () => {
        page.off("response", handler);
      };
    },
    close: async () => {
      await page.close();
    },
  };
}

export interface LocalCdpProviderOptions {
  headless?: boolean;
  executablePath?: string;
}

interface LocalSessionState {
  browser: Browser;
  context: BrowserContext;
}

export class LocalCdpProvider implements BrowserProvider {
  private readonly options: LocalCdpProviderOptions;
  private readonly sessions = new Map<string, LocalSessionState>();
  private sessionSeq = 0;
  private pageSeq = 0;

  constructor(options: LocalCdpProviderOptions = {}) {
    this.options = options;
  }

  async openSession(opts: OpenSessionOptions): Promise<SessionHandle> {
    const browser = await chromium.launch({
      headless: this.options.headless ?? true,
      executablePath: this.options.executablePath,
    });
    const context = await browser.newContext();
    const id = `local-cdp-${++this.sessionSeq}`;
    this.sessions.set(id, { browser, context });
    return { id, profileName: opts.profileName };
  }

  async newPage(session: SessionHandle): Promise<PageHandle> {
    const state = this.sessions.get(session.id);
    if (!state) {
      throw new KernelFlowError("PROVIDER_ERROR", `LocalCdp session not found: ${session.id}`);
    }
    const page = await state.context.newPage();
    return wrapPlaywrightPage(page, `local-page-${++this.pageSeq}`);
  }

  async closeSession(session: SessionHandle, _opts: { saveChanges: boolean }): Promise<void> {
    const state = this.sessions.get(session.id);
    if (!state) return;
    this.sessions.delete(session.id);
    await state.context.close();
    await state.browser.close();
  }
}
