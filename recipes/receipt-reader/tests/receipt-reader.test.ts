// The recipe ejected into a real app with the openai and google-sheets connectors, run under blokctl dev --workers against
// their fakes.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { FAKE_KEY, startFakeOpenAI } from "../../../connectors/ai/openai/fake/server";
import { eventually, hasBlokctl, recipeApp, type RecipeApp } from "../../../kit/blok-app";
import { startFakeHttp } from "../../../kit/fake-http";

const CHAT = "/v1/chat/completions";
const receipt = { readable: true, merchant: "=Padaria", taxId: null, date: "2026-12-20", total: "1234.50", currency: "BRL", category: "Food", items: [{ description: "Pão", amount: "1234.50" }] };

describe.skipIf(!hasBlokctl)("receipt-reader", () => {
  const openai = startFakeOpenAI();
  const sheets = startFakeHttp(() => Response.json({ spreadsheetId: "S1", updates: { updatedRange: "Receipts!A2:G2", updatedRows: 1, updatedCells: 7 } }));
  const says = (json: object) => openai.script({ path: CHAT, body: { choices: [{ index: 0, message: { role: "assistant", content: JSON.stringify(json) }, finish_reason: "stop" }], usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 } } });
  let app: RecipeApp;
  beforeAll(async () => {
    app = await recipeApp("receipt-reader", {
      connections: {
        openai: { provider: "openai", fields: { apiKey: FAKE_KEY, apiBase: `${openai.url}/v1` } },
        sheets: { provider: "google", fields: { accessToken: "fake", apiBase: sheets.url } },
      },
      env: { BLOK_PUBLIC_AI_MODEL: "fake-model", BLOK_PUBLIC_RECEIPTS_SHEET: "S1", BLOK_PUBLIC_RECEIPTS_RANGE: "Receipts!A:G" },
      workers: true,
    });
  }, 60_000);
  afterAll(() => {
    app?.stop();
    openai.stop();
    sheets.stop();
  });

  const send = async (picture: string, user = "ana") => {
    const res = await fetch(`${app.url}/receipts`, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer dev:${user}` }, body: JSON.stringify({ contentBase64: btoa(picture), contentType: "image/png" }) });
    return { status: res.status, body: await res.json() };
  };
  const list = async (user: string) => (await (await fetch(`${app.url}/receipts`, { headers: { authorization: `Bearer dev:${user}` } })).json()).receipts;

  test("reads the picture, keeps it in cents and adds its line to the sheet, tried again while Google is busy", async () => {
    says(receipt);
    sheets.script({ path: "/v4/spreadsheets/S1/values/*", status: 429, headers: { "retry-after": "1" }, body: { error: { code: 429, message: "slow", status: "RESOURCE_EXHAUSTED" } } });
    const got = await send("one");
    expect(got).toMatchObject({ status: 201, body: { merchant: "=Padaria", taxId: null, date: "2026-12-20", totalCents: 123450, currency: "BRL", items: [{ description: "Pão" }] } });
    const lines = () => sheets.requests.map((r) => [r.query.get("valueInputOption"), r.body.values]);
    await eventually(() => lines().length === 2, 30_000);
    expect(lines()[1]).toEqual(["RAW", [["2026-12-20", "=Padaria", "", "Food", 1234.5, "BRL", "ana"]]]);
    expect(await list("ana")).toMatchObject([{ id: got.body.id, totalCents: 123450 }]);
    expect(await list("bia")).toEqual([]);
  }, 60_000);

  test("the same picture twice counts once, for each person", async () => {
    const asked = openai.requestsTo(CHAT, "POST").length;
    expect((await send("one")).status).toBe(409);
    expect(openai.requestsTo(CHAT, "POST")).toHaveLength(asked);
    says(receipt);
    expect((await send("one", "bia")).status).toBe(201);
  }, 30_000);

  test("what is no receipt, or has a total that is no amount, is refused and not kept", async () => {
    says({ ...receipt, readable: false, merchant: "", total: "", currency: "" });
    expect(await send("cat")).toMatchObject({ status: 422, body: { error: "unreadable" } });
    says({ ...receipt, total: "about 20" });
    expect((await send("blurred")).status).toBe(422);
    expect(await list("ana")).toHaveLength(1);
  }, 30_000);
});
