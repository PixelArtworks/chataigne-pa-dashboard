# PA Picker Server

Local sidecar for `picker.html`. Lists files in real folders and serves thumbnails (image pass-through; video poster frames via ffmpeg) and metadata (codec, duration, resolution via ffprobe). The picker auto-detects whether the sidecar is running — without it, the picker falls back to its mock manifest.

## Three ways to run it

Pick one. They're listed roughly in order of how polished the deployment needs to be.

### A. Dev mode (Node installed)

For working on the server itself or quick experimentation.

```sh
cd picker-server
npm install        # one-time, downloads ffmpeg + ffprobe (~140MB)
node server.js     # or `npm start`
```

### B. Portable .exe folder (no Node required on target)

Ship to a show machine without installing anything. The `dist/` folder is the deliverable: copy it anywhere, edit `config.json`, double-click `start.bat`.

**On the build machine** (Node 20+ installed):

```sh
cd picker-server
npm install
npm run build      # produces dist/, ~178MB
```

`dist/` contains:

| File                       | What it is                                           |
| -------------------------- | ---------------------------------------------------- |
| `pa-picker-server.exe`     | Single bundled Node 18 + server.js (~38 MB)          |
| `ffmpeg.exe` / `ffprobe.exe` | Required siblings — server detects packaged mode and reads these |
| `config.json`              | Edit to set `allowedRoots`, `port`, `bindHost`       |
| `config.example.json`      | Pristine reference                                   |
| `start.bat`                | Double-click to run; logs go to the console window   |
| `install-task.bat`         | Register a Windows Scheduled Task at logon           |
| `uninstall-task.bat`       | Remove the task                                      |
| `README.md`                | This file                                            |

Zip and distribute. On the target machine:

1. Unzip anywhere
2. Edit `config.json` for the local folder layout
3. Run `start.bat` — first launch is immediate, no install step

### C. Auto-start at logon (Scheduled Task)

For show machines that should bring the server up without manual intervention.

```sh
# in the dist folder, after editing config.json
install-task.bat
```

Registers a `PA Picker Server` scheduled task that fires `pa-picker-server.exe` on user logon. No admin rights required (uses `/SC ONLOGON`). Remove with `uninstall-task.bat`.

For a true Windows service (visible in `services.msc`, auto-restarts on crash), wrap with [nssm](https://nssm.cc) — the Scheduled Task path covers most show-machine needs without an extra dependency.

## Configuration

`config.json` (read at startup, no hot-reload):

```json
{
  "port": 8088,
  "bindHost": "0.0.0.0",
  "allowedRoots": [
    "E:/Shows"
  ],
  "thumbnail": {
    "videoSeekSeconds": 1,
    "maxWidth": 320,
    "jpegQuality": 4
  }
}
```

- **`allowedRoots`** — absolute root paths. **Every subfolder under each root is automatically allowed**, however deep. List the top of each show drive (e.g. `E:/Shows`, `//server/share/Media`); the Chataigne `Picker.folders` enum can then point at any leaf inside without a config update. Anything outside these roots returns 403. Forward slashes preferred; escaped backslashes (`C:\\Shows\\...`) also work.
- **`port`** — default `8088`.
- **`bindHost`** — `0.0.0.0` for LAN access, `127.0.0.1` for localhost-only.
- **`thumbnail.videoSeekSeconds`** — frame to grab for video posters. Bump if early frames are black.

## API

The picker (`/picker.html` served by Chataigne) probes `http://<host>:8088/api/health` on load. When it answers, the picker switches from mock-manifest mode to live-folder mode.

| Endpoint                              | Returns                                                        |
| ------------------------------------- | -------------------------------------------------------------- |
| `GET /api/health`                     | `{ ok, version, allowedRoots, thumb }`                         |
| `GET /api/files?folder=<absPath>`     | `{ folder, files: [{name, size, modified, codec?, duration?, width?, height?, thumbnail?, path?}] }` |
| `GET /api/thumb?path=<absPath>`       | JPEG poster (videos, cached) or raw image bytes                |
| `GET /api/file?path=<absPath>`        | Raw file bytes (used for image previews)                       |

All paths are validated against `allowedRoots` before any disk access.

### Thumbnail & metadata caching

- Video thumbnails: `cache/thumbs/<sha1(path|mtime|size|cfg)>.jpg`
- Video metadata (codec/duration/dimensions): `cache/meta/<sha1(path|mtime|size)>.json`

Caches live next to the executable. Safe to delete to force regeneration.

### Codec detection (MOV containers)

ffprobe reports `codec_name=unknown` for show codecs that ffmpeg's standard build doesn't decode. The server falls back to the FourCC tag and translates known codes:

`nclc → NotchLC` · `DXV3 → DXV3` · `Hap1/Hap5/HapY/HapM → HAP variants` · `apch/apcn/apcs/apco/ap4h/ap4x → ProRes variants` · `avc1 → H.264` · `hvc1 → HEVC`

Add new entries to `CODEC_TAG_MAP` in `server.js` as you encounter them.

## How the Chataigne folder enum points at this

`Picker.folders` is an Enum custom variable in the Chataigne project, with each option's `id` (value) set to the **absolute disk path** of a folder, and the `key` set to a friendly label. Example:

| key       | id                                            |
| --------- | --------------------------------------------- |
| Map A     | `E:/d3 projects/Modon 2025/.../Map_A`         |
| Map B     | `E:/d3 projects/Modon 2025/.../Map_B`         |
| Speakers  | `//mediastore/Lighthouse2026/Speakers`        |

Each path must be inside one of `allowedRoots` for the sidecar to serve it. The CVGroup is exportable as a portable Chataigne component — drop into a new project and only the path values need editing.

## Troubleshooting

- **Picker shows "Sidecar offline"** — server console window must be visible and listening; check Windows Firewall isn't blocking the port:

  ```powershell
  New-NetFirewallRule -DisplayName "PA Picker Server" -Direction Inbound `
    -LocalPort 8088 -Protocol TCP -Action Allow
  ```

- **"folder is not inside any allowedRoot"** — the path the picker requested isn't covered by the allowlist. Either widen `allowedRoots` to a higher-level parent directory, or fix the Chataigne enum value.
- **Video thumb is blank or 500** — early frames may be black. Bump `thumbnail.videoSeekSeconds` and delete `cache/thumbs/` to force regeneration.
- **`pa-picker-server.exe` exits immediately on a fresh machine** — `ffmpeg.exe` and `ffprobe.exe` must be in the same folder as the .exe. The build script copies them automatically; if they're missing, re-run `npm run build` or copy them by hand.

## Brand assets

`icon.ico` and `icon-256.png` are the PA wordmark P (light on brand dark) generated from `icon-source.svg` by `node make-icon.js`. The .exe currently ships with pkg's default Node icon — see the `Icon embedding` block in `build.js` for context. Re-run `node make-icon.js` after editing the SVG.

## Development notes

- **server.js** detects packaged mode (`process.pkg`) and reads sibling `ffmpeg.exe` / `ffprobe.exe` instead of the npm `ffmpeg-static` / `ffprobe-static` packages. In dev mode, npm packages provide the binaries.
- **pkg target** is `node18-win-x64` (set in `package.json` → `pkg.targets`). pkg 5.x doesn't support Node 20+; switching base versions means moving to `@yao-pkg/pkg` and dealing with its ESM dep chain.
- **First build** on a new machine downloads pkg's Node 18 base binary (~37 MB, cached at `~/.pkg-cache`). Subsequent builds reuse the cache and complete in ~6 seconds.
