# typeform-to-slack

Every five minutes reads the answers a Typeform form got since the last look, and posts each one to a Slack channel,
once. It needs no webhook and no public address, and shows how a workflow keeps the cursor of a polling node.

| Workflow | What it does |
|---|---|
| cron, every 5 minutes | `typeform/list-new-responses@1` from the cursor in `poll_cursors`; then, in one transaction, queues one job per answer and moves the cursor. The first run only notes where to start: older answers are not posted |
| queue `forms-notify` | Fills `templates/form-response.txt` and posts it to `BLOK_PUBLIC_SLACK_CHANNEL` with `slack/send-message@1`; tried again when Slack says "too many". A post whose answer was lost is not repeated (`maybe_sent`) |

A crash between reading and queueing changes nothing: the next run reads the same answers again. The job id is
`typeform:<response id>`, so an answer is posted once even then.

```bash
blokctl add recipe typeform-to-slack     # also adds the typeform and slack connectors
blokctl connection add typeform --name typeform --field token=<personal access token>
blokctl connection add slack --name slack --field botToken=xoxb-...
BLOK_PUBLIC_TYPEFORM_FORM=<form id> BLOK_PUBLIC_SLACK_CHANNEL=C0123456 blokctl dev --workers
```

Slack shows each question by its `ref`: give the questions readable ones in Typeform, or change the template.

## Another source

`poll_cursors` keeps one row per source, so the same three steps (read the cursor, list what is new, queue and save)
serve the catalog's other polling nodes: `gmail/list-new-messages@1` (`historyId`), `google-sheets/list-new-rows@1`
(`lastRow`), `dropbox/list-changes@1` (`cursor`). A node that keeps a number gets it with `CAST(cursor AS INTEGER)`
in the query.

Tested by `tests/typeform-to-slack.test.ts` against both connectors' fakes: an old answer is not posted, a new one is
posted once though Slack refuses the first try.
