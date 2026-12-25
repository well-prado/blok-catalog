// Search engines, vector stores and databases, each in its own container.
import type { Kit, Service } from "./live";
import { same } from "./values";

const KEY = `live-${crypto.randomUUID()}`;
const BOOKS = [{ id: "b1", title: "Dom Casmurro", year: 1899, genre: "romance" }, { id: "b2", title: "Vidas Secas", year: 1938, genre: "romance" }, { id: "b3", title: "Mensagem", year: 1934, genre: "poesia" }];
const ids = (list: any[], field = "id") => list.map((x) => x[field]);
// An engine that indexes in the background: ask until it answers what was written.
const settled = async (check: () => Promise<unknown[]>, want: unknown[], kit: Kit) =>
  kit.until(async () => same("what was indexed", await check(), want), 30);

/* A vector store's cases: closest first, a filter, a list value, an id that is no UUID, a second write over the first. */
const vectors = (family: string, collection: string, more: object = {}): Service["cases"] => async (call) => {
  const uuid = "6f1b1d2e-5c0a-4d3b-9a63-0f6b1c2d3e4f";
  const items = [{ id: "doc-1", vector: [1, 0, 0], metadata: { lang: "pt", page: 1 } }, { id: uuid, vector: [0.9, 0.1, 0], metadata: { lang: "en", page: 2 } }, { id: "doc-3", vector: [0, 0, 1], metadata: { lang: "pt", page: 3 } }];
  same("written", await call("three, one with a UUID", `${family}/upsert@1`, { collection, items }), { upserted: 3 });
  const near = await call("closest first", `${family}/query@1`, { collection, vector: [1, 0, 0], topK: 2, ...more });
  same("the closest", near.matches.map((m: any) => [m.id, m.metadata?.lang]), [["doc-1", "pt"], [uuid, "en"]]);
  const pt = await call("a filter", `${family}/query@1`, { collection, vector: [1, 0, 0], topK: 5, filter: { lang: "pt" }, ...more });
  same("the filtered", ids(pt.matches), ["doc-1", "doc-3"]);
  same("a filter by number", ids((await call("a number", `${family}/query@1`, { collection, vector: [1, 0, 0], topK: 5, filter: { page: 3 }, ...more })).matches), ["doc-3"]);
  await call("over the first", `${family}/upsert@1`, { collection, items: [{ id: "doc-1", vector: [0, 1, 0], metadata: { lang: "es", page: 9 } }] });
  const again = await call("the new vector", `${family}/query@1`, { collection, vector: [0, 1, 0], topK: 1, ...more });
  same("the item written over", again.matches.map((m: any) => [m.id, m.metadata?.page]), [["doc-1", 9]]);
  await call("a vector of another size", `${family}/query@1`, { collection, vector: [1, 0], topK: 1, ...more }, { fails: "invalid_input" });
  await call("a wrong key", `${family}/query@1`, { collection, vector: [1, 0, 0], topK: 1, ...more }, { fails: "unauthorized", on: "bad" });
};

const elasticCases: Service["cases"] = async (call) => {
  same("written", await call("three", "elasticsearch/index-documents@1", { index: "books", documents: BOOKS, waitVisible: true }), { status: "done", count: 3 });
  const words = await call("words", "elasticsearch/query@1", { index: "books", q: "vidas" });
  same("the match", [words.total, words.hits[0]?.id ?? words.hits[0]?._id], [1, "b2"]);
  const page = await call("a filter, a sort and a page", "elasticsearch/query@1", { index: "books", filter: "genre:romance AND year:>1800", sort: [{ year: "desc" }], limit: 1 });
  same("the first page", [page.total, page.hits[0].title], [2, "Vidas Secas"]);
  const next = await call("the next page", "elasticsearch/query@1", { index: "books", filter: "genre:romance AND year:>1800", sort: [{ year: "desc" }], limit: 1, cursor: page.cursor });
  same("the second page", next.hits[0].title, "Dom Casmurro");
  await call("its own query", "elasticsearch/query@1", { index: "books", query: { range: { year: { gte: 1930 } } } });
  same("deleted", (await call("one that is there, one that is not", "elasticsearch/delete-documents@1", { index: "books", ids: ["b1", "nope"], waitVisible: true })).status, "done");
  same("what is left", (await call("the rest", "elasticsearch/query@1", { index: "books" })).total, 2);
  await call("a filter that does not parse", "elasticsearch/query@1", { index: "books", filter: "year:[" }, { fails: "invalid_input" });
  await call("no such index", "elasticsearch/query@1", { index: "nope" }, { fails: "not_found" });
  await call("a document that does not fit", "elasticsearch/index-documents@1", { index: "books", documents: [{ id: "b9", year: "ontem" }] }, { fails: "invalid_input" });
};

