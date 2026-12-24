// notion/get-database@1: Reads a database's title and columns.
import { call, type Ctx, plain } from "../lib/client.ts";

type Input = { databaseId: string };
type Output = {
  id: string;
  title: string;
  url: string;
  columns: { name: string; type: string; options: string[] }[];
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", `/v1/databases/${encodeURIComponent(input.databaseId)}`);
  const columns = Object.entries<any>(data.properties ?? {}).map(([name, x]) => ({ name, type: x.type, options: (x[x.type]?.options ?? []).map((y: any) => y.name) }));
  return { id: data.id, title: plain(data.title), url: data.url ?? "", columns };
}
