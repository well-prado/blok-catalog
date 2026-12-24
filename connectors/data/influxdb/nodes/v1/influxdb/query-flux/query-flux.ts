// influxdb/query-flux@1: Runs a Flux query, on InfluxDB 2 and Cloud.
import { call, connection, type Ctx, fluxRows } from "../lib/client.ts";

type Input = { flux: string };
type Output = { rows: unknown[] };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { bytes } = await call(ctx, "POST", "/api/v2/query", {
    query: { org: connection(ctx).org }, json: { query: input.flux, dialect: { annotations: ["datatype"], header: true } }, headers: { accept: "text/csv" },
  });
  return { rows: fluxRows(new TextDecoder().decode(bytes)) };
}
