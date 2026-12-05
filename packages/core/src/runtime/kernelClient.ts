import Kernel from "@onkernel/sdk";
import { chromium, type Browser } from "playwright-core";
import {
  KernelFlowError,
  type BrowserProvider,
  type OpenSessionOptions,
  type PageHandle,
  type SessionHandle,
} from "../types.js";
import { wrapPlaywrightPage } from "./localCdpProvider.js";

export interface KernelProviderOptions {
  apiKey?: string;
  headless?: boolean;
}

interface KernelSessionState {
  sessionId: string;
  profileName: string;
  cdpWsUrl: string;
  browser?: Browser;
}

export class KernelProvider implements BrowserProvider {
  private readonly client: Kernel;
  private readonly headless: boolean;
  private readonly sessions = new Map<string, KernelSessionState>();
  private pageSeq = 0;

  constructor(options: KernelProviderOptions = {}) {
    const apiKey = options.apiKey ?? process.env["KERNEL_API_KEY"];
    if (!apiKey) {
      throw new KernelFlowError(
        "PROVIDER_ERROR",
        "KERNEL_API_KEY is required to instantiate KernelProvider",
      );
    }
    this.client = new Kernel({ apiKey });
    this.headless = options.headless ?? true;
  }

  async openSession(opts: OpenSessionOptions): Promise<SessionHandle> {
    const browser = await this.client.browsers.create({
      profile: {
        name: opts.profileName,
        save_changes: true,
      },
      headless: this.headless,
      timeout_seconds: opts.timeoutMinutes ? opts.timeoutMinutes * 60 : undefined,
    });

    const state: KernelSessionState = {
      sessionId: browser.session_id,
      profileName: opts.profileName,
      cdpWsUrl: browser.cdp_ws_url,
    };
    this.sessions.set(browser.session_id, state);

    return {
      id: browser.session_id,
      profileName: opts.profileName,
      cdpWsUrl: browser.cdp_ws_url,
    };
  }

  async newPage(session: SessionHandle): Promise<PageHandle> {
    const state = this.sessions.get(session.id);
    if (!state) {
      throw new KernelFlowError("PROVIDER_ERROR", `Kernel session not found: ${session.id}`);
    }
    if (!state.browser) {
      state.browser = await chromium.connectOverCDP(state.cdpWsUrl);
    }
    const context = state.browser.contexts()[0] ?? (await state.browser.newContext());
    const page = await context.newPage();
    return wrapPlaywrightPage(page, `kernel-page-${++this.pageSeq}`);
  }

  async executePlaywright(
    session: SessionHandle,
    code: string,
    opts?: { executor?: string; timeoutSec?: number },
  ): Promise<unknown> {
    const res = await this.client.browsers.playwright.execute(session.id, {
      code,
      executor: opts?.executor,
      timeout_sec: opts?.timeoutSec,
    });
    if (!res.success) {
      throw new KernelFlowError("PROVIDER_ERROR", res.error ?? "Kernel playwright.execute failed");
    }
    return res.result;
  }

  async closeSession(session: SessionHandle, opts: { saveChanges: boolean }): Promise<void> {
    const state = this.sessions.get(session.id);
    if (!state) return;
    this.sessions.delete(session.id);

    if (state.browser) {
      await state.browser.close();
    }
    if (opts.saveChanges) {
      await this.client.browsers.saveProfile(state.sessionId, { name: state.profileName });
    }
    await this.client.browsers.deleteByID(state.sessionId);
  }
}
