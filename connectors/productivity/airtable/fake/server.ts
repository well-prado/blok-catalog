// A fake Airtable Web API (list, create, update and upsert records of one table) on the shared fake-http kit.
// Run alone: bun fake/server.ts   (prints its URL, token, base and table: bind apiBase and token on the connection)
// Errors follow Airtable's documented shape, {error: {type, message}}; a 429 asks the client to wait 30 seconds.
import { startFakeHttp } from "../../../../kit/fake-http";

export const FAKE_TOKEN = "pat-fake-airtable-token";
export const FAKE_BASE = "appFAKEBASE00001";
export const FAKE_TABLE = "Contacts";
export const FAKE_TABLE_ID = "tblFAKETABLE0001";
export const FIELDS = ["Name", "Email", "Score"];
export const CREATED = "2026-01-01T00:00:00.000Z";

const error = (status: number, type: string, message: string) => Response.json({ error: { type, message } }, { status });
const unknownField = (records: any[]) =>
  records.flatMap((r) => Object.keys(r?.fields ?? {})).find((k) => !FIELDS.includes(k));

export function startFakeAirtable() {
  const rows = new Map<string, { id: string; createdTime: string; fields: Record<string, unknown> }>();
  let next = 1;
  let limited = false;
  const add = (fields: Record<string, unknown>) => {
    const row = { id: `rec${String(next++).padStart(14, "0")}`, createdTime: CREATED, fields: { ...fields } };
    rows.set(row.id, row);
    return row;
  };

  const http = startFakeHttp((req) => {
    if (limited) {
      limited = false;
      return Response.json({ errors: [{ error: "RATE_LIMIT_REACHED", message: "Rate limit exceeded. Please try again later" }] }, { status: 429 });
    }
    if (req.headers.get("authorization") !== `Bearer ${FAKE_TOKEN}`) return error(401, "AUTHENTICATION_REQUIRED", "Authentication required");
    const m = /^\/v0\/([^/]+)\/([^/]+)$/.exec(req.path);
    if (!m) return Response.json({ error: "NOT_FOUND" }, { status: 404 });
    const table = decodeURIComponent(m[2]!);
    if (m[1] !== FAKE_BASE || (table !== FAKE_TABLE && table !== FAKE_TABLE_ID))
      return error(
        403,
        "INVALID_PERMISSIONS_OR_MODEL_NOT_FOUND",
        "Invalid permissions, or the requested model was not found. Check that both your user and your token have the required permissions, and that the model names and/or ids are correct.",
      );

    if (req.method === "GET") {
      let all = [...rows.values()];
      const view = req.query.get("view");
      if (view !== null && view !== "Grid view") return error(422, "VIEW_NAME_NOT_FOUND", `Could not find view "${view}" in table "${table}"`);
      const formula = req.query.get("filterByFormula");
      if (formula !== null) {
        // shortcut: the fake reads only {Field} = 'value' formulas; real Airtable evaluates any formula.
        const f = /^\{([^}]+)\}\s*=\s*(['"])(.*)\2$/.exec(formula.trim());
        if (!f || !FIELDS.includes(f[1]!)) return error(422, "INVALID_FILTER_BY_FORMULA", "The formula for filtering records is invalid");
        all = all.filter((r) => String(r.fields[f[1]!] ?? "") === f[3]);
      }
      const size = Number(req.query.get("pageSize") ?? 100);
      const offset = req.query.get("offset");
      const start = offset === null ? 0 : all.findIndex((r) => `itr0/${r.id}` === offset);
      if (start < 0) return error(422, "LIST_RECORDS_ITERATOR_NOT_AVAILABLE", "The offset is not valid anymore");
      const page = all.slice(start, start + size);
      const more = all[start + size];
      return Response.json(more ? { records: page, offset: `itr0/${more.id}` } : { records: page });
    }

    const records: any[] = req.body?.records ?? [];
    if (records.length < 1 || records.length > 10)
      return error(422, "INVALID_RECORDS", "Records must be a list of 1 to 10 records");
    const bad = unknownField(records);
    if (bad) return error(422, "UNKNOWN_FIELD_NAME", `Unknown field name: "${bad}"`);

    if (req.method === "POST") return Response.json({ records: records.map((r) => add(r.fields)) });

    if (req.method === "PATCH") {
      const merge: string[] | undefined = req.body?.performUpsert?.fieldsToMergeOn;
      const created: string[] = [];
      const updated: string[] = [];
      const out = [];
      for (const r of records) {
        let row = r.id ? rows.get(r.id) : undefined;
        if (r.id && !row) return error(404, "MODEL_ID_NOT_FOUND", `Could not find a record with ID "${r.id}".`);
        if (!r.id && !merge) return error(422, "INVALID_REQUEST_MISSING_FIELDS", 'Could not find field "id" in the request body');
        if (!row && merge) {
          const same = [...rows.values()].filter((x) => merge.every((k) => x.fields[k] === r.fields[k]));
          if (same.length > 1) return error(422, "INVALID_REQUEST_UNKNOWN", "More than one record matches the fieldsToMergeOn");
          row = same[0];
        }
        if (row) {
          Object.assign(row.fields, r.fields);
          updated.push(row.id);
        } else {
          row = add(r.fields);
          created.push(row.id);
        }
        out.push(row);
      }
      return Response.json(merge ? { records: out, createdRecords: created, updatedRecords: updated } : { records: out });
    }
    return Response.json({ error: "NOT_FOUND" }, { status: 404 });
  });

  return {
    ...http,
    rows,
    add,
    limit: () => void (limited = true), // the next request answers 429
    reset: () => {
      http.reset();
      rows.clear();
      next = 1;
      limited = false;
    },
  };
}

if (import.meta.main) {
  const fake = startFakeAirtable();
  console.log(`fake Airtable on ${fake.url}  (token: ${FAKE_TOKEN}, base: ${FAKE_BASE}, table: ${FAKE_TABLE})`);
}