export const ENGINES: Record<string, Service> = {
  elasticsearch: {
    connector: "elasticsearch",
    async up(kit) {
      const url = "http://localhost:18101";
      await kit.start("es", "docker.elastic.co/elasticsearch/elasticsearch:9.2.0", { ports: ["18101:9200"], env: { "discovery.type": "single-node", ELASTIC_PASSWORD: KEY, "xpack.security.http.ssl.enabled": "false", "cluster.routing.allocation.disk.threshold_enabled": "false", ES_JAVA_OPTS: "-Xms512m -Xmx512m" } });
      const auth = { authorization: `Basic ${btoa(`elastic:${KEY}`)}` };
      await kit.until(() => kit.json("GET", `${url}/_cluster/health?wait_for_status=yellow&timeout=5s`, auth));
      const { encoded } = await kit.json("POST", `${url}/_security/api_key`, auth, { name: "live" });
      return { connection: { url, apiKey: encoded }, bad: { url, username: "elastic", password: "wrong" } };
    },
    async cases(call, kit) {
      await elasticCases(call, kit);
      await call("a wrong password", "elasticsearch/query@1", { index: "books" }, { fails: "unauthorized", on: "bad" });
    },
  },

  opensearch: {
    connector: "elasticsearch",
    async up(kit) {
      const url = "http://localhost:18108";
      // Its security plugin wants certificates, so this one runs without it and asks for no login.
      await kit.start("opensearch", "opensearchproject/opensearch:3", { ports: ["18108:9200"], env: { "discovery.type": "single-node", DISABLE_SECURITY_PLUGIN: "true", DISABLE_INSTALL_DEMO_CONFIG: "true", "cluster.routing.allocation.disk.threshold_enabled": "false", OPENSEARCH_JAVA_OPTS: "-Xms512m -Xmx512m" } });
      await kit.until(() => kit.json("GET", `${url}/_cluster/health?wait_for_status=yellow&timeout=5s`, {}));
      return { connection: { url } };
    },
    cases: elasticCases,
  },

  meilisearch: {
    connector: "meilisearch",
    async up(kit) {
      const apiBase = "http://localhost:18102";
      await kit.start("meili", "getmeili/meilisearch:latest", { ports: ["18102:7700"], env: { MEILI_MASTER_KEY: KEY, MEILI_NO_ANALYTICS: "true" } });
      await kit.until(() => kit.json("GET", `${apiBase}/health`, {}));
      await kit.json("PATCH", `${apiBase}/indexes/books/settings`, { authorization: `Bearer ${KEY}` }, { filterableAttributes: ["genre", "year"], sortableAttributes: ["year"] });
      return { connection: { apiBase, apiKey: KEY }, bad: { apiBase, apiKey: "wrong" } };
    },
    async cases(call, kit) {
      const search = async (label: string, input: object = {}) => call(label, "meilisearch/search@1", { index: "books", ...input });
      await call("three", "meilisearch/index@1", { index: "books", documents: BOOKS, primaryKey: "id" });
      await settled(async () => ids((await search("the three", { sort: ["year:asc"] })).hits), ["b1", "b3", "b2"], kit);
      const page = await search("filter, facets, sort and page", { filter: "genre = romance", facets: ["genre"], sort: ["year:desc"], limit: 1 });
      same("the first page", [page.total, page.hits[0].title, page.facets], [2, "Vidas Secas", [{ field: "genre", values: [{ value: "romance", count: 2 }] }]]);
      same("the second page", (await search("the next page", { filter: "genre = romance", sort: ["year:desc"], limit: 1, cursor: page.cursor })).hits[0].title, "Dom Casmurro");
      same("a typo", ids((await search("a typo", { q: "vidaz" })).hits), ["b2"]);
      await call("part of one", "meilisearch/index@1", { index: "books", documents: [{ id: "b1", year: 1900 }], mode: "update" });
      await settled(async () => (await search("the part", { q: "casmurro" })).hits.map((h: any) => h.year), [1900], kit);
      await call("one", "meilisearch/delete@1", { index: "books", ids: ["b1"] });
      await settled(async () => ids((await search("the rest", { sort: ["year:asc"] })).hits), ["b3", "b2"], kit);
      await call("a field that is not filterable", "meilisearch/search@1", { index: "books", filter: "title = x" }, { fails: "invalid_input" });
      await call("no such index", "meilisearch/search@1", { index: "nope" }, { fails: "not_found" });
      await call("a wrong key", "meilisearch/search@1", { index: "books" }, { fails: "forbidden", on: "bad" });
    },
  },

  typesense: {
    connector: "typesense",
    async up(kit) {
      const apiBase = "http://localhost:18103";
      await kit.start("typesense", "typesense/typesense:29.0", { ports: ["18103:8108"], args: ["--data-dir", "/tmp", "--api-key", KEY] });
      await kit.until(() => kit.json("GET", `${apiBase}/health`, {}));
      await kit.until(() => kit.json("POST", `${apiBase}/collections`, { "x-typesense-api-key": KEY }, { name: "books", fields: [{ name: "title", type: "string" }, { name: "year", type: "int32" }, { name: "genre", type: "string", facet: true }] }));
      return { connection: { apiBase, apiKey: KEY }, bad: { apiBase, apiKey: "wrong" } };
    },
    async cases(call) {
      same("written", await call("three", "typesense/index@1", { index: "books", documents: BOOKS }), { status: "indexed", count: 3, failed: [] });
      const part = await call("one good, one bad", "typesense/index@1", { index: "books", documents: [{ id: "b4", title: "Sagarana", year: 1946, genre: "contos" }, { id: "b5", title: "x", year: "ontem", genre: "x" }] });
      same("the bad one", [part.count, part.failed.map((f: any) => f.position)], [1, [1]]);
      const page = await call("filter, facets, sort and page", "typesense/search@1", { index: "books", q: "*", queryBy: "title", filter: "genre:=romance", facets: ["genre"], sort: "year:desc", limit: 1 });
      same("the first page", [page.total, page.hits[0].title, page.facets[0].values], [2, "Vidas Secas", [{ value: "romance", count: 2 }]]);
      same("the second page", (await call("the next page", "typesense/search@1", { index: "books", q: "*", queryBy: "title", filter: "genre:=romance", sort: "year:desc", limit: 1, cursor: page.cursor })).hits[0].title, "Dom Casmurro");
      same("deleted", await call("two", "typesense/delete@1", { index: "books", ids: ["b1", "nope"] }), { status: "deleted", count: 1 });
      await call("no such field", "typesense/search@1", { index: "books", q: "x", queryBy: "nope" }, { fails: "not_found" });
      await call("no such collection", "typesense/search@1", { index: "nope", q: "x", queryBy: "title" }, { fails: "not_found" });
      await call("a wrong key", "typesense/search@1", { index: "books", q: "x", queryBy: "title" }, { fails: "unauthorized", on: "bad" });
    },
  },

  qdrant: {
    connector: "qdrant",
    async up(kit) {
      const apiBase = "http://localhost:18104";
      await kit.start("qdrant", "qdrant/qdrant:latest", { ports: ["18104:6333"], env: { QDRANT__SERVICE__API_KEY: KEY } });
      await kit.until(() => kit.json("PUT", `${apiBase}/collections/docs`, { "api-key": KEY }, { vectors: { size: 3, distance: "Cosine" } }));
      return { connection: { apiBase, apiKey: KEY }, bad: { apiBase, apiKey: "wrong" } };
    },
    async cases(call, kit) {
      await vectors("qdrant", "docs")(call, kit);
      await call("no such collection", "qdrant/query@1", { collection: "nope", vector: [1, 0, 0], topK: 1 }, { fails: "not_found" });
      await call("any of a list", "qdrant/query@1", { collection: "docs", vector: [1, 0, 0], topK: 5, filter: { lang: ["en", "es"] } });
    },
  },

  weaviate: {
    connector: "weaviate",
    async up(kit) {
      const url = "http://localhost:18105";
      await kit.start("weaviate", "semitechnologies/weaviate:latest", { ports: ["18105:8080"], env: { AUTHENTICATION_ANONYMOUS_ACCESS_ENABLED: "false", AUTHENTICATION_APIKEY_ENABLED: "true", AUTHENTICATION_APIKEY_ALLOWED_KEYS: KEY, AUTHENTICATION_APIKEY_USERS: "live", PERSISTENCE_DATA_PATH: "/var/lib/weaviate", CLUSTER_HOSTNAME: "node1" } });
      await kit.until(() => kit.json("POST", `${url}/v1/schema`, { authorization: `Bearer ${KEY}` }, { class: "Docs", vectorizer: "none", properties: [{ name: "lang", dataType: ["text"] }, { name: "page", dataType: ["int"] }] }));
      return { connection: { url, apiKey: KEY }, bad: { url, apiKey: "wrong" } };
    },
    async cases(call, kit) {
      await vectors("weaviate", "Docs", { fields: ["lang", "page"] })(call, kit);
      same("deleted", await call("one", "weaviate/delete-vector@1", { collection: "Docs", id: "doc-3" }), { deleted: true });
      await call("one that is not there", "weaviate/delete-vector@1", { collection: "Docs", id: "doc-3" });
      await call("a property that is not there", "weaviate/query@1", { collection: "Docs", vector: [1, 0, 0], topK: 1, fields: ["nope"] }, { fails: "invalid_input" });
    },
  },

  cratedb: {
    connector: "cratedb",
    async up(kit) {
      const url = "http://localhost:18106";
      await kit.start("crate", "crate:latest", { ports: ["18106:4200"], args: ["-Cdiscovery.type=single-node", "-Cauth.host_based.enabled=true", "-Cauth.host_based.config.0.user=crate", "-Cauth.host_based.config.0.method=trust", "-Cauth.host_based.config.99.method=password"], env: { CRATE_HEAP_SIZE: "512m" } });
      const sql = (stmt: string) => kit.exec("crate", ["crash", "--hosts", "localhost:4200", "-c", stmt]);
      await kit.until(() => sql(`CREATE USER live WITH (password = '${KEY}')`));
      await sql("GRANT ALL PRIVILEGES TO live");
      return { connection: { url, user: "live", password: KEY }, bad: { url, user: "live", password: "wrong" } };
    },
    async cases(call) {
      await call("a table", "cratedb/execute@1", { sql: "CREATE TABLE books (id TEXT PRIMARY KEY, title TEXT, year INT)" });
      same("one row", (await call("one", "cratedb/execute@1", { sql: "INSERT INTO books (id, title, year) VALUES (?, ?, ?)", args: ["b1", "Dom Casmurro", 1899] })).rows, 1);
      same("two rows", (await call("two", "cratedb/execute@1", { sql: "INSERT INTO books (id, title, year) VALUES (?, ?, ?)", bulkArgs: [["b2", "Vidas Secas", 1938], ["b3", "Mensagem", 1934]] })).rows, 2);
      await call("visible now", "cratedb/execute@1", { sql: "REFRESH TABLE books" });
      same("the rows", (await call("rows as objects", "cratedb/query@1", { sql: "SELECT title, year FROM books WHERE year > ? ORDER BY year", args: [1900] })).rows, [{ title: "Mensagem", year: 1934 }, { title: "Vidas Secas", year: 1938 }]);
      await call("a taken id", "cratedb/execute@1", { sql: "INSERT INTO books (id) VALUES ('b1')" }, { fails: "conflict" });
      await call("no such table", "cratedb/query@1", { sql: "SELECT * FROM nope" }, { fails: "not_found" });
      await call("not SQL", "cratedb/query@1", { sql: "SELEC 1" }, { fails: "invalid_input" });
      await call("a wrong password", "cratedb/query@1", { sql: "SELECT 1" }, { fails: "unauthorized", on: "bad" });
    },
  },
};
