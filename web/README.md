# >_ softlab

`a little space for curious minds.` — Warm Minimalism × Retro Hacker Terminal × Japandi 3D environments.

Start the full application from the repository root (Node.js 24, Homebrew PostgreSQL 16):

```sh
npm ci
npm ci --prefix web
npm run dev
```

Open the Vite URL printed in the terminal. Start in the interactive **softlab** terminal (`help`, `ls`, `enterroom`, `enterroom 01`, `enter vision`, `lang en`, `lang vi`, `language`, `back`, `about`, `whoami`, `date`, `clear`, `exit`, `secret`) or use the `enterroom` button to select `01 / vision`.

Inside the 3D room:
- Drag to orbit, scroll or pinch to zoom, and click the ivory monitor or `focus monitor` to interact directly with the **Vision Workspace** (`[ Camera ]`, `[ Pipeline ]`, `[ Tracking ]`, `[ System ]`), or click `expand` / `open studio` for the full-screen Vision Workspace.
- Press **Esc** or **return to room** to exit focus; click **terminal** to return to the root terminal (and release the webcam stream cleanly).
- Mobile camera access requires HTTPS (or `localhost`).

From `web/`, run typecheck & production build (`dist/`), and automated tests:

```sh
npm run build
npm test
```

## Architecture

- `src/terminal/`: Whitelisted command parser (`commands.ts`) and boot-sequenced interactive terminal (`TerminalLanding.tsx`).
- `src/rooms/registry.ts`: Scalable room node registry (currently implementing `node_01 / vision`).
- `src/rooms/node_01/vision/`:
  - `VisionContext.tsx`: Single shared `MediaStream`, single MediaPipe inference loop, and real-time telemetry.
  - `MonitorOS.tsx` & `tabs/`: Interactive 3D monitor OS (`CameraTab`, `PipelineTab`, `TrackingTab`, `SystemTab`).
  - `WorkspaceModal.tsx`: Expanded Vision Workspace / Webcam Studio modal sharing the active camera stream and tracking state.
  - `VisionRoom.tsx`: Minimalist room shell and controls.
- `src/scene/`: Procedurally constructed Japandi 3D studio (`room.ts`, `artwork.ts`, `geometry.ts`, `RoomScene.tsx`) with matte materials, warm natural lighting, and CSS3D monitor mounting.
- `src/camera/`: Centralized `useWebcam.ts` manager (front/rear switching, permission & in-app browser diagnostics) and `vision/` (MediaPipe worker, 21-landmark hand tracking, finger counting, and AR effects: **Hand Skeleton**, **Heart**, **Energy Cube**, and **Portal**).
