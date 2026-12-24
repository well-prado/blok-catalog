// nocodb/list-records@1: Lists a table's records, a page at a time.
import { call, type Ctx, table, record } from "../lib/client.ts";

type Input = {
  baseId: string;
  tableId: string;
  where?: string;
  fields?: string[];
  sort?: { field: string; direction?: "asc" | "desc" }[];
  page?: number;
  pageSize?: number;
};
type Output = { records: { id: string; fields: unknown }[]; more: boolean };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", table(input), {
    query: {
      where: input.where, fields: input.fields?.join(","), sort: input.sort && JSON.stringify(input.sort),
      page: input.page ?? 1, pageSize: input.pageSize ?? 25,
    },
  });
  return { records: data.records.map(record), more: Boolean(data.next) };
}
