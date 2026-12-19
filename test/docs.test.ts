// The documentation is complete by check: every element, attribute, event, part and `--wc44-`
// property in the widgets' source is named on the dev site's page and in docs/GUIDE.md.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { CSS } from '../src/widgets/css.ts';

const read = (path: string) => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const source = read('src/widgets/index.ts'), page = read('demo/docs.html'), guide = read('docs/GUIDE.md');
const all = (text: string, pattern: RegExp) => [...new Set([...text.matchAll(pattern)].map(m => m[1]!))].sort();

/* How the source spells each kind: a tag or an event is a quoted `wc44-` name, an attribute is in
   `observedAttributes`, a part is the second argument of `el()`, a property is in the stylesheet. */
const names = all(source, /'(wc44-[a-z-]+)'/g);
const attributes = all((/observedAttributes[^\]]*\]/.exec(source) || [''])[0], /'([a-z-]+)'/g);
const parts = all(source, /\bel\('[a-z]+', '([a-z-]+)'/g);
const properties = all(CSS, /var\((--wc44-[a-z-]+)/g);

test('the source names what the check expects to find, so an empty list is not a pass', () => {
  assert.deepEqual(names, ['wc44-account', 'wc44-connect', 'wc44-error', 'wc44-log']);
  assert.ok(parts.length >= 19, String(parts.length)); assert.equal(properties.length, 11);
  assert.deepEqual(all(CSS, /\[part=([a-z-]+)\]/g).filter(p => !parts.includes(p)), []);
});

for (const [doc, text, code] of [['demo/docs.html', page, (p: string) => '<code>' + p + '</code>'], ['docs/GUIDE.md', guide, (p: string) => '`' + p + '`']] as const) {
  test(`${doc} names every element, attribute, event, part and property of the widgets`, () => {
    const missing = [...names, ...attributes, ...parts.map(code), ...properties].filter(n => !text.includes(n));

    assert.deepEqual(missing, []);
  });
}

test('the documentation names every method a page may call on an element', () => {
  const methods = all(source, /^  ([a-z]+)\(\.\.\.parts/gm);

  assert.deepEqual(methods, ['write']);
  assert.ok(page.includes('write(') && guide.includes('write('));
});
