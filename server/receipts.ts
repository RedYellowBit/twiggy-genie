import { createHash } from "node:crypto";
import { channel } from "node:diagnostics_channel";
import { ensure, Problem } from "./commerce.js";

const hash = (s: string) => createHash("sha256").update(s).digest("hex");
export const checkoutEvents = channel("twiggy.checkout");
export function operationId(confirmation: string) {
  return hash("checkout:v1:" + confirmation);
}
export function mutationId(turn: string, index: number) {
  return hash(JSON.stringify(["cart:v1", turn, index]));
}
export function receipt(id: string, tool: string, parsed: unknown) {
  const a = parsed as {
    confirmation_id: string;
    approve_over_budget?: boolean;
    additional_confirmation?: boolean;
  };
  const fingerprint = hash(
    JSON.stringify(
      tool === "place_order"
        ? [
            "place_order:v1",
            a.confirmation_id,
            a.approve_over_budget ?? false,
            a.additional_confirmation ?? false,
          ]
        : [tool, parsed],
    ),
  );
  const correlation = hash(id).slice(0, 16);
  const trace = (state: string, decision: string) =>
    checkoutEvents.publish({ operation: correlation, tool, state, decision });
  return {
    id,
    fingerprint,
    trace,
    replay(row: { fingerprint: string; result: string | null }) {
      if (row.fingerprint !== fingerprint) {
        trace("conflict", "reject");
        ensure(false, "Operation ID reused with different arguments", 409);
      }
      ensure(
        row.result !== null,
        "Outcome unavailable; retry the same operation",
        503,
      );
      return JSON.parse(row.result);
    },
  };
}
export type Receipt = ReturnType<typeof receipt>;
export const schema = `CREATE TABLE IF NOT EXISTS genie_receipts (
 account_id text NOT NULL REFERENCES genie_accounts(id),
 operation_id text NOT NULL, fingerprint text NOT NULL,
 result text, PRIMARY KEY(account_id,operation_id))`;
export const claim =
  "INSERT INTO genie_receipts(account_id,operation_id,fingerprint) VALUES ($1,$2,$3) ON CONFLICT(account_id,operation_id) DO NOTHING RETURNING operation_id";
export const lookup =
  "SELECT fingerprint,result FROM genie_receipts WHERE account_id=$1 AND operation_id=$2";
export const finish =
  "UPDATE genie_receipts SET result=$1 WHERE account_id=$2 AND operation_id=$3 AND result IS NULL";

// A fresh MCP connection may resolve an unknown outcome using the SAME key.
// Domain rejections are definitive. Never retry an unkeyed mutation.
export async function reconcile<T>(
  id: string,
  send: () => Promise<T>,
  tool = "place_order",
): Promise<T> {
  try {
    return await send();
  } catch (error) {
    if (error instanceof Problem) throw error;
    const operation = hash(id).slice(0, 16);
    checkoutEvents.publish({
      operation,
      tool,
      state: "unknown",
      decision: "retry_same_id",
    });
    try {
      return await send();
    } catch (second) {
      if (!(second instanceof Problem))
        checkoutEvents.publish({
          operation,
          tool,
          state: "unknown",
          decision: "retry_later",
        });
      throw second;
    }
  }
}
