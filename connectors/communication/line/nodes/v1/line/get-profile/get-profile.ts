// line/get-profile@1: Reads the name and picture of a user who is a friend of the account.
import { call, type Ctx } from "../lib/client.ts";

type Input = { userId: string };
type Output = {
  userId: string;
  name: string;
  pictureUrl: string | null;
  statusMessage: string | null;
  language: string | null;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", `/v2/bot/profile/${encodeURIComponent(input.userId)}`);
  return {
    userId: data.userId, name: data.displayName, pictureUrl: data.pictureUrl ?? null, statusMessage: data.statusMessage ?? null, language: data.language ?? null,
  };
}
