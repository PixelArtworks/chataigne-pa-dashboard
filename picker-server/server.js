'use strict';

/* ════════════════════════════════════════════════════════════════════════════
   PA Picker Server

   Tiny local sidecar that lets the browser-served picker.html list files in
   real disk folders and render thumbnails (image pass-through, video frame
   via ffmpeg). Every disk-touching endpoint enforces an allowlist of root
   paths — anything outside is 403'd, regardless of how the browser asks.

   Deploy:
     1. Copy this folder to the Chataigne machine
     2. Edit config.json to add your media root paths to allowedRoots
     3. npm install   (one-time, downloads ffmpeg binary ~80MB)
     4. Run start.bat (or `node server.js`)
════════════════════════════════════════════════════════════════════════════ */

const fs         = require('fs');
const path       = require('path');
const crypto     = require('crypto');
const { spawn }  = require('child_process');
const express    = require('express');
const cors       = require('cors');

/* ── ffmpeg / ffprobe binary resolution ───────────────────────────────────────
   When packaged with pkg, native binaries inside node_modules can't be
   embedded into the JS snapshot — pkg-bundled apps spawn(real-path-on-disk)
   only. So in packaged mode we look for ffmpeg.exe / ffprobe.exe next to
   the executable instead of via the npm packages. The build script copies
   them into dist/ alongside pa-picker-server.exe.
   In dev mode (plain `node server.js`) we still use ffmpeg-static /
   ffprobe-static — fast iteration, no copy step. */
const IS_PACKAGED = !!process.pkg;
const EXE_DIR     = IS_PACKAGED ? path.dirname(process.execPath) : __dirname;

const ffmpegBin  = IS_PACKAGED
  ? path.join(EXE_DIR, process.platform === 'win32' ? 'ffmpeg.exe'  : 'ffmpeg')
  : require('ffmpeg-static');
const ffprobeBin = IS_PACKAGED
  ? path.join(EXE_DIR, process.platform === 'win32' ? 'ffprobe.exe' : 'ffprobe')
  : require('ffprobe-static').path;

/* ── Config ───────────────────────────────────────────────────────────────── */

const CONFIG_PATH = path.join(EXE_DIR, 'config.json');
if (!fs.existsSync(CONFIG_PATH)) {
  console.error(`config.json not found at ${CONFIG_PATH}. Copy config.example.json to config.json and edit.`);
  process.exit(1);
}
const config = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));

const PORT       = Number(process.env.PORT) || config.port || 8088;
const BIND_HOST  = config.bindHost || '0.0.0.0';
const THUMB_CFG  = Object.assign(
  { videoSeekSeconds: 1, maxWidth: 320, jpegQuality: 4 },
  config.thumbnail || {}
);

/* Normalize allowed roots once. Each root becomes an absolute, lowercased
   (Windows is case-insensitive) form for path-prefix containment checks. */
const allowedRoots = (config.allowedRoots || [])
  .map((r) => path.resolve(r))
  .map((r) => r.replace(/\\/g, '/'));

if (allowedRoots.length === 0) {
  console.warn('config.allowedRoots is empty — no folders are reachable. Add at least one path.');
}

const CACHE_DIR = path.join(EXE_DIR, 'cache', 'thumbs');
const META_DIR  = path.join(EXE_DIR, 'cache', 'meta');
fs.mkdirSync(CACHE_DIR, { recursive: true });
fs.mkdirSync(META_DIR,  { recursive: true });

/* ── Path safety ──────────────────────────────────────────────────────────── */

const IS_WIN = process.platform === 'win32';

/** Normalize a request path for comparison: forward slashes, lowercase on
 *  Windows. Resolves any traversal and symlinks-by-name. */
function normalizeForCompare(p) {
  let abs = path.resolve(p).replace(/\\/g, '/');
  if (IS_WIN) abs = abs.toLowerCase();
  return abs;
}

