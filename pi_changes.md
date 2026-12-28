Teil B: Auf dem Pi (du)
1. Den neuen Code auf den Pi bringen, zum Beispiel mit git pull oder scp.
2. Die Datei ~/pinotes/.env mit PINOTES_TOKEN anlegen und mit chmod 600 schützen. Die Befehle stehen im README.
3. Die Dienstdatei neu nach /etc/systemd/system/pinotes.service kopieren, daemon-reload ausführen und den Dienst neu starten.
4. Lokal auf dem Pi prüfen: curl http://127.0.0.1:5001/api/todos ohne Token muss 401 geben, mit Token 200.
5. Den Funnel auf http://127.0.0.1:5001 einschalten. Der genaue Befehl kommt ins README.
6. Von einem Handy im Mobilfunknetz prüfen: ohne Token 401, mit Token 200, und /api/folders darf nicht erreichbar sein. Wenn etwas davon nicht stimmt, schaltest du den Funnel mit tailscale funnel reset wieder aus.
