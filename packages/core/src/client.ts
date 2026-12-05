import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ZodTypeAny } from "zod";
import { EndpointRegistry } from "./network/endpointRegistry.js";
import { ThreeTierRouter, type QueryResult } from "./router/threeTierRouter.js";
import {
  ProfileManager,
  type CloseProfileOptions,
  type CloseSubtaskOptions,
  type OpenProfileOptions,
  type ProfileHandle,
} from "./runtime/profileManager.js";
import { createProvider } from "./runtime/provider.js";
import type { SubtaskHandle } from "./runtime/subtaskPool.js";
import { ArtifactStore } from "./snapshot/artifactStore.js";
import {
  buildPrunedSnapshot,
  captureDomAxTree,
  resolveRefWithRecovery,
} from "./snapshot/axSnapshot.js";
import { diffSnapshots } from "./snapshot/deltaDiff.js";
import {
  KernelFlowError,
  type BrowserProvider,
  type Delta,
  type Snapshot,
  type SubtaskMode,
  type UiAction,
} from "./types.js";

export interface KernelFlowClientOptions {
  provider?: BrowserProvider;
  dataDir?: string;
}

export interface QueryInput {
  subtaskId: string;
  intent: string;
  params?: Record<string, unknown>;
  schema?: ZodTypeAny;
  tier3Fallback?: () => Promise<unknown>;
  onAuthRefresh?: () => Promise<void>;
}

export interface ObserveAndActInput {
  subtaskId: string;
  goal?: string;
  action?: UiAction;
}

export class KernelFlowClient {
  readonly manager: ProfileManager;
  readonly artifacts: ArtifactStore;
  readonly router: ThreeTierRouter;
  private readonly dataDir: string;
  private readonly registries = new Map<string, EndpointRegistry>();
  private readonly lastSnapshots = new Map<string, Snapshot>();

  constructor(opts: KernelFlowClientOptions = {}) {
    const provider = opts.provider ?? createProvider();
    this.manager = new ProfileManager(provider);
    this.artifacts = new ArtifactStore();
    this.router = new ThreeTierRouter(this.manager.authMutex);
    this.dataDir = opts.dataDir ?? join(tmpdir(), "kernelflow-data");
  }

  async openProfile(opts: OpenProfileOptions): Promise<ProfileHandle> {
    await this.getRegistry(opts.profileId);
    return this.manager.openProfile(opts);
  }

  async spawnSubtask(
    profileId: string,
    opts: { mode: SubtaskMode; visual?: boolean },
  ): Promise<SubtaskHandle> {
    return this.manager.spawnSubtask(profileId, opts);
  }

  async closeSubtask(subtaskId: string, opts?: CloseSubtaskOptions): Promise<void> {
    this.lastSnapshots.delete(subtaskId);
    await this.manager.closeSubtask(subtaskId, opts);
  }

  async closeProfile(profileId: string, opts?: CloseProfileOptions): Promise<void> {
    await this.manager.closeProfile(profileId, opts);
  }

  async getRegistry(profileId: string): Promise<EndpointRegistry> {
    let reg = this.registries.get(profileId);
    if (!reg) {
      reg = new EndpointRegistry({ dataDir: this.dataDir, profileId });
      await reg.load();
      this.registries.set(profileId, reg);
    }
    return reg;
  }

  async query(input: QueryInput): Promise<QueryResult> {
    const subtask = this.manager.getSubtask(input.subtaskId);
    const profileId = this.manager.getProfileIdForSubtask(input.subtaskId);
    if (!subtask || !profileId) {
      throw new KernelFlowError("SUBTASK_NOT_FOUND", `Subtask not found: ${input.subtaskId}`);
    }
    const registry = await this.getRegistry(profileId);
    const tier3Fallback =
      input.tier3Fallback ??
      (async () => {
        return this.observeAndAct({ subtaskId: input.subtaskId, goal: input.intent });
      });

    return this.router.query({
      subtask,
      profileId,
      registry,
      intent: input.intent,
      params: input.params,
      schema: input.schema,
      tier3Fallback,
      onAuthRefresh: input.onAuthRefresh,
    });
  }

  async observeAndAct(input: ObserveAndActInput): Promise<Snapshot | Delta> {
    const subtask = this.manager.getSubtask(input.subtaskId);
    if (!subtask) {
      throw new KernelFlowError("SUBTASK_NOT_FOUND", `Subtask not found: ${input.subtaskId}`);
    }

    const takeSnapshot = async (): Promise<Snapshot> => {
      const tree = await captureDomAxTree(subtask.page);
      return buildPrunedSnapshot(tree, this.artifacts);
    };

    const prev = this.lastSnapshots.get(input.subtaskId);

    if (!input.action) {
      const snap = await takeSnapshot();
      this.lastSnapshots.set(input.subtaskId, snap);
      return prev ? diffSnapshots(prev, snap) : snap;
    }

    if (input.action.type === "goto") {
      await subtask.page.goto(input.action.url);
      const snap = await takeSnapshot();
      this.lastSnapshots.set(input.subtaskId, snap);
      return prev ? diffSnapshots(prev, snap) : snap;
    }

    const baseSnap = prev ?? (await takeSnapshot());
    const resolved = await resolveRefWithRecovery({
      ref: input.action.ref,
      currentSnapshot: baseSnap,
      resnapshot: takeSnapshot,
      checkPresent: async (target) => {
        if (!target.selector) return false;
        return subtask.page.evaluate<boolean>((sel) => {
          return document.querySelector(sel as string) !== null;
        }, target.selector);
      },
    });

    const selector = resolved.target.selector;
    if (selector) {
      if (input.action.type === "click") {
        await subtask.page.evaluate((sel) => {
          const el = document.querySelector(sel as string) as HTMLElement | null;
          el?.click();
        }, selector);
      } else if (input.action.type === "fill") {
        const value = input.action.value;
        await subtask.page.evaluate(
          (args) => {
            const { sel, val } = args as { sel: string; val: string };
            const el = document.querySelector(sel) as HTMLInputElement | null;
            if (el) {
              el.value = val;
              el.dispatchEvent(new Event("input", { bubbles: true }));
              el.dispatchEvent(new Event("change", { bubbles: true }));
            }
          },
          { sel: selector, val: value },
        );
      }
    }

    const nextSnap = await takeSnapshot();
    this.lastSnapshots.set(input.subtaskId, nextSnap);
    return diffSnapshots(resolved.snapshot, nextSnap);
  }
}
