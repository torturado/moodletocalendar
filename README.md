# Moodle -> Google Calendar Sync

Node.js service that syncs Moodle assignments to Google Calendar by creating, updating, or cancelling managed events. It includes SQLite state tracking, retry logic, an execution lock, and a daemon mode for long-running deployments.

## Requirements

- Node.js 20+
- npm 10+
- Valid Moodle credentials
- Google Calendar OAuth credentials

## Setup

1. Copy `.env.example` to `.env`.
2. Install dependencies:

```bash
npm install
```
3. Build the project:

```bash
npm run build
```

## Get a Google refresh token

```bash
npm run google:get-refresh-token
```

- Register this exact redirect URI in Google Cloud:
  - `http://127.0.0.1:53682/oauth2callback`
- Copy the printed value and save it as `GOOGLE_REFRESH_TOKEN`.

## Run

Run a single sync:

```bash
npm run sync:once
```

Run in daemon mode:

```bash
npm run sync:daemon
```

Run a health check:

```bash
npm run doctor
```

Show the latest recorded status:

```bash
npm run status
```

## Main environment variables

- `MOODLE_BASE_URL`, `MOODLE_USERNAME`, `MOODLE_PASSWORD`, `MOODLE_SERVICE`
- `MOODLE_REQUEST_TIMEOUT_MS`
- `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI`, `GOOGLE_REFRESH_TOKEN`
- `GOOGLE_CALENDAR_ID`, `GOOGLE_TIMEZONE`, `GOOGLE_REQUEST_TIMEOUT_MS`
- `SYNC_INTERVAL_MINUTES`, `SYNC_RETRY_MAX_ATTEMPTS`, `SYNC_RETRY_BASE_MS`, `SYNC_JITTER_SECONDS`
- `NO_DUE_COLOR_ID`, `CANCEL_MODE`, `STATE_DB_PATH`, `LOCK_STALE_MINUTES`, `LOG_LEVEL`

## Operations

- Local state is stored in SQLite at `STATE_DB_PATH` with a versioned schema.
- The daemon uses a persistent lock so two sync runs do not overlap.
- `doctor` and `status` read from the same operational state used by the service.
- For `systemd` deployment, see [docs/operations/systemd.md](/home/klepto/programacion/moodletocalendar/docs/operations/systemd.md).

## Assignments without a due date

Assignments without a deadline in Moodle are created as all-day events with the `[SIN FECHA]` prefix.
