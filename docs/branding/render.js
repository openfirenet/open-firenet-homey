const { Buffer } = require('node:buffer');
const { mkdir, readFile } = require('node:fs/promises');
const { dirname, join, resolve } = require('node:path');
const process = require('node:process');

const sharp = require(resolve(process.argv[2] ?? 'node_modules/sharp'));
const sourceDirectory = dirname(require.resolve('./brand-logo@2x.png'));
const root = resolve(sourceDirectory, '../..');

const artwork = [
  { name: 'app', label: 'Open Firenet', directory: 'assets', small: 250 },
  {
    name: 'stove',
    label: 'Stove',
    directory: 'drivers/stove/assets',
    small: 75,
  },
  {
    name: 'multiair',
    label: 'MultiAir',
    directory: 'drivers/multiair/assets',
    small: 75,
  },
];
const capabilities = [
  ['operating-mode', 'Mode'],
  ['combustion', 'Combustion'],
  ['heating-power', 'Heating setting'],
  ['heat-output', 'Heat output'],
  ['airflow', 'Fan regulation'],
];

async function renderVariants({ name, directory, small }) {
  const images = join(root, directory, 'images');
  await mkdir(images, { recursive: true });
  const source =
    name === 'app'
      ? await renderStoreCover()
      : await sharp(join(sourceDirectory, `${name}.svg`))
          .png()
          .toBuffer();
  for (const [size, targetWidth] of [
    ['xlarge', 1000],
    ['large', 500],
    ['small', small],
  ]) {
    await sharp(source)
      .resize(targetWidth)
      .png()
      .toFile(join(images, `${size}.png`));
  }
}

async function renderStoreCover() {
  const wordmark = await sharp(join(sourceDirectory, 'brand-logo@2x.png'))
    .resize(856)
    .png()
    .toBuffer();
  const stove = await readFile(join(sourceDirectory, 'stove.svg'), 'utf8');
  const cutout = stove
    .replace('<path fill="#fff" d="M0 0h1000v1000H0z"/>', '')
    .replace('fill="#e9ecee"', 'fill="#0b121b" opacity=".75"');
  const device = await sharp(Buffer.from(cutout)).resize(380).png().toBuffer();
  const backdrop =
    Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="700">
    <defs>
      <radialGradient id="warmth">
        <stop stop-color="#733c26"/>
        <stop offset="1" stop-color="#0b121b"/>
      </radialGradient>
    </defs>
    <path fill="#0b121b" d="M0 0h1000v700H0z"/>
    <ellipse cx="500" cy="515" rx="408" ry="237" fill="url(#warmth)"/>
    <path d="M72 625h856" stroke="#27313b" stroke-width="2"/>
  </svg>`);
  return sharp(backdrop)
    .composite([
      { input: wordmark, top: 45, left: 72 },
      { input: device, top: 313, left: 310 },
    ])
    .png()
    .toBuffer();
}

function placedImage(buffer, x, y, width, height) {
  return `<image x="${x}" y="${y}" width="${width}" height="${height}" href="data:image/png;base64,${buffer.toString('base64')}" />`;
}

async function renderedIcon(file, color, size) {
  const svg = await readFile(file, 'utf8');
  return sharp(Buffer.from(svg.replaceAll('currentColor', color)))
    .resize(size, size)
    .png()
    .toBuffer();
}

async function reviewSheet() {
  const originalIcon = await readFile(join(sourceDirectory, 'brand-icon.png'));
  const sections = await Promise.all(
    artwork.map(async ({ name, label, directory, small }, index) => {
      const x = 30 + index * 390;
      const folder = join(root, directory);
      const icon = join(folder, 'icon.svg');
      const large = await readFile(join(folder, 'images/xlarge.png'));
      const smallImage = await readFile(join(folder, 'images/small.png'));
      const isApp = name === 'app';
      return `
      <text x="${x}" y="108" class="label">${label}</text>
      <rect x="${x}" y="125" width="350" height="280" rx="12" fill="#edf0f1"/>
      ${placedImage(large, x + (isApp ? 0 : 35), isApp ? 142 : 125, isApp ? 350 : 280, isApp ? 245 : 280)}
      <text x="${x}" y="437" class="caption">Store small · ${small} × ${isApp ? 175 : small}</text>
      ${placedImage(smallImage, x, 453, small, isApp ? 175 : small)}
      ${isApp ? `${placedImage(originalIcon, x + 275, 453, 70, 70)}<text x="${x + 275}" y="545" class="caption">Source icon</text>` : ''}
      <rect x="${x}" y="658" width="175" height="102" rx="10" fill="#f5f7f8"/>
      <rect x="${x + 180}" y="658" width="170" height="102" rx="10" fill="#172430"/>
      ${placedImage(await renderedIcon(icon, '#172430', 56), x + 24, 681, 56, 56)}
      ${placedImage(await renderedIcon(icon, '#172430', 24), x + 117, 697, 24, 24)}
      ${placedImage(await renderedIcon(icon, '#f5f7f8', 56), x + 201, 681, 56, 56)}
      ${placedImage(await renderedIcon(icon, '#f5f7f8', 24), x + 294, 697, 24, 24)}
    `;
    }),
  );
  const capabilityRow = await Promise.all(
    capabilities.map(async ([name, label], index) => {
      const x = 30 + index * 224;
      const icon = await renderedIcon(
        join(root, 'assets/capabilities', `${name}.svg`),
        '#172430',
        28,
      );
      return `${placedImage(icon, x, 855, 28, 28)}<text x="${x + 39}" y="876" class="caption">${label}</text>`;
    }),
  );
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="920" viewBox="0 0 1200 920">
    <style>
      text{font-family:Arial,sans-serif;fill:#172430}
      .title{font-size:30px;font-weight:bold}
      .label{font-size:21px;font-weight:bold}
      .caption{font-size:15px}
    </style>
    <rect width="1200" height="920" fill="#fdfcf9"/>
    <path d="M30 70h1140M30 795h1140" stroke="#d7dfe3"/>
    <text x="30" y="51" class="title">Open Firenet · Homey Store asset review</text>
    <text x="757" y="49" class="caption">Actual exports · light and dark icon preview</text>
    ${sections.join('')}
    <text x="30" y="831" class="label">Capability icons</text>
    ${capabilityRow.join('')}
  </svg>`;
  await sharp(Buffer.from(svg))
    .png()
    .toFile(join(sourceDirectory, 'review.png'));
}

async function main() {
  await Promise.all(artwork.map(renderVariants));
  await reviewSheet();
}

main().catch((error) => {
  globalThis.console.error(error);
  process.exitCode = 1;
});
