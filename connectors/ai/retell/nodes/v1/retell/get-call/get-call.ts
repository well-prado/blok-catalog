// retell/get-call@1: Reads a call: its state and, once it ended, what was said and what came of it.
import { call, type Ctx, callOf } from "../lib/client.ts";

type Input = { callId: string };
type Output = {
  callId: string;
  agentId: string;
  kind: string;
  state: string;
  ended: boolean;
  direction: string | null;
  from: string | null;
  to: string | null;
  startedAt: string | null;
  durationMs: number | null;
  endedReason: string | null;
  transcript: string | null;
  recordingUrl: string | null;
  summary: string | null;
  sentiment: string | null;
  successful: boolean | null;
  voicemail: boolean | null;
  extracted: unknown;
  metadata: unknown;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", `/v2/get-call/${encodeURIComponent(input.callId)}`);
  return callOf(data);
}
