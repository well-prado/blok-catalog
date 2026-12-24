// nats/publish-to-stream@1: stores one message in the JetStream stream that takes its subject. The message id is the step's
// key, so a step that starts again within the stream's duplicate window stores nothing twice.
import { bytesOf, fail, headersOf, isNoResponders, jetstream, session, subjectOf, type Ctx } from "../lib/nats.ts";

type Input = { subject: string; message?: unknown; contentBase64?: string; headers?: Record<string, string>; id?: string; stream?: string };
type Output = { stream: string; sequence: number; duplicate: boolean };

const ACK_TIMEOUT_MS = 10_000;

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const subject = subjectOf(input.subject);
  const body = bytesOf(input.message, input.contentBase64, "message");
  const headers = headersOf(input.headers);
  return session(ctx, "upstream_unavailable", async (nc) => {
    try {
      const ack = await jetstream(nc).publish(subject, body, {
        headers,
        timeout: ACK_TIMEOUT_MS,
        msgID: input.id ?? ctx.stepKey ?? undefined,
        ...(input.stream ? { expect: { streamName: input.stream } } : {}),
      });
      return { stream: ack.stream, sequence: ack.seq, duplicate: ack.duplicate };
    } catch (e) {
      if (isNoResponders(e)) throw fail("not_found", `no stream takes the subject "${subject}", or JetStream is off`);
      throw e;
    }
  });
}
