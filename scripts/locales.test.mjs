import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";

// The languages Braino is translated into, besides the English of the source.
const locales = ["es", "zh-CN", "ja", "de", "fr", "pt-BR", "ko", "ru", "hi", "ar"];
const read = (path) => readFile(new URL("../web/" + path, import.meta.url), "utf8");
const values = (text) => (text.match(/\{\w+\}/g) ?? []).sort().join();

test("every language says everything the directory page says", async () => {
  const page = await read("main.jsx");
  const sentences = [
    ...new Set(
      // Sentences are said with t("…"), or marked with msg("…") where no
      // translator is at hand, as in Braino itself.
      [...page.matchAll(/\b(?:t|msg)\(\s*"((?:[^"\\]|\\.)*)"/g)].map(([, text]) => text),
    ),
  ].sort();
  assert.ok(sentences.length > 0);
  for (const locale of locales) {
    const catalog = JSON.parse(await read(`locales/${locale}.json`));
    assert.deepEqual(Object.keys(catalog).sort(), sentences, locale);
    for (const sentence of sentences) {
      assert.ok(catalog[sentence].trim(), `${locale} leaves "${sentence}" empty`);
      assert.equal(
        values(catalog[sentence]),
        values(sentence),
        `${locale} must keep the values of "${sentence}"`,
      );
    }
  }
});
