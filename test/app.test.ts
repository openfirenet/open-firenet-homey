import assert = require('node:assert/strict');
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';

void test('the entry point exports an instantiable Homey app', () => {
  class App {}

  const appModule: { exports: unknown } = { exports: {} };
  const entryPoint = require.resolve('..');
  const requireFromApp = createRequire(entryPoint);
  runInNewContext(
    readFileSync(entryPoint, 'utf8'),
    {
      module: appModule,
      require(moduleName: string): unknown {
        return moduleName === 'homey' ? { App } : requireFromApp(moduleName);
      },
    },
    { filename: entryPoint },
  );

  const HomeyApp = appModule.exports;
  assert.equal(typeof HomeyApp, 'function');
  if (typeof HomeyApp !== 'function') throw new Error('Invalid app export');
  const app: unknown = Reflect.construct(HomeyApp, []);
  assert.ok(app instanceof App);
  if (
    !app ||
    typeof app !== 'object' ||
    !('onInit' in app) ||
    typeof app.onInit !== 'function' ||
    !('onUninit' in app) ||
    typeof app.onUninit !== 'function'
  )
    throw new Error('App lifecycle is missing');
  const card = {
    registerRunListener() {},
    registerArgumentAutocompleteListener() {},
  };
  Object.assign(app, {
    homey: {
      flow: {
        getDeviceTriggerCard: () => card,
        getConditionCard: () => card,
        getActionCard: () => card,
      },
    },
  });
  app.onInit();
  if (
    !('bridges' in app) ||
    !app.bridges ||
    typeof app.bridges !== 'object' ||
    !('get' in app.bridges) ||
    typeof app.bridges.get !== 'function'
  )
    throw new Error('App bridge registry is missing');
  assert.equal(app.bridges.get('unknown'), undefined);
  app.onUninit();
});
