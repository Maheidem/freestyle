# Live view with any transcription model

**Issue #463.** Spec for issue #375 section 2 ("Model") extended: the live loop uses the transcription model picked for meetings (`meeting_stt_model`) or the dictation voice model when no meeting model is set — for local MLX, Whisper, an own server (e.g. oMLX on another Mac) and cloud providers.

## Decision (owner, 2026-12-01)

- No vocabulary prompt and no context prompt in the live loop (unchanged, §1 of `specs/live-chat.md`).
- The live loop sends the meeting's PCM audio to the picked model, even a cloud or own-server one ("That is why I picked it").
- Tick interval stays 2 s (owner's call).
- Language detection stays tinyld-based (declared languages win; auto picks the best supported candidate). For MLX the language is mapped the same way as the final pass; for other providers the ISO code is passed as-is.
- The final transcription after the recording is unchanged. The Ask panel answers from the live lines (unchanged — it reads the live store, not the ASR model).

## Design

```mermaid
flowchart TD
    A[meeting setting or dictation voice model] --> B[resolveConfig: provider, model, apiKey, language, bias]
    B --> C{provider?}
    C -->|local MLX| D[worker ready?]
    C -->|Whisper / own server / cloud| E[provider from registry]
    D -->|missing| X1[live: unavailable, worker_missing / model_missing]
    E --> F[per-tick: temp WAV from PCM slice -> provider.transcribe]
    F --> G[final line text]
    F --> H[partial line text]
```

1. `defaultLiveDeps.resolveModel` uses the same `createDefaultTranscriberDeps().resolveConfig()` as the final pass (meeting setting wins, dictation voice model as fallback). It returns `{ providerId, modelId, apiKey, language?, declared }`.
2. `pickLiveAsrModel` is retired (it only allowed local MLX). Reasons: `no_model` (no config), `worker_missing` / `model_missing` (local MLX only), `no_provider` (unknown provider id), `no_api_key` (resolveConfig threw). No `provider_not_local`.
3. The `transcribe` dep: build a temp WAV from the PCM slice (same helper shape as `speechSpansOfWindow`), call `getProvider(providerId).transcribe({ audio, model, apiKey, language? })` with the language from the loop's lock (ISO; mapped via `resolveMlxLanguage` for MLX), no bias/context. No retry loop — a failed read returns "" (same posture as before).
4. Dictation yield: keep the same rule as the final pass — Whisper always yields, a local-MLX model that differs from the dictation model also yields (one worker); other providers call directly.
5. MLX-specific model-status checks (`canRunMlxAsr`, `getMlxModelStatus`) run only for `local-mlx`.
6. Ask panel (`chat-context.ts`): unchanged. It reads the live store; live lines exist for any provider now.

## Non-goals

- The final pass after Stop.
- A remote Openstyle server.
- Streaming ASR session transport for the live view.

## Test plan

- `loop.test.ts` (or the existing live-loop tests): non-MLX provider is picked; `transcribe` dep uses the provider registry with the temp WAV; MLX status checks only for MLX; dictation yield for Whisper/MLX-different.
- Route/live tests: unchanged behavior when the live loop is on with a non-MLX model.
