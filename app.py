from flask import Blueprint, Flask, jsonify, request, render_template
import functools
import hmac
import json
import os
import threading
import uuid
from datetime import datetime
from backup_daemon import start_daily_backup_scheduler

app = Flask(__name__)

DATA_FILE = os.path.join(os.path.dirname(__file__), "data.json")

DEFAULT_DATA = {
    "folders": {
        "quick-notes": {
            "name": "Quick Notes",
            "icon": "⚡",
            "notes": []
        }
    },
    "notes": {}
}


def load_data():
    if not os.path.exists(DATA_FILE):
        save_data(DEFAULT_DATA)
        return DEFAULT_DATA
    with open(DATA_FILE, "r", encoding="utf-8") as f:
        return json.load(f)


def save_data(data):
    # Write to a temp file, then swap it in. A crash never leaves a half-written file.
    tmp = DATA_FILE + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, indent=2)
        f.flush()
        os.fsync(f.fileno())
    os.replace(tmp, DATA_FILE)


_write_lock = threading.Lock()


def locked(view):
    """Run a load-modify-save handler one request at a time."""
    @functools.wraps(view)
    def wrapper(*args, **kwargs):
        with _write_lock:
            return view(*args, **kwargs)
    return wrapper


# ── Routes ────────────────────────────────────────────────────────────────────

@app.route("/")
def index():
    return render_template("index.html")


# Folders

@app.route("/api/folders", methods=["GET"])
def get_folders():
    data = load_data()
    folders = []
    for fid, folder in data["folders"].items():
        folders.append({
            "id": fid,
            "name": folder["name"],
            "icon": folder.get("icon", "📁"),
            "note_count": len(folder["notes"])
        })
    return jsonify(folders)


@app.route("/api/folders", methods=["POST"])
@locked
def create_folder():
    data = load_data()
    body = request.get_json()
    name = body.get("name", "").strip()
    if not name:
        return jsonify({"error": "Name required"}), 400
    fid = name.lower().replace(" ", "-") + "-" + str(uuid.uuid4())[:4]
    data["folders"][fid] = {
        "name": name,
        "icon": body.get("icon", "📁"),
        "notes": []
    }
    save_data(data)
    return jsonify({"id": fid, "name": name, "icon": data["folders"][fid]["icon"], "note_count": 0})


@app.route("/api/folders/<folder_id>", methods=["DELETE"])
@locked
def delete_folder(folder_id):
    data = load_data()
    if folder_id == "quick-notes":
        return jsonify({"error": "Cannot delete Quick Notes"}), 400
    if folder_id not in data["folders"]:
        return jsonify({"error": "Not found"}), 404
    # delete contained notes
    for nid in data["folders"][folder_id]["notes"]:
        data["notes"].pop(nid, None)
    del data["folders"][folder_id]
    save_data(data)
    return jsonify({"ok": True})


# Notes

@app.route("/api/folders/<folder_id>/notes", methods=["GET"])
def get_notes(folder_id):
    data = load_data()
    if folder_id not in data["folders"]:
        return jsonify({"error": "Not found"}), 404
    notes = []
    for nid in data["folders"][folder_id]["notes"]:
        note = data["notes"].get(nid)
        if note:
            notes.append({
                "id": nid,
                "title": note["title"],
                "preview": note.get("preview", ""),
                "updated": note["updated"]
            })
    # newest first
    notes.sort(key=lambda n: n["updated"], reverse=True)
    return jsonify(notes)


@app.route("/api/notes/<note_id>", methods=["GET"])
def get_note(note_id):
    data = load_data()
    note = data["notes"].get(note_id)
    if not note:
        return jsonify({"error": "Not found"}), 404
    return jsonify({"id": note_id, **note})


@app.route("/api/folders/<folder_id>/notes", methods=["POST"])
@locked
def create_note(folder_id):
    data = load_data()
    if folder_id not in data["folders"]:
        return jsonify({"error": "Folder not found"}), 404
    nid = str(uuid.uuid4())
    now = datetime.utcnow().isoformat()
    data["notes"][nid] = {
        "title": "New Note",
        "content": "",
        "preview": "",
        "updated": now,
        "folder_id": folder_id
    }
    data["folders"][folder_id]["notes"].insert(0, nid)
    save_data(data)
    return jsonify({"id": nid, **data["notes"][nid]})


@app.route("/api/notes/<note_id>", methods=["PUT"])
@locked
def update_note(note_id):
    data = load_data()
    if note_id not in data["notes"]:
        return jsonify({"error": "Not found"}), 404
    body = request.get_json()
    note = data["notes"][note_id]
    if "title" in body:
        note["title"] = body["title"]
    if "content" in body:
        note["content"] = body["content"]
        # plain-text preview (strip HTML tags)
        import re
        plain = re.sub(r"<[^>]+>", " ", body["content"])
        plain = re.sub(r"\s+", " ", plain).strip()
        note["preview"] = plain[:120]
    note["updated"] = datetime.utcnow().isoformat()
    save_data(data)
    return jsonify({"id": note_id, **note})


@app.route("/api/notes/<note_id>", methods=["DELETE"])
@locked
def delete_note(note_id):
    data = load_data()
    if note_id not in data["notes"]:
        return jsonify({"error": "Not found"}), 404
    folder_id = data["notes"][note_id].get("folder_id")
    del data["notes"][note_id]
    if folder_id and folder_id in data["folders"]:
        data["folders"][folder_id]["notes"] = [
            n for n in data["folders"][folder_id]["notes"] if n != note_id
        ]
    save_data(data)
    return jsonify({"ok": True})


