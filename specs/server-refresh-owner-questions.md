# Owner questions (recommended answers chosen, not asked)

1. Where should refresh live — per-row button on the Models page?
   Recommendation: per-row Refresh button on each own server row (always visible).
2. Should refresh update configured models pointing at the server (e.g. drop stale model ids)?
   Recommendation: no deletion of configured models; just re-probe and invalidate the configured-models cache so notices ("model no longer listed") refresh. Deleting models would surprise the user.
3. Is the refresh endpoint server-side-only (re-probe + persist flavor), not a re-insert?
   Recommendation: yes, `POST /api/servers/:id/refresh`.
