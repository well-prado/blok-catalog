// evolution-api/check-numbers@1: Tells which numbers have WhatsApp.
import { call, type Ctx } from "../lib/client.ts";

type Input = { instance: string; numbers: string[] };
type Output = { numbers: { number: string; exists: boolean; chatId: string | null }[] };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "POST", `/chat/whatsappNumbers/${encodeURIComponent(input.instance)}`, { json: { numbers: input.numbers } });
  return { numbers: (data ?? []).map((x: any) => ({ number: String(x.number ?? ""), exists: x.exists === true, chatId: x.exists ? x.jid : null })) };
}
