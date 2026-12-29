# pinotes

A small notes and todo app for your phone. It runs on your own Raspberry Pi.

<p>
  <img src="docs/img/folders.png" width="250" alt="Folder list">
  <img src="docs/img/note.png" width="250" alt="Note editor">
  <img src="docs/img/todos.png" width="250" alt="Todo list">
</p>

## Why this app?

Most note apps use a cloud, an account and an AI. This app does not.

- **No AI, no cloud, no account.** You write notes. That is all.
- **Your data stays with you.** All notes are in one file, `data.json`, on your Pi.
- **Private by default.** Only devices in your Tailscale network can open the app.
- **Small.** One Flask file and plain JavaScript. There is no build step.

## Install and run

You need [uv](https://docs.astral.sh/uv/) and Python 3.13 or newer.

```bash
uv sync
uv run python app.py
```

Open `http://127.0.0.1:5000`.

Run the tests with `uv run --with pytest pytest`.

## Specialties

- Todos with priority and due date.
- A daily backup of `data.json` to `data/`. The app keeps the last 14.
- Folders with icons. Text formats: headings, bold, italic, lists.
- Colors are variables at the top of `templates/index.html`. Change them to change the theme.
- The interface text is in German.

## Run it on a Raspberry Pi

Copy the project to the Pi and run `uv sync` there. Then install the service:

```bash
sudo cp notes-app.service /etc/systemd/system/pinotes.service
sudo systemctl daemon-reload
sudo systemctl enable --now pinotes
```

The service starts at boot. It reads the Tailscale IP and listens only on that address.
The app is then at `http://<PI-TAILSCALE-IP>:5000`.

Change `/home/jakob/pinotes` in `notes-app.service` if your path is different.
To see the logs, run `sudo journalctl -u pinotes -f`.

## Todo API with Tailscale Funnel

A device without Tailscale can use the todo API. It cannot see your notes.

1. Make a token on the Pi:
   ```bash
   echo "PINOTES_TOKEN=$(openssl rand -hex 32)" > .env && chmod 600 .env
   ```
2. Restart the service: `sudo systemctl restart pinotes`.
   The app now also listens on `127.0.0.1:5001`.
3. Start the Funnel. Point it only to port 5001, never to port 5000:
   ```bash
   sudo tailscale funnel --bg http://127.0.0.1:5001
   ```

Every request needs the header `Authorization: Bearer <TOKEN>`.
Without the token, the API gives 401. To stop the Funnel, run `sudo tailscale funnel reset`.
All endpoints are in [docs/API.md](docs/API.md).
