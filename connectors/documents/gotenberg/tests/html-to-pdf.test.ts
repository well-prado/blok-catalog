// gotenberg/html-to-pdf@1 against the fake Gotenberg: one test per behaviour the contract promises.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { startFakeHttp } from "../../../../kit/fake-http";
import { FAKE_PASSWORD, FAKE_TRACE, FAKE_USER, fakePdf, formOf, startFakeGotenberg } from "../fake/server";
import contract from "../nodes/v1/gotenberg/html-to-pdf/html-to-pdf.contract.json";
import execute from "../nodes/v1/gotenberg/html-to-pdf/html-to-pdf";

const fake = startFakeGotenberg();
const locked = startFakeGotenberg({ username: FAKE_USER, password: FAKE_PASSWORD });
afterAll(() => {
  fake.stop();
  locked.stop();
});
beforeEach(() => {
  fake.reset();
  locked.reset();
});

const ctx = (gotenberg: Record<string, unknown> = { url: fake.url }, over: Record<string, unknown> = {}) => ({
  runId: "run_1",
  stepKey: "run_1:pdf",
  attempt: 1,
  stepStarts: 1,
  connections: { gotenberg },
  ...over,
});
const PATH = "/forms/chromium/convert/html";

async function failure(p: Promise<unknown>) {
  const e: any = await p.then(() => null, (e) => e);
  expect(e).toBeInstanceOf(Error);
  expect(contract.errors).toContain(e.code);
  expect(String(e.message)).not.toContain(FAKE_PASSWORD);
  return e as Error & { code: string };
}

function fitsContract(out: object) {
  const { properties, required } = contract.output;
  for (const k of Object.keys(out)) expect(Object.keys(properties)).toContain(k);
  for (const k of required) expect(out).toHaveProperty(k);
}

test("posts index.html and the options as multipart, and answers the PDF", async () => {
  const html = '<div class="page">one</div><div class="page">two</div>';
  const out = await execute(
    { html, paper: "A4", marginTop: "1cm", marginBottom: 0.5, landscape: true, printBackground: true, scale: 0.9, pageRanges: "1-2", waitDelay: "500ms", emulatedMediaType: "print" },
    ctx(),
  );
  fitsContract(out);
  expect(out.pageCount).toBe(2);
  expect(out.trace).toBe("run_1:pdf");
  const bytes = Buffer.from(out.contentBase64, "base64");
  expect(bytes.subarray(0, 5).toString()).toBe("%PDF-");
  expect(out.size).toBe(bytes.length);

  expect(fake.requests).toHaveLength(1);
  const req = fake.requests[0]!;
  expect(req).toMatchObject({ method: "POST", path: PATH });
  expect(req.headers.get("content-type")).toStartWith("multipart/form-data");
  expect(req.headers.get("authorization")).toBeNull();
  expect(req.headers.get("gotenberg-trace")).toBe("run_1:pdf");
  const form = await formOf(req);
  const index = form.get("files") as File;
  expect(index.name).toBe("index.html");
  expect(await index.text()).toBe(html);
  expect(Object.fromEntries([...form.entries()].filter(([, v]) => typeof v === "string"))).toEqual({
    paperWidth: "8.27",
    paperHeight: "11.7",
    marginTop: "1cm",
    marginBottom: "0.5",
    landscape: "true",
    printBackground: "true",
    scale: "0.9",
    waitDelay: "500ms",
    emulatedMediaType: "print",
    nativePageRanges: "1-2",
  });
});

test("header, footer and assets go as files beside index.html; paperWidth wins over paper", async () => {
  await execute(
    {
      html: '<link rel="stylesheet" href="style.css"><p>hi</p>',
      headerHtml: "<html><body>Header</body></html>",
      footerHtml: '<html><body><span class="pageNumber"></span></body></html>',
      assets: [{ filename: "style.css", contentBase64: Buffer.from("p { color: red }").toString("base64"), contentType: "text/css" }],
      paper: "Letter",
      paperWidth: "210mm",
    },
    ctx(),
  );
  const form = await formOf(fake.requests[0]!);
  const files = form.getAll("files") as File[];
  expect(files.map((f) => f.name)).toEqual(["index.html", "header.html", "footer.html", "style.css"]);
  expect(await files[3]!.text()).toBe("p { color: red }");
  expect(form.get("paperWidth")).toBe("210mm");
  expect(form.get("paperHeight")).toBe("11");
});

