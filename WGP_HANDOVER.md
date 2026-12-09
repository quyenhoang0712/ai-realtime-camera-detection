# WGP-01 GHOST MODE — Handover & Verification Report

**Date:** 2026-12-08  
**Repository:** `/Users/jarvisvrs1/AI Real-Time Camera Detection`  
**Scope:** WGP-01 Ghost Mode takeover from Codex, forensic audit, surgical fixes, and verification.

---

## 1. Architecture & Component Status

| Component | File(s) | Status | Notes |
| --- | --- | --- | --- |
| **Gesture State Machine** | `web/src/camera/vision/ghost/protocol.ts` | Complete & Tested | `IDLE → GESTURE_DETECTED (0–1s) → CHARGING (1–3s) → DISSOLVING (3–5s) → GHOST_ACTIVE (≥5s) → RESTORING (600ms)`. Rotation & scale invariant; owner tracking survives 2nd hand entry & reordering; cancels & resets timer on pose change, owner loss, or >350ms gap; 1s continuous open palm restores; `Escape` cancels immediately with 450ms cooldown. |
| **Clean Background Gate** | `web/src/camera/vision/ghost/background.ts` | Complete & Tested | Requires 1.5s continuous empty interval (`alpha < 26` across all pixels + `handFree`) before admitting the frozen high-res background plate (`≤1280px`). |
| **Person Segmentation Worker** | `web/src/camera/vision/ghost/segment.worker.ts`, `web/public/models/selfie_segmenter.tflite`, `web/scripts/prepare-vision.mjs` | Complete & Verified in Chromium | Runs `@mediapipe/tasks-vision` `ImageSegmenter` (CPU/WASM) off main thread at `256px` input edge (`~10 Hz`), bundled to `web/public/hand-vision/segment.js`. |
| **Dissolve Renderer** | `web/src/camera/vision/ghost/personLayer.ts` | Complete & Hardened | Per-pixel noise dissolve composited over frozen clean plate with `destination-in` + `1px` feather blur; cached per quantized dissolve level (60 steps) & mask update for MacBook M1 8GB efficiency. |
| **Ghost Session Coordinator** | `web/src/camera/vision/ghost/ghostSession.ts` | Complete | Connects `GhostProtocol` + `PersonLayer`, exposes `observe()`, `render()`, `cue()`, `notice()`, `escape()`, `dispose()`. |
| **Landmark 8 Glow, Countdown Ring & 15% Dimming** | `web/src/camera/vision/draw.ts` | Complete & Polished | Landmark 8 glows `#FF5252`; countdown arc draws around landmark 8 (`charge ≥ 0.2`) with subtle background track ring; non-index skeleton dims to `15%` opacity (`charge ≥ 0.4`) while index finger & tip remain 100% visible; no bounding boxes. |
| **Hand Tracking Independence** | `web/src/camera/vision/session.ts`, `web/src/rooms/node_01/vision/VisionContext.tsx` | Verified | `startTracking(video, ...)` reads the raw `<video>` stream directly; `GhostSession.render()` only composites onto the display canvas. Hand tracking stays accurate while the body dissolves. |
| **Camera Fullscreen HUD** | `web/src/rooms/node_01/vision/WorkspaceModal.tsx`, `web/src/rooms/node_01/vision/tabs/CameraTab.tsx`, `web/src/rooms/node_01/vision/studio.css` | Complete | Preserves minimal Fullscreen HUD (no sidebar, no bounding box). `Escape` restores Ghost Mode first before exiting fullscreen. Bilingual subtle `.ghost-caption` for background prompt / active / unavailable notices. |
| **Production Model Serving** | `vercel.json` | Fixed | Excluded `/models/` from SPA catch-all rewrite and added `application/octet-stream` + `Cache-Control` headers for `/models/*.tflite`. |

---

## 2. Surgical Fixes Applied After Codex Handover

1. **`vercel.json`**: Added `models/` to the SPA rewrite negative lookahead and added `.tflite` headers so `/models/selfie_segmenter.tflite` is not rewritten to `/index.html` in production builds on Vercel.
2. **`web/src/camera/vision/draw.ts`**: Added a subtle `rgba(255, 82, 82, 0.22)` background track ring behind the `#FF5252` countdown arc around landmark 8 so timer progress is visually clear from 0–100%.
3. **`web/src/camera/vision/ghost/personLayer.ts`**: Increased stale-mask tolerance from `450ms` to `700ms` so minor CPU/WASM frame jitter on MacBook M1 (while 3D + HandLandmarker + ImageSegmenter run together) does not prematurely cancel an active Ghost Mode, while still failing safely on worker stalls.

No unrelated modules (Terminal Engine, PIP, Room 01 non-Ghost files) were modified, and no `git reset` / `git clean` / `git restore` commands were executed.

---

## 3. Verification Results

- **TypeScript Typecheck (`cd web && npx tsc --noEmit`)**: PASS (0 errors).
- **Unit Tests (`cd web && npm test`)**: **57/57 PASS**, including **6/6 PASS** in `web/tests/ghost.test.mjs`:
  - Rotation & scale invariance for `indexOnly` and `openPalm`
  - 5-second owner hold with 2nd hand entry & reordering
  - Immediate cancel & timer reset on pose change, owner loss, or sample gap
  - Missing clean background blocks activation; active ghost survives hand loss; 1-second continuous open palm restores
  - `Escape` immediate restore + 450ms cooldown
  - `CleanBackgroundGate` 1.5s continuous empty admission & uncertain foreground rejection
- **Production Build (`cd web && npm run build`)**: PASS (`prepare-vision.mjs` bundled `segment.js` + `tracker.js`, `tsc --noEmit`, `vite build` succeeded in 2.94s).
- **Live Chromium Worker Test (Playwright against `vite preview`)**:
  - `segment.js` loaded `/models/selfie_segmenter.tflite` (`249,537` bytes).
  - `ImageSegmenter` initialized in `158ms`, returned a `256×144` (`36,864` px) foreground confidence mask with `maxForegroundOnBlankFrame: 0` on a blank background frame and `0` page errors.
  - Note: First cold WASM inference took `1,139ms` (expected JIT warmup; safely skipped by `PersonLayer` without blocking subsequent frames).

---

## 4. Remaining Manual Live-Camera QA (Requires Physical Webcam)

Headless verification cannot simulate real human lighting/motion on your MacBook M1 webcam. When testing live at `http://127.0.0.1:5173`:

1. Enter Room 01 → open Fullscreen Vision Mode → start camera.
2. Step out of frame for **1.5s** so `CleanBackgroundGate` captures the clean background plate.
3. Sit back in frame and hold **index finger only for 5s**:
   - `0–1s`: landmark 8 glows red (`#FF5252`).
   - `1–3s`: red countdown ring fills around landmark 8; at `2s`, other fingers dim to `15%`.
   - `3–5s`: body dissolves smoothly into clean background while hand skeleton stays visible.
   - Changing pose before `5s` cancels and resets immediately.
4. Hold **open palm (5 fingers) for 1s** (or press `Escape`) to restore body smoothly.
