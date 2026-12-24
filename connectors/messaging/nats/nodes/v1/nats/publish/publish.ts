// nats/publish@1: publishes one message on core NATS, to whoever listens now. NATS takes no idempotency key there: a step
// that has started before publishes nothing and answers maybe_sent, unless atLeastOnce is on.
import { bytesOf, flush, headersOf, session, subjectOf, type Ctx } from "../lib/nats.ts";

type Input = { subject: string; message?: unknown; contentBase64?: string; headers?: Record<string, string>; atLeastOnce?: boolean };
type Output = { status: "sent" | "maybe_sent" };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const subject = subjectOf(input.subject);
  const body = bytesOf(input.message, input.contentBase64, "message");
  const headers = headersOf(input.headers);
  if (!input.atLeastOnce && (ctx.stepStarts ?? 1) > 1) return { status: "maybe_sent" };
  return session(ctx, "nats_not_sent", async (nc) => {
    nc.publish(subject, body, { headers });
    await flush(nc);
    return { status: "sent" };
  });
}
