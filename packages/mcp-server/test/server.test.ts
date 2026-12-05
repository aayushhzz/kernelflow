import { createServer, type Server as HttpServer } from "node:http";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { KernelFlowClient, MockProvider } from "@kernelflow/core";
import { createMcpServer } from "../src/index.js";

describe("kernelflow MCP server", () => {
  let httpServer: HttpServer;
  let baseUrl: string;
  let deletesReceived = 0;
  const dirs: string[] = [];

  beforeAll(async () => {
    httpServer = createServer((req, res) => {
      if (req.method === "DELETE") {
        deletesReceived += 1;
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ deleted: true }));
        return;
      }
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ ok: true }));
    });
    await new Promise<void>((resolve) => httpServer.listen(0, "127.0.0.1", () => resolve()));
    const addr = httpServer.address();
    if (!addr || typeof addr === "string") throw new Error("bind failed");
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve, reject) =>
      httpServer.close((err) => (err ? reject(err) : resolve())),
    );
  });

  afterEach(async () => {
    deletesReceived = 0;
    while (dirs.length) {
      await rm(dirs.pop()!, { recursive: true, force: true });
    }
  });

  async function setupPair() {
    const dataDir = await mkdtemp(join(tmpdir(), "kf-mcp-"));
    dirs.push(dataDir);
    const kf = new KernelFlowClient({ provider: new MockProvider(), dataDir });
    const server = createMcpServer(kf);
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    const mcpClient = new Client({ name: "test-client", version: "0.0.0" });
    await Promise.all([server.connect(serverTransport), mcpClient.connect(clientTransport)]);
    return { kf, server, mcpClient };
  }

  it("lists six tools", async () => {
    const { mcpClient, server } = await setupPair();
    try {
      const { tools } = await mcpClient.listTools();
      const names = tools.map((t) => t.name).sort();
      expect(names).toEqual([
        "approve_mutation",
        "close_subtask",
        "mutate",
        "observe",
        "query",
        "spawn_subtask",
      ]);
      for (const tool of tools) {
        expect(tool.inputSchema.type).toBe("object");
        expect(tool.inputSchema.properties).toBeDefined();
      }
    } finally {
      await mcpClient.close();
      await server.close();
    }
  });

  it("rejects invalid input", async () => {
    const { mcpClient, server } = await setupPair();
    try {
      const result = await mcpClient.callTool({
        name: "spawn_subtask",
        arguments: { profileId: "", mode: "invalid_mode" },
      });
      expect(result.isError).toBe(true);
    } finally {
      await mcpClient.close();
      await server.close();
    }
  });

  it("mutate dry_run and approve", async () => {
    const { mcpClient, server } = await setupPair();
    try {
      const spawnRes = await mcpClient.callTool({
        name: "spawn_subtask",
        arguments: { profileId: "mcp-prof", mode: "mutate_gated" },
      });
      expect(spawnRes.isError).not.toBe(true);
      const { subtaskId } = JSON.parse(
        (spawnRes.content as Array<{ type: string; text: string }>)[0]!.text,
      ) as { subtaskId: string };

      // dry_run returns preview with zero server mutations
      const dryRes = await mcpClient.callTool({
        name: "mutate",
        arguments: {
          subtaskId,
          intent: "delete item",
          method: "DELETE",
          url: `${baseUrl}/api/items/42`,
          before: { id: 42 },
          payload: { id: 42, deleted: true },
          mode: "dry_run",
        },
      });
      const dryJson = JSON.parse(
        (dryRes.content as Array<{ type: string; text: string }>)[0]!.text,
      ) as { status: string; preview: { riskLevel: string; payloadDiff: unknown[] } };
      expect(dryJson.status).toBe("previewed");
      expect(dryJson.preview.riskLevel).toBe("high");
      expect(dryJson.preview.payloadDiff.length).toBeGreaterThan(0);
      expect(deletesReceived).toBe(0);

      // enforce with requireApprovalAbove holds for approval
      const heldRes = await mcpClient.callTool({
        name: "mutate",
        arguments: {
          subtaskId,
          intent: "delete item",
          method: "DELETE",
          url: `${baseUrl}/api/items/42`,
          payload: { id: 42 },
          mode: "enforce",
          policy: { requireApprovalAbove: "medium" },
        },
      });
      const heldJson = JSON.parse(
        (heldRes.content as Array<{ type: string; text: string }>)[0]!.text,
      ) as { status: string; approvalId: string };
      expect(heldJson.status).toBe("held_for_approval");
      expect(heldJson.approvalId).toBeDefined();
      expect(deletesReceived).toBe(0);

      // approve_mutation unlocks the held mutation
      const approveRes = await mcpClient.callTool({
        name: "approve_mutation",
        arguments: { approvalId: heldJson.approvalId },
      });
      expect(approveRes.isError).not.toBe(true);

      // re-running mutate with approvalId commits
      const commitRes = await mcpClient.callTool({
        name: "mutate",
        arguments: {
          subtaskId,
          intent: "delete item",
          method: "DELETE",
          url: `${baseUrl}/api/items/42`,
          payload: { id: 42 },
          mode: "enforce",
          policy: { requireApprovalAbove: "medium" },
          approvalId: heldJson.approvalId,
          postAssertion: { status: 200 },
        },
      });
      const commitJson = JSON.parse(
        (commitRes.content as Array<{ type: string; text: string }>)[0]!.text,
      ) as { status: string; verified: boolean };
      expect(commitJson.status).toBe("committed");
      expect(commitJson.verified).toBe(true);
      expect(deletesReceived).toBe(1);

      await mcpClient.callTool({
        name: "close_subtask",
        arguments: { subtaskId, flushProfile: true },
      });
    } finally {
      await mcpClient.close();
      await server.close();
    }
  });
});
