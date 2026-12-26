// ldap/search@1 against OpenLDAP in Docker (fake/server.ts): one test per behaviour the contract promises.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { Client } from "ldapts";
import { BASE, PASSWORD, startLdap } from "../fake/server";
import contract from "../nodes/v1/ldap/search/search.contract.json";
import { textOf } from "../nodes/v1/ldap/lib/ldap";
import search from "../nodes/v1/ldap/search/search";

const PEOPLE = `ou=people,${BASE}`;
const PHOTO = Buffer.from([0xff, 0xd8, 0xff, 0x00, 0x80]);
let server: Awaited<ReturnType<typeof startLdap>>;
beforeAll(async () => {
  server = await startLdap();
  const c = new Client({ url: server.plainUrl });
  await c.bind(server.conn.bindDn, PASSWORD);
  await c.add(PEOPLE, { objectClass: "organizationalUnit", ou: "people" });
  const person = (uid: string, more = {}) => c.add(`uid=${uid},${PEOPLE}`, { objectClass: ["inetOrgPerson"], uid, cn: `Person ${uid}`, sn: uid, userPassword: "her-secret", ...more });
  await person("ana", { cn: ["Ana (São Paulo)", "Ana * Prado"], mail: ["ana@example.com", "a@example.com"], jpegPhoto: PHOTO });
  for (let i = 0; i < 620; i++) await person(`u${i}`);
  await c.unbind();
}, 60_000);
afterAll(() => server?.stop());

const ctx = (conn: object = {}) => ({ connections: { ldap: { ...server.conn, ...conn } } });
async function failure(p: Promise<unknown>) {
  const e: any = await p.then(() => null, (e) => e);
  expect(e).toBeInstanceOf(Error);
  expect(contract.errors).toContain(e.code);
  expect(e.message).not.toContain(PASSWORD);
  return e.code as string;
}
const uids = async (filter: string, values?: Record<string, string>) => (await search({ filter, values, attributes: ["uid"] }, ctx())).entries.map((e) => e.attributes.uid![0]);

describe("ldap/search@1", () => {
  test("a person with their attributes, every one a list, bytes in base64", async () => {
    const { entries, count, more } = await search({ filter: "(&(objectClass=inetOrgPerson)(uid={login}))", values: { login: "ana" } }, ctx());
    expect([count, more]).toEqual([1, false]);
    expect(entries[0]).toMatchObject({ dn: `uid=ana,${PEOPLE}`, attributes: { mail: ["ana@example.com", "a@example.com"], cn: ["Ana (São Paulo)", "Ana * Prado"], jpegPhoto: [PHOTO.toString("base64")] } });
  });

  test("no password ever comes out", async () => {
    const all = await search({ filter: "(uid=ana)", attributes: ["*", "+"] }, ctx());
    expect(Object.keys(all.entries[0]!.attributes).map((k) => k.toLowerCase())).not.toContain("userpassword");
    expect(JSON.stringify(all)).not.toContain("her-secret");
    for (const a of ["userPassword", "USERPASSWORD", "userPassword;x", "unicodePwd", "ms-Mcs-AdmPwd", "msLAPS-EncryptedPassword"]) expect(await failure(search({ filter: "(uid=ana)", attributes: [a] }, ctx()))).toBe("invalid_input");
  });

  test("a value stays one value: nobody widens the search", async () => {
    for (const login of ["*", "ana)(uid=*", "*)(|(uid=*", "a*", "\\2a", "ana\0", "x))(&(objectClass=*"]) expect(await uids("(uid={login})", { login })).toEqual([]);
    expect(await uids("(cn={name})", { name: "Ana (São Paulo)" })).toEqual(["ana"]);
    expect(await uids("(cn={name})", { name: "Ana * Prado" })).toEqual(["ana"]);
    expect(await uids("(cn={part}*)", { part: "Ana (S" })).toEqual(["ana"]); // the star of the filter is its author's
    expect(await failure(search({ filter: "(uid={login})" }, ctx()))).toBe("invalid_input");
    expect(await failure(search({ filter: "(uid={constructor})", values: {} }, ctx()))).toBe("invalid_input");
  });

  test("limit, over several pages, says there is more", async () => {
    const at = async (limit?: number) => {
      const r = await search({ filter: "(uid=u*)", limit, attributes: ["uid"] }, ctx());
      expect(new Set(r.entries.map((e) => e.dn)).size).toBe(r.count);
      return [r.count, r.more];
    };
    expect(await at()).toEqual([100, true]);
    expect(await at(1)).toEqual([1, true]);
    expect(await at(619)).toEqual([619, true]);
    expect(await at(620)).toEqual([620, false]);
    expect(await at(1000)).toEqual([620, false]);
  });

  test("base and scope", async () => {
    expect((await search({ filter: "(objectClass=*)", scope: "base" }, ctx())).entries.map((e) => e.dn)).toEqual([BASE]);
    expect((await search({ filter: "(uid=ana)", scope: "one" }, ctx())).count).toBe(0);
    expect((await search({ filter: "(uid=ana)", scope: "one", base: PEOPLE }, ctx())).count).toBe(1);
  });

  test("refusals", async () => {
    expect(await failure(search({ filter: "(uid=ana" }, ctx()))).toBe("invalid_input");
    expect(await failure(search({ filter: "(uid=ana)", base: `ou=none,${BASE}` }, ctx()))).toBe("not_found");
    expect(await failure(search({ filter: "(uid=ana)", base: "not a dn" }, ctx()))).toBe("invalid_input");
    expect(await failure(search({ filter: "(uid=ana)" }, ctx({ password: "wrong-one" })))).toBe("unauthorized");
    expect(await failure(search({ filter: "(uid=ana)" }, ctx({ url: "ldaps://localhost:9" })))).toBe("upstream_unavailable");
  });

  test("a directory that stops answering", async () => {
    server.pause();
    try {
      expect(await failure(search({ filter: "(uid=ana)", timeoutSeconds: 1 }, ctx()))).toBe("upstream_unavailable");
    } finally {
      server.unpause();
    }
  }, 30_000);

  test("the password never travels in the clear, nor to a server nobody vouches for", async () => {
    const said = (conn: object) => search({ filter: "(uid=ana)" }, ctx(conn)).then((r) => r.count, (e) => e.message as string);
    expect(await said({ url: server.plainUrl })).toContain("in the clear");
    expect(await said({ url: server.plainUrl, startTls: "true" })).toBe(1);
    expect(await said({ url: server.plainUrl, allowPlain: "true" })).toBe(1);
    expect(await said({ ca: "" })).toContain("certificate is not trusted");
    expect(await said({ url: server.plainUrl, startTls: "true", ca: "" })).toContain("certificate is not trusted");
    expect(await said({ password: "" })).toContain("needs the fields"); // many directories take an empty password as nobody
  });
});

test("the ids of Active Directory, as its own tools write them", () => {
  expect(textOf("objectGUID", Buffer.from("33221100554477668899aabbccddeeff", "hex"))).toBe("00112233-4455-6677-8899-aabbccddeeff");
  expect(textOf("objectSid", Buffer.from("01020000000000052000000020020000", "hex"))).toBe("S-1-5-32-544"); // BUILTIN\\Administrators
  expect(textOf("objectSid", Buffer.from("0105", "hex"))).toBe("AQU="); // cut: only its bytes
});
