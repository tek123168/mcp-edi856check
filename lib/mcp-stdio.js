// Zero-dependency JSON-RPC 2.0 over stdio transport for Model Context Protocol (MCP).
// Supports protocol versions 2024-11-05 and 2025-03-26 with zero network calls.

const SUPPORTED_PROTOCOL_VERSIONS = ["2025-03-26", "2024-11-05"];
const LATEST_PROTOCOL_VERSION = "2025-03-26";

function writeMessage(stdout, payload) {
  stdout.write(`${JSON.stringify(payload)}\n`);
}

function makeErrorResponse(id, code, message, data) {
  const err = { code, message };
  if (data !== undefined) err.data = data;
  return { jsonrpc: "2.0", id: id === undefined ? null : id, error: err };
}

function makeResultResponse(id, result) {
  return { jsonrpc: "2.0", id, result };
}

export function startStdioMcpServer({
  serverInfo,
  tools,
  stdin = process.stdin,
  stdout = process.stdout,
}) {
  const toolMap = new Map();
  const toolSchemas = [];
  for (const tool of tools) {
    toolMap.set(tool.name, tool);
    toolSchemas.push({
      name: tool.name,
      description: tool.description,
      inputSchema: tool.inputSchema,
    });
  }

  async function handleMessage(msg) {
    if (!msg || typeof msg !== "object" || Array.isArray(msg)) {
      writeMessage(stdout, makeErrorResponse(null, -32600, "Invalid Request"));
      return;
    }

    const hasId = Object.prototype.hasOwnProperty.call(msg, "id") && msg.id !== undefined;
    const id = hasId ? msg.id : undefined;

    if (msg.jsonrpc !== "2.0" || typeof msg.method !== "string" || !msg.method) {
      if (hasId) {
        writeMessage(stdout, makeErrorResponse(id, -32600, "Invalid Request"));
      }
      return;
    }

    const { method, params } = msg;

    // Notifications carry no id and must never receive a response.
    if (!hasId) {
      return;
    }

    if (method === "initialize") {
      const requested = typeof params?.protocolVersion === "string" ? params.protocolVersion : "";
      const negotiated = SUPPORTED_PROTOCOL_VERSIONS.includes(requested)
        ? requested
        : LATEST_PROTOCOL_VERSION;
      writeMessage(
        stdout,
        makeResultResponse(id, {
          protocolVersion: negotiated,
          capabilities: {
            tools: { listChanged: false },
          },
          serverInfo: {
            name: serverInfo.name,
            version: serverInfo.version,
          },
        }),
      );
      return;
    }

    if (method === "ping") {
      writeMessage(stdout, makeResultResponse(id, {}));
      return;
    }

    if (method === "tools/list") {
      writeMessage(stdout, makeResultResponse(id, { tools: toolSchemas }));
      return;
    }

    if (method === "tools/call") {
      const toolName = params?.name;
      if (typeof toolName !== "string" || !toolName) {
        writeMessage(stdout, makeErrorResponse(id, -32602, "Invalid params: missing tool name"));
        return;
      }
      const tool = toolMap.get(toolName);
      if (!tool) {
        writeMessage(stdout, makeErrorResponse(id, -32602, `Unknown tool: ${toolName}`));
        return;
      }
      const args = params?.arguments && typeof params.arguments === "object" ? params.arguments : {};
      try {
        const result = await tool.handler(args);
        writeMessage(stdout, makeResultResponse(id, result));
      } catch (err) {
        writeMessage(
          stdout,
          makeResultResponse(id, {
            isError: true,
            content: [
              {
                type: "text",
                text: JSON.stringify(
                  {
                    ok: false,
                    error: err instanceof Error ? err.message : String(err),
                  },
                  null,
                  2,
                ),
              },
            ],
          }),
        );
      }
      return;
    }

    writeMessage(stdout, makeErrorResponse(id, -32601, `Method not found: ${method}`));
  }

  let buffer = "";
  let chain = Promise.resolve();

  function enqueueLine(line) {
    const trimmed = line.replace(/\r$/, "").trim();
    if (!trimmed) return;
    chain = chain.then(async () => {
      let parsed;
      try {
        parsed = JSON.parse(trimmed);
      } catch {
        writeMessage(stdout, makeErrorResponse(null, -32700, "Parse error"));
        return;
      }
      await handleMessage(parsed);
    });
  }

  stdin.setEncoding("utf8");
  stdin.on("data", (chunk) => {
    buffer += chunk;
    let newlineIdx;
    while ((newlineIdx = buffer.indexOf("\n")) !== -1) {
      const line = buffer.slice(0, newlineIdx);
      buffer = buffer.slice(newlineIdx + 1);
      enqueueLine(line);
    }
  });

  stdin.on("end", () => {
    if (buffer.trim()) {
      enqueueLine(buffer);
      buffer = "";
    }
  });
}
