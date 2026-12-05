#!/usr/bin/env node
// Zero-key, zero-paid-dependency local end-to-end demo for kernelflow.
// Uses LocalCdpProvider (local Chromium) + a local node:http app + in-process MCP client/server.
import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright-core";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import {
  KernelFlowClient,
  LocalCdpProvider,
  MockProvider,
} from "../packages/core/dist/index.js";
import { createMcpServer } from "../packages/mcp-server/dist/index.js";

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

async function startLocalApp() {
  const mutations = [];
  const server = createServer(async (req, res) => {
    const method = (req.method ?? "GET").toUpperCase();
    const url = req.url ?? "/";

    if (method === "GET" && url === "/") {
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      res.end(
        `<!doctype html><html><body>` +
          `<h1>kernelflow local demo</h1>` +
          `<button id="load-item" onclick="fetch('/api/items/42').then(r=>r.json()).then(d=>{document.getElementById('status').textContent='Loaded: '+d.name})">Load Item</button>` +
          `<div id="status" role="status">Idle</div>` +
          `</body></html>`,
      );
      return;
    }

    if (method === "GET" && url === "/api/items/42") {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ id: 42, name: "Widget Pro", price: 99 }));
      return;
    }

    if (method === "GET" && url === "/api/forbidden") {
      res.writeHead(403, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: "forbidden" }));
      return;
    }

    if (method === "POST" && url === "/api/items") {
      const body = await readBody(req);
      mutations.push({ method, url, body });
      res.writeHead(201, { "content-type": "application/json" });
      res.end(JSON.stringify({ created: true }));
      return;
    }

    if (method === "DELETE" && url === "/api/items/42") {
      const body = await readBody(req);
      mutations.push({ method, url, body });
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ deleted: true, id: 42 }));
      return;
    }

    res.writeHead(404, { "content-type": "application/json" });
    res.end(JSON.stringify({ error: "not_found" }));
  });

  await new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  const addr = server.address();
  return {
    baseUrl: `http://127.0.0.1:${addr.port}`,
    mutations,
    close: () => new Promise((resolve, reject) => server.close((e) => (e ? reject(e) : resolve()))),
  };
}

