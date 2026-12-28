import type { Client } from "@modelcontextprotocol/sdk/client/index.js";
import type { Emit } from "./model.js";
import { ensure } from "./commerce.js";

type Entry = { seq: number; name: string; status: "ok" | "error" | "unknown"; ms: number };

export function replay(entries: Entry[]) {
  return entries.map((item, index) => {
    ensure(item.seq === index + 1 && Number.isFinite(item.ms) && item.ms >= 0 &&
      ["ok","error","unknown"].includes(item.status) && typeof item.name === "string",
      "Invalid tool trace");
    return { tool: item.name, outcome: item.status };
  });
}

// No automatic replay of writes after a lost response. Inspect the cart first.
export function executor(client: Pick<Client, "callTool">, signal: AbortSignal, emit: Emit) {
  let seq = 0;
  return async (name: string, args: Record<string, unknown>) => {
    const start = performance.now();
    let status: Entry["status"] = "unknown";
    try {
      signal.throwIfAborted();
      const out = await client.callTool({ name, arguments: args }, undefined,
        { signal, timeout: 12000 });
      if (out.isError) {
        status = "error";
        const content = Array.isArray(out.content) ? out.content[0] : null;
        return { isError: true, data: { error: content?.text ?? "Tool failed" } };
      }
      ensure(out.structuredContent && typeof out.structuredContent === "object",
        "Missing MCP result. Check cart before retrying.", 502);
      status = "ok";
      return { isError: false, data: out.structuredContent as any };
    } finally {
      emit("trace", { seq: ++seq, name, status, ms: Math.round(performance.now()-start) });
    }
  };
}
