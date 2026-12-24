// vapi/list-calls@1: Lists calls, the newest first.
import { call, type Ctx, callOf } from "../lib/client.ts";

type Input = {
  assistantId?: string;
  phoneNumberId?: string;
  createdAfter?: string;
  createdBefore?: string;
  limit?: number;
};
type Output = {
  calls: { callId: string; state: string; ended: boolean; endedReason: string | null; customerNumber: string | null; startedAt: string | null; endedAt: string | null; costUsd: number | null; summary: string | null; success: string | null; transcript: string | null; recordingUrl: string | null; structuredData: unknown; createdAt: string }[];
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", "/call", {
    query: { assistantId: input.assistantId, phoneNumberId: input.phoneNumberId, createdAtGt: input.createdAfter, createdAtLt: input.createdBefore, limit: input.limit },
  });
  return { calls: (Array.isArray(data) ? data : []).map((c: any) => ({ ...callOf(c), createdAt: c.createdAt })) };
}
