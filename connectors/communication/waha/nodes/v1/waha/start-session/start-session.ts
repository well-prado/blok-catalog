// waha/start-session@1: Starts a session, creating it if needed, with the address that gets its events, signed.
import { call, connection, type Ctx } from "../lib/client.ts";

type Input = { session?: string; webhookUrl?: string; events?: string[] };
type Output = { session: string; state: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const secret = connection(ctx).webhookSecret;
  if (input.webhookUrl && !secret) throw new Error("the waha connection has no webhookSecret field, which verify-webhook wants");
  const webhooks = input.webhookUrl ? [{ url: input.webhookUrl, events: input.events ?? ["message", "session.status"], hmac: { key: secret } }] : undefined;
  const name = input.session ?? "default";
  const { data } = await call(ctx, "POST", "/api/sessions", { json: { name, start: true, config: { webhooks } } }).catch(async (e) => {
    if (!/already exists/.test(e.message)) throw e;
    const path = `/api/sessions/${encodeURIComponent(name)}`;
    if (webhooks) await call(ctx, "PUT", path, { json: { name, config: { webhooks } } });
    return call(ctx, "POST", `${path}/start`);
  });
  return { session: data.name, state: data.status };
}
