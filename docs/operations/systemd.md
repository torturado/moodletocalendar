# systemd deployment

## Files

- Service unit: [`systemd/moodletocalendar.service`](/home/klepto/programacion/moodletocalendar/systemd/moodletocalendar.service)
- Environment template: [`systemd/moodletocalendar.env.example`](/home/klepto/programacion/moodletocalendar/systemd/moodletocalendar.env.example)

## Installation

1. Build the project:

```bash
npm install
npm run build
```

2. Copy the environment template and fill the secrets:

```bash
cp systemd/moodletocalendar.env.example /etc/moodletocalendar.env
```

3. Adjust `WorkingDirectory`, `ExecStart` and `EnvironmentFile` in the service if your install path differs.

4. Install and start the service:

```bash
sudo cp systemd/moodletocalendar.service /etc/systemd/system/moodletocalendar.service
sudo systemctl daemon-reload
sudo systemctl enable --now moodletocalendar.service
```

## Operations

- Health check:

```bash
cd /path/to/moodletocalendar
npm run doctor
```

- Last known status:

```bash
cd /path/to/moodletocalendar
npm run status
```

- Logs:

```bash
journalctl -u moodletocalendar.service -f
```
