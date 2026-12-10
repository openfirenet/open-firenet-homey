const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { test } = require('node:test');
const { runInNewContext } = require('node:vm');

test('the entry point exports an instantiable Homey app', () => {
  class App {}

  const appModule = { exports: {} };
  const entryPoint = require.resolve('..');
  runInNewContext(
    readFileSync(entryPoint, 'utf8'),
    {
      module: appModule,
      require(moduleName) {
        assert.equal(moduleName, 'homey');
        return { App };
      },
    },
    { filename: entryPoint },
  );

  const HomeyApp = appModule.exports;
  assert.ok(new HomeyApp() instanceof App);
});
