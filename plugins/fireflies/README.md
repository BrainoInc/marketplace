# Fireflies meeting notes

Imports the meetings Fireflies.ai recorded into a Braino collection as reference records.

## What it imports

One record per meeting: date, duration, organizer and participants, then the overview, notes, action items and keywords Fireflies wrote, then the transcript with each speaker's turn as a paragraph. A meeting still in progress is left for a later sync.

## Settings

| Setting | Required | What to enter |
| --- | --- | --- |
| Fireflies API key | Yes | The key from Integrations, then Fireflies API, in Fireflies. |

## Access

The plugin reaches `api.fireflies.ai` only, and only reads. It imports every meeting the key can see.

## Limits

- Each sync reads every meeting again, five per request, so a large library is bounded by the API rate limits of your Fireflies plan. A rate-limited sync fails and the next scheduled sync starts over.
- Audio, video, speaker timestamps and custom summary sections are not imported.
