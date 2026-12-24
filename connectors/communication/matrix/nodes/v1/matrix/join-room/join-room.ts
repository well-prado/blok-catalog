// matrix/join-room@1: Joins a room by id or alias; a room the account is in already answers the same.
import { call, type Ctx } from "../lib/client.ts";

type Input = { room: string };
type Output = { roomId: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "POST", `/_matrix/client/v3/join/${encodeURIComponent(input.room)}`, { json: {} });
  return { roomId: data.room_id };
}
