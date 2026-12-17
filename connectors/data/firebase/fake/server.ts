// A fake Firebase project on the shared fake-http kit, for this connector's tests: Firestore documents (REST v1 get
// and patch, with updateMask) and FCM HTTP v1 messages:send, both under one base URL.
// Run alone: bun fake/server.ts   (prints its URL, project and token: bind them as the firebase connection's apiBase,
// projectId and accessToken)
// Answers follow Google's documented error shape: {error: {code, message, status, details?}}, with FCM's own
// errorCode (UNREGISTERED, INVALID_ARGUMENT, …) in details.
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

export const FAKE_PROJECT = "demo-project";
export const FAKE_TOKEN = "fake-oauth-access-token";
export const UNREGISTERED_TOKEN = "unregistered-device-token"; // a device token FCM no longer knows

type Value = Record<string, any>;
type Doc = { fields: Record<string, Value>; createTime: string; updateTime: string };

export const SEED_TIME = "2026-01-01T00:00:00.000000Z";
const SEED: Record<string, Record<string, Value>> = {
  "users/ada": {
    name: { stringValue: "Ada Lovelace" },
    born: { integerValue: "1815" },
    big: { integerValue: "9007199254740993" },
    score: { doubleValue: 9.5 },
    admin: { booleanValue: true },
    manager: { nullValue: null },
    joined: { timestampValue: "1833-06-05T00:00:00Z" },
    home: { geoPointValue: { latitude: 51.5, longitude: -0.12 } },
    tags: { arrayValue: { values: [{ stringValue: "math" }, { stringValue: "poetry" }] } },
    none: { arrayValue: {} },
    address: { mapValue: { fields: { city: { stringValue: "London" }, zip: { stringValue: "W1" } } } },
    prefs: { mapValue: {} },
  },
  "cities/San José": { name: { stringValue: "San José" } },
};

const googleError = (code: number, status: string, message: string, errorCode?: string) =>
  Response.json(
    {
      error: {
        code,
        message,
        status,
        ...(errorCode ? { details: [{ "@type": "type.googleapis.com/google.firebase.fcm.v1.FcmError", errorCode }] } : {}),
      },
    },
    { status: code },
  );
const invalid = (message: string, errorCode?: string) => googleError(400, "INVALID_ARGUMENT", message, errorCode);

const KINDS = ["nullValue", "booleanValue", "integerValue", "doubleValue", "timestampValue", "stringValue", "bytesValue",
  "referenceValue", "geoPointValue", "arrayValue", "mapValue"];

// The first value Firestore would refuse, as its error message; null when every value is valid.
function badValue(v: Value, at: string, inArray = false): string | null {
  const kinds = Object.keys(v ?? {});
  if (kinds.length !== 1 || !KINDS.includes(kinds[0]!)) return `Invalid value at '${at}': a value has exactly one type`;
  if (v.integerValue !== undefined && !/^-?\d+$/.test(String(v.integerValue))) return `Invalid value at '${at}' (TYPE_INT64)`;
  if (v.arrayValue) {
    if (inArray) return "Cannot convert an array value in an array value.";
    for (const x of v.arrayValue.values ?? []) {
      const bad = badValue(x, at, true);
      if (bad) return bad;
    }
  }
  for (const [k, x] of Object.entries(v.mapValue?.fields ?? {})) {
    const bad = badValue(x as Value, `${at}.${k}`);
    if (bad) return bad;
  }
  return null;
}

// A field path's segments: a.b, or `odd key`.b with \` and \\ escaped inside backticks.
const segments = (path: string) =>
  [...path.matchAll(/`((?:[^`\\]|\\.)*)`|([^.`]+)/g)].map((m) => (m[1] !== undefined ? m[1].replace(/\\(.)/g, "$1") : m[2]!));

function valueAt(fields: Record<string, Value>, segs: string[]): Value | undefined {
  let cur: Value | undefined = { mapValue: { fields } };
  for (const s of segs) cur = cur?.mapValue?.fields?.[s];
  return cur;
}

function putAt(fields: Record<string, Value>, segs: string[], v: Value | undefined) {
  let f = fields;
  for (const s of segs.slice(0, -1)) {
    if (!f[s]?.mapValue) f[s] = { mapValue: { fields: {} } };
    f = f[s]!.mapValue.fields ??= {};
  }
  if (v === undefined) delete f[segs.at(-1)!];
  else f[segs.at(-1)!] = v;
}

