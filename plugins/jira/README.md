# Jira issues

Imports Jira Cloud issues into a Braino collection as reference records.

## What it imports

One record per issue: key and summary, status, type, project, assignee, reporter, priority and labels, then the description and up to 20 comments with their authors. Descriptions and comments are converted from Jira's document format to plain markdown.

## Settings

| Setting | Required | What to enter |
| --- | --- | --- |
| Atlassian site | Yes | Your site, for example `acme.atlassian.net`. |
| Email | Yes | The email of the Atlassian account to read as. |
| API token | Yes | A token without scopes for that account, from id.atlassian.com/manage-profile/security/api-tokens. |
| Project key | No | A key such as `ENG`, to import one project only. |

## Access

The plugin reaches your own site under `atlassian.net` only, and only reads. It imports what the account is allowed to browse.

## Limits

- Jira Data Center, Jira Server and sites on a custom domain are not supported.
- API tokens with scopes do not work, because Atlassian serves them from a different address.
- At most 20 comments per issue.
- Attachments, images, issue links, custom fields, worklogs and history are not imported. Text formatting such as bold, and the layout of tables, is flattened.
