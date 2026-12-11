globalThis.mountStoveWidget = function mountStoveWidget(homey, renderControls) {
  const document = globalThis.document;
  const main = document.querySelector('main');
  const id = homey.getSettings().stove?.id;
  const translate = (key) => homey.__(`widget.${key}`);
  const byId = (key) => document.getElementById(key);
  const kind = main.dataset.widget;
  let revision = 0;
  let closed = false;
  let timer;

  function render(view) {
    const rows = Object.fromEntries(
      (view.rows ?? []).map((row) => [row.id, row]),
    );
    main.dataset.status = view.status;
    main.dataset.combustion =
      rows.combustion_active?.value === true ? 'active' : 'neutral';
    byId('name').textContent = view.name ?? translate(kind);
    byId('connection').textContent = translate(view.status);
    for (const element of main.querySelectorAll('[data-value]')) {
      element.textContent = rows[element.dataset.value]?.display ?? '—';
    }
    for (const element of main.querySelectorAll('[data-label]')) {
      element.textContent = rows[element.dataset.label]?.label ?? '';
    }
    const fault = byId('fault');
    if (fault) {
      const error =
        rows.alarm_generic?.value === true || rows.error_code?.value > 0;
      const warning = rows.warning_code?.value > 0;
      fault.hidden = !error && !warning;
      fault.textContent = [
        error &&
          [translate('alarm_generic'), rows.error_code?.display]
            .filter(Boolean)
            .join(' · '),
        warning &&
          [rows.warning_code.label, rows.warning_code.display].join(' · '),
      ]
        .filter(Boolean)
        .join(' / ');
    }
    renderControls?.(view, rows);
  }

  async function refresh() {
    const request = ++revision;
    let view;
    try {
      view =
        id === undefined || id === null || id === ''
          ? { status: 'choose_stove' }
          : await homey.api('GET', `/?id=${encodeURIComponent(id)}`, {});
    } catch {
      view = { status: 'unavailable' };
    }
    if (!closed && request === revision) render(view);
  }

  async function poll() {
    if (!closed && !document.hidden) await refresh();
    if (!closed && id) timer = globalThis.setTimeout(poll, 2500);
  }

  globalThis.addEventListener(
    'pagehide',
    () => {
      closed = true;
      globalThis.clearTimeout(timer);
    },
    { once: true },
  );

  return {
    refresh,
    start() {
      render({ status: 'loading' });
      homey.ready();
      poll();
    },
    send: (control, value) => homey.api('POST', '/', { id, control, value }),
  };
};
