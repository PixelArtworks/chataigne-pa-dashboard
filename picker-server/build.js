'use strict';

/* Build a portable, self-contained dist/ folder for the PA Picker Server.
 *
 *   1. Run pkg to produce pa-picker-server.exe (Node 18 + server.js bundled)
 *   2. Copy ffmpeg.exe + ffprobe.exe alongside (pkg can't embed natives —
 *      the server detects packaged mode and reads sibling binaries instead)
 *   3. Copy configs, start.bat, install/uninstall task scripts, README
 *
 * Run with `npm run build`. Output: ./dist/  (zip and ship it).
 *
 * NOTE on icons: pkg appends its JS payload to the end of the .exe, which
 * breaks every post-build resource editor we tried (resedit, rcedit, even
 * patching pkg's cached base binary triggers its hash-mismatch refetch).
 * Until we revisit, the .exe ships with pkg's default Node icon. The PA
 * icon is generated and ready in icon.ico if a workable embed path appears.
 */

const fs   = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT     = __dirname;
const DIST     = path.join(ROOT, 'dist');
const PKG_NAME = 'pa-picker-server.exe';

function log(msg) { console.log(`[build] ${msg}`); }

function copyIfPresent(src, dst, opts = {}) {
  if (!fs.existsSync(src)) {
    console.error(`[build] missing: ${src}`);
    process.exit(1);
  }
  if (opts.skipIfExists && fs.existsSync(dst)) {
    log(`skipped (already present): ${path.relative(ROOT, dst)}`);
    return;
  }
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  fs.copyFileSync(src, dst);
  log(`copied → ${path.relative(ROOT, dst)}`);
}

// ── 1. Run pkg ──────────────────────────────────────────────────────────────
log('running pkg to bundle Node + server.js into a single .exe…');
fs.mkdirSync(DIST, { recursive: true });
const exePath = path.join(DIST, PKG_NAME);
const beforeMtime = fs.existsSync(exePath) ? fs.statSync(exePath).mtimeMs : 0;

// shell:true so npx.cmd resolves on Windows; quote the output path because
// it can contain spaces and shell mode splits on whitespace.
const pkgResult = spawnSync(
  process.platform === 'win32' ? 'npx.cmd' : 'npx',
  ['pkg', '.', '--output', `"${exePath}"`],
  { cwd: ROOT, stdio: 'inherit', shell: true }
);

// pkg 5.x can return non-zero from a Node deprecation warning even when
// the .exe was produced cleanly. Trust the file system, not the exit code.
const afterMtime = fs.existsSync(exePath) ? fs.statSync(exePath).mtimeMs : 0;
if (afterMtime <= beforeMtime) {
  console.error('[build] pkg failed — no fresh executable produced');
  process.exit(pkgResult.status || 1);
}
if (pkgResult.status !== 0) {
  log(`pkg returned exit ${pkgResult.status} but produced a fresh .exe — continuing`);
}

// ── 2. Copy native ffmpeg / ffprobe binaries ────────────────────────────────
const ffmpegSrc  = path.join(ROOT, 'node_modules', 'ffmpeg-static',  'ffmpeg.exe');
const ffprobeSrc = path.join(ROOT, 'node_modules', 'ffprobe-static', 'bin', 'win32', 'x64', 'ffprobe.exe');
copyIfPresent(ffmpegSrc,  path.join(DIST, 'ffmpeg.exe'));
copyIfPresent(ffprobeSrc, path.join(DIST, 'ffprobe.exe'));

// ── 3. Config (don't clobber a pre-edited dist/config.json) ─────────────────
copyIfPresent(
  path.join(ROOT, 'config.example.json'),
  path.join(DIST, 'config.json'),
  { skipIfExists: true }
);
copyIfPresent(
  path.join(ROOT, 'config.example.json'),
  path.join(DIST, 'config.example.json')
);

// ── 4. Convenience scripts and docs ─────────────────────────────────────────
fs.writeFileSync(
  path.join(DIST, 'start.bat'),
  '@echo off\r\ncd /d "%~dp0"\r\ntitle PA Picker Server\r\npa-picker-server.exe\r\necho.\r\necho [start.bat] server exited\r\npause\r\n'
);
log('wrote → dist/start.bat');

copyIfPresent(path.join(ROOT, 'install-task.bat'),   path.join(DIST, 'install-task.bat'));
copyIfPresent(path.join(ROOT, 'uninstall-task.bat'), path.join(DIST, 'uninstall-task.bat'));

const readmeSrc = path.join(ROOT, 'README.md');
if (fs.existsSync(readmeSrc)) copyIfPresent(readmeSrc, path.join(DIST, 'README.md'));

const sizes = fs.readdirSync(DIST).map((f) => {
  const p = path.join(DIST, f);
  const s = fs.statSync(p);
  return { f, size: s.size };
});
log('done — dist/ contents:');
for (const { f, size } of sizes.sort((a, b) => b.size - a.size)) {
  log(`  ${(size / 1024 / 1024).toFixed(1).padStart(7)} MB  ${f}`);
}
log('zip the dist/ folder and ship it.');
