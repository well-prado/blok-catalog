// vapi/get-call@1: Reads a call: its state and, once it ended, what was said and what came of it.
import { call, type Ctx, callOf } from "../lib/client.ts";

type Input = { callId: string };
type Output = {
  callId: string;
  state: string;
  ended: boolean;
  endedReason: string | null;
  customerNumber: string | null;
  startedAt: string | null;
  endedAt: string | null;
  costUsd: number | null;
  summary: string | null;
  success: string | null;
  transcript: string | null;
  recordingUrl: string | null;
  structuredData: unknown;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", `/call/${encodeURIComponent(input.callId)}`);
  return callOf(data);
}
