import { setTimeout as wait } from "node:timers/promises";
import { Problem, ensure } from "./commerce.js";
export function provider() {
  const e = process.env;
  const [key, url, model] = e.LLM_API_KEY
    ? [e.LLM_API_KEY, e.LLM_BASE_URL, e.LLM_MODEL]
    : e.GROQ_API_KEY
      ? [
          e.GROQ_API_KEY,
          "https://api.groq.com/openai/v1",
          "openai/gpt-oss-120b",
        ]
      : e.GEMINI_API_KEY
        ? [
            e.GEMINI_API_KEY,
            "https://generativelanguage.googleapis.com/v1beta/openai",
            "gemini-2.5-flash",
          ]
        : [
            e.GITHUB_MODELS_TOKEN,
            "https://models.github.ai/inference",
            "openai/gpt-4o-mini",
          ];
  return {
    key: key?.trim(),
    url: url?.trim(),
    model: (e.LLM_MODEL || model)?.trim(),
  };
}
export type Emit = (type: string, data: unknown) => void;
export async function completion(
  messages: unknown[],
  tools: unknown[],
  emit: Emit,
  signal: AbortSignal,
  firstTool?: string,
  attempt = 0,
  secondary = false,
): Promise<{
  content: string;
  calls: {
    id: string;
    type: "function";
    function: { name: string; arguments: string };
  }[];
}> {
  const { key, url, model: primary } = provider();
  const model = secondary ? "openai/gpt-oss-20b" : primary;
  ensure(
    key && url && model,
    "No model configured. You can still browse and order manually.",
    503,
  );
  const response = await fetch(url.replace(/\/$/, "") + "/chat/completions", {
    method: "POST",
    signal,
    headers: {
      Authorization: "Bearer " + key,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model,
      messages,
      tools,
      ...(firstTool
        ? { tool_choice: { type: "function", function: { name: firstTool } } }
        : {}),
      stream: true,
      stream_options: { include_usage: true },
      ...(model.includes("gpt-oss") ? { reasoning_effort: "low" } : {}),
      max_tokens: 900,
    }),
  });
  if (!response.ok) {
    if (response.status === 429 && attempt < 4) {
      const seconds =
        Math.ceil(Number(response.headers.get("retry-after") || 15)) + 1;
      if (
        !secondary &&
        primary === "openai/gpt-oss-120b" &&
        url === "https://api.groq.com/openai/v1" &&
        !process.env.LLM_MODEL &&
        (seconds > 60 || attempt >= 2)
      ) {
        await response.body?.cancel();
        emit("provider", { model: "openai/gpt-oss-20b" });
        return completion(messages, tools, emit, signal, firstTool, 0, true);
      }
      if (seconds > 0 && seconds <= 60) {
        await response.body?.cancel();
        emit("retry", { seconds });
        await wait(seconds * 1000, undefined, { signal });
        return completion(
          messages,
          tools,
          emit,
          signal,
          firstTool,
          attempt + 1,
          secondary,
        );
      }
    }
    const info = await response.json().catch(() => ({}));
    const code = String(info.error?.code ?? "")
      .replace(/[^a-z0-9_-]/gi, "")
      .slice(0, 50);
    throw new Problem(
      "Model HTTP " +
        response.status +
        " " +
        code +
        (response.status === 429
          ? " • retry in " +
            (response.headers.get("retry-after") || 60) +
            " seconds"
          : ""),
      503,
    );
  }
  ensure(
    response.body &&
      response.headers.get("content-type")?.includes("event-stream"),
    "Provider did not return a model stream",
    503,
  );
  let content = "",
    buffer = "",
    usage = false;
  const calls: {
    id: string;
    type: "function";
    function: { name: string; arguments: string };
  }[] = [];
  for await (const part of response.body.pipeThrough(new TextDecoderStream())) {
    buffer += part;
    const lines = buffer.split("\n");
    buffer = lines.pop()!;
    for (const line of lines) {
      if (!line.startsWith("data:")) continue;
      const value = line.slice(5).trim();
      if (!value || value === "[DONE]") continue;
      const event = JSON.parse(value);
      if (event.error && !content && attempt < 2) {
        emit("retry", { seconds: 3 });
        await wait(3000, undefined, { signal });
        return completion(
          messages,
          tools,
          emit,
          signal,
          firstTool,
          attempt + 1,
          secondary,
        );
      }
      if (event.error)
        throw new Problem("Provider interrupted generation", 503);
      const u = event.usage ?? event.x_groq?.usage;
      if (u && !usage) {
        emit("usage", {
          model,
          input: u.prompt_tokens,
          output: u.completion_tokens,
        });
        usage = true;
      }
      const delta = event.choices?.[0]?.delta;
      if (delta?.content) {
        content += delta.content;
        emit("delta", delta.content);
      }
      for (const t of delta?.tool_calls ?? []) {
        const call = (calls[t.index ?? 0] ??= {
          id: "",
          type: "function",
          function: { name: "", arguments: "" },
        });
        if (t.id) call.id = t.id;
        if (t.function?.name) call.function.name += t.function.name;
        if (t.function?.arguments)
          call.function.arguments += t.function.arguments;
      }
    }
  }
  ensure(calls.length || content, "Empty response from model", 503);
  return { content, calls };
}