function isPathAllowed(requestedPath) {
  if (typeof requestedPath !== 'string' || requestedPath.length === 0) return false;
  const target = normalizeForCompare(requestedPath);
  for (const root of allowedRoots) {
    const rootCmp = IS_WIN ? root.toLowerCase() : root;
    if (target === rootCmp) return true;
    if (target.startsWith(rootCmp + '/')) return true;
  }
  return false;
}

/* ── Filename classification ──────────────────────────────────────────────── */

const IMG_EXTS = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.avif', '.bmp']);
const VID_EXTS = new Set(['.mp4', '.mov', '.mkv', '.webm', '.avi', '.m4v', '.mxf', '.m2v', '.ts']);

function thumbCacheKey(absPath, stat) {
  return crypto.createHash('sha1')
    .update(`${absPath}|${stat.mtimeMs}|${stat.size}|w=${THUMB_CFG.maxWidth}|q=${THUMB_CFG.jpegQuality}|t=${THUMB_CFG.videoSeekSeconds}`)
    .digest('hex');
}

function metaCacheKey(absPath, stat) {
  return crypto.createHash('sha1')
    .update(`${absPath}|${stat.mtimeMs}|${stat.size}|v2`)
    .digest('hex');
}

/**
 * FourCC (codec_tag_string) → friendly name for codecs ffprobe reports as
 * "unknown". Mostly show-control codecs the standard ffmpeg build doesn't
 * decode but stores tag-only. Add entries here as we encounter them.
 */
const CODEC_TAG_MAP = {
  nclc: 'NotchLC',
  NCLC: 'NotchLC',
  DXV3: 'DXV3',
  DXVA: 'DXV',
  DXDI: 'DXV',
  Hap1: 'HAP',
  Hap5: 'HAP Alpha',
  HapY: 'HAP Q',
  HapM: 'HAP Q Alpha',
  apch: 'ProRes 422 HQ',
  apcn: 'ProRes 422',
  apcs: 'ProRes 422 LT',
  apco: 'ProRes 422 Proxy',
  ap4h: 'ProRes 4444',
  ap4x: 'ProRes 4444 XQ',
  avc1: 'H.264',
  hvc1: 'HEVC',
  hev1: 'HEVC',
  mp4v: 'MPEG-4',
  jpeg: 'MJPEG',
};

const CODEC_NAME_MAP = {
  h264:     'H.264',
  hevc:     'HEVC',
  mjpeg:    'MJPEG',
  prores:   'ProRes',
  vp9:      'VP9',
  av1:      'AV1',
  dnxhd:    'DNxHD',
  cfhd:     'CineForm',
};

function friendlyCodec(codecName, tagString) {
  if (codecName && codecName !== 'unknown') {
    return CODEC_NAME_MAP[codecName.toLowerCase()] || codecName;
  }
  if (tagString && CODEC_TAG_MAP[tagString]) return CODEC_TAG_MAP[tagString];
  if (tagString && tagString !== 'unknown' && tagString.length === 4) return tagString.toUpperCase();
  return null;
}

/**
 * Probe a video file via ffprobe and return { codec, duration, width, height }.
 * Cached on disk under cache/meta/<sha1>.json keyed by path|mtime|size.
 * Failures (codec ffprobe doesn't recognise, corrupt file) return nulls
 * rather than throwing — callers just show "—".
 */
