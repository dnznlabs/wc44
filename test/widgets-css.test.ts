// A theme is a stylesheet only while the widgets hard-code nothing a theme would set. This reads
// the widgets' CSS and refuses a colour, a font, a radius or a spacing that is not a `--wc44-*`
// property with a default.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { CSS } from '../src/widgets/css.ts';

const VAR = /var\(--wc44-[a-z-]+,[^()]*\)/g;
const NEUTRAL = /^(0|auto|inherit|none|transparent|currentcolor)$/i;
/* What each kind of property may hold once its `--wc44-*` properties are taken out. A border or an
   outline keeps its width and style, which are neither a colour nor a spacing. */
const KINDS: [name: string, props: RegExp, rest: RegExp][] = [
  ['colour', /^(color|background(-color)?|(border|outline)(-(top|right|bottom|left))?(-color)?|fill|stroke|box-shadow|text-shadow|caret-color|accent-color)$/, /^(0|auto|inherit|none|transparent|currentcolor|\d+px|solid|dashed|dotted)$/i],
  ['font', /^font(-family)?$/, NEUTRAL],
  ['radius', /^border(-(top|bottom)-(left|right))?-radius$/, NEUTRAL],
  ['spacing', /^((padding|margin)(-(top|right|bottom|left|inline|block))?|(row-|column-)?gap)$/, NEUTRAL],
];

/** Every declaration that hard-codes what a theme should set, as `kind: property:value`. */
function hardcoded(css: string): string[] {
  const found: string[] = [];
  for (const [, body] of css.matchAll(/\{([^{}]*)\}/g)) {
    for (const decl of body!.split(';').filter(Boolean)) {
      const at = decl.indexOf(':'), prop = decl.slice(0, at).trim(), value = decl.slice(at + 1).trim();
      const rest = value.replace(VAR, ' ').split(/[\s,]+/).filter(Boolean);
      /* A colour is a colour wherever it is written. */
      if (rest.some(t => /#[0-9a-f]{3,8}\b|\b(rgb|hsl|hwb|lab|lch|oklab|oklch|color)a?\(/i.test(t))) { found.push('colour: ' + decl); continue; }
      for (const [kind, props, allowed] of KINDS) if (props.test(prop) && !rest.every(t => allowed.test(t))) found.push(kind + ': ' + decl);
    }
  }
  return found;
}

test('the widgets\' CSS hard-codes no colour, font, radius or spacing', () => {
  const found = hardcoded(CSS);

  assert.deepEqual(found, []);
});

test('the check refuses each kind when it is hard-coded, and a property that is not --wc44-', () => {
  const bad = ['color:#fff', 'color:red', 'background:rgb(0 0 0)', 'border:1px solid #ccc', 'border:1px solid gray', 'outline:2px solid blue', 'width:calc(1px + #fff)', 'font:12px serif', 'font-family:serif', 'border-radius:4px', 'padding:4px', 'padding:0 4px', 'margin:1em auto', 'gap:.5em', 'color:var(--other,#fff)', 'padding:var(--pad,4px)', 'color:var(--wc44-fg)'];

  const refused = bad.filter(d => hardcoded('a{' + d + '}').length === 1);

  assert.deepEqual(refused, bad);
});

test('the check accepts a default inside a --wc44- property, and what is not a theme\'s to set', () => {
  const good = 'a{color:var(--wc44-fg,#14181d);border:1px solid var(--wc44-border,#c9d0d8);font:var(--wc44-font,16px/1.45 system-ui,sans-serif);padding:var(--wc44-pad,12px);margin:0;color:inherit;width:100%;max-width:300px;font-size:.8em;font-weight:600;outline-offset:2px}';

  const found = hardcoded(good);

  assert.deepEqual(found, []);
});

test('each theme sets every property the widgets read, and no other', () => {
  const read = [...new Set([...CSS.matchAll(/var\((--wc44-[a-z-]+)/g)].map(m => m[1]!))].sort();

  for (const name of ['dev', 'light']) {
    const theme = readFileSync(new URL('../src/widgets/themes/' + name + '.css', import.meta.url), 'utf8');
    const set = [...theme.matchAll(/(--wc44-[a-z-]+)\s*:/g)].map(m => m[1]!).sort();

    assert.deepEqual(set, read, name);
  }
});

test('every image a widget draws is fetched with no referrer', () => {
  const source = readFileSync(new URL('../src/widgets/index.ts', import.meta.url), 'utf8');

  const images = source.match(/el\('img'[^)]*\)/g) || [];

  assert.ok(images.length > 0);
  for (const img of images) assert.match(img, /referrerPolicy: 'no-referrer'/);
});
