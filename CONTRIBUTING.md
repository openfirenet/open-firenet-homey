# Contributing translations

English (`en`) is the canonical source language. French (`fr`) is the second V1 language. Homey falls back to English for other languages. Contributions for additional languages are welcome. A language becomes supported after maintainers review its coverage and quality.

1. Translate the locale catalog in `locales/` and the Homey Compose metadata in `.homeycompose/` and `drivers/`. Cover the app description, pairing and repair, device settings, capability labels and enum values, Flow titles, arguments, tooltips and errors. Translate any applicable Homey Store text as well.
2. Preserve IDs, placeholders such as `[[value]]` and `__name__`, and measurement units. Use established manufacturer and Homey terminology. Ask a native speaker to review technical meaning and wording, including short labels shown on devices and Flow cards.
3. Regenerate `app.json` through Homey Compose. For a proposed new language, update the expected language set in the localization tests. Run `npm test` and `npm run validate:homey` and include the results with the contribution.