async function probeVideoMeta(absPath, stat) {
  const cachePath = path.join(META_DIR, metaCacheKey(absPath, stat) + '.json');
  try {
    const cached = await fs.promises.readFile(cachePath, 'utf8');
    return JSON.parse(cached);
  } catch { /* cache miss — probe below */ }

  const meta = await new Promise((resolve) => {
    const args = [
      '-v', 'error',
      '-select_streams', 'v:0',
      '-show_entries', 'stream=codec_name,codec_long_name,codec_tag_string,width,height,duration:format=duration',
      '-of', 'json',
      absPath,
    ];
    const proc = spawn(ffprobeBin, args);
    let stdout = '';
    proc.stdout.on('data', (d) => { stdout += d.toString(); });
    proc.on('close', () => {
      try {
        const j = JSON.parse(stdout || '{}');
        const stream = (j.streams || [])[0] || {};
        const dur = Number(stream.duration ?? j.format?.duration);
        const codec = friendlyCodec(stream.codec_name, stream.codec_tag_string);
        resolve({
          codec:        codec,
          codecLong:    stream.codec_long_name && stream.codec_long_name !== 'unknown'
                          ? stream.codec_long_name : null,
          codecTag:     stream.codec_tag_string || null,
          width:        stream.width  || null,
          height:       stream.height || null,
          duration:     Number.isFinite(dur) ? dur : null,
        });
      } catch {
        resolve({ codec: null, codecLong: null, codecTag: null, width: null, height: null, duration: null });
      }
    });
    proc.on('error', () => {
      resolve({ codec: null, codecLong: null, codecTag: null, width: null, height: null, duration: null });
    });
  });

  fs.promises.writeFile(cachePath, JSON.stringify(meta)).catch(() => {});
  return meta;
}

/** Run a list of async tasks with a concurrency cap. Used so ffprobe doesn't
 *  spawn dozens of processes at once on a folder with hundreds of videos. */
async function mapWithConcurrency(items, limit, fn) {
  const out = new Array(items.length);
  let next = 0;
  async function worker() {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i], i);
    }
  }
  const workers = Array.from({ length: Math.min(limit, items.length) }, worker);
  await Promise.all(workers);
  return out;
}

/* ── Express app ──────────────────────────────────────────────────────────── */

const app = express();
app.use(cors());
app.disable('x-powered-by');

app.get('/api/health', (req, res) => {
  res.json({
    ok:           true,
    name:         'pa-picker-server',
    version:      '0.1.0',
    allowedRoots: allowedRoots,
    thumb:        THUMB_CFG,
  });
});

/**
 * GET /api/files?folder=<absolutePath>
 * Lists immediate (non-recursive) files in the folder. Each entry includes
 * relative URLs the picker can resolve against the sidecar's base URL:
 *   - thumbnail: present for image and video files
 *   - path:      present for image files (so the browser can render directly)
 */
