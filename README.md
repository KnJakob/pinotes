# pinotes – Notizen App

## 1. Voraussetzungen

- [uv](https://docs.astral.sh/uv/) installieren: `curl -LsSf https://astral.sh/uv/install.sh | sh`
- Python 3.13+

## 2. Dateien kopieren

```bash
scp -r pinotes/ pi@<PI-IP>:~/
```

Oder per Git / USB auf den Pi bringen.

## 3. Abhängigkeiten installieren

```bash
cd ~/pinotes
uv sync
```

## 4. App starten (Testlauf)

```bash
cd ~/pinotes
PINOTES_HOST=$(tailscale ip -4) uv run python app.py
```

Aufruf im Browser (Handy im selben Tailscale-Netz):
```
http://<PI-TAILSCALE-IP>:5000
```

Die App lauscht nur auf der Adresse in `PINOTES_HOST`. Ohne diese Variable lauscht sie nur auf `127.0.0.1`.

## 5. Als Systemdienst einrichten (Autostart)

```bash
sudo cp notes-app.service /etc/systemd/system/pinotes.service
sudo systemctl daemon-reload
sudo systemctl enable --now pinotes
```

Status prüfen:
```bash
sudo systemctl status pinotes
```

Logs anschauen:
```bash
sudo journalctl -u pinotes -f
```

## 5a. Auf dem Mac testen

```bash
uv run python app.py
```

Die App läuft dann auf `http://127.0.0.1:5000`. Sie nutzt die `data.json` im Projektordner.
Tests: `uv run --with pytest pytest`

## 5b. Todo-API über Tailscale Funnel

Ein Gerät ohne Tailscale darf nur die Todo-API nutzen. Es braucht dafür ein Token.

Anfragen über Funnel erkennt die App am Header `Tailscale-Funnel-Request`.
Solche Anfragen sind nur für `/api/todos` erlaubt. Alle anderen Pfade geben 403 zurück.
Ohne gültiges Token geben sie 401 zurück. Ohne gesetztes `PINOTES_TOKEN` bekommt Funnel nie Zugriff.
Anfragen aus dem Tailnet (ohne diesen Header) brauchen kein Token.

Token auf dem Pi anlegen:
```bash
cd ~/pinotes
echo "PINOTES_TOKEN=$(openssl rand -hex 32)" > .env
chmod 600 .env
sudo cp notes-app.service /etc/systemd/system/pinotes.service
sudo systemctl daemon-reload
sudo systemctl restart pinotes
```

Funnel einschalten (nur der Pfad `/api/todos`):
```bash
sudo tailscale funnel --bg --set-path=/api/todos http://$(tailscale ip -4):5000/api/todos
tailscale funnel status
```

Aufruf von außen:
```bash
curl -H "Authorization: Bearer <TOKEN>" https://<PI-NAME>.<TAILNET>.ts.net/api/todos
curl -X POST -H "Authorization: Bearer <TOKEN>" -H "Content-Type: application/json" \
     -d '{"text":"Milch kaufen","priority":"high","due":"2026-12-31"}' \
     https://<PI-NAME>.<TAILNET>.ts.net/api/todos
curl -X PUT -H "Authorization: Bearer <TOKEN>" -H "Content-Type: application/json" \
     -d '{"done":true}' https://<PI-NAME>.<TAILNET>.ts.net/api/todos/<ID>
```

Funnel auf dem Mac simulieren (ohne Tailscale):
```bash
PINOTES_TOKEN=test uv run python app.py
curl -i -H "Tailscale-Funnel-Request: ?1" http://127.0.0.1:5000/api/todos                      # 401
curl -i -H "Tailscale-Funnel-Request: ?1" -H "Authorization: Bearer test" http://127.0.0.1:5000/api/todos  # 200
curl -i -H "Tailscale-Funnel-Request: ?1" -H "Authorization: Bearer test" http://127.0.0.1:5000/api/folders # 403
```

## 6. Farben anpassen

Öffne `templates/index.html` und ändere die Variablen ganz oben im `<style>`-Block:

```css
:root {
  --bg-app:    #1c1c1e;   /* App-Hintergrund  */
  --accent:    #ffd60a;   /* Akzentfarbe      */
  /* ... */
}
```

## 7. Neue Formatier-Buttons hinzufügen

In `index.html` im Toolbar-Bereich einfach einen neuen Button ergänzen:

```html
<button class="fmt-btn" onclick="fmt('underline')" title="Unterstrichen"><u>U</u></button>
```

Und in `updateFmtButtons()` den State aktualisieren:
```js
document.getElementById('fmt-u').classList.toggle('active', document.queryCommandState('underline'));
```

## Daten

Alle Notizen werden in `data.json` im selben Ordner gespeichert.
Ein manuelles Backup: `cp data.json data.backup.json`

## Hinweis: Tailscale-IP

Der Systemdienst liest die Tailscale-IP bei jedem Start mit `tailscale ip -4`.
Du musst keine IP eintragen.
Die App ist nur über das Tailscale-Netz erreichbar.
Wenn `tailscale ip -4` fehlschlägt, startet der Dienst nach 5 Sekunden neu.
Prüfe dann mit `sudo journalctl -u pinotes -f`, ob `tailscaled` läuft.
