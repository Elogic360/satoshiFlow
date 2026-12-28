#!/usr/bin/env node
/**
 * Regenerates the Electric Lightning Conduit ($ + ₿) mark-only brand kit and
 * app favicon / PWA / OG assets from the finalized Figma path geometry.
 *
 * Usage (from repo root):
 *   node scripts/generate-brand-icons.mjs
 *
 * Requires: sharp, to-ico (root devDependencies).
 */
import { mkdir, writeFile, copyFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import toIco from 'to-ico';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..');

const DOLLAR =
  'M57 42 C57 33 50 28 42 28 C32 28 26 34 26 42 C26 50 33 54 42 58 C51 62 58 66 58 76 C58 86 51 92 42 92 C34 92 27 87 27 78';
const BITCOIN =
  'M78 32 L96 32 C106 32 110 38 110 46 C110 54 106 60 96 60 L78 60 M78 60 L98 60 C110 60 114 67 114 78 C114 89 110 96 98 96 L78 96 M86 22 L86 32 M94 22 L94 32 M86 96 L86 106 M94 96 L94 106';
const CONDUIT = 'M34 16 L34 98 C34 114 90 114 90 98 L90 26';
const LEN = 219.88;

const DARK_STOPS = [
  ['0', '#10B981'],
  ['0.28', '#34D399'],
  ['0.50', '#22D3EE'],
  ['0.72', '#FFB84D'],
  ['1', '#F7931A'],
];
const LIGHT_STOPS = [
  ['0', '#059669'],
  ['0.30', '#10B981'],
  ['0.50', '#0891B2'],
  ['0.72', '#F7931A'],
  ['1', '#D97706'],
];

function stopsXml(stops) {
  return stops.map(([o, c]) => `<stop offset="${o}" stop-color="${c}"/>`).join('');
}

function markSvg({
  theme = 'dark',
  animated = false,
  transparent = false,
  favicon = false,
  mediaQuery = false,
  ariaLabel = 'Satomoto Flow',
  pad = 0,
  size = 128,
}) {
  const isDark = theme === 'dark';
  const ground = transparent ? 'none' : isDark ? '#090C11' : '#FFFFFF';
  const dollar = isDark ? '#34D399' : '#059669';
  const bitcoin = isDark ? '#FFB84D' : '#D97706';
  const stops = isDark ? DARK_STOPS : LIGHT_STOPS;
  const stroke = favicon ? 9.5 : 6.5;
  const scale = favicon ? 0.9 : 0.88;
  const fit = `translate(64 64) scale(${scale}) translate(-71 -63)`;
  const gradId = `g-${theme}-${animated ? 'a' : 's'}`;
  const vb = pad > 0 ? `${-pad} ${-pad} ${128 + pad * 2} ${128 + pad * 2}` : '0 0 128 128';

  const pulseStyle = animated
    ? `<style>
@keyframes satomoto-conduit-pulse{from{stroke-dashoffset:32}to{stroke-dashoffset:-${LEN}}}
.pulse{animation:satomoto-conduit-pulse 3s cubic-bezier(0.22,1,0.36,1) infinite}
@media (prefers-reduced-motion:reduce){.pulse{animation:none;opacity:0}}
</style>`
    : '';

  const pulsePaths = animated
    ? `<path class="pulse" d="${CONDUIT}" stroke="#67E8F9" stroke-width="7.2" stroke-opacity="0.85" pathLength="${LEN}" stroke-dasharray="32 ${LEN}" stroke-dashoffset="32"/>
<path class="pulse" d="${CONDUIT}" stroke="#ECFEFF" stroke-width="3.6" pathLength="${LEN}" stroke-dasharray="32 ${LEN}" stroke-dashoffset="32"/>`
    : '';

  const body = `${pulseStyle}
${transparent ? '' : `<rect width="128" height="128" rx="22" fill="${ground}"/>`}
<defs>
  <linearGradient id="${gradId}" gradientUnits="userSpaceOnUse" x1="20" y1="0" x2="108" y2="0">
    ${stopsXml(stops)}
  </linearGradient>
</defs>
<g transform="${fit}" fill="none" stroke-linecap="round" stroke-linejoin="round">
  <g transform="translate(-8 -6)"><path d="${DOLLAR}" stroke="${dollar}" stroke-width="${stroke}"/></g>
  <g transform="translate(12 -6)"><path d="${BITCOIN}" stroke="${bitcoin}" stroke-width="${stroke}"/></g>
  <path d="${CONDUIT}" stroke="url(#${gradId})" stroke-width="${stroke}" pathLength="${LEN}"/>
  ${pulsePaths}
</g>`;

  if (mediaQuery) {
    // Favicon.svg with light-scheme override via CSS media query.
    return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128" role="img" aria-label="${ariaLabel}">
<style>
  .ground { fill: #090C11; }
  .dollar { stroke: #34D399; }
  .bitcoin { stroke: #FFB84D; }
  .conduit-dark { display: inline; }
  .conduit-light { display: none; }
  .pulse { animation: satomoto-conduit-pulse 3s cubic-bezier(0.22,1,0.36,1) infinite; }
  @keyframes satomoto-conduit-pulse { from { stroke-dashoffset: 32; } to { stroke-dashoffset: -${LEN}; } }
  @media (prefers-color-scheme: light) {
    .ground { fill: #FFFFFF; }
    .dollar { stroke: #059669; }
    .bitcoin { stroke: #D97706; }
    .conduit-dark { display: none; }
    .conduit-light { display: inline; }
  }
  @media (prefers-reduced-motion: reduce) {
    .pulse { animation: none; opacity: 0; }
  }
</style>
<rect class="ground" width="128" height="128" rx="22"/>
<defs>
  <linearGradient id="fav-dark" gradientUnits="userSpaceOnUse" x1="20" y1="0" x2="108" y2="0">
    ${stopsXml(DARK_STOPS)}
  </linearGradient>
  <linearGradient id="fav-light" gradientUnits="userSpaceOnUse" x1="20" y1="0" x2="108" y2="0">
    ${stopsXml(LIGHT_STOPS)}
  </linearGradient>
</defs>
<g transform="translate(64 64) scale(0.90) translate(-71 -63)" fill="none" stroke-linecap="round" stroke-linejoin="round">
  <g transform="translate(-8 -6)"><path class="dollar" d="${DOLLAR}" stroke-width="9.5"/></g>
  <g transform="translate(12 -6)"><path class="bitcoin" d="${BITCOIN}" stroke-width="9.5"/></g>
  <path class="conduit-dark" d="${CONDUIT}" stroke="url(#fav-dark)" stroke-width="9.5" pathLength="${LEN}"/>
  <path class="conduit-light" d="${CONDUIT}" stroke="url(#fav-light)" stroke-width="9.5" pathLength="${LEN}"/>
  <path class="pulse" d="${CONDUIT}" stroke="#67E8F9" stroke-width="7.2" stroke-opacity="0.85" pathLength="${LEN}" stroke-dasharray="32 ${LEN}" stroke-dashoffset="32"/>
  <path class="pulse" d="${CONDUIT}" stroke="#ECFEFF" stroke-width="3.6" pathLength="${LEN}" stroke-dasharray="32 ${LEN}" stroke-dashoffset="32"/>
</g>
</svg>`;
  }

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vb}" width="${size}" height="${size}" role="img" aria-label="${ariaLabel}">
${body}
</svg>`;
}

function safariPinnedTabSvg() {
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128" role="img" aria-label="Satomoto Flow">
  <g transform="translate(64 64) scale(0.88) translate(-71 -63)" fill="none" stroke="#000000" stroke-width="9.5" stroke-linecap="round" stroke-linejoin="round">
    <g transform="translate(-8 -6)"><path d="${DOLLAR}"/></g>
    <g transform="translate(12 -6)"><path d="${BITCOIN}"/></g>
    <path d="${CONDUIT}"/>
  </g>
</svg>`;
}

function ogSvg() {
  // 1200×630 share card: centered mark on obsidian with soft emerald/cyan/amber glow.
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 630" width="1200" height="630" role="img" aria-label="Satomoto Flow">
  <defs>
    <radialGradient id="glow" cx="50%" cy="48%" r="42%">
      <stop offset="0" stop-color="#34D399" stop-opacity="0.28"/>
      <stop offset="0.45" stop-color="#22D3EE" stop-opacity="0.16"/>
      <stop offset="0.75" stop-color="#FFB84D" stop-opacity="0.1"/>
      <stop offset="1" stop-color="#090C11" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="og-g" gradientUnits="userSpaceOnUse" x1="20" y1="0" x2="108" y2="0">
      ${stopsXml(DARK_STOPS)}
    </linearGradient>
  </defs>
  <rect width="1200" height="630" fill="#090C11"/>
  <rect width="1200" height="630" fill="url(#glow)"/>
  <g transform="translate(600 315) scale(3.2) translate(-64 -64)">
    <rect width="128" height="128" rx="22" fill="#090C11"/>
    <g transform="translate(64 64) scale(0.88) translate(-71 -63)" fill="none" stroke-linecap="round" stroke-linejoin="round">
      <g transform="translate(-8 -6)"><path d="${DOLLAR}" stroke="#34D399" stroke-width="6.5"/></g>
      <g transform="translate(12 -6)"><path d="${BITCOIN}" stroke="#FFB84D" stroke-width="6.5"/></g>
      <path d="${CONDUIT}" stroke="url(#og-g)" stroke-width="6.5" pathLength="${LEN}"/>
    </g>
  </g>
</svg>`;
}

async function ensureDir(p) {
  await mkdir(p, { recursive: true });
}

async function rasterFromSvg(svg, size, outPath, { background } = {}) {
  let pipeline = sharp(Buffer.from(svg)).resize(size, size, {
    fit: 'contain',
    background: background ?? { r: 0, g: 0, b: 0, alpha: 0 },
  });
  if (background && background.alpha === 1) {
    pipeline = pipeline.flatten({ background });
  }
  await pipeline.png().toFile(outPath);
}

async function main() {
  const brandDir = join(ROOT, 'assets/brand');
  const dashPublic = join(ROOT, 'apps/dashboard/public');
  const checkoutPublic = join(ROOT, 'apps/checkout/public');
  await ensureDir(brandDir);
  await ensureDir(dashPublic);
  await ensureDir(checkoutPublic);

  const dark = markSvg({ theme: 'dark' });
  const light = markSvg({ theme: 'light' });
  const darkAnim = markSvg({ theme: 'dark', animated: true });
  const lightAnim = markSvg({ theme: 'light', animated: true });
  const transparent = markSvg({ theme: 'dark', transparent: true });
  const favicon = markSvg({ mediaQuery: true, favicon: true });
  const pinned = safariPinnedTabSvg();
  const og = ogSvg();

  // Brand kit SVGs
  await writeFile(join(brandDir, 'icon-mark-dark.svg'), dark);
  await writeFile(join(brandDir, 'icon-mark-light.svg'), light);
  await writeFile(join(brandDir, 'icon-mark-animated-dark.svg'), darkAnim);
  await writeFile(join(brandDir, 'icon-mark-animated-light.svg'), lightAnim);
  await writeFile(join(brandDir, 'icon-mark-transparent.svg'), transparent);
  await writeFile(join(brandDir, 'safari-pinned-tab.svg'), pinned);

  // App favicons (SVG)
  await writeFile(join(dashPublic, 'favicon.svg'), favicon);
  await writeFile(join(checkoutPublic, 'favicon.svg'), favicon);
  await writeFile(join(dashPublic, 'safari-pinned-tab.svg'), pinned);
  await writeFile(join(checkoutPublic, 'safari-pinned-tab.svg'), pinned);

  // Raster sizes from dark opaque mark (favicon uses heavier stroke)
  const favSrc = markSvg({ theme: 'dark', favicon: true });
  const stdSrc = markSvg({ theme: 'dark' });
  const maskableSrc = markSvg({ theme: 'dark', pad: 16 }); // safe-zone padding

  const sizes = [
    [16, 'favicon-16x16.png', favSrc],
    [32, 'favicon-32x32.png', favSrc],
    [48, 'favicon-48x48.png', favSrc],
    [180, 'apple-touch-icon.png', stdSrc],
    [192, 'icon-192.png', stdSrc],
    [512, 'icon-512.png', stdSrc],
  ];

  for (const [size, name, src] of sizes) {
    const outDash = join(dashPublic, name);
    await rasterFromSvg(src, size, outDash, {
      background: { r: 9, g: 12, b: 17, alpha: 1 },
    });
    await copyFile(outDash, join(checkoutPublic, name));
  }

  // Maskable 512 with safe-zone padding so OS shapes never clip $ / ₿
  const maskableDash = join(dashPublic, 'icon-maskable-512.png');
  await rasterFromSvg(maskableSrc, 512, maskableDash, {
    background: { r: 9, g: 12, b: 17, alpha: 1 },
  });
  await copyFile(maskableDash, join(checkoutPublic, 'icon-maskable-512.png'));

  // Brand kit 512
  await copyFile(join(dashPublic, 'icon-512.png'), join(brandDir, 'icon-512.png'));

  // Multi-resolution ICO (16 / 32 / 48)
  const icoBuffers = await Promise.all(
    [16, 32, 48].map(async (s) =>
      sharp(Buffer.from(favSrc))
        .resize(s, s, { fit: 'contain', background: { r: 9, g: 12, b: 17, alpha: 1 } })
        .flatten({ background: { r: 9, g: 12, b: 17 } })
        .png()
        .toBuffer(),
    ),
  );
  const ico = await toIco(icoBuffers);
  await writeFile(join(dashPublic, 'favicon.ico'), ico);
  await writeFile(join(checkoutPublic, 'favicon.ico'), ico);

  // OG / Twitter card
  const ogPng = await sharp(Buffer.from(og)).png().toBuffer();
  await writeFile(join(dashPublic, 'og-image.png'), ogPng);
  await writeFile(join(checkoutPublic, 'og-image.png'), ogPng);

  const manifest = {
    name: 'Satomoto Flow',
    short_name: 'Satomoto',
    description: 'Non-custodial Bitcoin & Lightning payment infrastructure',
    start_url: '/',
    display: 'standalone',
    background_color: '#090C11',
    theme_color: '#090C11',
    icons: [
      { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
      { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
      { src: '/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  };
  const manifestJson = `${JSON.stringify(manifest, null, 2)}\n`;
  await writeFile(join(dashPublic, 'site.webmanifest'), manifestJson);
  await writeFile(join(checkoutPublic, 'site.webmanifest'), manifestJson);

  const readme = [
    '# Satomoto Flow — Electric Lightning Conduit brand kit',
    '',
    'Mark-only `$` + `₿` conduit emblem (no wordmark text beside the mark).',
    '',
    '## Files',
    '',
    '| File | Use |',
    '| --- | --- |',
    '| `icon-mark-dark.svg` | Dark / obsidian surface mark |',
    '| `icon-mark-light.svg` | Light surface mark |',
    '| `icon-mark-animated-dark.svg` | Dark mark with idle electric pulse |',
    '| `icon-mark-animated-light.svg` | Light mark with idle electric pulse |',
    '| `icon-mark-transparent.svg` | Transparent ground (stroke-only badge) |',
    '| `safari-pinned-tab.svg` | Monochrome Safari pinned-tab silhouette |',
    '| `icon-512.png` | Raster master |',
    '',
    '## Geometry',
    '',
    '- ViewBox: `0 0 128 128`',
    '- Fit: `translate(64 64) scale(0.88) translate(-71 -63)` (`scale(0.90)` + stroke `9.5` for tiny favicons)',
    '- Stroke: `6.5` standard, `stroke-linecap/linejoin="round"`',
    '- Conduit pathLength: `219.88`',
    '- Pulse: `stroke-dasharray: 32 219.88`, 3s `cubic-bezier(0.22, 1, 0.36, 1)`, respects `prefers-reduced-motion`',
    '',
    '## Regenerate',
    '',
    '```bash',
    'node scripts/generate-brand-icons.mjs',
    '```',
    '',
    'Copies refreshed assets into `apps/dashboard/public/` and `apps/checkout/public/`.',
    '',
  ].join('\n');
  await writeFile(join(brandDir, 'README.md'), readme);

  console.log('Brand icons generated:');
  console.log(`  ${brandDir}`);
  console.log(`  ${dashPublic}`);
  console.log(`  ${checkoutPublic}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
