// The recipe ejected into a real app with the openai, qdrant and anthropic connectors and the document/extract-text node,
// run under blokctl dev --workers against their fakes (the fake embeddings are 3 numbers, the fake Qdrant's "docs"
// collection 3-dimensional, and the fake Claude echoes the prompt it got, which shows what the answer was given).
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { join } from "node:path";
import { FAKE_KEY as ANTHROPIC_KEY, startFakeAnthropic } from "../../../connectors/ai/anthropic/fake/server";
import { FAKE_KEY as OPENAI_KEY, startFakeOpenAI } from "../../../connectors/ai/openai/fake/server";
import { COLLECTION, FAKE_KEY as QDRANT_KEY, startFakeQdrant } from "../../../connectors/data/qdrant/fake/server";
import { eventually, hasBlokctl, recipeApp, type RecipeApp } from "../../../kit/blok-app";

const CATALOG = join(import.meta.dir, "../../..");

// A one-page PDF whose text layer holds `lines` (Helvetica, one line each), with a correct xref table.
export function pdfOf(lines: string[]): string {
  const esc = (s: string) => s.replace(/[\\()]/g, (c) => `\\${c}`);
  const content = `BT /F1 12 Tf 72 720 Td 14 TL ${lines.map((l) => `(${esc(l)}) Tj T*`).join(" ")} ET`;
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  let out = "%PDF-1.4\n";
  const offsets: number[] = [];
  objects.forEach((o, i) => {
    offsets.push(out.length);
    out += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((n) => `${String(n).padStart(10, "0")} 00000 n \n`).join("")}`;
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, "latin1").toString("base64");
}

const MANUAL = [
  "The warranty covers every part of the bicycle for two years from the day of purchase.",
  "Brakes must be adjusted by an authorized shop every six months to keep the warranty.",
  "The frame is made of aluminium and weighs eleven kilograms without accessories.",
];

describe.skipIf(!hasBlokctl)("rag", () => {
  const openai = startFakeOpenAI();
  const qdrant = startFakeQdrant();
  const anthropic = startFakeAnthropic();
  let app: RecipeApp;
  beforeAll(async () => {
    app = await recipeApp("rag", {
      connections: {
        openai: { provider: "openai", fields: { apiKey: OPENAI_KEY, apiBase: `${openai.url}/v1` } },
        qdrant: { provider: "qdrant", fields: { apiBase: qdrant.url, apiKey: QDRANT_KEY } },
        anthropic: { provider: "anthropic", fields: { apiKey: ANTHROPIC_KEY, apiBase: anthropic.url } },
      },
      env: { BLOK_PUBLIC_RAG_COLLECTION: COLLECTION },
      workers: true,
      // The two setup steps the README names: add the extraction node (a single catalog node, not part of a connector),
      // then install the package it brings (unpdf).
      edit: (dir) => {
        const run = Bun.spawnSync([Bun.env.BLOKCTL ?? "blokctl", "node", "add", "document/extract-text@1", "--from", CATALOG], { cwd: dir, stdout: "pipe", stderr: "pipe" });
        if (run.exitCode !== 0) throw new Error(`node add failed: ${run.stdout}${run.stderr}`);
        const install = Bun.spawnSync(["bun", "install"], { cwd: dir, stdout: "pipe", stderr: "pipe" });
        if (install.exitCode !== 0) throw new Error(`bun install failed: ${install.stdout}${install.stderr}`);
      },
    });
  }, 120_000);
  afterAll(() => {
    app?.stop();
    openai.stop();
    qdrant.stop();
    anthropic.stop();
  });

  const call = async (method: string, path: string, user: string | null, body?: unknown) => {
    const headers: Record<string, string> = { "content-type": "application/json" };
    if (user) headers.authorization = `Bearer dev:${user}`;
    const res = await fetch(`${app.url}${path}`, { method, headers, body: body && JSON.stringify(body) });
    return { status: res.status, body: await res.json() };
  };
  const upsertsOf = (documentId: string) =>
    qdrant.requestsTo(`/collections/${COLLECTION}/points`, "PUT").flatMap((r: any) => r.body.points).filter((p: any) => p.payload.documentId === documentId);

  test("a PDF is extracted, chunked, embedded and stored under its owner; a question is answered from it with sources", async () => {
    const res = await call("POST", "/rag/documents", "ana", { title: "Bike manual", contentBase64: pdfOf(MANUAL) });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ title: "Bike manual", pages: 1, chunks: 1, status: "ready" });
    const points = upsertsOf(res.body.documentId);
    expect(points).toHaveLength(1);
    expect(points[0].payload).toMatchObject({ owner: "ana", title: "Bike manual", chunk: 0 });
    expect(points[0].payload.text).toContain("two years");
    expect(points[0].vector).toHaveLength(3);
    expect(openai.requestsTo("/v1/embeddings", "POST").at(-1)?.body).toMatchObject({ model: "text-embedding-3-small" });

    const asked = await call("POST", "/rag/ask", "ana", { question: "How long is the warranty?" });
    expect(asked.status).toBe(200);
    expect(asked.body.sources).toHaveLength(1);
    expect(asked.body.sources[0]).toMatchObject({ score: expect.any(Number), metadata: { documentId: res.body.documentId, title: "Bike manual", owner: "ana" } });
    // The fake Claude echoes its prompt: the answer was given the excerpt and the question.
    expect(asked.body.answer).toContain("two years");
    expect(asked.body.answer).toContain("How long is the warranty?");
    const sent = anthropic.requestsTo("/v1/messages", "POST").at(-1)?.body;
    expect(sent).toMatchObject({ model: "claude-opus-5-5", max_tokens: 1024 });

    expect((await call("GET", "/rag/documents", "ana")).body.documents).toEqual([
      expect.objectContaining({ id: res.body.documentId, title: "Bike manual", chunks: 1, status: "ready" }),
    ]);
  }, 30_000);

  test("a Word file and an RTF, whose pages nobody counted, are read the same way", async () => {
    const samples = (await Bun.file(join(CATALOG, "nodes/document/extract-text/nodes/v1/document/extract-text/extract-text.test.json")).json()).cases;
    const sample = (name: string) => samples.find((c: any) => c.name === name).input.contentBase64;
    const word = await call("POST", "/rag/documents", "word", { title: "Contract", contentBase64: sample("a Word file") });
    expect(word).toMatchObject({ status: 201, body: { chunks: 1, status: "ready" } });
    expect(upsertsOf(word.body.documentId)[0].payload.text).toContain("O prazo é de 12 meses");
    expect(await call("POST", "/rag/documents", "word", { title: "Note", contentBase64: sample("an RTF") })).toMatchObject({ status: 201, body: { pages: null } });
    expect((await call("POST", "/rag/documents", "word", { title: "Locked", contentBase64: sample("a Word file with a password") })).status).toBe(422);
    expect((await call("POST", "/rag/ask", "word", { question: "How long is it?" })).body.answer).toContain("O prazo é de 12 meses");
  }, 30_000);

  test("a long PDF becomes several overlapping chunks, one point each", async () => {
    const long = Array.from({ length: 60 }, (_, i) => `Section ${i} explains the maintenance of part number ${i} in plain words for riders.`);
    const res = await call("POST", "/rag/documents", "long", { title: "Long", contentBase64: pdfOf(long) });
    expect(res.status).toBe(201);
    expect(res.body.chunks).toBeGreaterThan(1);
    expect(upsertsOf(res.body.documentId).map((p: any) => p.payload.chunk).sort((a: number, b: number) => a - b)).toEqual(
      Array.from({ length: res.body.chunks }, (_, i) => i),
    );
  }, 30_000);

  test("a question finds only the asker's documents", async () => {
    await call("POST", "/rag/documents", "bia", { title: "Bia's secret notes", contentBase64: pdfOf(["The vault code is 4242."]) });
    const asked = await call("POST", "/rag/ask", "carl", { question: "What is the vault code?" });
    expect(asked.status).toBe(200);
    expect(asked.body.sources).toEqual([]);
    expect(asked.body.answer).not.toContain("4242");
  }, 30_000);

  test("without signing in, or with a file of another kind, nothing is indexed", async () => {
    expect((await call("POST", "/rag/documents", null, { title: "x", contentBase64: pdfOf(MANUAL) })).status).toBe(401);
    expect((await call("POST", "/rag/ask", null, { question: "anything?" })).status).toBe(401);
    const before = qdrant.requestsTo(`/collections/${COLLECTION}/points`, "PUT").length;
    expect((await call("POST", "/rag/documents", "ana", { title: "x", contentBase64: Buffer.from("just text").toString("base64") })).status).toBe(422);
    expect(qdrant.requestsTo(`/collections/${COLLECTION}/points`, "PUT").length).toBe(before);
  }, 30_000);

  test("asking past the rate limit is a 429", async () => {
    const codes: number[] = [];
    for (let i = 0; i < 32; i++) codes.push((await call("POST", "/rag/ask", "chatty", { question: `question ${i}?` })).status);
    expect(codes.slice(0, 30).every((c) => c === 200)).toBe(true);
    expect(codes.at(-1)).toBe(429);
  }, 60_000);

  test("while Qdrant is down the ingest is retried in the background until the document is ready", async () => {
    qdrant.script({ method: "PUT", path: `/collections/${COLLECTION}/points`, status: 503, times: 2 });
    const res = await call("POST", "/rag/documents", "outage", { title: "Outage", contentBase64: pdfOf(MANUAL) });
    expect([202, 503]).toContain(res.status);
    const doc = await eventually(async () => {
      const { body } = await call("GET", "/rag/documents", "outage");
      return body.documents.find((d: any) => d.status === "ready");
    }, 30_000);
    expect(upsertsOf(doc.id)).not.toHaveLength(0);
  }, 40_000);
});