export function startFakeFirebase() {
  const docs = new Map<string, Doc>();
  let sent = 0;
  const seed = () => {
    docs.clear();
    for (const [path, fields] of Object.entries(SEED))
      docs.set(path, { fields: structuredClone(fields), createTime: SEED_TIME, updateTime: SEED_TIME });
  };
  seed();
  const name = (path: string) => `projects/${FAKE_PROJECT}/databases/(default)/documents/${path}`;
  const answer = (path: string, d: Doc) => Response.json({ name: name(path), ...d });

  function patch(req: Recorded, path: string) {
    const fields: Record<string, Value> = req.body?.fields ?? {};
    for (const [k, v] of Object.entries(fields)) {
      const bad = badValue(v, `document.fields[${k}].value`);
      if (bad) return invalid(bad);
    }
    const now = new Date().toISOString().replace("Z", "000Z");
    const old = docs.get(path);
    const mask = req.query.getAll("updateMask.fieldPaths");
    let next = fields;
    if (mask.length) {
      next = structuredClone(old?.fields ?? {});
      for (const p of mask) putAt(next, segments(p), valueAt(fields, segments(p)));
    }
    const doc = { fields: next, createTime: old?.createTime ?? now, updateTime: now };
    docs.set(path, doc);
    return answer(path, doc);
  }

  function send(req: Recorded, project: string) {
    const m = req.body?.message;
    if (!m || typeof m !== "object") return invalid("Request contains an invalid argument.", "INVALID_ARGUMENT");
    const targets = ["token", "topic", "condition"].filter((k) => m[k] !== undefined);
    if (!targets.length) return invalid("Recipient of the message is not set.", "INVALID_ARGUMENT");
    if (targets.length > 1)
      return invalid(`Invalid value at 'message' (oneof), oneof field 'target' is already set. Cannot set '${targets[1]}'`);
    for (const [i, [, v]] of Object.entries(m.data ?? {}).entries())
      if (typeof v !== "string") return invalid(`Invalid value at 'message.data[${i}].value' (TYPE_STRING), ${v}`);
    if (m.topic !== undefined && !/^[a-zA-Z0-9_.~%-]+$/.test(m.topic))
      return invalid("Request contains an invalid argument.", "INVALID_ARGUMENT");
    if (m.token === UNREGISTERED_TOKEN) return googleError(404, "NOT_FOUND", "Requested entity was not found.", "UNREGISTERED");
    return Response.json({ name: `projects/${project}/messages/${1_000_000 + ++sent}` });
  }

  const fake = startFakeHttp((req) => {
    if (req.headers.get("authorization") !== `Bearer ${FAKE_TOKEN}`)
      return googleError(401, "UNAUTHENTICATED", "Request had invalid authentication credentials. Expected OAuth 2 access token, login cookie or other valid authentication credential.");
    const m = /^\/v1\/projects\/([^/]+)\/(.+)$/.exec(req.path);
    if (!m) return googleError(404, "NOT_FOUND", "Not Found");
    const project = decodeURIComponent(m[1]!);
    if (project !== FAKE_PROJECT) return googleError(403, "PERMISSION_DENIED", `Permission denied on resource project ${project}.`);
    if (m[2] === "messages:send" && req.method === "POST") return send(req, project);
    const doc = /^databases\/\(default\)\/documents\/(.+)$/.exec(m[2]!);
    if (doc) {
      const path = doc[1]!.split("/").map(decodeURIComponent).join("/");
      if (req.method === "PATCH") return patch(req, path);
      const d = docs.get(path);
      if (req.method === "GET") return d ? answer(path, d) : googleError(404, "NOT_FOUND", `Document "${name(path)}" not found.`);
    }
    return googleError(404, "NOT_FOUND", "Not Found");
  });

  return {
    ...fake,
    docs,
    reset: () => {
      fake.reset();
      seed();
    },
  };
}

if (import.meta.main) {
  const fake = startFakeFirebase();
  console.log(`fake Firebase on ${fake.url}  (projectId: ${FAKE_PROJECT}, accessToken: ${FAKE_TOKEN})`);
}
