# CyberWave — Robotics Simulation Studio

CyberWave is a browser-based Three.js workcell editor. This version extends the original app without a frontend build step or framework migration.

## Run locally

Serve the project directory; opening `index.html` as a `file:` URL will not load its JavaScript module.

```powershell
python -m http.server 8000
```

Open <http://localhost:8000>. Alternatively, use the VS Code Live Server extension. The browser needs internet access for Three.js, the optional font, and GLB import/export modules.

## Working features

- Dark responsive workspace with scene library, project controls, and EDIT / SIMULATE / LIVE / REPLAY modes.
- Add/select factory components and robot visual models: industrial arm, SCARA, Cartesian, Delta, collaborative arm, and mobile base.
- Drag objects in the viewport; use Move, Rotate, and Scale tools, optional snapping, duplicate/delete, hierarchy selection, and Ctrl+Z/Ctrl+Y.
- Perspective/orthographic cameras, top/front/side camera presets, grid toggle, zoom, pan, and fullscreen.
- Six joint sliders for the default industrial arm; save/load in browser storage, autosave, project rename, JSON import/export.
- GLB model import and selected-object export. Imported GLB data is embedded in project JSON files.
- Local keyword-based scene builder and a visual pick-and-place cycle with pause, stop, replay, and speed control.
- LIVE explicitly reports that no hardware connection is available.

## Current limitations

- Robot models are generic visual approximations. The extra library robots are scene objects; the six joint sliders control the default industrial arm only.
- Pick-and-place is an interpolated visual demonstration, not physics-based grasping, collision avoidance, or validated robot motion.
- There is no inverse-kinematics solver, joint-limit-aware planner, physics engine, collision detection, or real equipment interface.
- Scene instructions use local keyword matching; no AI model or backend is connected. Do not put AI credentials in browser code.
- Project persistence is local to this browser unless you export a JSON file. Large embedded GLB models may exceed browser local-storage quotas; use JSON export for those projects.
- The dashboard, account management, cloud project storage, production history, and user settings are not implemented.

## Deployment

This static site can be deployed from the project root using GitHub Pages (Settings → Pages → deploy from `main` / root) or imported into Vercel with no build command. Three.js and the font are loaded from CDNs, so those resources require network access. For offline use or production, vendor and pin dependencies before deployment.
