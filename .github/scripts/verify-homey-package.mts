import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import process from 'node:process';

const staging = '.homeybuild';
function record(value: unknown): Record<string, unknown> {
  assert.ok(value && typeof value === 'object' && !Array.isArray(value));
  return value as Record<string, unknown>;
}

function readJson(path: string) {
  return record(JSON.parse(readFileSync(path, 'utf8')));
}

const manifest = readJson('app.json');
assert.ok(Array.isArray(manifest.drivers));
const drivers = manifest.drivers.map((driver: unknown) => record(driver));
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
for (const driver of drivers) {
  assert.equal(typeof driver.id, 'string');
  required.push(
    `drivers/${driver.id}/driver.js`,
    `drivers/${driver.id}/device.js`,
    `drivers/${driver.id}/assets/icon.svg`,
  );
}
for (const entry of [manifest, ...drivers]) {
  for (const image of Object.values(record(entry.images))) {
    assert.ok(typeof image === 'string');
    required.push(image.slice(1));
  }
}
for (const capability of Object.values(record(manifest.capabilities))) {
  const { icon } = record(capability);
  if (typeof icon === 'string') required.push(icon.slice(1));
}
for (const file of readdirSync('lib')) {
  if (file.endsWith('.ts'))
    required.push(`lib/${file.replace(/\.ts$/, '.js')}`);
}

const allowed =
  /^(?:app\.(?:js|json)|package\.json|LICENSE|NOTICE|README(?:\.fr)?\.txt|locales\/(?:en|fr)\.json|assets\/(?:NOTICE\.txt|icon\.svg|images\/[\w-]+\.png|capabilities\/[\w-]+\.svg)|drivers\/[\w-]+\/(?:[\w-]+\.js|(?:pair|repair)\/[\w-]+\.html|assets\/(?:icon\.svg|images\/[\w-]+\.png))|lib\/[\w-]+\.js|node_modules\/homey\/(?:index\.js|package\.json))$/;

function inspect(directory = ''): [string, string][] {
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
  const npm = process.env.npm_execpath;
  assert.ok(npm, 'Run this check through npm');
  execFileSync(
    process.execPath,
    [
      npm,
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
  const pkg = readJson(join(staging, 'package.json'));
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
