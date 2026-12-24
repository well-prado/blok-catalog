// gong/get-transcript@1: Reads what was said in a call, one turn after the other.
import { call, type Ctx } from "../lib/client.ts";

type Input = { callId: string };
type Output = { turns: { speakerId: string; topic: string | null; startMs: number; text: string }[]; text: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "POST", "/v2/calls/transcript", { json: { filter: { callIds: [input.callId] } } });
  const turns = (data.callTranscripts[0]?.transcript ?? []).map((t: any) => ({
    speakerId: t.speakerId, topic: t.topic ?? null, startMs: t.sentences[0]?.start ?? 0, text: t.sentences.map((x: any) => x.text).join(" "),
  }));
  return { turns, text: turns.map((t: any) => `${t.speakerId}: ${t.text}`).join("\n") };
}
