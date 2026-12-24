// trello/list-boards@1: Lists the open boards of whoever gave the token.
import { call, type Ctx } from "../lib/client.ts";

type Input = {  };
type Output = { boards: { id: string; name: string; url: string }[] };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", "/1/members/me/boards", { query: { filter: "open", fields: "name,shortUrl" } });
  return { boards: data.map((x: any) => ({ id: x.id, name: x.name, url: x.shortUrl })) };
}
