# Multi-Platform Build Guide — Torotot Simulator

Torotot Simulator uses **one shared React + TypeScript + Three.js + Web Audio codebase** targeting Web (Vercel), Windows Desktop (Electron `.exe`), and Android (Capacitor `.apk`).

---

## 1. Web Application (Vercel)

```bash
npm install
npm run dev      # Local development server on http://localhost:3000
npm run build    # Outputs production bundle to dist/
```

The repository includes `vercel.json` preconfigured for Vite (`buildCommand`, `outputDirectory`, SPA rewrites, and static asset caching).

### Option A — Deploy via Vercel Dashboard (GitHub)
1. Push this project to a GitHub repository.
2. Go to [vercel.com/new](https://vercel.com/new) and import the repository.
3. Click **Deploy** (Vercel automatically reads `vercel.json`).

### Option B — Deploy via Vercel CLI
```bash
npx vercel --prod
```

---

## 2. Windows Desktop Application (Electron `.exe`)

Install the desktop packaging dev tools locally (not required for web builds):

```bash
npm install -D electron electron-builder
```

### Run Desktop Dev Preview
```bash
npm run desktop:dev
```

### Build Windows Installer (`.exe`) & Portable Executable
```bash
npm run desktop:build
```

Output artifacts are written to `release/windows/`:
- `Torotot Simulator-1.0.0-x64.exe` (NSIS installer with desktop & Start Menu shortcuts)
- Portable `.exe` build

> Tip: Add a custom `build/icon.ico` (256x256) and reference `"icon": "build/icon.ico"` under `win` in `electron-builder.json` for your branded Windows executable icon.

---

## 3. Android Application (Capacitor `.apk`)

Install the Capacitor CLI and Android runtime locally (requires Android Studio + JDK 17+):

```bash
npm install @capacitor/core @capacitor/android
npm install -D @capacitor/cli
npx cap add android
```

### Sync Web Assets to Android Project
```bash
npm run android:sync
```

### Build Debug/Release APK
```bash
npm run android:build
```
Or open `android/` directly in Android Studio (`npx cap open android`) to customize the launcher icon, splash screen, and signing key before generating a signed APK (`Build > Build Bundle(s) / APK(s) > Build APK(s)`).

---

## Shared Codebase Notes

- Web builds use root-relative paths (`/`).
- Desktop and Android builds run `vite build --base=./` so all local assets resolve inside `file://` and Android WebView bundles.
- `electron/preload.cjs` exposes `window.torototDesktop` so the app's Fullscreen button works natively on Windows while falling back cleanly to the standard Fullscreen API on Web and Android.
