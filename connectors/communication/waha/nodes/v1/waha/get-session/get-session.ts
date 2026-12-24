// waha/get-session@1: Tells whether a session is connected, and to which number.
import { call, type Ctx } from "../lib/client.ts";

type Input = { session?: string };
type Output = { session: string; state: string; connected: boolean; chatId: string | null; name: string | null };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", `/api/sessions/${encodeURIComponent(input.session ?? "default")}`);
  return { session: data.name, state: data.status, connected: data.status === "WORKING", chatId: data.me?.id ?? null, name: data.me?.pushName ?? null };
}
