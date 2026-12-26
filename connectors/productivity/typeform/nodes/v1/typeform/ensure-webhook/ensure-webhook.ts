// typeform/ensure-webhook@1: Leaves one webhook of a form at this address under its tag, however many times it runs.
import { call, connection, type Ctx, fail } from "../lib/client.ts";

type Input = { formId: string; tag: string; url: string; partial?: boolean };
type Output = { status: "created" | "updated"; webhookId: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const secret = connection(ctx).webhookSecret;
  if (!secret) throw new Error("the typeform connection has no webhookSecret field: a webhook without one can be forged");
  if (!URL.canParse(input.url) || new URL(input.url).protocol !== "https:") throw fail("invalid_input", "url must be the whole address of the app's route, starting with https://");
  const path = `/forms/${encodeURIComponent(input.formId)}/webhooks/${encodeURIComponent(input.tag)}`;
  // Typeform keeps one webhook for each tag, and its PUT makes it or changes it: this read only says which.
  const had = await call(ctx, "GET", path).then(() => true, (e) => {
    if (e?.code === "not_found") return false;
    throw e;
  });
  await call(ctx, "PUT", path, {
    json: { url: input.url, enabled: true, secret, verify_ssl: true, event_types: { form_response: true, form_response_partial: input.partial ?? false } },
  });
  return { status: had ? "updated" : "created", webhookId: input.tag };
}
