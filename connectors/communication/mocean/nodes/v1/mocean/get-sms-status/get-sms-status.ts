// mocean/get-sms-status@1: Reads whether an SMS arrived.
import { call, type Ctx, checked } from "../lib/client.ts";

type Input = { id: string };
type Output = { state: "delivered" | "failed" | "expired" | "pending" | "unknown" };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", "/report/message", { query: { "mocean-msgid": input.id, "mocean-resp-format": "json" } });
  const state = ({ 1: "delivered", 2: "failed", 3: "expired", 4: "pending" } as const)[checked(data, "sms").message_status as 1] ?? "unknown";
  return { state };
}
