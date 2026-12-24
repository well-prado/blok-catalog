// waha/check-number@1: Tells whether a number has WhatsApp, and its chat's id.
import { call, type Ctx } from "../lib/client.ts";

type Input = { session?: string; number: string };
type Output = { exists: boolean; chatId: string | null };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", "/api/contacts/check-exists", { query: { phone: input.number, session: input.session ?? "default" } });
  return { exists: data.numberExists === true, chatId: data.chatId ?? null };
}
