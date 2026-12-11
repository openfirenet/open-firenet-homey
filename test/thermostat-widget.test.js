const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { setImmediate } = require('node:timers/promises');
const { test } = require('node:test');
const { runInNewContext } = require('node:vm');

const script = readFileSync(
  require.resolve('../widgets/stove_control/public/thermostat.js'),
  'utf8',
);

function setup(t, send = async () => {}) {
  const elements = new Map();
  function element(id) {
    if (!elements.has(id)) {
      const handlers = new Map();
      const attributes = new Map();
      elements.set(id, {
        dataset: {},
        options: [],
        add(option) {
          this.options.push(option);
        },
        attributes,
        addEventListener: (name, listener) => handlers.set(name, listener),
        setAttribute: (name, value) => attributes.set(name, value),
        removeAttribute: (name) => attributes.delete(name),
        toggleAttribute: (name, active) =>
          active ? attributes.set(name, '') : attributes.delete(name),
        getBoundingClientRect: () => ({
          left: 0,
          top: 0,
          width: 240,
          height: 240,
        }),
        setPointerCapture() {},
        releasePointerCapture() {},
        dispatch: (name, event) => handlers.get(name)(event),
      });
    }
    return elements.get(id);
  }
  const sends = t.mock.fn(send);
  let render;
  function observation(target = 21, status = 'live', supported = true) {
    view = {
      status,
      language: 'en',
      controls: {
        target_temperature: supported && status === 'live' ? target : null,
      },
    };
    rows = { target_temperature: { value: target } };
    render(view, rows);
  }
  let view;
  let rows;
  const context = {
    document: { getElementById: element },
    mountStoveWidget(homey, update) {
      render = update;
      return {
        start: () => observation(),
        refresh: async () => render(view, rows),
        send: (...args) => sends(...args),
      };
    },
  };
  runInNewContext(script, context);
  context.onHomeyReady({ __: (key) => key });
  const dial = element('dial');
  function pointer(name, angle, pointerType = 'touch') {
    const radians = (angle * Math.PI) / 180;
    return dial.dispatch(name, {
      pointerId: 1,
      button: 0,
      isPrimary: true,
      pointerType,
      clientX: 120 + 88 * Math.sin(radians),
      clientY: 120 - 88 * Math.cos(radians),
    });
  }
  return {
    element,
    dial,
    pointer,
    observation,
    sends,
    temperatureAtAngle: context.temperatureAtAngle,
  };
}

test('dial spans 14–28 °C and rounds to whole degrees', (t) => {
  const { temperatureAtAngle } = setup(t);
  assert.deepEqual(
    [-180, -135, -38, 0, 10, 135, 179].map(temperatureAtAngle),
    [14, 14, 19, 21, 22, 28, 28],
  );
});

test('a touch drag keeps its draft during polling and sends one command on release', async (t) => {
  const response = Promise.withResolvers();
  const { pointer, element, observation, sends } = setup(
    t,
    () => response.promise,
  );
  pointer('pointerdown', 0);
  pointer('pointermove', 38);
  pointer('pointermove', 60);
  observation(22);
  assert.equal(element('target').textContent, '24 °C');
  assert.equal(sends.mock.callCount(), 0);
  const release = pointer('pointerup', 60);
  pointer('lostpointercapture', 60);
  assert.deepEqual(sends.mock.calls[0].arguments, ['target_temperature', 24]);
  assert.equal(element('feedback').dataset.feedback, 'pending');
  observation(24);
  assert.equal(element('target').textContent, '22 °C');
  element('increase').dispatch('click');
  assert.equal(sends.mock.callCount(), 1);
  response.resolve();
  await release;
  assert.equal(element('target').textContent, '24 °C');
});

test('cancelled, unchanged, stale and disconnected gestures do not write', (t) => {
  const { pointer, element, observation, sends } = setup(t);
  pointer('pointerdown', 0, 'mouse');
  pointer('pointerup', 0, 'mouse');
  pointer('pointerdown', 0);
  pointer('pointermove', 90);
  pointer('pointercancel', 90);
  assert.equal(element('target').textContent, '21 °C');
  pointer('pointerdown', 0);
  pointer('pointermove', 60);
  observation(null, 'stale');
  pointer('pointerup', 60);
  observation(null, 'disconnected');
  assert.equal(element('increase').disabled, true);
  observation(21, 'live', false);
  assert.equal(element('increase').disabled, true);
  assert.equal(element('target').textContent, '21 °C');
  assert.equal(sends.mock.callCount(), 0);
});

test('keyboard and stepper submit bounded commands and restore observations on failure', async (t) => {
  const { dial, element, observation, sends } = setup(t, async () => {
    throw new Error('Readback failed');
  });
  await element('increase').dispatch('click');
  assert.equal(element('feedback').textContent, 'Readback failed');
  assert.equal(element('target').textContent, '21 °C');
  let prevented = false;
  dial.dispatch('keydown', {
    key: 'ArrowLeft',
    preventDefault() {
      prevented = true;
    },
  });
  await setImmediate();
  assert.equal(prevented, true);
  observation(14);
  await element('decrease').dispatch('click');
  observation(28);
  await element('increase').dispatch('click');
  assert.deepEqual(
    sends.mock.calls.map(({ arguments: args }) => args),
    [
      ['target_temperature', 22],
      ['target_temperature', 20],
    ],
  );
});
