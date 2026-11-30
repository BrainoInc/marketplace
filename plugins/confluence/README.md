# Confluence pages

Imports the pages of a Confluence Cloud site into a Braino collection as reference records.

## What it imports

One record per current page: its text, title, link, space and last-modified date. Blog posts, comments, attachments and archived pages are not imported. Each sync reads every page again and updates the records that changed.

## Settings

| Setting | Required | What to enter |
| --- | --- | --- |
| Atlassian site | Yes | Your site, for example `acme.atlassian.net`. |
| Email | Yes | The email of the Atlassian account to read as. |
| API token | Yes | A token without scopes for that account, from id.atlassian.com/manage-profile/security/api-tokens. |
| Space key | No | A space key, to import that space only. |

## Access

The plugin reaches your own site under `atlassian.net` only, and only reads. It imports what the account is allowed to view.

## Limits

- Confluence Data Center, Confluence Server and sites on a custom domain are not supported.
- API tokens with scopes do not work, because Atlassian serves them from a different address.
- Personal spaces cannot be selected by key.
- Page text is converted from Confluence's storage format: formatting such as bold, link addresses, images, mentions and the output of dynamic macros (tables of contents, included pages, Jira tables) are dropped, and table cells are written one per line.
