const MIN_TARGET = 14;
const MAX_TARGET = 28;
const DIAL_LIMIT = 135;
const DIAL_CENTER = 120;
const DIAL_RADIUS = 88;

function temperatureAtAngle(angle) {
  const bounded = Math.min(DIAL_LIMIT, Math.max(-DIAL_LIMIT, angle));
  return Math.round(
    MIN_TARGET +
      ((bounded + DIAL_LIMIT) * (MAX_TARGET - MIN_TARGET)) / (2 * DIAL_LIMIT),
  );
}

function pointerPosition(event, dial) {
  const rect = dial.getBoundingClientRect();
  const x =
    ((event.clientX - rect.left) * (2 * DIAL_CENTER)) / rect.width -
    DIAL_CENTER;
  const y =
    ((event.clientY - rect.top) * (2 * DIAL_CENTER)) / rect.height -
    DIAL_CENTER;
  return {
    radius: Math.hypot(x, y),
    angle: (Math.atan2(x, -y) * 180) / Math.PI,
  };
}

globalThis.onHomeyReady = function onHomeyReady(homey) {
  const document = globalThis.document;
  const byId = (id) => document.getElementById(id);
  const translate = (key) => homey.__(`widget.${key}`);
  const dial = byId('dial');
  const power = byId('power');
  const decrease = byId('decrease');
  const increase = byId('increase');
  const mode = byId('mode');
  const heat = byId('heat');
  const feedback = byId('feedback');
  let view = {};
  let rows = {};
  let gesture = null;
  let pending = false;
  let pendingTarget;

  const control = (key) => view.controls?.[key];
  const canWrite = (key) =>
    view.status === 'live' && control(key) != null && !pending;
  const number = (value) => new Intl.NumberFormat(view.language).format(value);

  function renderTarget() {
    const target =
      gesture?.draft ??
      (pendingTarget !== undefined && view.status === 'live'
        ? pendingTarget
        : rows.target_temperature?.value) ??
      null;
    const enabled = canWrite('target_temperature');
    byId('target-label').textContent = translate(
      gesture ? 'temperature_draft' : 'target_temperature',
    );
    const display = target === null ? '—' : `${number(target)} °C`;
    byId('target').textContent = display;
    dial.tabIndex = enabled ? 0 : -1;
    dial.setAttribute('aria-disabled', String(!enabled));
    dial.setAttribute(
      'aria-valuetext',
      target === null ? translate('unknown_value') : display,
    );
    if (target === null) dial.removeAttribute('aria-valuenow');
    else dial.setAttribute('aria-valuenow', String(target));
    dial.dataset.dragging = String(gesture !== null);
    decrease.disabled = !enabled || Boolean(gesture) || target <= MIN_TARGET;
    increase.disabled = !enabled || Boolean(gesture) || target >= MAX_TARGET;
    const fraction = Math.min(
      1,
      Math.max(0, (target - MIN_TARGET) / (MAX_TARGET - MIN_TARGET)),
    );
    const angle = ((-DIAL_LIMIT + 2 * DIAL_LIMIT * fraction) * Math.PI) / 180;
    const fill = byId('dial-fill');
    const handle = byId('handle');
    fill.toggleAttribute('hidden', target === null || fraction === 0);
    fill.setAttribute('stroke-dasharray', `${100 * fraction} 100`);
    handle.toggleAttribute('hidden', target === null);
    handle.setAttribute(
      'cx',
      String(DIAL_CENTER + DIAL_RADIUS * Math.sin(angle)),
    );
    handle.setAttribute(
      'cy',
      String(DIAL_CENTER - DIAL_RADIUS * Math.cos(angle)),
    );
  }

  function renderControls() {
    const requested = view.requestedOn;
    power.disabled = !canWrite('onoff');
    power.setAttribute('aria-pressed', String(requested === true));
    power.setAttribute(
      'aria-label',
      translate(requested === true ? 'request_off' : 'request_on'),
    );
    const stateLabel = (value) =>
      translate(
        value === true ? 'on' : value === false ? 'off' : 'unknown_value',
      );
    byId('requested').textContent =
      `${translate('requested_power')} · ${stateLabel(requested)}`;
    byId('schedule').textContent =
      `${translate('schedule_status')} · ${stateLabel(view.scheduleActive)}`;
    if (view.modes && mode.options.length === 0) {
      mode.add(new globalThis.Option('—', ''));
      for (const item of view.modes)
        mode.add(new globalThis.Option(item.label, item.id));
    }
    mode.disabled = !canWrite('operating_mode');
    mode.value = control('operating_mode') ?? '';
    heat.disabled = !canWrite('heating_power');
    heat.hidden = control('heating_power') == null;
    if (control('heating_power') != null && document.activeElement !== heat)
      heat.value = control('heating_power');
    byId('heat-label').textContent =
      `${translate('heating_power')} · ${control('heating_power') == null ? '—' : `${number(control('heating_power'))}%`}`;
    renderTarget();
  }

  const widget = globalThis.mountStoveWidget(homey, (next, observations) => {
    view = next;
    rows = observations;
    const unavailable =
      next.status === 'live' &&
      ['onoff', 'target_temperature', 'operating_mode', 'heating_power'].some(
        (key) => control(key) == null,
      );
    if (
      !feedback.dataset.feedback ||
      feedback.dataset.feedback === 'availability'
    ) {
      feedback.dataset.feedback = 'availability';
      feedback.textContent = unavailable ? translate('unsupported') : '';
    }
    renderControls();
  });

  async function submit(key, value) {
    if (!canWrite(key) || value === control(key)) return;
    if (key === 'target_temperature')
      pendingTarget = rows.target_temperature?.value ?? null;
    pending = true;
    feedback.dataset.feedback = 'pending';
    feedback.textContent = translate('pending');
    renderControls();
    try {
      await widget.send(key, value);
      feedback.dataset.feedback = 'success';
      feedback.textContent = translate('reported');
    } catch (error) {
      feedback.dataset.feedback = 'error';
      feedback.textContent = error?.message || translate('command_failed');
    } finally {
      await widget.refresh();
      pending = false;
      pendingTarget = undefined;
      heat.value = control('heating_power') ?? '';
      renderControls();
    }
  }

  function step(delta) {
    if (!gesture && canWrite('target_temperature')) {
      return submit(
        'target_temperature',
        Math.max(
          MIN_TARGET,
          Math.min(MAX_TARGET, control('target_temperature') + delta),
        ),
      );
    }
  }

  dial.addEventListener('pointerdown', (event) => {
    if (
      !canWrite('target_temperature') ||
      gesture ||
      event.isPrimary === false ||
      event.button !== 0
    )
      return;
    const { radius, angle } = pointerPosition(event, dial);
    if (Math.abs(radius - DIAL_RADIUS) > 24) return;
    const start = control('target_temperature');
    gesture = {
      pointerId: event.pointerId,
      start,
      draft: temperatureAtAngle(angle),
    };
    dial.setPointerCapture(event.pointerId);
    renderTarget();
  });
  dial.addEventListener('pointermove', (event) => {
    if (gesture?.pointerId !== event.pointerId) return;
    gesture.draft = temperatureAtAngle(pointerPosition(event, dial).angle);
    renderTarget();
  });
  function finish(event, commit) {
    if (gesture?.pointerId !== event.pointerId) return;
    const { start, draft } = gesture;
    gesture = null;
    renderTarget();
    if (commit && start !== draft) return submit('target_temperature', draft);
  }
  dial.addEventListener('pointerup', (event) => finish(event, true));
  dial.addEventListener('pointercancel', (event) => finish(event, false));
  dial.addEventListener('lostpointercapture', (event) => finish(event, false));
  dial.addEventListener('keydown', (event) => {
    if (gesture && event.key === 'Escape') {
      const { pointerId } = gesture;
      finish({ pointerId }, false);
      dial.releasePointerCapture(pointerId);
      return;
    }
    if (!canWrite('target_temperature') || gesture) return;
    const { key } = event;
    if (
      [
        'ArrowUp',
        'ArrowRight',
        'ArrowDown',
        'ArrowLeft',
        'Home',
        'End',
      ].includes(key)
    )
      event.preventDefault();
    if (key === 'Home') submit('target_temperature', MIN_TARGET);
    if (key === 'End') submit('target_temperature', MAX_TARGET);
    if (key === 'ArrowUp' || key === 'ArrowRight') step(1);
    if (key === 'ArrowDown' || key === 'ArrowLeft') step(-1);
  });
  decrease.addEventListener('click', () => step(-1));
  increase.addEventListener('click', () => step(1));
  power.addEventListener('click', () => submit('onoff', !control('onoff')));
  mode.addEventListener('change', () => submit('operating_mode', mode.value));
  heat.addEventListener('change', () =>
    submit('heating_power', heat.valueAsNumber),
  );
  increase.setAttribute('aria-label', translate('increase'));
  decrease.setAttribute('aria-label', translate('decrease'));
  dial.setAttribute('aria-label', translate('target_temperature'));
  byId('room-label').textContent = translate('measure_temperature');
  byId('mode-label').textContent = translate('operating_mode');
  widget.start();
};
