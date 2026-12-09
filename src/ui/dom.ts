import { NATIVE } from '../native';

type Child = Node | string | number | null | undefined | false;
type Attrs = Record<string, any>;

/** Tiny hyperscript helper: h('div.card.big', {onclick}, children). */
export function h(sel: string, attrs: Attrs | Child | Child[] = {}, ...children: (Child | Child[])[]): HTMLElement {
  if (attrs === null || typeof attrs !== 'object' || attrs instanceof Node || Array.isArray(attrs)) {
    children.unshift(attrs as Child);
    attrs = {};
  }
  const [tag, ...classes] = sel.split('.');
  const el = document.createElement(tag || 'div');
  if (classes.length) el.className = classes.join(' ');
  for (const [k, v] of Object.entries(attrs as Attrs)) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k === 'html') el.innerHTML = v;
    else if (k === 'class') el.className += ' ' + v;
    else el.setAttribute(k, v === true ? '' : String(v));
  }
  const add = (c: Child | Child[]) => {
    if (Array.isArray(c)) c.forEach(add);
    else if (c !== null && c !== undefined && c !== false) el.append(c instanceof Node ? c : String(c));
  };
  children.forEach(add);
  return el;
}

/**
 * Attributes that make a non-button element (an icon inside another button, a HUD slot) a real
 * control: focusable with Tab, named for screen readers, and activated by Enter or Space as well
 * as by tap/click. Touch behaviour is unchanged.
 */
export function pressable(label: string, onPress: (e: Event) => void): Attrs {
  return {
    role: 'button',
    tabindex: 0,
    title: label,
    'aria-label': label,
    onclick: onPress,
    onkeydown: (e: KeyboardEvent) => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      e.preventDefault(); // Space must not scroll, Enter must not also press the parent card
      e.stopPropagation();
      onPress(e);
    },
  };
}

export function clear(el: HTMLElement) {
  while (el.firstChild) el.removeChild(el.firstChild);
}

export function fmtNum(v: number): string {
  if (v >= 1e6) return (v / 1e6).toFixed(1) + 'M';
  if (v >= 1e4) return Math.round(v / 1e3) + 'K';
  if (v >= 1e3) return (v / 1e3).toFixed(1) + 'K';
  return Math.round(v).toString();
}

export function fmtTime(t: number): string {
  const m = Math.floor(t / 60);
  const s = Math.floor(t % 60);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

let toastEl: HTMLElement | null = null;
export function toast(msg: string, color = '#5ef2ff') {
  if (!toastEl) {
    toastEl = h('div.toast');
    document.body.append(toastEl);
  }
  const t = h('div.toast-item', { style: { borderColor: color } }, msg);
  toastEl.append(t);
  setTimeout(() => t.classList.add('out'), 1800);
  setTimeout(() => t.remove(), 2300);
}

let hapticsOn = true;
export function setHaptics(on: boolean) {
  hapticsOn = on;
}

export function haptic(ms = 12) {
  if (!hapticsOn) return;
  try {
    navigator.vibrate?.(ms);
  } catch {
    /* unsupported */
  }
}

/** Simple SVG-free currency glyphs drawn with CSS. */
/** Movement scheme picker (Settings + Pause): drag anywhere, or a fixed pad on either side. */
export function controlsPicker(current: string, onPick: (m: 'drag' | 'left' | 'right') => void): HTMLElement {
  const opts: ['drag' | 'left' | 'right', string][] = [
    ['drag', 'Drag anywhere'],
    ['left', 'Pad left'],
    ['right', 'Pad right'],
  ];
  const row = h('div.mode-tabs.ctl-tabs');
  const render = (cur: string) =>
    row.replaceChildren(
      ...opts.map(([m, label]) =>
        h('button.mt' + (cur === m ? '.on' : ''), { onclick: (e: Event) => (e.stopPropagation(), onPick(m), render(m)) }, label),
      ),
    );
  render(current);
  return h('div.ctl', h('div.ctl-l', 'Movement'), row, h('div.ctl-h', 'A fixed pad keeps your thumb in the corner so it never covers the action.'));
}

export function coin(kind: 'gold' | 'scrap' | 'key' | 'xp' | 'power'): HTMLElement {
  return h(`i.cur.cur-${kind}`);
}

/** True on phones/tablets (a finger is the main pointer). Desktop players get keyboard wording. */
export const touchFirst = () => typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches;
/** How to move, in words that fit the player's device and control setting. */
export const moveHint = (controls: 'drag' | 'left' | 'right') =>
  controls !== 'drag' ? `Use the pad in the bottom ${controls} corner to move` : touchFirst() ? 'Drag anywhere to move' : 'Move with WASD or arrow keys, or drag with the mouse';

/** Close any open Terms / Privacy / Guide sheet. True if one was open. */
export function closeDoc(): boolean {
  const el = document.querySelector('.modal.doc');
  el?.remove();
  return !!el;
}

/**
 * Terms, Privacy, Guide, About. On the site they open in a new tab. In the store apps a link inside the
 * game's WebView would replace the game (Back then reloads it), so the page opens in a sheet on top of
 * the game instead, and closing it leaves the game exactly as it was.
 */
export function openDoc(href: string, title: string) {
  closeDoc();
  const close = () => el.remove();
  const frame = h('iframe', { src: href, title, style: { flex: '1', width: '100%', border: '0', borderRadius: '10px', background: '#0b0f1a' } });
  const el = h(
    'div.modal.doc',
    { onclick: close },
    h('div.sheet', { onclick: (e: Event) => e.stopPropagation(), style: { display: 'flex', flexDirection: 'column', height: '82vh', maxHeight: '82vh' } }, h('h2', { style: { fontSize: '20px' } }, title), frame, h('button.btn', { style: { width: '100%', marginTop: '10px' }, onclick: close }, 'Close')),
  );
  (document.querySelector('.modal')?.parentElement ?? document.body).append(el);
}

export function docLink(href: string, label: string, style: Record<string, string> = {}): HTMLElement {
  const a = h('a', { href, target: '_blank', rel: 'noopener', style }, label);
  if (NATIVE) a.addEventListener('click', (e) => (e.preventDefault(), openDoc(href, label)));
  return a;
}
