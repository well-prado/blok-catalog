// A fake Gotenberg (POST /forms/chromium/convert/html) on the shared fake-http kit, for this connector's tests.
// Run alone: bun fake/server.ts   (prints its URL: bind it as the gotenberg connection's url)
// It answers as Gotenberg 8 does: 200 application/pdf with a Gotenberg-Trace header, or a plain-text error (400 for a
// bad form field or a missing index.html, 401 when basic auth is on and the credential is wrong). The PDF has one page
// per `class="page"` element in index.html (at least one), and its text lists the form fields it got, so a test can
// read back what was sent.
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

export const FAKE_USER = "blok";
export const FAKE_PASSWORD = "fake-gotenberg-password";
export const FAKE_TRACE = "fake-trace-1";

const NUMBER = /^\d+(\.\d+)?(in|mm|cm|pt|px)?$/;
const FIELDS = ["paperWidth", "paperHeight", "marginTop", "marginBottom", "marginLeft", "marginRight"];

// A minimal valid PDF with `pages` empty pages.
export function fakePdf(pages: number, note = ""): Uint8Array {
  const objs = ["<< /Type /Catalog /Pages 2 0 R >>", ""];
  const kids: string[] = [];
  for (let i = 0; i < pages; i++) {
    kids.push(`${3 + i} 0 R`);
    objs.push("<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] >>");
  }
  objs[1] = `<< /Type /Pages /Kids [${kids.join(" ")}] /Count ${pages} >>`;
  let out = `%PDF-1.4\n% ${note.replace(/[\r\n]/g, " ")}\n`;
  const offsets: number[] = [];
  objs.forEach((o, i) => {
    offsets.push(out.length);
    out += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}`;
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new TextEncoder().encode(out);
}

// The recorded multipart body (kept as text by the kit) read back as form data.
export async function formOf(req: Recorded): Promise<FormData> {
  return new Response(String(req.body ?? ""), { headers: { "content-type": req.headers.get("content-type") ?? "" } }).formData();
}

const text = (status: number, body: string) => new Response(body, { status, headers: { "content-type": "text/plain; charset=UTF-8" } });

export function startFakeGotenberg(auth?: { username: string; password: string }) {
  return startFakeHttp(async (req) => {
    if (req.path === "/health") return Response.json({ status: "up" });
    if (req.method !== "POST" || req.path !== "/forms/chromium/convert/html") return text(404, "Not Found");
    if (auth) {
      const want = `Basic ${btoa(`${auth.username}:${auth.password}`)}`;
      if (req.headers.get("authorization") !== want) return text(401, "Unauthorized");
    }
    let form: FormData;
    try {
      form = await formOf(req);
    } catch {
      return text(400, "Invalid form data: no multipart body");
    }
    const index = form.getAll("files").find((f) => typeof f !== "string" && f.name === "index.html") as File | undefined;
    if (!index) return text(400, "Invalid form data: form file 'index.html' is required");
    for (const f of FIELDS) {
      const v = form.get(f);
      if (typeof v === "string" && !NUMBER.test(v))
        return text(400, `Invalid form data: form field '${f}' is invalid (got '${v}', resulting to strconv.ParseFloat: parsing "${v}": invalid syntax)`);
    }
    const html = await index.text();
    const pages = Math.max(1, (html.match(/class="page"/g) ?? []).length);
    const sent = [...form.entries()].map(([k, v]) => (typeof v === "string" ? `${k}=${v}` : `${k}:${(v as File).name}`)).join(" ");
    return new Response(Buffer.from(fakePdf(pages, sent)), {
      headers: { "content-type": "application/pdf", "gotenberg-trace": req.headers.get("gotenberg-trace") ?? FAKE_TRACE },
    });
  });
}

if (import.meta.main) {
  const fake = startFakeGotenberg();
  console.log(`fake Gotenberg on ${fake.url}  (bind it as the gotenberg connection's url)`);
}
