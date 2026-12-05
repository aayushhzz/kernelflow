import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";

export interface FixtureApp {
  readonly baseUrl: string;
  readonly receivedMutations: Array<{ method: string; url: string; body: string }>;
  close(): Promise<void>;
}

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

export async function startFixtureApp(): Promise<FixtureApp> {
  const receivedMutations: Array<{ method: string; url: string; body: string }> = [];

  const server: Server = createServer(async (req: IncomingMessage, res: ServerResponse) => {
    const method = (req.method ?? "GET").toUpperCase();
    const url = req.url ?? "/";

    if (method === "GET" && url === "/") {
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      res.end(
        `<!doctype html><html><body>` +
          `<h1>kernelflow fixture</h1>` +
          `<button id="load-item" onclick="fetch('/api/items/42').then(r=>r.json()).then(d=>{document.getElementById('out').textContent=d.name})">Load Item</button>` +
          `<div id="out" role="status"></div>` +
          `</body></html>`,
      );
      return;
    }

    if (method === "GET" && url === "/api/forbidden") {
      res.writeHead(403, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: "forbidden" }));
      return;
    }

    if (method === "GET" && url === "/logo.png") {
      res.writeHead(200, { "content-type": "image/png" });
      res.end(Buffer.from([0x89, 0x50, 0x4e, 0x47]));
      return;
    }

    if (method === "GET" && url.startsWith("/api/items/")) {
      const id = url.split("/").pop() ?? "0";
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ id: Number(id), name: `Item ${id}` }));
      return;
    }

    if (method === "POST" && url === "/api/items") {
      const body = await readBody(req);
      receivedMutations.push({ method, url, body });
      res.writeHead(201, { "content-type": "application/json" });
      res.end(JSON.stringify({ created: true }));
      return;
    }

    if (method === "POST" && url === "/graphql") {
      const body = await readBody(req);
      receivedMutations.push({ method, url, body });
      res.writeHead(200, { "content-type": "application/graphql-response+json" });
      res.end(JSON.stringify({ data: { ok: true } }));
      return;
    }

    res.writeHead(404, { "content-type": "application/json" });
    res.end(JSON.stringify({ error: "not_found" }));
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  const addr = server.address();
  if (!addr || typeof addr === "string") {
    throw new Error("Failed to bind fixture server");
  }

  return {
    baseUrl: `http://127.0.0.1:${addr.port}`,
    receivedMutations,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      }),
  };
}
