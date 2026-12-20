// salesforce/query@1: runs a SOQL query (GET /services/data/vXX.X/query?q=, or queryAll for deleted and archived
// records too) and answers one page; pass the answer's nextRecordsUrl back for the next one. Reads only.
import { type Ctx, call, connection, fail } from "../lib/salesforce.ts";

type Input = { soql?: string; nextRecordsUrl?: string; all?: boolean };
type Output = { totalSize: number; done: boolean; records: unknown[]; nextRecordsUrl: string | null };

const ERRORS = ["invalid_input", "unauthorized", "forbidden", "provider_rejected", "quota_exceeded", "rate_limited", "upstream_unavailable", "timeout"];
// A page locator Salesforce gave: a path on the same instance, never a URL elsewhere (the token would follow it).
const NEXT = /^\/services\/data\/v\d{2,3}\.\d\/query(?:All)?\/[A-Za-z0-9-]+$/;

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { version } = connection(ctx);
  let path: string;
  if (input.nextRecordsUrl !== undefined) {
    if (!NEXT.test(input.nextRecordsUrl)) throw fail("invalid_input", "nextRecordsUrl must be the path a previous answer gave (/services/data/vXX.X/query/...)");
    path = input.nextRecordsUrl;
  } else {
    if (!input.soql?.trim()) throw fail("invalid_input", "give soql, or a previous answer's nextRecordsUrl");
    path = `/services/data/${version}/${input.all ? "queryAll" : "query"}?q=${encodeURIComponent(input.soql)}`;
  }
  const { body } = await call(ctx, "GET", path, ERRORS);
  return {
    totalSize: Number(body?.totalSize ?? 0),
    done: body?.done !== false,
    records: Array.isArray(body?.records) ? body.records : [],
    nextRecordsUrl: typeof body?.nextRecordsUrl === "string" ? body.nextRecordsUrl : null,
  };
}
