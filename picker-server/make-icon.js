'use strict';

/* One-time generator: rasterize icon-source.svg → multi-res icon.ico.
 *
 * Reads the PA wordmark SVG, recolours it to brand light (#eaeae0), composites
 * it centred-with-padding on a brand dark (#070707) rounded square, and
 * packages PNGs at standard Windows icon sizes (16/24/32/48/64/128/256) into
 * a single icon.ico file.
 *
 * Run after editing icon-source.svg:    node make-icon.js
 * The build script embeds the produced icon.ico into pa-picker-server.exe.
 */

const fs    = require('fs');
const path  = require('path');
const sharp = require('sharp');
// png-to-ico is ESM-only — import dynamically.
const pngToIcoPromise = import('png-to-ico').then((m) => m.default || m);

const SVG_PATH = path.join(__dirname, 'icon-source.svg');
const ICO_PATH = path.join(__dirname, 'icon.ico');

const BG_COLOUR = '#070707';   // PA --bg
const FG_COLOUR = '#eaeae0';   // PA --accent / --text

// Standard Windows icon sizes — 256 covers Windows Explorer "Extra large icons"
// view, 16 covers the title-bar / taskbar pinned icon. Including the in-betweens
// avoids the OS bilinear-scaling a small or large bucket and looking fuzzy.
const SIZES = [16, 24, 32, 48, 64, 128, 256];

// Padding ratio — proportion of the canvas left as background frame on each
// side. 0.18 gives roughly the same proportion the brand uses in lockups.
const PADDING_RATIO = 0.18;

async function main() {
  const rawSvg = fs.readFileSync(SVG_PATH, 'utf8');
  // Recolour the path to brand light. Original fill is BG_COLOUR (#070707),
  // which would be invisible on the dark tile. Swap it for FG_COLOUR.
  const lightSvg = rawSvg.replace(/fill="#070707"/gi, `fill="${FG_COLOUR}"`);

  const pngBuffers = [];

  for (const size of SIZES) {
    const inset = Math.round(size * PADDING_RATIO);
    const innerSize = size - inset * 2;

    // Rasterize the recoloured SVG to the inner size
    const fg = await sharp(Buffer.from(lightSvg))
      .resize(innerSize, innerSize, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
      .png()
      .toBuffer();

    // Generate the dark background tile and composite the P onto it
    const tile = await sharp({
      create: {
        width:  size,
        height: size,
        channels: 4,
        background: BG_COLOUR,
      },
    })
      .composite([{ input: fg, top: inset, left: inset }])
      .png()
      .toBuffer();

    pngBuffers.push(tile);
  }

  const pngToIco = await pngToIcoPromise;
  const ico = await pngToIco(pngBuffers);
  fs.writeFileSync(ICO_PATH, ico);

  // Save the largest PNG too — handy for the picker favicon and any other
  // place we want a flat asset (no extra deps to extract from .ico).
  const previewPath = path.join(__dirname, 'icon-256.png');
  fs.writeFileSync(previewPath, pngBuffers[pngBuffers.length - 1]);

  console.log(`[make-icon] wrote ${ICO_PATH} (${(ico.length / 1024).toFixed(1)} KB)`);
  console.log(`[make-icon] wrote ${previewPath} (preview)`);
}

main().catch((err) => {
  console.error('[make-icon] failed:', err);
  process.exit(1);
});
