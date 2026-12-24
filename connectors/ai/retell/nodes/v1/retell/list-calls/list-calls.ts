// retell/list-calls@1: Lists calls, the newest first.
import { call, type Ctx, callOf, filterOf } from "../lib/client.ts";

type Input = {
  agentId?: string;
  states?: ("not_connected" | "ongoing" | "ended" | "error")[];
  startedAfter?: string;
  limit?: number;
  cursor?: string;
};
type Output = {
  calls: { callId: string; agentId: string; kind: string; state: string; ended: boolean; direction: string | null; from: string | null; to: string | null; startedAt: string | null; durationMs: number | null; endedReason: string | null; transcript: string | null; recordingUrl: string | null; summary: string | null; sentiment: string | null; successful: boolean | null; voicemail: boolean | null; extracted: unknown; metadata: unknown }[];
  nextCursor: string | null;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "POST", "/v3/list-calls", {
    json: {
      filter_criteria: {
        agent: input.agentId ? [{ agent_id: input.agentId }] : undefined, call_status: filterOf("enum", "in", input.states),
        start_timestamp: filterOf("number", "gt", input.startedAfter ? Date.parse(input.startedAfter) : undefined),
      },
      sort_order: "descending", limit: input.limit ?? 50, pagination_key: input.cursor,
    },
  });
  return { calls: (data.items ?? []).map(callOf), nextCursor: data.has_more ? data.pagination_key ?? null : null };
}
