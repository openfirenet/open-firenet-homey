const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { createRequire } = require('node:module');
const { test } = require('node:test');
const { runInNewContext } = require('node:vm');

test('the entry point exports an instantiable Homey app', () => {
  class App {}

  const appModule = { exports: {} };
  const entryPoint = require.resolve('..');
  const requireFromApp = createRequire(entryPoint);
  runInNewContext(
    readFileSync(entryPoint, 'utf8'),
    {
      module: appModule,
      require(moduleName) {
        return moduleName === 'homey' ? { App } : requireFromApp(moduleName);
      },
    },
    { filename: entryPoint },
  );

  const HomeyApp = appModule.exports;
  const app = new HomeyApp();
  assert.ok(app instanceof App);
  const card = { registerRunListener() {} };
  app.homey = {
    dashboards: {
      getWidget: () => ({ registerSettingAutocompleteListener() {} }),
    },
    flow: {
      getDeviceTriggerCard: () => card,
      getConditionCard: () => card,
      getActionCard: () => card,
    },
  };
  app.onInit();
  assert.equal(app.bridges.get('unknown'), undefined);
  app.onUninit();
});
