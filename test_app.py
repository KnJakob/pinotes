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


def test_todos_sorted_and_editable(tmp_path, monkeypatch):
    monkeypatch.setattr(pinotes, "DATA_FILE", str(tmp_path / "data.json"))
    c = pinotes.app.test_client()

    def add(text, **kw):
        return c.post("/api/todos", json={"text": text, **kw}).get_json()

    add("undated high", priority="high")
    add("later low", due="2030-01-02", priority="low")
    add("soon low", due="2030-01-01", priority="low")
    add("soon high", due="2030-01-01", priority="high")
    first = add("done soon", due="2029-01-01")
    c.put(f"/api/todos/{first['id']}", json={"done": True})

    texts = [t["text"] for t in c.get("/api/todos").get_json()]
    assert texts == ["soon high", "soon low", "later low", "undated high", "done soon"]

    assert c.delete(f"/api/todos/{first['id']}").get_json() == {"ok": True}
    assert c.put("/api/todos/nope", json={"done": True}).status_code == 404


def test_todos_without_key_and_bad_input(tmp_path, monkeypatch):
    path = tmp_path / "data.json"
    path.write_text(json.dumps({"folders": {}, "notes": {}}))
    monkeypatch.setattr(pinotes, "DATA_FILE", str(path))
    c = pinotes.app.test_client()

    assert c.get("/api/todos").get_json() == []
    assert c.post("/api/todos", json={"text": "x", "due": "01.02.2030"}).status_code == 400
    assert c.post("/api/todos", json={"text": "  "}).status_code == 400
    assert c.post("/api/todos", json={"text": "x", "priority": "urgent"}).status_code == 400
    assert c.post("/api/todos", json={"text": "x"}).get_json()["priority"] == "medium"


def test_funnel_requests_need_token_and_only_reach_todos(tmp_path, monkeypatch):
    monkeypatch.setattr(pinotes, "DATA_FILE", str(tmp_path / "data.json"))
    c = pinotes.app.test_client()
    funnel = {"Tailscale-Funnel-Request": "?1"}
    ok = {**funnel, "Authorization": "Bearer s3cret"}

    # no token configured: funnel gets nothing
    monkeypatch.delenv("PINOTES_TOKEN", raising=False)
    assert c.get("/api/todos", headers=ok).status_code == 401

    monkeypatch.setenv("PINOTES_TOKEN", "s3cret")
    assert c.get("/api/todos", headers=funnel).status_code == 401
    assert c.get("/api/todos", headers={**funnel, "Authorization": "Bearer nope"}).status_code == 401
    assert c.get("/api/todos", headers={**funnel, "Authorization": "Bearer äöü"}).status_code == 401
    assert c.get("/api/todos", headers=ok).status_code == 200
    created = c.post("/api/todos", json={"text": "x"}, headers=ok).get_json()
    assert c.put(f"/api/todos/{created['id']}", json={"done": True}, headers=ok).status_code == 200

    # everything else is closed to funnel, even with the token
    for path in ("/", "/api/folders", "/api/notes/abc", "/static/script.js", "/api/todosX"):
        assert c.get(path, headers=ok).status_code == 403

    # path tricks must not reach other routes
    for path in ("/api/todos/../folders", "/api/todos/%2e%2e/folders", "//api/folders"):
        assert c.get(path, headers=ok).status_code in (403, 404)

    # tailnet requests (no funnel header) stay open
    assert c.get("/api/folders").status_code == 200
    assert c.get("/api/todos").status_code == 200


def test_save_leaves_no_temp_file(tmp_path, monkeypatch):
    monkeypatch.setattr(pinotes, "DATA_FILE", str(tmp_path / "data.json"))
    pinotes.save_data({"folders": {}, "notes": {}})
    assert [p.name for p in tmp_path.iterdir()] == ["data.json"]
