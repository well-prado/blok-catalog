// bigquery/query@1: Runs one GoogleSQL statement with named parameters (@name) and answers its rows, up to 10,000.
import { call, fail, type Ctx, project, requestId } from "../lib/client.ts";

type Input = {
  sql: string;
  params?: Record<string, unknown>;
  maxRows?: number;
  location?: string;
  maxBytesBilled?: number;
};
type Output = { rows: unknown[]; totalRows: number; affectedRows: number; bytesProcessed: number };

// A parameter's type, from its value.
function typeOf(value: unknown): { type: string; arrayType?: { type: string } } {
  if (Array.isArray(value)) return { type: "ARRAY", arrayType: typeOf(value[0] ?? "") };
  if (typeof value === "boolean") return { type: "BOOL" };
  if (typeof value === "number") return { type: Number.isInteger(value) ? "INT64" : "FLOAT64" };
  return { type: "STRING" };
}

const parameter = ([name, value]: [string, unknown]) => ({
  name, parameterType: typeOf(value),
  parameterValue: Array.isArray(value) ? { arrayValues: value.map((v) => ({ value: String(v) })) } : { value: value === null ? null : String(value) },
});

// BigQuery sends every cell as text, by position; the schema gives its name and type back.
function cell(field: any, value: any): unknown {
  if (value === null || value === undefined) return null;
  if (field.mode === "REPEATED") return value.map((item: any) => cell({ ...field, mode: "NULLABLE" }, item.v));
  if (field.type === "RECORD" || field.type === "STRUCT") return row(field.fields, value);
  if (field.type === "INTEGER" || field.type === "INT64") return Number.isSafeInteger(Number(value)) ? Number(value) : value;
  if (field.type === "FLOAT" || field.type === "FLOAT64") return Number(value);
  if (field.type === "BOOLEAN" || field.type === "BOOL") return value === "true";
  return value;
}
const row = (fields: any[], r: any) => Object.fromEntries(fields.map((f, i) => [f.name, cell(f, r.f[i].v)]));

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const params = Object.entries(input.params ?? {});
  const { data } = await call(ctx, "POST", `${project(ctx)}/queries`, {
    json: {
      query: input.sql, useLegacySql: false, maxResults: input.maxRows ?? 1000, timeoutMs: 100_000, location: input.location,
      maximumBytesBilled: input.maxBytesBilled && String(input.maxBytesBilled), requestId: requestId(ctx),
      ...(params.length ? { parameterMode: "NAMED", queryParameters: params.map(parameter) } : {}),
    },
  });
  if (!data.jobComplete) throw fail("timeout", `the query is still running after 100 s (job ${data.jobReference?.jobId})`);
  return {
    rows: (data.rows ?? []).map((r: any) => row(data.schema.fields, r)), totalRows: Number(data.totalRows ?? 0),
    affectedRows: Number(data.numDmlAffectedRows ?? 0), bytesProcessed: Number(data.totalBytesProcessed ?? 0),
  };
}
