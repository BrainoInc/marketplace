# GitHub issues and discussions

Imports one GitHub repository's issues and discussions into a Braino collection, and optionally a folder of decision records.

## What it imports

- One record per issue: status, author, assignees, labels, description and the first 20 comments. Pull requests are not imported.
- One record per discussion: category, author, the accepted answer and the first 20 comments. A repository with discussions turned off is imported without them.
- If you name a folder, one record per markdown file directly inside it on the default branch.

## Settings

| Setting | Required | What to enter |
| --- | --- | --- |
| Repository | Yes | `owner/name`, for example `octocat/hello-world`. |
| Token | Yes | A personal access token. Fine-grained: read access to Issues, Discussions and Contents on the repository. Classic: `repo`, or `public_repo` for a public repository. |
| Folder of decision records | No | A path such as `docs/adr`. |

## Access

The plugin reaches `api.github.com` only, and only reads. It works with repositories on github.com, not GitHub Enterprise Server.

## Limits

- When an issue or discussion has more than 20 comments, the record says how many were left out. Replies nested under a discussion comment are not imported.
- Decision records: files in subfolders are skipped, and every file carries the date of the last commit that touched the folder.
- A token that cannot read discussions on a repository that has them fails the sync.
- One repository per installation.
