// zoom/create-meeting@1: Schedules a meeting and answers its join link.
// Zoom takes no idempotency key, so a step that has started before does nothing and answers maybe_created.
import { call, type Ctx } from "../lib/client.ts";

type Input = {
  topic: string;
  startsAt: string;
  minutes?: number;
  timeZone?: string;
  agenda?: string;
  hostId?: string;
  waitingRoom?: boolean;
  record?: "none" | "local" | "cloud";
};
type Output = {
  status: "created" | "maybe_created";
  id?: string;
  joinUrl?: string;
  startUrl?: string;
  password?: string;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_created" };
  const { data } = await call(ctx, "POST", `/v2/users/${encodeURIComponent(input.hostId ?? "me")}/meetings`, {
    json: {
      type: 2, topic: input.topic, start_time: input.startsAt, duration: input.minutes ?? 60, timezone: input.timeZone, agenda: input.agenda,
      settings: { waiting_room: input.waitingRoom, auto_recording: input.record },
    },
    write: true,
  });
  return { status: "created", id: String(data.id), joinUrl: data.join_url, startUrl: data.start_url, password: data.password };
}
