import type { BrowserProvider } from "../types.js";
import { KernelProvider } from "./kernelClient.js";
import { LocalCdpProvider } from "./localCdpProvider.js";
import { MockProvider } from "./mockProvider.js";

export type ProviderKind = "auto" | "kernel" | "local" | "mock";

export interface CreateProviderOptions {
  kind?: ProviderKind;
  apiKey?: string;
  headless?: boolean;
  executablePath?: string;
}

export function createProvider(opts: CreateProviderOptions = {}): BrowserProvider {
  const kind = opts.kind ?? "auto";
  if (kind === "mock") return new MockProvider();
  if (kind === "local") {
    return new LocalCdpProvider({
      headless: opts.headless,
      executablePath: opts.executablePath,
    });
  }
  const apiKey = opts.apiKey ?? process.env["KERNEL_API_KEY"];
  if (kind === "kernel" || (kind === "auto" && Boolean(apiKey))) {
    return new KernelProvider({ apiKey, headless: opts.headless });
  }
  return new LocalCdpProvider({
    headless: opts.headless,
    executablePath: opts.executablePath,
  });
}
