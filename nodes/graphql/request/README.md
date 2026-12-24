# graphql/request@1

Sends one GraphQL query or mutation and answers its data. GraphQL answers a failure with HTTP 200, so an errors list in the answer fails the step, in the service's words. A mutation is sent once: a step that has started before (a crash or a lost answer) sends nothing and answers status maybe_done.

- Input: `operationName` string, `query` string (required), `variables` object
- Output: `data` any, `status` string (required)
- Errors: `invalid_input`, `unauthorized`, `forbidden`, `not_found`, `conflict`, `provider_rejected`, `rate_limited`, `upstream_unavailable`
- Effects: `graphql.request`
- Connections: `graphql`
- Add: `blokctl node add graphql/request@1`

## Example step

```json
{
  "name": "me",
  "node": "graphql/request@1",
  "inputs": {
    "query": "query($id: ID!) { user(id: $id) { name } }",
    "variables": {
      "id": "${request.body.id}"
    }
  },
  "connect": {
    "graphql": "api"
  }
}
```

## Notes

- Connection `graphql`, provider `graphql`: `url` (the endpoint), `token` (optional, a secret, sent as a Bearer token) and
  `header` (optional: send the token as it is in this header instead).
- An error in a 200 answer fails the step: `extensions.code` picks the code (`UNAUTHENTICATED`, `FORBIDDEN`,
  `NOT_FOUND`, `THROTTLED`, `BAD_USER_INPUT`), anything else is `provider_rejected`. Data that came with an error is dropped.
- A document that holds a mutation is sent only when `ctx.stepStarts` is 1.

```bash
blokctl connection add graphql --name api --field url=<endpoint> --field token=<token>
```
