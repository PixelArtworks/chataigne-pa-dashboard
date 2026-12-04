# chataigne-pa-dashboard

A Vue 3 + Vite replacement for [Chataigne](https://benjamin.kuperberg.fr/chataigne/)'s
stock browser dashboard — the operator touchscreen we hand over at the end of a
show-control install.

Chataigne already serves a dashboard of its own on port 9999, built in Ember.
It works, but it looks like a utility: fixed chrome, fixed typography, and no
setting anywhere for a typeface. This client connects to the **same** websocket,
reads the **same** dashboard layout out of the Chataigne project, and renders it
with our own CSS. Nothing in the Chataigne project has to change — the operator
still authors pages, buttons and groups exactly as before.

Why it exists:

- **Typography.** Chataigne has no font setting at all. A web client is the only
  way to put a client's brand face on the panel.
- **Brand.** One token file per client (colour, type, radius, logo), picked by a
  URL parameter, so the same build serves every site.
- **Kiosk behaviour.** Locked viewport, no pan/zoom/overscroll, optional
  auto-fullscreen, optional hidden nav — things a touchscreen on a wall needs
  and the stock dashboard does not offer.

The repo also carries two extra surfaces served alongside the dashboard: a
scheduler page (`public/scheduler.html` + `public/scheduler/`) and a media
picker (`public/picker.html`, backed by the standalone `picker-server/`).
Per-brand bundles strip whichever of those a given site does not use.

---

## Requirements

- **Node 20+** (Vite 5 / vue-tsc 2)
- **PowerShell 7+** (`pwsh`) for the per-brand bundle scripts
- A Chataigne project with its **Dashboard server enabled on port 9999**

## Install and build

```powershell
npm install
npm run build
```

`npm run build` runs `vue-tsc` then `vite build`, writing to `dist/`. The build
deliberately leaves CSS unminified (JS stays minified) so brand colours can be
spot-tuned on site without re-running the build — see `vite.config.ts`.

### Developing against a live Chataigne

```powershell
npm run dev
```

The dev server proxies `/fileData` and `/data` to `http://localhost:9999`, and
the websocket resolves to `ws://<hostname>:9999` in dev. Run Chataigne on the
same machine with the dashboard server on, then open the Vite URL. In a
production build the websocket goes to `ws://<location.host>` instead, because
Chataigne itself is serving the page.

## Deploying by hand

Copy the **contents** of `dist/` into Chataigne's dashboard folder on the show
machine, replacing what is there:

```
<Documents>\Chataigne\dashboard\
```

Then open `http://<machine-ip>:9999/`.

## URL parameters

| Parameter | Effect |
| --- | --- |
| `?brand=<name>` | Select the brand theme (`pa`, `modon`, `bat`, `olympia`). Defaults to `pa`. |
| `&fs=true` / `&fullscreen=true` | Go fullscreen on the first tap. |
| `&hideFromNav=<Page>` | Hide a named page from the top nav. |
| `&showOnly=<Page>` | Show only one page. |
| `&disableMenu=true` | Hide the settings drawer. |
| `&disableList=true` | Hide the whole top nav bar. |
| `&disableChrome=true` | Hide the chrome entirely. |

A typical client URL:

```
http://<machine-ip>:9999/?hideFromNav=Confirm&fs=true
```

## Dashboard passwords

A Chataigne dashboard can carry a password. Where one is set, the client shows a
PIN keypad over that page until it is entered, and hides the page from the nav.
The password is **not** stored in this repo — it comes from the Chataigne
project over the websocket at runtime.

---

## The brand theme system

```
src/styles/
  tokens.css          structural, brand-agnostic (spacing, motion, borders)
  base.css            imports every theme, then tokens.css, then global rules
  themes/pa.css       PA — defines the defaults at :root
  themes/modon.css    MODON / REH
  themes/bat.css      BAT Immersive
  themes/olympia.css  Olympia (Kensington)
```

How it fits together:

1. `src/main.ts` imports `composables/brand.ts` **first**, before anything else.
2. `brand.ts` reads `?brand=` (defaulting to `pa`) and immediately stamps
   `data-brand="<name>"` onto the `<html>` element. It has to run before any
   module that reads the brand, which is why it is a bare side-effecting import
   at the top of `main.ts` rather than a call inside it.
3. `base.css` imports `themes/pa.css` first — PA supplies the defaults at
   `:root` — then each other theme, each scoped to `:root[data-brand="…"]` so it
   overrides only when selected. `tokens.css` comes last.
4. Components only ever read CSS custom properties (`--color-bg`,
   `--font-heading`, `--radius-md`, …). No component hardcodes a brand colour.

Two brands do a little more than swap tokens:

- **BAT** discards the operator's ad-hoc per-control colours and reclassifies
  each into a semantic role (`positive` / `danger` / `neutral`) via
  `classifyRole()` in `brand.ts`, so the panel reads as one palette instead of a
  rainbow.
- **Olympia** keeps the operator's colours, because the Chataigne project is
  already authored in the Olympia palette.

Brand webfonts live in `public/fonts/` and are declared with `@font-face` in the
theme that uses them. Olympia bundles none and falls back to a system grotesque.

### Adding a new brand

1. Add `src/styles/themes/<brand>.css`, scoped to `:root[data-brand="<brand>"]`.
   Copy `olympia.css` as the starting point — it is the most recent and the
   best-commented. Define the colour tokens, the type stack, radius and
   tracking; leave anything the brand does not change to the PA defaults.
2. Add any webfonts to `public/fonts/` and `@font-face` them in that theme file.
3. Add `@import './themes/<brand>.css';` to `src/styles/base.css`, **after**
   `pa.css` (order decides who wins).
4. Check it with `npm run dev` and `?brand=<brand>`.
5. If the site needs a standalone bundle, copy
   `scripts/build-olympia-bundle.ps1` to `scripts/build-<brand>-bundle.ps1` and
   change the brand name, the surfaces to strip and the fonts to keep.

---

## Per-brand bundles

A bundle is `dist/` with the surfaces that site does not use removed, the other
brands' fonts stripped, and the minified JS patched so the brand defaults to
that client with no `?brand=` in the URL. Always `npm run build` first.

**Olympia** — the current shape, and the one to copy:

```powershell
pwsh scripts/build-olympia-bundle.ps1
```

Writes `dist-olympia/` and a timestamped `olympia-dashboard-<date>.zip` in the
project root. Add `-Deploy <path>` to also install it:

```powershell
pwsh scripts/build-olympia-bundle.ps1 -Deploy "C:\Users\<user>\Documents\Chataigne\dashboard"
```

> **`-Deploy` wipes the target folder.** It deletes everything in the path you
> give it before copying the bundle in. Back up the existing `dashboard/` folder
> first, and double-check the path — pointing it at the wrong directory will
> empty that directory.

**MODON** and **BAT** are older and have no `-Deploy` switch:

```powershell
pwsh scripts/build-modon-bundle.ps1
```

```powershell
pwsh scripts/build-bat-bundle.ps1
```

`build-modon-bundle.ps1` writes `dist-modon/` plus a zip in the project root;
copy it onto the show machine by hand. `build-bat-bundle.ps1` runs the build
itself and writes to a hardcoded path on this machine
(`E:\Web App Projects\BAT Dashboard\`) — edit `$batRoot` before running it
anywhere else.

---

## Repository layout

```
index.html                 Vite entry
src/
  main.ts                  brand stamp, then mount
  App.vue                  nav, kiosk gestures, password gate, URL options
  components/
    DashboardCanvas.vue    lays out one Chataigne dashboard page
    controls/              one component per Chataigne control type
    ConnectionStatus.vue
    PasswordGate.vue
  composables/
    brand.ts               ?brand= -> data-brand, BAT colour roles
    useChataigneSocket.ts  websocket, project model, control updates
  styles/                  tokens + per-brand themes
  types/chataigne.ts       the shape of Chataigne's dashboard payload
public/
  fonts/                   brand webfonts
  scheduler.html, scheduler/   scheduler surface
  picker.html, picker-data/    media picker surface
picker-server/             standalone Node media-picker server (own package.json)
scripts/                   per-brand bundle + deploy scripts
_archive/                  superseded files kept for reference
```

`picker-server/` is its own small Node project with its own `package.json` and
`.gitignore`. Its `config.json` (local media roots) and its packaged `dist/`
output are deliberately untracked — copy `config.example.json` to `config.json`
and edit the paths for the machine it runs on.

## Fonts

`public/fonts/` contains licensed commercial webfonts (ABC Arizona Flare,
Aeroport, FK Grotesk Mono, Grtsk / Grtsk Tera). They are here because the whole
point of this client is brand typography, and the bundle scripts ship only the
faces a given client is licensed for. Keep this repository **private**, and
check the licence before putting any of these on a public host.
