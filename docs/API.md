# Todo API (port 5001)

The todo API runs on `127.0.0.1:5001`. Tailscale Funnel points to this port.
The API starts only when `PINOTES_TOKEN` is set.

## Authentication

Every request needs the token in the `Authorization` header.

```
Authorization: Bearer <PINOTES_TOKEN>
```

A missing or wrong token gives `401` with `{"error": "Unauthorized"}`.

## Todo object

| Field      | Type           | Notes                                      |
|------------|----------------|--------------------------------------------|
| `id`       | string         | UUID. Set by the server.                   |
| `text`     | string         | Not empty. The server removes whitespace at both ends. |
| `priority` | string         | `high`, `medium` or `low`. Default: `medium`. |
| `due`      | string or null | Date in `YYYY-MM-DD` format. Default: `null`. |
| `done`     | boolean        | Default: `false`.                          |
| `created`  | string         | UTC time in ISO 8601 format.               |

## Endpoints

### `GET /api/todos`

Return all todos as a JSON array.
The order is: open todos first, then by due date (no date last), then by priority.

### `POST /api/todos`

Create a todo. The body is a JSON object.
`text` is required. `priority` and `due` are optional.
Return the new todo.

```bash
curl -X POST http://127.0.0.1:5001/api/todos \
  -H "Authorization: Bearer <TOKEN>" \
  -H "Content-Type: application/json" \
  -d '{"text": "Buy milk", "priority": "high", "due": "2026-01-15"}'
```

### `PUT /api/todos/<id>`

Change a todo. Send only the fields to change: `text`, `priority`, `due` or `done`.
Return the changed todo.

```bash
curl -X PUT http://127.0.0.1:5001/api/todos/<ID> \
  -H "Authorization: Bearer <TOKEN>" \
  -H "Content-Type: application/json" \
  -d '{"done": true}'
```

### `DELETE /api/todos/<id>`

Delete a todo. Return `{"ok": true}`.

## Errors

Errors have the form `{"error": "<message>"}`.

| Status | Cause                                                        |
|--------|--------------------------------------------------------------|
| 400    | Body is not a JSON object.                                   |
| 400    | `text` is missing or empty.                                  |
| 400    | `priority` is not `high`, `medium` or `low`.                 |
| 400    | `due` is not in `YYYY-MM-DD` format.                         |
| 400    | `done` is not a boolean.                                     |
| 401    | Token is missing or wrong.                                   |
| 404    | No todo has this `id` (`PUT` and `DELETE`).                  |
