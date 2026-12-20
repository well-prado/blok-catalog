// A fake Salesforce REST API (sObject upsert by external id, SOQL query with pages) on the shared fake-http kit, for
// this connector's tests. Run alone: bun fake/server.ts   (prints its URL and token: bind them as instanceUrl and
// accessToken). Answers follow Salesforce's documented shapes: {id, success, errors, created}; {totalSize, done,
// records, nextRecordsUrl?}; errors as [{message, errorCode, fields?}].
import { startFakeHttp } from "../../../../kit/fake-http";

export const FAKE_TOKEN = "00Dfake!fake-salesforce-token";
export const VERSION = "v62.0";
export const PAGE = 2; // records per query page, small so the tests see nextRecordsUrl

const refuse = (status: number, errorCode: string, message: string, fields?: string[]) =>
  Response.json([{ message, errorCode, ...(fields ? { fields } : {}) }], { status });

const SOBJECTS: Record<string, string[]> = {
  Contact: ["LastName", "FirstName", "Email", "Email__c", "External_Id__c"],
  Account: ["Name", "External_Id__c", "Industry"],
};

export function startFakeSalesforce() {
  const records: Record<string, any[]> = { Contact: [], Account: [] };
  const cursors = new Map<string, any[]>();
  let n = 0;
  const id = (prefix: string) => `${prefix}${String(++n).padStart(15 - prefix.length, "0")}AAA`;

  const page = (all: any[], type: string) => {
    const shown = all.slice(0, PAGE).map((r) => ({ attributes: { type, url: `/services/data/${VERSION}/sobjects/${type}/${r.Id}` }, ...r }));
    const rest = all.slice(PAGE);
    const out: any = { totalSize: all.length, done: rest.length === 0, records: shown };
    if (rest.length) {
      const locator = `01gFAKE${cursors.size + 1}-${PAGE}`;
      cursors.set(locator, rest);
      out.nextRecordsUrl = `/services/data/${VERSION}/query/${locator}`;
    }
    return out;
  };

  const fake = startFakeHttp((req) => {
    if (req.headers.get("authorization") !== `Bearer ${FAKE_TOKEN}`) return refuse(401, "INVALID_SESSION_ID", "Session expired or invalid");
    const up = /^\/services\/data\/(v[\d.]+)\/sobjects\/([^/]+)\/([^/]+)\/([^/]+)$/.exec(req.path);
    if (req.method === "PATCH" && up) {
      const [, , type, field, raw] = up;
      const known = SOBJECTS[type!];
      if (!known) return refuse(404, "NOT_FOUND", "The requested resource does not exist");
      if (field !== "Id" && !known.includes(field!)) return refuse(404, "NOT_FOUND", `Provided external ID field does not exist or is not accessible: ${field}`);
      const bad = Object.keys(req.body ?? {}).filter((k) => !known.includes(k));
      if (bad.length) return refuse(400, "INVALID_FIELD", `No such column '${bad[0]}' on sobject of type ${type}`, bad);
      const value = decodeURIComponent(raw!);
      const hits = records[type!]!.filter((r) => r[field!] === value);
      if (hits.length > 1) return Response.json(hits.map((r) => `/services/data/${VERSION}/sobjects/${type}/${r.Id}`), { status: 300 });
      if (hits[0]) {
        Object.assign(hits[0], req.body);
        return Response.json({ id: hits[0].Id, success: true, errors: [], created: false });
      }
      const r = { Id: id(type === "Contact" ? "003" : "001"), [field!]: value, ...req.body };
      records[type!]!.push(r);
      return Response.json({ id: r.Id, success: true, errors: [], created: true }, { status: 201 });
    }
    const q = /^\/services\/data\/(v[\d.]+)\/(query|queryAll)$/.exec(req.path);
    if (req.method === "GET" && q) {
      const soql = req.query.get("q") ?? "";
      const m = /^SELECT\s+.+\s+FROM\s+(\w+)/i.exec(soql);
      if (!m) return refuse(400, "MALFORMED_QUERY", "unexpected token: " + soql.split(/\s+/)[0]);
      if (!records[m[1]!]) return refuse(400, "INVALID_TYPE", `sObject type '${m[1]}' is not supported.`);
      return Response.json(page(records[m[1]!]!, m[1]!));
    }
    const next = /^\/services\/data\/(v[\d.]+)\/query\/([^/]+)$/.exec(req.path);
    if (req.method === "GET" && next) {
      const rest = cursors.get(next[2]!);
      if (!rest) return refuse(400, "INVALID_QUERY_LOCATOR", "invalid query locator");
      return Response.json({ ...page(rest, "Account"), totalSize: rest.length });
    }
    return refuse(404, "NOT_FOUND", "The requested resource does not exist");
  });
  return {
    ...fake,
    records,
    seed: (type: string, r: Record<string, unknown>) => records[type]!.push({ Id: id("001"), ...r }),
    clear: () => {
      for (const k of Object.keys(records)) records[k]!.length = 0;
      cursors.clear();
      n = 0;
    },
  };
}

if (import.meta.main) {
  const fake = startFakeSalesforce();
  console.log(`fake Salesforce on ${fake.url}  (accessToken: ${FAKE_TOKEN})`);
}
