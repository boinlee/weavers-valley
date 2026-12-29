// Small helpers for the page: icons, labels, and short texts with key caps in them.
export const $ = id => document.getElementById(id);
export const icon = n => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), u = document.createElementNS('http://www.w3.org/2000/svg', 'use'); s.setAttribute('class', 'i'); u.setAttribute('href', '#i-' + n); s.append(u); return s; };
export function label(b, text, ic) { // a button's words and icon; one that shows only its icon still tells its name
  if (typeof b === 'string') b = $(b); const s = b.querySelector(':scope > span'); if (s) s.textContent = text; b.title = text; b.setAttribute('aria-label', text); if (ic) b.querySelector('use').setAttribute('href', '#i-' + ic);
}
export function rich(e, text) { e.replaceChildren(...text.split(/(\[[^\]]+\])/).filter(Boolean).map(t => { if (t[0] !== '[') return t; const k = document.createElement('kbd'); k.textContent = t.slice(1, -1); return k; })); }      // "[E] 함께 가기"
export function button(text, { ic, main, only } = {}) { const b = document.createElement('button'); b.className = 'btn' + (main ? ' main' : '') + (only ? ' ic' : ''); if (ic) b.append(icon(ic)); if (only) { b.title = text; b.setAttribute('aria-label', text); } else { const s = document.createElement('span'); s.textContent = text; b.append(s); } return b; }