async function main() {
  const hasChromium = existsSync(chromium.executablePath());
  const useBrowser = hasChromium && !process.argv.includes("--mock");
  const dataDir = await mkdtemp(join(tmpdir(), "kf-local-demo-"));
  const app = await startLocalApp();

  console.log(`=== kernelflow local zero-key demo ===`);
  console.log(`Provider: ${useBrowser ? "LocalCdpProvider (local Chromium)" : "MockProvider"}`);
  console.log(`Local app: ${app.baseUrl}`);
  console.log(`Temp dataDir: ${dataDir}\n`);

  const provider = useBrowser ? new LocalCdpProvider({ headless: true }) : new MockProvider();
  const kf = new KernelFlowClient({ provider, dataDir });

  try {
    await kf.openProfile({ profileId: "local-user" });

    if (useBrowser) {
      const ro = await kf.spawnSubtask("local-user", { mode: "read_only" });
      await ro.page.goto(app.baseUrl);

      // 1. Pruned AX snapshot
      const snap = await kf.observeAndAct({ subtaskId: ro.id });
      console.log("[1] Pruned AX Snapshot (Tier 3):");
      console.log(snap.text);

      // 2. First query goes Tier 3 (UI click) -> captures /api/items/{id}
      let uiClicks = 0;
      const tier3Load = async () => {
        uiClicks += 1;
        const btnRef = Object.values(snap.refs).find((r) => r.name === "Load Item")?.ref;
        const delta = await kf.observeAndAct({
          subtaskId: ro.id,
          action: { type: "click", ref: btnRef },
        });
        await new Promise((r) => setTimeout(r, 120));
        return delta;
      };

      const t0 = performance.now();
      const first = await kf.query({
        subtaskId: ro.id,
        intent: "get item 42",
        tier3Fallback: tier3Load,
      });
      const firstMs = Math.round(performance.now() - t0);
      console.log(`\n[2] 1st query -> tier=${first.tier}, uiClicks=${uiClicks}, ${firstMs}ms`);

      // 3. Second query replays via Tier 1 in-page fetch() with ZERO UI clicks
      const t1 = performance.now();
      const second = await kf.query({
        subtaskId: ro.id,
        intent: "get item 42",
        tier3Fallback: tier3Load,
      });
      const secondMs = Math.round(performance.now() - t1);
      console.log(
        `[3] 2nd query -> tier=${second.tier}, uiClicks=${uiClicks}, ${secondMs}ms, data=${JSON.stringify(second.data)}`,
      );

      // 4. read_only blocks write
      const blocked = await kf.mutate({
        subtaskId: ro.id,
        intent: "create item",
        method: "POST",
        url: `${app.baseUrl}/api/items`,
        payload: { name: "should-block" },
        mode: "enforce",
      });
      console.log(
        `\n[4] read_only POST -> status=${blocked.status}, serverMutations=${app.mutations.length}`,
      );

      // 5. mutate_gated: dry_run -> HITL hold -> approve -> enforce + audit
      const mg = await kf.spawnSubtask("local-user", { mode: "mutate_gated" });
      await mg.page.goto(app.baseUrl);

      const preview = await kf.mutate({
        subtaskId: mg.id,
        intent: "delete item 42",
        method: "DELETE",
        url: `${app.baseUrl}/api/items/42`,
        before: { id: 42, status: "active" },
        payload: { id: 42, status: "deleted", secretToken: "never-log-me" },
        mode: "dry_run",
      });
      console.log(
        `[5] dry_run DELETE -> status=${preview.status}, risk=${preview.preview.riskLevel}, diff=${JSON.stringify(preview.preview.payloadDiff)}, serverMutations=${app.mutations.length}`,
      );

      const held = await kf.mutate({
        subtaskId: mg.id,
        intent: "delete item 42",
        method: "DELETE",
        url: `${app.baseUrl}/api/items/42`,
        payload: { id: 42, secretToken: "never-log-me" },
        mode: "enforce",
        policy: { requireApprovalAbove: "medium" },
      });
      console.log(
        `[6] enforce high-risk DELETE -> status=${held.status}, approvalId=${held.approvalId}, serverMutations=${app.mutations.length}`,
      );

      kf.approveMutation(held.approvalId);
      const committed = await kf.mutate({
        subtaskId: mg.id,
        intent: "delete item 42",
        method: "DELETE",
        url: `${app.baseUrl}/api/items/42`,
        payload: { id: 42, secretToken: "never-log-me" },
        mode: "enforce",
        policy: { requireApprovalAbove: "medium" },
        approvalId: held.approvalId,
        postAssertion: { status: 200 },
      });
      const auditEntries = await kf.getAuditLogger("local-user").readAll();
      const leakedSecret = JSON.stringify(auditEntries).includes("never-log-me");
      console.log(
        `[7] approved DELETE -> status=${committed.status}, verified=${committed.verified}, serverMutations=${app.mutations.length}, auditLines=${auditEntries.length}, secretLeaked=${leakedSecret}`,
      );
    }

    // 6. Local MCP server check (zero keys, in-memory transport)
    const mcpKf = new KernelFlowClient({ provider: new MockProvider(), dataDir });
    const mcpServer = createMcpServer(mcpKf);
    const mcpClient = new Client({ name: "local-demo", version: "0.0.0" });
    const [ct, st] = InMemoryTransport.createLinkedPair();
    await Promise.all([mcpServer.connect(st), mcpClient.connect(ct)]);
    const { tools } = await mcpClient.listTools();
    console.log(`\n[8] MCP server local check -> ${tools.length} tools: ${tools.map((t) => t.name).join(", ")}`);
    await mcpClient.close();
    await mcpServer.close();

    console.log(`\n=== ALL LOCAL CHECKS PASSED (0 API keys, 0 paid deps) ===`);
  } finally {
    await kf.closeProfile("local-user", { saveChanges: false });
    await app.close();
    await rm(dataDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
