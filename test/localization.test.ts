import assert = require('node:assert/strict');
import { readdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { test } from 'node:test';
import manifest = require('../app.json');
import english = require('../locales/en.json');
import french = require('../locales/fr.json');

const languages = ['en', 'fr'] as const;

function leaves(object: unknown, prefix = ''): [string, string][] {
  if (!object || typeof object !== 'object')
    throw new Error('Expected locale object');
  return Object.entries(object).flatMap(([key, value]) => {
    const path = `${prefix}${key}`;
    return typeof value === 'string'
      ? [[path, value]]
      : leaves(value, `${path}.`);
  });
}

function placeholders(value: string) {
  return [...value.matchAll(/\[\[[\w.]+\]\]|__\w+__/g)]
    .map(([match]) => match)
    .sort();
}

function checkTranslations(translations: unknown, name: string) {
  assert.ok(translations && typeof translations === 'object');
  assert.ok('en' in translations && typeof translations.en === 'string');
  assert.ok('fr' in translations && typeof translations.fr === 'string');
  assert.deepEqual(Object.keys(translations).sort(), languages, name);
  for (const language of languages) {
    const value: unknown = translations[language];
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

void test('only English and French locale dictionaries ship with matching keys and placeholders', () => {
  assert.deepEqual(
    readdirSync(dirname(require.resolve('../locales/en.json'))).sort(),
    languages.map((language) => `${language}.json`),
  );
  const en = new Map(leaves(english));
  const fr = new Map(leaves(french));
  assert.deepEqual([...fr.keys()].sort(), [...en.keys()].sort());
  for (const key of en.keys()) {
    checkTranslations({ en: en.get(key), fr: fr.get(key) }, key);
  }
});

void test('Compose exposes complete English and French app, device, capability and Flow metadata', () => {
  checkTranslations(manifest.description, 'app description');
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
  for (const [id, capability] of Object.entries(manifest.capabilities)) {
    checkTranslations(capability.title, id);
    for (const value of 'values' in capability ? capability.values : [])
      checkTranslations(value.title, `${id}.${value.id}`);
  }
  for (const group of Object.values(manifest.flow)) {
    for (const card of group) {
      checkTranslations(card.title, card.id);
      checkTranslations(card.titleFormatted, `${card.id}.titleFormatted`);
      if ('hint' in card && card.hint)
        checkTranslations(card.hint, `${card.id}.hint`);
      if ('tokens' in card && card.tokens != null) {
        assert.ok(Array.isArray(card.tokens));
        const tokens: unknown[] = card.tokens;
        for (const token of tokens) {
          assert.ok(
            token &&
              typeof token === 'object' &&
              'title' in token &&
              'name' in token,
          );
          assert.equal(typeof token.name, 'string');
          checkTranslations(token.title, `${card.id}.${String(token.name)}`);
        }
      }
      for (const arg of card.args) {
        if ('title' in arg && arg.title)
          checkTranslations(arg.title, `${card.id}.${arg.name}`);
        if ('placeholder' in arg && arg.placeholder)
          checkTranslations(
            arg.placeholder,
            `${card.id}.${arg.name}.placeholder`,
          );
        for (const option of 'values' in arg ? (arg.values ?? []) : [])
          checkTranslations(option.label, `${card.id}.${option.id}`);
      }
    }
  }
});

void test('all shipped manifest translation objects use only English and French', () => {
  function checkMetadata(value: unknown, path: string) {
    if (!value || typeof value !== 'object') return;
    if (
      ('en' in value && typeof value.en === 'string') ||
      ('fr' in value && typeof value.fr === 'string')
    ) {
      if (path === 'app.name' || path.endsWith('.units')) {
        assert.deepEqual(Object.keys(value), ['en'], path);
        return;
      }
      checkTranslations(value, path);
      return;
    }
    for (const [key, child] of Object.entries(value))
      checkMetadata(child, `${path}.${key}`);
  }

  checkMetadata(manifest, 'app');
});
