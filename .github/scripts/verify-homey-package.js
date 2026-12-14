const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const { readFileSync, readdirSync } = require('node:fs');
const { join } = require('node:path');
const process = require('node:process');

const staging = '.homeybuild';
const manifest = require('../../app.json');
const expectedManifest = readFileSync('app.json');
const required = [
  'app.js',
  'app.json',
  'package.json',
  'LICENSE',
  'NOTICE',
  'assets/NOTICE.txt',
  'assets/icon.svg',
  'README.txt',
  'README.fr.txt',
  'locales/en.json',
  'locales/fr.json',
  'drivers/stove/pair/address.html',
  'drivers/stove/repair/address.html',
];
for (const driver of manifest.drivers) {
  required.push(
    `drivers/${driver.id}/driver.js`,
    `drivers/${driver.id}/device.js`,
    `drivers/${driver.id}/assets/icon.svg`,
  );
}
for (const entry of [manifest, ...manifest.drivers]) {
  for (const image of Object.values(entry.images))
    required.push(image.slice(1));
}
for (const capability of Object.values(manifest.capabilities)) {
  if (capability.icon) required.push(capability.icon.slice(1));
}
for (const file of readdirSync('lib')) required.push(`lib/${file}`);

const allowed =
  /^(?:app\.(?:js|json)|package\.json|LICENSE|NOTICE|README(?:\.fr)?\.txt|locales\/(?:en|fr)\.json|assets\/(?:NOTICE\.txt|icon\.svg|images\/[\w-]+\.png|capabilities\/[\w-]+\.svg)|drivers\/[\w-]+\/(?:[\w-]+\.js|(?:pair|repair)\/[\w-]+\.html|assets\/(?:icon\.svg|images\/[\w-]+\.png))|lib\/[\w-]+\.js|node_modules\/homey\/(?:index\.js|package\.json))$/;

function inspect(directory = '') {
  return readdirSync(join(staging, directory), { withFileTypes: true }).flatMap(
    (entry) => {
      const path = directory + entry.name;
      if (entry.isDirectory()) return inspect(path + '/');
      assert.ok(
        entry.isFile() && allowed.test(path),
        `Unexpected package entry: ${path}`,
      );
      return [
        [
          path,
          createHash('sha256')
            .update(readFileSync(join(staging, path)))
            .digest('hex'),
        ],
      ];
    },
  );
}

function buildAndInspect() {
  execFileSync(
    process.execPath,
    [
      process.env.npm_execpath,
      'exec',
      '--yes',
      '--package=homey@4.6.4',
      '--',
      'homey',
      'app',
      'build',
    ],
    { stdio: 'inherit' },
  );
  const inventory = Object.fromEntries(inspect());
  for (const path of required)
    assert.ok(Object.hasOwn(inventory, path), `Missing package file: ${path}`);
  for (const path of [
    'LICENSE',
    'NOTICE',
    'assets/NOTICE.txt',
    'README.txt',
    'README.fr.txt',
  ]) {
    assert.deepEqual(
      readFileSync(join(staging, path)),
      readFileSync(path),
      path,
    );
  }
  assert.deepEqual(readFileSync(join(staging, 'app.json')), expectedManifest);
  assert.deepEqual(readFileSync('app.json'), expectedManifest);
  const pkg = JSON.parse(readFileSync(join(staging, 'package.json'), 'utf8'));
  for (const field of [
    'dependencies',
    'optionalDependencies',
    'peerDependencies',
  ]) {
    assert.deepEqual(pkg[field] ?? {}, {}, field);
  }
  assert.equal(pkg.license, 'AGPL-3.0-only');
  return inventory;
}

const first = buildAndInspect();
assert.deepEqual(
  buildAndInspect(),
  first,
  'Package paths and file contents must reproduce',
);
globalThis.console.log(
  `Verified ${Object.keys(first).length} files across two clean Homey builds.`,
);
