# Moodle -> Google Calendar Sync

Sincroniza entregas de Moodle a Google Calendar (crear, actualizar, cancelar).

## Requisitos

- Bun 1.3+
- Node.js 20+
- Credenciales Moodle
- OAuth de Google Calendar

## Setup

1. Copia `.env.example` a `.env`.
2. Instala dependencias:

```bash
bun i
```

## Obtener refresh token de Google

```bash
bun run google:get-refresh-token
```

- Registra en Google Cloud este redirect URI exacto:
  - `http://127.0.0.1:53682/oauth2callback`
- Copia el valor mostrado y guárdalo en `GOOGLE_REFRESH_TOKEN`.

## Ejecutar

Una sincronización:

```bash
bun run sync:once
```

Modo daemon:

```bash
bun run sync:daemon
```

## Variables

- `MOODLE_BASE_URL`, `MOODLE_USERNAME`, `MOODLE_PASSWORD`, `MOODLE_SERVICE`
- `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI`, `GOOGLE_REFRESH_TOKEN`
- `GOOGLE_CALENDAR_ID`, `GOOGLE_TIMEZONE`
- `SYNC_INTERVAL_MINUTES`, `NO_DUE_COLOR_ID`, `CANCEL_MODE`, `STATE_DB_PATH`

## Comportamiento sin fecha

Las tareas sin deadline en Moodle se crean como evento all-day con prefijo `[SIN FECHA]`.