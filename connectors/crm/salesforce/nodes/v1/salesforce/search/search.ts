// salesforce/search@1: Finds words in every searchable field of the objects given.
import { call, connection, type Ctx } from "../lib/salesforce.ts";

type Input = { text: string; sobjects: { name: string; fields?: string[] }[]; limit?: number };
type Output = { records: { sobject: string; id: string; record: unknown }[] };

const ERRORS = ["invalid_input", "unauthorized", "forbidden", "not_found", "conflict", "provider_rejected", "quota_exceeded", "rate_limited", "upstream_unavailable", "timeout"];

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { body } = await call(ctx, "POST", `/services/data/${connection(ctx).version}/parameterizedSearch`, ERRORS, {
    q: input.text, in: "ALL", sobjects: input.sobjects.map((x) => ({ name: x.name, fields: x.fields?.length ? x.fields : ["Id"], limit: input.limit ?? 20 })),
  });
  return {
    records: (body.searchRecords ?? []).map(({ attributes, ...record }: any) => ({ sobject: attributes?.type ?? "", id: record.Id ?? String(attributes?.url ?? "").split("/").at(-1), record })),
  };
}
