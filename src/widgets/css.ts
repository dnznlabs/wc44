// The widgets' one stylesheet, shared by every shadow root. It is a module of its own so the check
// in test/widgets-css.test.ts can read it without a DOM. Every colour, font, radius and spacing is a
// `--wc44-*` property with a default, which is what makes a theme a stylesheet and nothing more.
export const CSS =
  ':host{display:block}*{box-sizing:border-box}' +
  '[part=box]{display:grid;gap:var(--wc44-gap,8px);padding:var(--wc44-pad,12px);font:var(--wc44-font,16px/1.45 system-ui,sans-serif);color:var(--wc44-fg,#14181d);background:var(--wc44-bg,#fff);border:1px solid var(--wc44-border,#c9d0d8);border-radius:var(--wc44-radius,8px)}' +
  '[part=label],[part=note],[part=log]{font-size:.8em;color:var(--wc44-muted,#5b6470)}' +
  'button,a[part=link],a[part=wake]{display:flex;align-items:center;justify-content:center;gap:var(--wc44-gap,8px);width:100%;padding:var(--wc44-pad,12px);font:inherit;font-weight:600;text-decoration:none;cursor:pointer;color:var(--wc44-on-accent,#fff);background:var(--wc44-accent,#1f4fd8);border:0;border-radius:var(--wc44-radius,8px)}' +
  '[part=copy],[part=wake],[part=disconnect]{color:var(--wc44-fg,#14181d);background:var(--wc44-bg,#fff);border:1px solid var(--wc44-border,#c9d0d8)}' +
  '[part=copy-account]{width:auto;padding:0;color:inherit;background:none}[part=copy-account][data-ok]{color:var(--wc44-accent,#1f4fd8)}' +
  ':is(button,a):focus-visible{outline:2px solid var(--wc44-fg,#14181d);outline-offset:2px}' +
  '[part=icon]{width:1.5em;height:1.5em;border-radius:var(--wc44-radius,8px)}' +
  '[part=code]{width:100%;max-width:300px;justify-self:center;line-height:0;background:var(--wc44-code,#fff);border-radius:var(--wc44-radius,8px);overflow:hidden}' +
  '[part=row]{display:flex;flex-wrap:wrap;align-items:center;gap:var(--wc44-gap,8px)}' +
  '[part=name],[part=account],[part=log]{overflow-wrap:anywhere}[part=name]{color:inherit}' +
  ':is(button,a[part=link],a[part=wake]):hover{filter:brightness(1.1)}:is(button,a[part=link],a[part=wake]):active{filter:brightness(.85)}' +
  '[part=log]{margin:0;white-space:pre-wrap;max-height:40vh;overflow:auto}';