test("nothing optional is sent when not given; a url with a trailing slash works; outside a run no trace", async () => {
  const out = await execute({ html: "<p>x</p>" }, ctx({ url: `${fake.url}/` }, { stepKey: null }));
  expect(out.pageCount).toBe(1);
  expect(out.trace).toBe(FAKE_TRACE);
  const form = await formOf(fake.requests[0]!);
  expect([...form.keys()]).toEqual(["files"]);
});

test("basic auth: the credential goes in Authorization", async () => {
  const out = await execute({ html: "<p>x</p>" }, ctx({ url: locked.url, username: FAKE_USER, password: FAKE_PASSWORD }));
  expect(out.pageCount).toBe(1);
  expect(locked.requests[0]!.headers.get("authorization")).toBe(`Basic ${btoa(`${FAKE_USER}:${FAKE_PASSWORD}`)}`);
});

describe("errors", () => {
  test("no url in the connection: unauthorized, nothing sent", async () => {
    expect((await failure(execute({ html: "<p>x</p>" }, ctx({})))).code).toBe("unauthorized");
    expect(fake.requests).toHaveLength(0);
  });

  test("a wrong or missing credential: unauthorized", async () => {
    expect((await failure(execute({ html: "<p>x</p>" }, ctx({ url: locked.url })))).code).toBe("unauthorized");
    const wrong = { url: locked.url, username: FAKE_USER, password: "nope" };
    expect((await failure(execute({ html: "<p>x</p>" }, ctx(wrong)))).code).toBe("unauthorized");
  });

  test("a form value Gotenberg refuses: invalid_input, in Gotenberg's words", async () => {
    const e = await failure(execute({ html: "<p>x</p>", marginTop: "1furlong" as any }, ctx()));
    expect(e.code).toBe("invalid_input");
    expect(e.message).toContain("form field 'marginTop' is invalid");
  });

  test("an asset with a path or a reserved name: invalid_input, nothing sent", async () => {
    for (const filename of ["../x.png", "footer.html"]) {
      const e = await failure(execute({ html: "<p>x</p>", assets: [{ filename, contentBase64: "AA==" }] }, ctx()));
      expect(e.code).toBe("invalid_input");
    }
    expect(fake.requests).toHaveLength(0);
  });

  for (const [status, code] of [[403, "forbidden"], [404, "not_found"], [409, "conflict"], [413, "invalid_input"], [429, "rate_limited"], [500, "upstream_unavailable"], [503, "upstream_unavailable"]] as const)
    test(`${status}: ${code}`, async () => {
      fake.script({ path: PATH, status, body: { message: "said by gotenberg" } });
      const e = await failure(execute({ html: "<p>x</p>" }, ctx()));
      expect(e.code).toBe(code);
      expect(e.message).toContain("said by gotenberg");
      expect(contract.retryable.includes(code)).toBe(["rate_limited", "upstream_unavailable"].includes(code));
    });

  test("a 200 that is not a PDF: upstream_unavailable", async () => {
    fake.script({ path: PATH, status: 200, body: { ok: true } });
    expect((await failure(execute({ html: "<p>x</p>" }, ctx()))).code).toBe("upstream_unavailable");
  });

  test("a dropped connection: upstream_unavailable", async () => {
    fake.script({ path: PATH, drop: true });
    expect((await failure(execute({ html: "<p>x</p>" }, ctx()))).code).toBe("upstream_unavailable");
  });

  test("nothing listening: upstream_unavailable, and the url's credential is not in the message", async () => {
    const e = await failure(execute({ html: "<p>x</p>" }, ctx({ url: `http://user:${FAKE_PASSWORD}@127.0.0.1:9` })));
    expect(e.code).toBe("upstream_unavailable");
  });

  test("a PDF over 5 MB: gotenberg_too_large", async () => {
    const big = startFakeHttp(() => new Response(Buffer.concat([Buffer.from(fakePdf(1)), Buffer.alloc(5 * 1024 * 1024)]), { headers: { "content-type": "application/pdf" } }));
    try {
      expect((await failure(execute({ html: "<p>x</p>" }, ctx({ url: big.url })))).code).toBe("gotenberg_too_large");
    } finally {
      big.stop();
    }
  });

  test("no answer in time: timeout, which is retryable (the conversion changes nothing)", async () => {
    expect(contract.retryable).toContain("timeout");
    const slow = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => new Promise<Response>(() => {}) });
    const realTimeout = AbortSignal.timeout;
    AbortSignal.timeout = () => realTimeout.call(AbortSignal, 50);
    try {
      expect((await failure(execute({ html: "<p>x</p>" }, ctx({ url: `http://127.0.0.1:${slow.port}` })))).code).toBe("timeout");
    } finally {
      AbortSignal.timeout = realTimeout;
      slow.stop(true);
    }
  });
});
