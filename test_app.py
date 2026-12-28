import json
import threading

import app as pinotes


def test_parallel_creates_lose_nothing(tmp_path, monkeypatch):
    monkeypatch.setattr(pinotes, "DATA_FILE", str(tmp_path / "data.json"))
    count = 30

    def create():
        pinotes.app.test_client().post("/api/folders/quick-notes/notes")

    threads = [threading.Thread(target=create) for _ in range(count)]
    for t in threads:
        t.start()
    for t in threads:
        t.join()

    with open(pinotes.DATA_FILE, encoding="utf-8") as f:
        data = json.load(f)
    assert len(data["notes"]) == count
    assert len(data["folders"]["quick-notes"]["notes"]) == count


def test_save_leaves_no_temp_file(tmp_path, monkeypatch):
    monkeypatch.setattr(pinotes, "DATA_FILE", str(tmp_path / "data.json"))
    pinotes.save_data({"folders": {}, "notes": {}})
    assert [p.name for p in tmp_path.iterdir()] == ["data.json"]
