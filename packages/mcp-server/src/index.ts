#!/usr/bin/env node
import { createServer, type Server as HttpServer } from "node:http";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { KernelFlowClient } from "@kernelflow/core";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { MCP_TOOL_SPECS, dispatchToolCall } from "./tools.js";

export { MCP_TOOL_SPECS, dispatchToolCall } from "./tools.js";

export function createMcpServer(client = new KernelFlowClient()): Server {
  const server = new Server(
    { name: "kernelflow", version: "0.0.0" },
    { capabilities: { tools: {} } },
  );

  server.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools: MCP_TOOL_SPECS,
  }));

  server.setRequestHandler(CallToolRequestSchema, async (request) => {
    const result = await dispatchToolCall(client, request.params.name, request.params.arguments);
    return {
      content: result.content,
      isError: result.isError,
    };
  });

  return server;
}

export async function startStdioServer(client = new KernelFlowClient()): Promise<Server> {
  const server = createMcpServer(client);
  const transport = new StdioServerTransport();
  await server.connect(transport);
  return server;
}

export async function startHttpServer(
  client = new KernelFlowClient(),
  port = 3000,
): Promise<HttpServer> {
  const httpServer = createServer(async (req, res) => {
    const server = createMcpServer(client);
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
    await server.connect(transport);
    await transport.handleRequest(req, res);
  });

  await new Promise<void>((resolveListen) => {
    httpServer.listen(port, "127.0.0.1", () => resolveListen());
  });
  return httpServer;
}

const isEntrypoint =
  process.argv[1] !== undefined &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isEntrypoint) {
  const useHttp = process.argv.includes("--http");
  const portIdx = process.argv.indexOf("--port");
  const port = portIdx !== -1 ? Number(process.argv[portIdx + 1] ?? 3000) : 3000;
  if (useHttp) {
    void startHttpServer(new KernelFlowClient(), port);
  } else {
    void startStdioServer(new KernelFlowClient());
  }
}
