// nats/request@1: asks a NATS service and waits for its first reply. A request takes no idempotency key: a step that has
// started before sends nothing and answers maybe_sent, unless atLeastOnce is on.
import { bytesOf, fail, headersOf, isNoResponders, isTimeout, plain, session, subjectOf, valueOf, type Ctx, type Format } from "../lib/nats.ts";

type Input = {
  subject: string; message?: unknown; contentBase64?: string; headers?: Record<string, string>; replyFormat?: Format; waitMs?: number; atLeastOnce?: boolean;
};
type Output = { status: "replied" | "maybe_sent"; reply: unknown; headers: Record<string, string> };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const subject = subjectOf(input.subject);
  const body = input.message === undefined && input.contentBase64 === undefined ? new Uint8Array() : bytesOf(input.message, input.contentBase64, "message");
  const headers = headersOf(input.headers);
  if (!input.atLeastOnce && (ctx.stepStarts ?? 1) > 1) return { status: "maybe_sent", reply: null, headers: {} };
  return session(ctx, "nats_not_sent", async (nc) => {
    const reply = await nc.request(subject, body, { timeout: input.waitMs ?? 10_000, headers }).catch((e) => {
      if (isNoResponders(e)) throw fail("nats_not_sent", `nobody listens on "${subject}"`);
      if (isTimeout(e)) throw fail("timeout", `no reply on "${subject}" in time`);
      throw e;
    });
    const refused = reply.headers?.get("Nats-Service-Error");
    if (refused) throw fail("provider_rejected", `the service answered ${reply.headers!.get("Nats-Service-Error-Code")}: ${refused}`);
    return { status: "replied", reply: valueOf(reply.data, input.replyFormat), headers: plain(reply.headers) };
  });
}
