import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { z } from "zod";
import type {
  RefId,
  Trajectory,
  TrajectoryAssertion,
  TrajectoryStep,
  UiAction,
} from "../types.js";

const RefIdSchema = z.string().regex(/^@e\d+$/) as z.ZodType<RefId>;

const UiActionSchema: z.ZodType<UiAction> = z.discriminatedUnion("type", [
  z.object({ type: z.literal("click"), ref: RefIdSchema }),
  z.object({ type: z.literal("fill"), ref: RefIdSchema, value: z.string() }),
  z.object({ type: z.literal("goto"), url: z.string() }),
]);

const TrajectoryAssertionSchema: z.ZodType<TrajectoryAssertion> = z.object({
  urlIncludes: z.string().optional(),
  textIncludes: z.string().optional(),
  selectorExists: z.string().optional(),
});

const TrajectoryStepSchema: z.ZodType<TrajectoryStep> = z.object({
  action: UiActionSchema,
  assertion: TrajectoryAssertionSchema.optional(),
});

const TrajectorySchema: z.ZodType<Trajectory> = z.object({
  id: z.string(),
  site: z.string(),
  intent: z.string(),
  steps: z.array(TrajectoryStepSchema),
  createdAt: z.number(),
  lastOkAt: z.number(),
  failures: z.number().int().nonnegative(),
});

const PersistedTrajectoriesSchema = z.object({
  profileId: z.string(),
  trajectories: z.array(TrajectorySchema),
});

export interface TrajectoryReplayExecutor {
  runAction(action: UiAction): Promise<void>;
  checkAssertion(assertion: TrajectoryAssertion): Promise<boolean>;
}

export interface TrajectoryReplayResult {
  ok: boolean;
  failedStep?: number;
  reason?: string;
}

export interface TrajectoryStoreOptions {
  dataDir: string;
  profileId: string;
}

function makeKey(site: string, intent: string): string {
  return `${site.trim().toLowerCase()}::${intent.trim().toLowerCase()}`;
}

export class TrajectoryStore {
  readonly profileId: string;
  readonly filePath: string;
  private readonly items = new Map<string, Trajectory>();
  private seq = 0;

  constructor(opts: TrajectoryStoreOptions) {
    this.profileId = opts.profileId;
    this.filePath = join(opts.dataDir, opts.profileId, "trajectories.json");
  }

  async load(): Promise<void> {
    if (!existsSync(this.filePath)) return;
    const raw = await readFile(this.filePath, "utf8");
    const parsed = PersistedTrajectoriesSchema.parse(JSON.parse(raw));
    this.items.clear();
    for (const traj of parsed.trajectories) {
      this.items.set(makeKey(traj.site, traj.intent), traj);
    }
  }

  async save(): Promise<void> {
    await mkdir(dirname(this.filePath), { recursive: true });
    const payload = {
      profileId: this.profileId,
      trajectories: [...this.items.values()],
    };
    await writeFile(this.filePath, JSON.stringify(payload, null, 2), "utf8");
  }

  record(opts: { site: string; intent: string; steps: TrajectoryStep[] }): Trajectory {
    const key = makeKey(opts.site, opts.intent);
    const now = Date.now();
    const existing = this.items.get(key);
    const traj: Trajectory = {
      id: existing?.id ?? `traj-${++this.seq}-${now}`,
      site: opts.site.trim().toLowerCase(),
      intent: opts.intent.trim().toLowerCase(),
      steps: opts.steps,
      createdAt: existing?.createdAt ?? now,
      lastOkAt: now,
      failures: existing?.failures ?? 0,
    };
    this.items.set(key, traj);
    return traj;
  }

  match(site: string, intent: string): Trajectory | null {
    return this.items.get(makeKey(site, intent)) ?? null;
  }

  list(): Trajectory[] {
    return [...this.items.values()];
  }

  async replay(
    trajectory: Trajectory,
    executor: TrajectoryReplayExecutor,
  ): Promise<TrajectoryReplayResult> {
    for (let i = 0; i < trajectory.steps.length; i++) {
      const step = trajectory.steps[i]!;
      try {
        await executor.runAction(step.action);
      } catch (err) {
        trajectory.failures += 1;
        return {
          ok: false,
          failedStep: i,
          reason: err instanceof Error ? err.message : String(err),
        };
      }
      if (step.assertion) {
        const passed = await executor.checkAssertion(step.assertion);
        if (!passed) {
          trajectory.failures += 1;
          return {
            ok: false,
            failedStep: i,
            reason: `assertion_failed_at_step_${i}`,
          };
        }
      }
    }

    trajectory.lastOkAt = Date.now();
    return { ok: true };
  }
}