app.get('/api/files', async (req, res) => {
  const folder = req.query.folder;
  if (!folder) return res.status(400).json({ error: 'missing folder query param' });
  if (!isPathAllowed(folder)) {
    return res.status(403).json({ error: 'folder is not inside any allowedRoot', folder });
  }

  try {
    const stat = await fs.promises.stat(folder);
    if (!stat.isDirectory()) return res.status(400).json({ error: 'not a directory' });

    const entries = await fs.promises.readdir(folder, { withFileTypes: true });

    // First pass — stat + classify, collect video-file paths to probe.
    const stats = [];
    for (const entry of entries) {
      if (!entry.isFile()) continue;
      const fullPath = path.join(folder, entry.name);
      let st;
      try { st = await fs.promises.stat(fullPath); } catch { continue; }
      stats.push({ entry, fullPath, st });
    }

    const videoIdx = [];
    stats.forEach((s, i) => {
      if (VID_EXTS.has(path.extname(s.entry.name).toLowerCase())) videoIdx.push(i);
    });

    // Probe video metadata in parallel (ffprobe), capped concurrency.
    const videoMeta = await mapWithConcurrency(
      videoIdx, 4,
      (i) => probeVideoMeta(stats[i].fullPath, stats[i].st),
    );

    const files = [];
    stats.forEach(({ entry, fullPath, st }, i) => {
      const ext   = path.extname(entry.name).toLowerCase();
      const isImg = IMG_EXTS.has(ext);
      const isVid = VID_EXTS.has(ext);
      const enc   = encodeURIComponent(fullPath);

      const file = {
        name:     entry.name,
        size:     st.size,
        modified: st.mtime.toISOString(),
      };
      if (isImg || isVid) file.thumbnail = `/api/thumb?path=${enc}`;
      if (isImg)          file.path      = `/api/file?path=${enc}`;
      if (isVid) {
        const idx = videoIdx.indexOf(i);
        const meta = idx >= 0 ? videoMeta[idx] : null;
        if (meta) {
          file.codec     = meta.codec;
          file.codecLong = meta.codecLong;
          file.width     = meta.width;
          file.height    = meta.height;
          file.duration  = meta.duration;
        }
      }
      files.push(file);
    });

    res.json({ folder, files });
  } catch (err) {
    console.error('[/api/files] error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

/**
 * GET /api/file?path=<absolutePath>
 * Streams the raw file. Used by the picker for image previews — videos go
 * through /api/thumb which returns a JPEG poster frame instead.
 */
app.get('/api/file', (req, res) => {
  const fp = req.query.path;
  if (!fp || !isPathAllowed(fp)) return res.status(403).end();
  res.sendFile(path.resolve(fp), (err) => {
    if (err && !res.headersSent) res.status(500).end();
  });
});

/**
 * GET /api/thumb?path=<absolutePath>
 *   Image → streamed as-is (browser handles scaling).
 *   Video → JPEG frame extracted via ffmpeg, cached under cache/thumbs/.
 *   Other → 415.
 */
app.get('/api/thumb', async (req, res) => {
  const fp = req.query.path;
  if (!fp || !isPathAllowed(fp)) return res.status(403).end();

  const ext = path.extname(fp).toLowerCase();

  if (IMG_EXTS.has(ext)) {
    return fs.createReadStream(fp).on('error', () => res.status(404).end()).pipe(res);
  }
  if (!VID_EXTS.has(ext)) return res.status(415).json({ error: 'unsupported type for thumbnail' });

  // Video — generate (or serve cached) JPEG poster
  let st;
  try { st = await fs.promises.stat(fp); }
  catch { return res.status(404).end(); }

  const cachePath = path.join(CACHE_DIR, thumbCacheKey(fp, st) + '.jpg');
  if (fs.existsSync(cachePath)) {
    res.type('jpg');
    return fs.createReadStream(cachePath).pipe(res);
  }

  try {
    await runFfmpegThumb(fp, cachePath);
    res.type('jpg');
    fs.createReadStream(cachePath).pipe(res);
  } catch (err) {
    console.error(`[/api/thumb] ffmpeg failed for ${fp}:`, err.message);
    res.status(500).json({ error: 'thumbnail generation failed' });
  }
});

function runFfmpegThumb(inputPath, outPath) {
  return new Promise((resolve, reject) => {
    const args = [
      '-hide_banner', '-loglevel', 'error',
      '-ss', String(THUMB_CFG.videoSeekSeconds),
      '-i', inputPath,
      '-frames:v', '1',
      '-q:v', String(THUMB_CFG.jpegQuality),
      '-vf', `scale=${THUMB_CFG.maxWidth}:-2`,
      '-y',
      outPath,
    ];
    const proc = spawn(ffmpegBin, args);
    let stderr = '';
    proc.stderr.on('data', (d) => { stderr += d.toString(); });
    proc.on('close', (code) => {
      if (code === 0 && fs.existsSync(outPath)) resolve();
      else reject(new Error(`ffmpeg exit ${code}: ${stderr.trim().slice(0, 200)}`));
    });
    proc.on('error', reject);
  });
}

/* ── Boot ─────────────────────────────────────────────────────────────────── */

app.listen(PORT, BIND_HOST, () => {
  console.log(`PA Picker Server v0.1.0 listening on http://${BIND_HOST}:${PORT}`);
  console.log(`Allowed roots (${allowedRoots.length}) — every subfolder under each is automatically reachable:`);
  for (const r of allowedRoots) console.log(`  - ${r}/**`);
  console.log(`Thumb cache:    ${CACHE_DIR}`);
  console.log(`Metadata cache: ${META_DIR}`);
  console.log(`ffmpeg:         ${ffmpegBin}`);
  console.log(`ffprobe:        ${ffprobeBin}`);
});
