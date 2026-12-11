const assert = require('node:assert/strict');
const { test } = require('node:test');
const manifest = require('../app.json');

const languages = ['en', 'fr', 'de', 'it', 'es', 'nl'];

function leaves(object, prefix = '') {
  return Object.entries(object).flatMap(([key, value]) => {
    const path = `${prefix}${key}`;
    return typeof value === 'string'
      ? [[path, value]]
      : leaves(value, `${path}.`);
  });
}

function placeholders(value) {
  return [...value.matchAll(/\[\[[\w.]+\]\]|__\w+__/g)]
    .map(([match]) => match)
    .sort();
}

function checkTranslations(translations, name) {
  for (const language of languages) {
    const value = translations[language];
    assert.ok(
      typeof value === 'string' && value.trim(),
      `${name} missing ${language}`,
    );
    assert.deepEqual(
      placeholders(value),
      placeholders(translations.en),
      `${name} placeholders in ${language}`,
    );
  }
}

test('all six locale dictionaries have matching keys and placeholders', () => {
  const dictionaries = languages.map(
    (language) => new Map(leaves(require(`../locales/${language}.json`))),
  );
  for (const dictionary of dictionaries)
    assert.deepEqual(
      [...dictionary.keys()].sort(),
      [...dictionaries[0].keys()].sort(),
    );
  for (const key of dictionaries[0].keys()) {
    checkTranslations(
      Object.fromEntries(
        languages.map((language, index) => [
          language,
          dictionaries[index].get(key),
        ]),
      ),
      key,
    );
  }
});

test('Compose exposes translated device, widget, capability and Flow labels', () => {
  for (const driver of manifest.drivers) {
    checkTranslations(driver.name, driver.id);
    for (const setting of driver.settings ?? [])
      checkTranslations(setting.label, setting.id);
    for (const [id, options] of Object.entries(
      driver.capabilitiesOptions ?? {},
    )) {
      if (options.title) checkTranslations(options.title, id);
    }
  }
  for (const [id, widget] of Object.entries(manifest.widgets)) {
    checkTranslations(widget.name, id);
    for (const setting of widget.settings)
      checkTranslations(setting.title, `${id}.${setting.id}`);
  }
  for (const [id, capability] of Object.entries(manifest.capabilities)) {
    checkTranslations(capability.title, id);
    for (const value of capability.values ?? [])
      checkTranslations(value.title, `${id}.${value.id}`);
  }
  for (const group of Object.values(manifest.flow)) {
    for (const card of group) {
      checkTranslations(card.title, card.id);
      checkTranslations(card.titleFormatted, `${card.id}.titleFormatted`);
      for (const token of card.tokens ?? [])
        checkTranslations(token.title, `${card.id}.${token.name}`);
      for (const arg of card.args) {
        if (arg.title) checkTranslations(arg.title, `${card.id}.${arg.name}`);
        if (arg.placeholder)
          checkTranslations(
            arg.placeholder,
            `${card.id}.${arg.name}.placeholder`,
          );
        for (const option of arg.values ?? [])
          checkTranslations(option.label, `${card.id}.${option.id}`);
      }
    }
  }
});
