import {
  KernelFlowError,
  type BrowserProvider,
  type SessionHandle,
  type SubtaskMode,
} from "../types.js";
import { AuthMutex } from "./authMutex.js";
import { SubtaskPool, type SubtaskHandle } from "./subtaskPool.js";

export interface OpenProfileOptions {
  profileId: string;
  proxyCountry?: string;
  timeoutMinutes?: number;
}

export interface ProfileHandle {
  readonly profileId: string;
  readonly session: SessionHandle;
}

export interface CloseSubtaskOptions {
  flushProfile?: boolean;
}

export interface CloseProfileOptions {
  saveChanges?: boolean;
}

export class ProfileManager {
  private readonly provider: BrowserProvider;
  private readonly pool: SubtaskPool;
  readonly authMutex: AuthMutex;
  private readonly profiles = new Map<string, ProfileHandle>();
  private readonly opening = new Map<string, Promise<ProfileHandle>>();
  private readonly subtaskToProfile = new Map<string, string>();

  constructor(provider: BrowserProvider, authMutex = new AuthMutex()) {
    this.provider = provider;
    this.pool = new SubtaskPool(provider);
    this.authMutex = authMutex;
  }

  async openProfile(opts: OpenProfileOptions): Promise<ProfileHandle> {
    const existing = this.profiles.get(opts.profileId);
    if (existing) return existing;

    const inflight = this.opening.get(opts.profileId);
    if (inflight) return inflight;

    const promise = (async () => {
      const session = await this.provider.openSession({
        profileName: opts.profileId,
        proxyCountry: opts.proxyCountry,
        timeoutMinutes: opts.timeoutMinutes,
      });
      const handle: ProfileHandle = { profileId: opts.profileId, session };
      this.profiles.set(opts.profileId, handle);
      return handle;
    })().finally(() => {
      this.opening.delete(opts.profileId);
    });

    this.opening.set(opts.profileId, promise);
    return promise;
  }

  getProfile(profileId: string): ProfileHandle | undefined {
    return this.profiles.get(profileId);
  }

  async spawnSubtask(
    profileId: string,
    opts: { mode: SubtaskMode; visual?: boolean },
  ): Promise<SubtaskHandle> {
    const profile = this.profiles.get(profileId);
    if (!profile) {
      throw new KernelFlowError("PROFILE_NOT_FOUND", `Profile is not open: ${profileId}`);
    }
    const subtask = await this.pool.spawn(profile.session, opts);
    this.subtaskToProfile.set(subtask.id, profileId);
    return subtask;
  }

  getSubtask(subtaskId: string): SubtaskHandle | undefined {
    return this.pool.get(subtaskId);
  }

  getProfileIdForSubtask(subtaskId: string): string | undefined {
    return this.subtaskToProfile.get(subtaskId);
  }

  async closeSubtask(subtaskId: string, opts: CloseSubtaskOptions = {}): Promise<void> {
    const profileId = this.subtaskToProfile.get(subtaskId);
    this.subtaskToProfile.delete(subtaskId);
    await this.pool.close(subtaskId);

    if (opts.flushProfile && profileId) {
      await this.closeProfile(profileId, { saveChanges: true });
    }
  }

  async closeProfile(profileId: string, opts: CloseProfileOptions = {}): Promise<void> {
    const profile = this.profiles.get(profileId);
    if (!profile) return;
    this.profiles.delete(profileId);

    const remaining = this.pool.listBySession(profile.session.id);
    for (const sub of remaining) {
      this.subtaskToProfile.delete(sub.id);
      await this.pool.close(sub.id);
    }

    await this.provider.closeSession(profile.session, {
      saveChanges: opts.saveChanges ?? false,
    });
  }
}
