# taiga

Create, change and list the user stories of a Taiga project.

| Node | What it does | Effects |
|---|---|---|
| `taiga/create-user-story@1` | Adds a user story to a project. `{projectId, subject, description?, statusId?, assignedTo?, milestoneId?, tags?}` → `{status, story?}` | `taiga.write` |
| `taiga/list-user-stories@1` | Lists a project's user stories. `{projectId, statusId?, assignedTo?, milestoneId?, tags?, closed?, page?}` → `{stories, total}` | none |
| `taiga/update-user-story@1` | Changes a user story's text, status, person, sprint or tags. `{id, subject?, description?, statusId?, assignedTo?, milestoneId?, tags?, comment?}` → `{story}` | `taiga.write` |

Errors are the catalog's common codes (STANDARD.md), the message in Taiga's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## Connection

`taiga`, provider `taiga`:

- `username`: The user who acts, or their e-mail.
- `password`: Their password (secret): it is exchanged for a token on each step.
- `apiBase`: Optional. Default https://api.taiga.io/api/v1; your own server's is https://taiga.example.com/api/v1.

```bash
blokctl connection add taiga --name taiga --field username=<username> --field password=<password>
```

## Writing twice

Taiga takes no idempotency key. So `create-user-story` acts only when `ctx.stepStarts` is 1; a step that has
started before answers `{"status": "maybe_created"}` and sends nothing, and `upstream_unavailable` says the write may have happened. A plain
429 did nothing (`nothingDone`), so the retry of a step that got one does send.

## Steps

```json
{ "name": "createUserStory", "node": "taiga/create-user-story@1", "inputs": { "projectId": 3, "subject": "Login", "tags": [ "web" ] }, "connect": { "taiga": "taiga" } }
```

```json
{ "name": "listUserStories", "node": "taiga/list-user-stories@1", "inputs": { "projectId": 3, "closed": false }, "connect": { "taiga": "taiga" } }
```

```json
{ "name": "updateUserStory", "node": "taiga/update-user-story@1", "inputs": { "id": "1", "statusId": 2, "comment": "Done" }, "connect": { "taiga": "taiga" } }
```

## Use it

`examples/taiga-create-user-story.json` is ejected as `workflows/v1/taiga-create-user-story/taiga-create-user-story.json`: `POST /taiga/create-user-story` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://docs.taiga.io/api.html) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.0: first release.
