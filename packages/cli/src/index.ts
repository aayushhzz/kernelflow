#!/usr/bin/env node
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  AuditLogger,
  EndpointRegistry,
  KernelFlowClient,
  MockProvider,
} from "@kernelflow/core";

export type ParsedCommand =
  | {
      ok: true;
      command: "profile:create";
      profile: string;
      kernelProfile: string;
      dataDir: string;
    }
  | {
      ok: true;
      command: "endpoints:list";
      profile: string;
      dataDir: string;
    }
  | {
      ok: true;
      command: "mutate";
      subtask: string;
      intent: string;
      payloadPath: string;
      dryRun: boolean;
      method: string;
      url: string;
      profile: string;
      dataDir: string;
    }
  | {
      ok: true;
      command: "audit:tail";
      profile: string;
      limit: number;
      dataDir: string;
    }
  | {
      ok: true;
      command: "bench";
      args: string[];
    }
  | {
      ok: false;
      error: string;
    };

function defaultDataDir(): string {
  return process.env["KERNELFLOW_DATA_DIR"] ?? join(homedir(), ".kernelflow");
}

function readFlag(args: string[], flag: string): string | undefined {
  const idx = args.indexOf(flag);
  if (idx === -1 || idx + 1 >= args.length) return undefined;
  return args[idx + 1];
}

export function parseCliArgs(argv: string[]): ParsedCommand {
  const [cmd, sub, ...rest] = argv;
  if (!cmd) {
    return { ok: false, error: "Missing command. Expected: profile, endpoints, mutate, audit, bench" };
  }

  const dataDir = readFlag(argv, "--data-dir") ?? defaultDataDir();

  if (cmd === "profile" && sub === "create") {
    const profile = readFlag(rest, "--profile");
    const kernelProfile = readFlag(rest, "--kernel-profile") ?? profile;
    if (!profile || !kernelProfile) {
      return { ok: false, error: "profile create requires --profile <id>" };
    }
    return { ok: true, command: "profile:create", profile, kernelProfile, dataDir };
  }

  if (cmd === "endpoints" && sub === "list") {
    const profile = readFlag(rest, "--profile");
    if (!profile) {
      return { ok: false, error: "endpoints list requires --profile <id>" };
    }
    return { ok: true, command: "endpoints:list", profile, dataDir };
  }

  if (cmd === "mutate") {
    const tail = argv.slice(1);
    const subtask = readFlag(tail, "--subtask");
    const intent = readFlag(tail, "--intent");
    const payloadPath = readFlag(tail, "--payload");
    const dryRun = tail.includes("--dry-run");
    const method = (readFlag(tail, "--method") ?? "POST").toUpperCase();
    const url = readFlag(tail, "--url") ?? "https://mock.local/api/mutate";
    const profile = readFlag(tail, "--profile") ?? "cli-default";
    if (!subtask || !intent || !payloadPath) {
      return {
        ok: false,
        error: "mutate requires --subtask <id> --intent <text> --payload <file.json>",
      };
    }
    return {
      ok: true,
      command: "mutate",
      subtask,
      intent,
      payloadPath,
      dryRun,
      method,
      url,
      profile,
      dataDir,
    };
  }

  if (cmd === "audit" && sub === "tail") {
    const profile = readFlag(rest, "--profile");
    const limitRaw = readFlag(rest, "--limit");
    const limit = limitRaw === undefined ? 20 : Number(limitRaw);
    if (!profile) {
      return { ok: false, error: "audit tail requires --profile <id>" };
    }
    if (!Number.isInteger(limit) || limit < 0) {
      return { ok: false, error: "audit tail --limit must be a non-negative integer" };
    }
    return { ok: true, command: "audit:tail", profile, limit, dataDir };
  }

  if (cmd === "bench") {
    return { ok: true, command: "bench", args: argv.slice(1) };
  }

  return { ok: false, error: `Unknown command: ${argv.join(" ")}` };
}

export interface RunCliIO {
  stdout?: (line: string) => void;
  stderr?: (line: string) => void;
}

export async function runCli(argv: string[], io: RunCliIO = {}): Promise<number> {
  const stdout = io.stdout ?? ((s: string) => console.log(s));
  const stderr = io.stderr ?? ((s: string) => console.error(s));

  const parsed = parseCliArgs(argv);
  if (!parsed.ok) {
    stderr(parsed.error);
    return 1;
  }

  switch (parsed.command) {
    case "profile:create": {
      const profileDir = join(parsed.dataDir, parsed.profile);
      await mkdir(profileDir, { recursive: true });
      const meta = {
        profileId: parsed.profile,
        kernelProfile: parsed.kernelProfile,
        createdAt: new Date().toISOString(),
      };
      await writeFile(join(profileDir, "profile.json"), JSON.stringify(meta, null, 2), "utf8");
      stdout(JSON.stringify(meta, null, 2));
      return 0;
    }

    case "endpoints:list": {
      const reg = new EndpointRegistry({ dataDir: parsed.dataDir, profileId: parsed.profile });
      await reg.load();
      stdout(JSON.stringify(reg.list(), null, 2));
      return 0;
    }

    case "mutate": {
      const rawPayload = await readFile(parsed.payloadPath, "utf8");
      const payload = JSON.parse(rawPayload) as unknown;

      const client = new KernelFlowClient({
        provider: new MockProvider(),
        dataDir: parsed.dataDir,
      });
      await client.openProfile({ profileId: parsed.profile });
      const sub = await client.spawnSubtask(parsed.profile, { mode: "mutate_gated" });
      try {
        const res = await client.mutate({
          subtaskId: sub.id,
          intent: parsed.intent,
          method: parsed.method,
          url: parsed.url,
          payload,
          mode: parsed.dryRun ? "dry_run" : "enforce",
        });
        stdout(JSON.stringify(res, null, 2));
        return res.status === "failed" || res.status === "blocked" ? 1 : 0;
      } finally {
        await client.closeProfile(parsed.profile, { saveChanges: false });
      }
    }

    case "audit:tail": {
      const logger = new AuditLogger({ dataDir: parsed.dataDir, profileId: parsed.profile });
      const entries = await logger.readAll();
      const tailed = parsed.limit === 0 ? [] : entries.slice(-parsed.limit);
      stdout(JSON.stringify(tailed, null, 2));
      return 0;
    }

    case "bench": {
      stdout(
        JSON.stringify({
          delegatedTo: "@kernelflow/benchmarks",
          args: parsed.args,
        }),
      );
      return 0;
    }
  }
}

const isEntrypoint =
  process.argv[1] !== undefined &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isEntrypoint) {
  void runCli(process.argv.slice(2)).then((code) => {
    process.exitCode = code;
  });
}
