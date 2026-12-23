const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { readFileSync } = require('node:fs');
const process = require('node:process');

const readJson = (path) => JSON.parse(readFileSync(path, 'utf8'));
const manifest = readJson('app.json');
const version = manifest.version;
const appId = 'org.openfirenet';
const stableVersion = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;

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
  lock.packages[''].name,
  appId,
  'Lockfile root name differs from app ID',
);
assert.equal(lock.version, version, 'Lockfile version differs');
assert.equal(
  lock.packages[''].version,
  version,
  'Lockfile root version differs',
);
const changelog = readJson('.homeychangelog.json')[version];
for (const locale of ['en', 'fr']) {
  assert.ok(
    changelog?.[locale]?.trim(),
    `Missing ${locale} changelog for ${version}`,
  );
}

if (process.env.CHECK_VERSION_ADVANCE === 'true') {
  const git = (...args) =>
    execFileSync('git', args, { encoding: 'utf8' }).trim();
  const previousManifest = git('ls-tree', '--name-only', 'HEAD^1', 'app.json')
    ? JSON.parse(git('show', 'HEAD^1:app.json'))
    : null;
  if (previousManifest?.id === appId) {
    const previous = previousManifest.version;
    assert.match(previous, stableVersion);
    const currentParts = version.split('.').map(BigInt);
    const previousParts = previous.split('.').map(BigInt);
    const firstDifference = currentParts.findIndex(
      (part, index) => part !== previousParts[index],
    );
    assert.ok(
      firstDifference >= 0 &&
        currentParts[firstDifference] > previousParts[firstDifference],
      `Automatic Draft upload requires a version higher than previous main (${previous})`,
    );
  }
}

process.stdout.write(`${version}\n`);
