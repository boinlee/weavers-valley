// Small helpers for the page: icons, labels, and short texts with key caps in them.
export const $ = id => document.getElementById(id);
export const icon = n => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), u = document.createElementNS('http://www.w3.org/2000/svg', 'use'); s.setAttribute('class', 'i'); u.setAttribute('href', '#i-' + n); s.append(u); return s; };
export function label(b, text, ic) { // a button's words and icon; one that shows only its icon still tells its name
  if (typeof b === 'string') b = $(b); const s = b.querySelector(':scope > span'); if (s) s.textContent = text; b.title = text; b.setAttribute('aria-label', text); if (ic) b.querySelector('use').setAttribute('href', '#i-' + ic);
}
export function rich(e, text) { e.replaceChildren(...text.split(/(\[[^\]]+\])/).filter(Boolean).map(t => { if (t[0] !== '[') return t; const k = document.createElement('kbd'); k.textContent = t.slice(1, -1); return k; })); }      // "[E] 함께 가기"
export function button(text, { ic, main, only } = {}) { const b = document.createElement('button'); b.className = 'btn' + (main ? ' main' : '') + (only ? ' ic' : ''); if (ic) b.append(icon(ic)); if (only) { b.title = text; b.setAttribute('aria-label', text); } else { const s = document.createElement('span'); s.textContent = text; b.append(s); } return b; }

// The browser can discard the next compatibility click after a rapid
// view swipe. Handle a short single-finger tap once, without hijacking
// a drag, a second finger on the stick or a keyboard activation.
export function walkTap(button) {
  let down,time;
  button.addEventListener('touchstart',e=>{
    time=e.timeStamp;
    down=e.touches.length===1 ? e.touches[0] : null;
  },{passive:true});
  button.addEventListener('touchmove',e=>{
    const p=e.touches[0];
    if(!p || e.touches.length!==1 || down && Math.hypot(p.clientX-down.clientX,p.clientY-down.clientY)>10)down=null;
  },{passive:true});
  button.addEventListener('touchcancel',()=>{down=null;},{passive:true});
  button.addEventListener('touchend',e=>{
    const start=down,p=e.changedTouches[0];
    down=null;
    if(!start || e.timeStamp-time>550 || e.touches.length || !e.cancelable || start.identifier!==p?.identifier ||
       !button.contains(document.elementFromPoint(p.clientX,p.clientY)))return;
    e.preventDefault();
    button.click();
  },{passive:false});
}
