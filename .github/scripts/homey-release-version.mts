import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import process from 'node:process';

function record(value: unknown): Record<string, unknown> {
  assert.ok(value && typeof value === 'object' && !Array.isArray(value));
  return value as Record<string, unknown>;
}

function readJson(path: string) {
  return record(JSON.parse(readFileSync(path, 'utf8')));
}

const manifest = readJson('app.json');
const version = manifest.version;
const appId = 'org.openfirenet';
const stableVersion = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;

assert.ok(typeof version === 'string');
assert.match(version, stableVersion, 'Expected a stable SemVer version');
assert.equal(manifest.id, appId);
const compose = readJson('.homeycompose/app.json');
assert.equal(compose.id, appId);
assert.equal(compose.version, version, 'Compose version differs');
const pkg = readJson('package.json');
assert.equal(pkg.name, appId, 'Package name differs from app ID');
assert.equal(pkg.version, version, 'Package version differs');
const lock = readJson('package-lock.json');
assert.equal(lock.name, appId, 'Lockfile name differs from app ID');
assert.equal(
  record(record(lock.packages)['']).name,
  appId,
  'Lockfile root name differs from app ID',
);
assert.equal(lock.version, version, 'Lockfile version differs');
assert.equal(
  record(record(lock.packages)['']).version,
  version,
  'Lockfile root version differs',
);
const changelog = record(readJson('.homeychangelog.json')[version]);
for (const locale of ['en', 'fr']) {
  assert.ok(
    typeof changelog[locale] === 'string' && changelog[locale].trim(),
    `Missing ${locale} changelog for ${version}`,
  );
}

if (process.env.CHECK_VERSION_ADVANCE === 'true') {
  const git = (...args: string[]) =>
    execFileSync('git', args, { encoding: 'utf8' }).trim();
  const previousManifest = git('ls-tree', '--name-only', 'HEAD^1', 'app.json')
    ? record(JSON.parse(git('show', 'HEAD^1:app.json')))
    : null;
  if (previousManifest?.id === appId) {
    const previous = previousManifest.version;
    assert.ok(typeof previous === 'string');
    assert.match(previous, stableVersion);
    const currentParts = version.split('.').map(BigInt);
    const previousParts = previous.split('.').map(BigInt);
    const firstDifference = currentParts.findIndex(
      (part, index) => part !== previousParts[index],
    );
    const currentPart = currentParts[firstDifference];
    const previousPart = previousParts[firstDifference];
    assert.ok(
      currentPart !== undefined &&
        previousPart !== undefined &&
        currentPart > previousPart,
      `Automatic Draft upload requires a version higher than previous main (${previous})`,
    );
  }
}

process.stdout.write(`${version}\n`);
