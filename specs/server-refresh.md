# Server refresh button

Owner request: "Refresh button on an already configured endpoint, so if I change models, names, etc. I don't need to actually delete and re-insert the server itself."

## Acceptance

On the Models page, each own server row has a **Refresh** button (always visible, not only when unreachable). Clicking it re-probes just that server and updates the row in place:

- the server name (flavor + host), the model count / kind, and the reachable/error state all reflect the probe result;
- configured models that point at the server are re-validated (the model list and "modelMissing" notices refresh);
- a failed probe keeps the saved server, shows the error and the existing Retry affordance — never deletes or re-inserts the server.

Edge data: server with 0 models, unreachable server, server with renamed models, many servers.

## Design

- New route `POST /api/servers/:id/refresh` (sibling of `GET /api/servers`): loads the server by id (404 if missing), probes it, persists the flavor if it changed, returns the same `ServerView` shape as `GET /api/servers`.
- Renderer: `ServerRow` gets a `RefreshCw` button next to Remove (always rendered). Click → `useServers.refresh(id)` → `POST /:id/refresh` → update the servers query cache entry in place → invalidate `models.all` (configured models may reference changed model ids).
- Refresh failure: keep the previous view but show the probe error (same as unreachable row), and the button stays.
- Busy state: refresh button spins; rows are independent so only the clicked row enters the busy state.

## Diagram

```mermaid
flowchart LR
  A[User clicks Refresh on a server row] --> B[POST /api/servers/:id/refresh]
  B --> C{Server exists?}
  C -- no --> D[404]
  C -- yes --> E[Probe the server]
  E --> F[Update flavor if changed]
  F --> G[Return ServerView]
  G --> H[Renderer updates cache entry + invalidates models]
  G --> I[Failed probe: error view, keep server]
```