@app.route("/api/notes/<note_id>/move", methods=["POST"])
@locked
def move_note(note_id):
    data = load_data()
    if note_id not in data["notes"]:
        return jsonify({"error": "Not found"}), 404
    body = request.get_json()
    new_folder = body.get("folder_id")
    if new_folder not in data["folders"]:
        return jsonify({"error": "Target folder not found"}), 404
    old_folder = data["notes"][note_id].get("folder_id")
    if old_folder and old_folder in data["folders"]:
        data["folders"][old_folder]["notes"] = [
            n for n in data["folders"][old_folder]["notes"] if n != note_id
        ]
    data["folders"][new_folder]["notes"].insert(0, note_id)
    data["notes"][note_id]["folder_id"] = new_folder
    save_data(data)
    return jsonify({"ok": True})


# Todos
# One blueprint, two apps: the main app (tailnet) and todo_app (Funnel, token).

todos_bp = Blueprint("todos", __name__)

PRIORITY_RANK = {"high": 0, "medium": 1, "low": 2}


def sort_todos(todos):
    # open first, then due date (undated last), then priority
    return sorted(todos, key=lambda t: (
        t["done"], t["due"] is None, t["due"] or "", PRIORITY_RANK[t["priority"]]
    ))


def valid_due(due):
    if due is None:
        return True
    try:
        datetime.strptime(due, "%Y-%m-%d")
    except (TypeError, ValueError):
        return False
    return True


def todo_error(body, partial):
    """Return an error response for a bad todo body, else None."""
    if not isinstance(body, dict):
        return jsonify({"error": "JSON object required"}), 400
    if "text" in body or not partial:
        text = body.get("text")
        if not isinstance(text, str) or not text.strip():
            return jsonify({"error": "Text required"}), 400
    if "priority" in body and body["priority"] not in PRIORITY_RANK:
        return jsonify({"error": "Invalid priority"}), 400
    if "due" in body and not valid_due(body["due"]):
        return jsonify({"error": "Invalid due date, use YYYY-MM-DD"}), 400
    if "done" in body and not isinstance(body["done"], bool):
        return jsonify({"error": "done must be true or false"}), 400
    return None


@todos_bp.route("/api/todos", methods=["GET"])
def get_todos():
    data = load_data()
    return jsonify(sort_todos(data.get("todos", [])))


@todos_bp.route("/api/todos", methods=["POST"])
@locked
def create_todo():
    body = request.get_json(silent=True)
    if (err := todo_error(body, partial=False)):
        return err
    data = load_data()
    todo = {
        "id": str(uuid.uuid4()),
        "text": body["text"].strip(),
        "priority": body.get("priority", "medium"),
        "due": body.get("due"),
        "done": False,
        "created": datetime.utcnow().isoformat()
    }
    data.setdefault("todos", []).append(todo)
    save_data(data)
    return jsonify(todo)


@todos_bp.route("/api/todos/<todo_id>", methods=["PUT"])
@locked
def update_todo(todo_id):
    body = request.get_json(silent=True)
    if (err := todo_error(body, partial=True)):
        return err
    data = load_data()
    todo = next((t for t in data.get("todos", []) if t["id"] == todo_id), None)
    if not todo:
        return jsonify({"error": "Not found"}), 404
    for key in ("text", "priority", "due", "done"):
        if key in body:
            todo[key] = body[key].strip() if key == "text" else body[key]
    save_data(data)
    return jsonify(todo)


@todos_bp.route("/api/todos/<todo_id>", methods=["DELETE"])
@locked
def delete_todo(todo_id):
    data = load_data()
    todos = data.get("todos", [])
    if not any(t["id"] == todo_id for t in todos):
        return jsonify({"error": "Not found"}), 404
    data["todos"] = [t for t in todos if t["id"] != todo_id]
    save_data(data)
    return jsonify({"ok": True})


app.register_blueprint(todos_bp)

# Second app for Tailscale Funnel. It has only the todo routes and always needs the token.
# It listens on localhost only. Funnel points to it. The main app is never exposed.
todo_app = Flask("pinotes-todos", static_folder=None)  # no default /static route
todo_app.register_blueprint(todos_bp)
TODO_PORT = 5001


@todo_app.before_request
def require_token():
    token = os.environ.get("PINOTES_TOKEN", "")
    sent = request.headers.get("Authorization", "").removeprefix("Bearer ")
    # Compare as bytes: a str with non-ASCII chars raises.
    if not token or not hmac.compare_digest(sent.encode(), token.encode()):
        return jsonify({"error": "Unauthorized"}), 401
    return None


if __name__ == "__main__":
    start_daily_backup_scheduler()
    if os.environ.get("PINOTES_TOKEN"):
        threading.Thread(
            target=lambda: todo_app.run(host="127.0.0.1", port=TODO_PORT, debug=False),
            daemon=True,
        ).start()
    else:
        print("PINOTES_TOKEN not set: todo API for Funnel is off.")
    # Bind to the Tailscale IP only (set PINOTES_HOST). Default: localhost.
    app.run(host=os.environ.get("PINOTES_HOST") or "127.0.0.1", port=5000, debug=False)
