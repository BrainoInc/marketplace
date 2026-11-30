# Linear issues

Imports Linear issues into a Braino collection as reference records.

## What it imports

One record per issue: status, team, project, assignee, priority and labels, then the description and up to 25 comments with their authors. Archived issues are not imported. Each sync reads every issue again and updates the records that changed.

## Settings

| Setting | Required | What to enter |
| --- | --- | --- |
| Linear API key | Yes | A personal API key from Linear's Settings, under Security and access. |
| Team key | No | A team key such as `ENG`, to import that team's issues only. |

## Access

The plugin reaches `api.linear.app` only, and only reads.

## Limits

- Comments beyond the first 25 on an issue, and labels beyond the first 20, are not imported.
- Attachments, sub-issue links, cycles and history are not imported.
- A sync fails if Linear rejects the key or rate-limits the request; the next scheduled sync starts over.
