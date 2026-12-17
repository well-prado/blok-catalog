// A fake Google Drive API v3 (files.list, files.create by multipart upload, files.get with alt=media) on the shared
// fake-http kit. Run alone: bun fake/server.ts   (prints its URL and token: bind them as the drive connection's
// apiBase and accessToken). Answers follow the documented shapes: a FileList, a File, the raw bytes, and Google's
// {error: {code, message, errors: [{reason}]}} on failure.
import { startFakeHttp } from "../../../../kit/fake-http";

export const FAKE_TOKEN = "ya29.fake-drive-token";
export const NO_SCOPE_TOKEN = "ya29.fake-drive-no-scope"; // a valid token without the drive scope: 403
export const FOLDER_ID = "folder-reports";
export const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0xff]);
export const MODIFIED = "2026-12-01T10:00:00.000Z";

type File = { id: string; name: string; mimeType: string; parents: string[]; content?: Uint8Array<ArrayBuffer> };

const seed = (): File[] => [
  { id: FOLDER_ID, name: "Reports", mimeType: "application/vnd.google-apps.folder", parents: [] },
  { id: "file-notes", name: "notes.txt", mimeType: "text/plain", parents: [FOLDER_ID], content: new TextEncoder().encode("olá\nworld") },
  { id: "file-logo", name: "logo.png", mimeType: "image/png", parents: [FOLDER_ID], content: PNG },
  { id: "doc-plan", name: "Plan", mimeType: "application/vnd.google-apps.document", parents: [FOLDER_ID] },
];

const googleError = (code: number, reason: string, message: string) =>
  Response.json({ error: { code, message, errors: [{ message, domain: "global", reason }] } }, { status: code });

const view = (f: File) => ({
  kind: "drive#file",
  id: f.id,
  name: f.name,
  mimeType: f.mimeType,
  parents: f.parents,
  modifiedTime: MODIFIED,
  ...(f.content ? { size: String(f.content.length) } : {}), // Drive gives an int64 as a string; none for Google Docs
});

// The few q clauses the fake understands, joined by "and"; anything else is an invalid query, as Drive answers.
const STR = "'((?:[^'\\\\]|\\\\.)*)'";
const CLAUSES: [RegExp, (f: File, v: string) => boolean][] = [
  [new RegExp(`^name contains ${STR}$`), (f, v) => f.name.includes(v)],
  [new RegExp(`^name = ${STR}$`), (f, v) => f.name === v],
  [new RegExp(`^${STR} in parents$`), (f, v) => f.parents.includes(v)],
  [new RegExp(`^mimeType = ${STR}$`), (f, v) => f.mimeType === v],
  [new RegExp(`^mimeType != ${STR}$`), (f, v) => f.mimeType !== v],
  [/^trashed = (false)$/, () => true],
];
function filter(q: string): ((f: File) => boolean) | null {
  const tests = q.split(/\s+and\s+/i).map((clause) => {
    for (const [re, ok] of CLAUSES) {
      const m = re.exec(clause.trim());
      if (m) return (f: File) => ok(f, m[1]!.replace(/\\(.)/g, "$1"));
    }
    return null;
  });
  return tests.every(Boolean) ? (f) => tests.every((t) => t!(f)) : null;
}

// multipart/related: [metadata JSON, media]. The kit hands the body over as text, so non-UTF-8 bytes do not survive.
function parseMultipart(contentType: string | null, text: string) {
  const boundary = /boundary="?([^";]+)"?/.exec(contentType ?? "")?.[1];
  if (!boundary || !/^multipart\/related/i.test(contentType ?? "")) return null;
  const parts = text.split(`--${boundary}`).slice(1, -1).map((p) => {
    const i = p.indexOf("\r\n\r\n");
    return { head: p.slice(0, i), body: p.slice(i + 4, -2) };
  });
  if (parts.length !== 2) return null;
  try {
    return { meta: JSON.parse(parts[0]!.body), mediaType: /content-type:\s*([^\r\n]+)/i.exec(parts[1]!.head)?.[1], media: parts[1]!.body };
  } catch {
    return null;
  }
}

export function startFakeDrive() {
  let files = seed();
  let nextId = 1;
  const http = startFakeHttp((req) => {
    const auth = req.headers.get("authorization");
    if (auth === `Bearer ${NO_SCOPE_TOKEN}`) return googleError(403, "insufficientPermissions", "Request had insufficient authentication scopes.");
    if (auth !== `Bearer ${FAKE_TOKEN}`) return googleError(401, "authError", "Invalid Credentials");

    if (req.method === "GET" && req.path === "/drive/v3/files") {
      const size = Number(req.query.get("pageSize") ?? 100);
      if (!Number.isInteger(size) || size < 1 || size > 1000)
        return googleError(400, "invalid", `Invalid value '${req.query.get("pageSize")}'. Values must be within the range: [1, 1000]`);
      const keep = filter(req.query.get("q") ?? "trashed = false");
      if (!keep) return googleError(400, "invalid", "Invalid Value");
      const from = Number(req.query.get("pageToken") ?? 0);
      const all = files.filter(keep);
      const page = all.slice(from, from + size).map(view);
      return Response.json({ kind: "drive#fileList", incompleteSearch: false, files: page, ...(from + size < all.length ? { nextPageToken: String(from + size) } : {}) });
    }

    if (req.method === "POST" && req.path === "/upload/drive/v3/files") {
      if (req.query.get("uploadType") !== "multipart") return googleError(400, "invalid", "Invalid uploadType value.");
      const mp = parseMultipart(req.headers.get("content-type"), typeof req.body === "string" ? req.body : "");
      if (!mp) return googleError(400, "badContent", "Bad multipart request.");
      const parents: string[] = mp.meta.parents ?? [];
      const missing = parents.find((p) => !files.some((f) => f.id === p));
      if (missing) return googleError(404, "notFound", `File not found: ${missing}.`);
      const file: File = {
        id: `file-new-${nextId++}`,
        name: mp.meta.name ?? "Untitled",
        mimeType: mp.meta.mimeType ?? mp.mediaType ?? "application/octet-stream",
        parents,
        content: new TextEncoder().encode(mp.media),
      };
      files.push(file);
      return Response.json(view(file));
    }

    const m = /^\/drive\/v3\/files\/([^/]+)$/.exec(req.path);
    if (req.method === "GET" && m) {
      const id = decodeURIComponent(m[1]!);
      const file = files.find((f) => f.id === id);
      if (!file) return googleError(404, "notFound", `File not found: ${id}.`);
      if (req.query.get("alt") !== "media") return Response.json(view(file));
      if (!file.content)
        return googleError(403, "fileNotDownloadable", "Only files with binary content can be downloaded. Use Export with Docs Editors files.");
      return new Response(file.content, { headers: { "content-type": file.mimeType } });
    }
    return googleError(404, "notFound", "Not Found");
  });
  return {
    ...http,
    files: () => files,
    reset: () => {
      http.reset();
      files = seed();
      nextId = 1;
    },
  };
}

if (import.meta.main) {
  const fake = startFakeDrive();
  console.log(`fake Google Drive on ${fake.url}  (accessToken: ${FAKE_TOKEN}, folder: ${FOLDER_ID})`);
}
