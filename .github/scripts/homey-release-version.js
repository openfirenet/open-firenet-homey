const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { readFileSync } = require('node:fs');
const process = require('node:process');

const readJson = (path) => JSON.parse(readFileSync(path, 'utf8'));
const manifest = readJson('app.json');
const version = manifest.version;
const appId = 'org.openfirenet.homey';
const stableVersion = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;

assert.match(version, stableVersion, 'Expected a stable SemVer version');
assert.equal(manifest.id, appId);
const compose = readJson('.homeycompose/app.json');
assert.equal(compose.id, appId);
assert.equal(compose.version, version, 'Compose version differs');
assert.equal(
  readJson('package.json').version,
  version,
  'Package version differs',
);
const lock = readJson('package-lock.json');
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
  if (git('ls-tree', '--name-only', 'HEAD^1', 'app.json')) {
    const previous = JSON.parse(git('show', 'HEAD^1:app.json')).version;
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
