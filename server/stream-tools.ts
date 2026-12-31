import { ensure } from "./commerce.js";
import { inputs, type Action } from "./http.js";
export type Call = {
  id: string;
  type: "function";
  function: { name: string; arguments: string };
};

// Responses output indices can be sparse (reasoning and messages also use them).
// This adapter consumes decoded OpenAI Responses events, not Chat SSE chunks.
export async function responsesCalls(
  events: AsyncIterable<any> | Iterable<any>,
) {
  const slots = new Map<number, { item: string; call: Call; done: boolean }>();
  const seen = new Set<string>(),
    items = new Set<string>();
  for await (const e of events) {
    if (e.type === "response.completed") {
      const output = e.response?.output;
      ensure(
        e.response?.status === "completed" &&
          Array.isArray(output) &&
          output.filter((x: any) => x.type === "function_call").length ===
            slots.size,
        "Incomplete response",
        503,
      );
      return [...slots]
        .sort(([a], [b]) => a - b)
        .map(([index, s]) => {
          const item = output[index];
          ensure(
            s.done &&
              item?.type === "function_call" &&
              item.id === s.item &&
              item.call_id === s.call.id &&
              item.name === s.call.function.name &&
              item.arguments === s.call.function.arguments &&
              (!item.status || item.status === "completed"),
            "Final call mismatch",
            503,
          );
          return s.call;
        });
    }
    ensure(
      ![
        "response.failed",
        "response.incomplete",
        "error",
        "response.cancelled",
      ].includes(e.type),
      "Provider interrupted generation",
      503,
    );
    const index = e.output_index;
    if (
      e.type === "response.output_item.added" &&
      e.item?.type === "function_call"
    ) {
      const { id, call_id, name, arguments: args } = e.item;
      ensure(
        Number.isSafeInteger(index) &&
          index >= 0 &&
          !slots.has(index) &&
          slots.size < 16 &&
          [id, call_id, name].every((x) => typeof x === "string" && x.trim()) &&
          typeof args === "string" &&
          args.length <= 65536 &&
          !seen.has(call_id) &&
          !items.has(id),
        "Invalid or duplicate tool call",
        503,
      );
      seen.add(call_id);
      items.add(id);
      slots.set(index, {
        item: id,
        done: false,
        call: {
          id: call_id,
          type: "function",
          function: { name, arguments: args },
        },
      });
    } else if (
      e.type === "response.function_call_arguments.delta" ||
      e.type === "response.function_call_arguments.done"
    ) {
      const slot = slots.get(index);
      ensure(
        slot && !slot.done && slot.item === e.item_id,
        "Invalid argument stream",
        503,
      );
      if (e.type.endsWith(".delta")) {
        ensure(
          typeof e.delta === "string" &&
            slot.call.function.arguments.length + e.delta.length <= 65536,
          "Invalid argument delta",
          503,
        );
        slot.call.function.arguments += e.delta;
      } else {
        ensure(
          slot.call.function.arguments === e.arguments,
          "Argument mismatch",
          503,
        );
        slot.done = true;
      }
    }
  }
  throw Error("Incomplete response");
}

// Check every call before the first mutation. No model gets checkout authority.
export function prepareBatch(calls: Call[], allowed: ReadonlySet<string>) {
  return calls.map((call) => {
    const name = call.function.name;
    ensure(Object.hasOwn(inputs, name), "Tool unavailable to model");
    const args = JSON.parse(call.function.arguments);
    ensure(
      inputs[name as Action].safeParse(args).success,
      "Invalid tool arguments",
    );
    ensure(
      !["place_order", "cancel_order", "track_order", "preview_order"].includes(
        name,
      ) && allowed.has(name),
      "Tool unavailable to model",
      403,
    );
    return { call, args };
  });
}

// For a host already consuming decoded Responses events. The host supplies
// the authorized subset and an executor bound to the original logical turn.
export async function dispatchResponses<T>(
  events: Parameters<typeof responsesCalls>[0],
  allowed: ReadonlySet<string>,
  dispatch: (name: string, args: Record<string, unknown>) => Promise<T>,
) {
  const batch = prepareBatch(await responsesCalls(events), allowed);
  const results: T[] = [];
  for (const { call, args } of batch)
    results.push(await dispatch(call.function.name, args));
  return results;
}
