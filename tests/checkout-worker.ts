import { execute } from "../server/http.js";
import { checkoutEvents } from "../server/receipts.js";
process.once("message", async (message) => {
  const { token, args, crash } = message as {
    token: string;
    args: unknown;
    crash?: string;
  };
  checkoutEvents.subscribe((event: any) => {
    if (event.state === crash) process.exit(72);
  });
  const result = await execute(token, "place_order", args);
  process.send!(result, () => process.exit(0));
});
