// A fake Cloudinary Upload API (POST /v1_1/{cloud}/image/upload) on the shared fake-http kit.
// Run alone: bun fake/server.ts   (prints its URL and credentials: bind them as the cloudinary connection's fields)
// It checks the signature as Cloudinary does (SHA-1 of the sorted signed parameters + the API secret), keeps what was
// uploaded by public id, and with overwrite=false answers an id it already has with that image and existing: true.
// Failures are {error: {message}} with 400, 401, 404 or 420.
import { createHash } from "node:crypto";
import { startFakeHttp } from "../../../../kit/fake-http";

export const FAKE_CLOUD = "demo-cloud";
export const FAKE_API_KEY = "123456789012345";
export const FAKE_SECRET = "fake-cloud-secret";
export const FAKE_PNG_1X1 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/iZk9HQAAAABJRU5ErkJggg==";

const error = (status: number, message: string) => Response.json({ error: { message } }, { status });
const UNSIGNED = new Set(["file", "cloud_name", "resource_type", "api_key", "signature"]);

export function startFakeCloudinary() {
  const stored = new Map<string, any>();
  let n = 0;
  const fake = startFakeHttp((req) => {
    const m = /^\/v1_1\/([^/]+)\/image\/upload$/.exec(req.path);
    if (!m || req.method !== "POST") return error(404, "Not found");
    if (decodeURIComponent(m[1]!) !== FAKE_CLOUD) return error(404, `Invalid cloud_name ${m[1]}`);
    const p = new URLSearchParams(typeof req.body === "string" ? req.body : "");
    if (p.get("api_key") !== FAKE_API_KEY) return error(401, `Unknown API key ${p.get("api_key")}`);
    const signed = [...p.keys()].filter((k) => !UNSIGNED.has(k)).sort();
    const toSign = signed.map((k) => `${k}=${p.get(k)}`).join("&");
    if (createHash("sha1").update(toSign + FAKE_SECRET).digest("hex") !== p.get("signature"))
      return error(401, `Invalid Signature ${p.get("signature")}. String to sign - '${toSign}'.`);
    const file = p.get("file") ?? "";
    const dm = /^data:(image\/[a-z0-9.+-]+);base64,(.+)$/.exec(file);
    if (!dm) return error(400, "Invalid image file");
    const publicId = [p.get("folder"), p.get("public_id") ?? `rnd${++n}`].filter(Boolean).join("/");
    const had = stored.get(publicId);
    if (had && p.get("overwrite") === "false") return Response.json({ ...had, existing: true });
    const format = dm[1]!.split("/")[1]!.replace("jpeg", "jpg");
    const version = 1_766_200_000 + ++n;
    const asset = {
      asset_id: `asset${n}`,
      public_id: publicId,
      version,
      version_id: `v${n}`,
      signature: "fakesig",
      width: 1,
      height: 1,
      format,
      resource_type: "image",
      created_at: "2026-12-20T09:00:00Z",
      tags: p.get("tags")?.split(",") ?? [],
      bytes: Buffer.from(dm[2]!, "base64").length,
      type: "upload",
      etag: "fakeetag",
      placeholder: false,
      url: `http://res.cloudinary.com/${FAKE_CLOUD}/image/upload/v${version}/${publicId}.${format}`,
      secure_url: `https://res.cloudinary.com/${FAKE_CLOUD}/image/upload/v${version}/${publicId}.${format}`,
      original_filename: "file",
    };
    stored.set(publicId, asset);
    return Response.json(asset);
  });
  return { ...fake, stored, reset: () => (fake.reset(), stored.clear()) };
}

if (import.meta.main) {
  const fake = startFakeCloudinary();
  console.log(`fake Cloudinary on ${fake.url}  (cloudName: ${FAKE_CLOUD}, apiKey: ${FAKE_API_KEY}, apiSecret: ${FAKE_SECRET})`);
}
