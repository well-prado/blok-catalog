// telegram/set-webhook@1: Points the bot's updates at an https address, or stops them with an empty url.
import { call, fail, type Ctx } from "../lib/client.ts";

type Input = { url: string; secretToken?: string; allowedUpdates?: string[]; dropPending?: boolean };
type Output = { set: boolean };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if (input.url && !input.url.startsWith("https://")) throw fail("invalid_input", "url must be https");
  const { data } = await call(ctx, "POST", "/setWebhook", {
    json: { url: input.url, secret_token: input.secretToken, allowed_updates: input.allowedUpdates, drop_pending_updates: input.dropPending },
  });
  return { set: data.result === true && input.url !== "" };
}
