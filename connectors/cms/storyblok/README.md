# storyblok

Create, change, publish and list the stories of a Storyblok space.

| Node | What it does | Effects |
|---|---|---|
| `storyblok/create-story@1` | Writes a story, as a draft or published; a slug that is taken is invalid_input. `{name, slug, content, folderId?, publish?, tags?}` → `{status, story?}` | `storyblok.write` |
| `storyblok/update-story@1` | Changes a story's name, slug or content, and publishes it when asked. `{id, name?, slug?, content?, publish?}` → `{story}` | `storyblok.write` |
| `storyblok/list-stories@1` | Lists stories, by folder or words, a page at a time. `{startsWith?, search?, limit?, page?}` → `{stories, total}` | none |

Errors are the catalog's common codes (STANDARD.md), the message in Storyblok's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## Connection

`storyblok`, provider `storyblok`:

- `token`: A personal access token (secret): My account.
- `spaceId`: The space's id.
- `apiBase`: Optional. Default https://mapi.storyblok.com (Europe); a space in the US uses https://api-us.storyblok.com.

```bash
blokctl connection add storyblok --name storyblok --field token=<token> --field spaceId=<spaceId>
```

## Writing twice

Storyblok takes no idempotency key. So `create-story` acts only when `ctx.stepStarts` is 1; a step that has
started before answers `{"status": "maybe_created"}` and sends nothing, and `upstream_unavailable` says the write may have happened. A plain
429 did nothing (`nothingDone`), so the retry of a step that got one does send.

## Steps

```json
{ "name": "createStory", "node": "storyblok/create-story@1", "inputs": { "name": "Hello", "slug": "hello", "content": { "component": "page", "body": [] }, "publish": true }, "connect": { "storyblok": "storyblok" } }
```

```json
{ "name": "updateStory", "node": "storyblok/update-story@1", "inputs": { "id": "13", "name": "Hello" }, "connect": { "storyblok": "storyblok" } }
```

```json
{ "name": "listStories", "node": "storyblok/list-stories@1", "inputs": { "startsWith": "blog/" }, "connect": { "storyblok": "storyblok" } }
```

## Use it

`examples/storyblok-create-story.json` is ejected as `workflows/v1/storyblok-create-story/storyblok-create-story.json`: `POST /storyblok/create-story` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://www.storyblok.com/docs/api/management) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.0: first release.
