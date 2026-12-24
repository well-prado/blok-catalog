// mattermost/find-channel@1: Finds a channel's id by its team's and its own name.
import { call, type Ctx } from "../lib/client.ts";

type Input = { team: string; channel: string };
type Output = { id: string; displayName: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", `/api/v4/teams/name/${encodeURIComponent(input.team)}/channels/name/${encodeURIComponent(input.channel)}`);
  return { id: data.id, displayName: data.display_name };
}
