// Live preview in a sandboxed iframe. Full reload only when needed; otherwise
// the body and CSS are swapped in place so scroll position is kept.
import { store } from '../state.js';
import { renderDocument, renderBody, pageCss, PREVIEW_CSS } from '../render.js';
import { fontsHref } from '../theme.js';
import { debounce } from '../util.js';
import { inlineIconsSync } from '../icons.js';

const hasLocalIcons = () => !!globalThis.lucide?.icons;
const body = (p) => inlineIconsSync(renderBody(p, { preview: true }));

export const DEVICES = {
  desktop: { width: 1280, label: 'Desktop', icon: 'monitor' },
  tablet: { width: 820, label: 'Tablet', icon: 'tablet' },
  mobile: { width: 390, label: 'Mobile', icon: 'smartphone' },
};

export function initPreview({ iframe, wrap, label, onSelect }) {
  let ready = false;
  let signature = '';
  let device = 'desktop';
  let pickedInPreview = null;

  const headSignature = (p) => JSON.stringify([p.meta?.tailwind, p.meta?.lang, p.sections.some((s) => /<script/i.test(s.customHtml ?? (s.type === 'custom' ? s.props.html : '')))]);

  function full() {
    ready = false;
    signature = headSignature(store.project);
    iframe.srcdoc = renderDocument(store.project, { mode: 'preview', body: body(store.project), includeLucide: !hasLocalIcons() });
  }

  function patch() {
    if (!store.project) return;
    if (!ready || headSignature(store.project) !== signature) return full();
    iframe.contentWindow.postMessage({
      type: 'os:update',
      html: body(store.project),
      css: pageCss(store.project) + PREVIEW_CSS,
      fonts: fontsHref(store.project.theme),
    }, '*');
  }
  const schedule = debounce(patch, 90);

  function select(scroll) {
    if (ready) iframe.contentWindow.postMessage({ type: 'os:select', sid: store.selectedId, scroll }, '*');
  }

  window.addEventListener('message', (e) => {
    if (e.source !== iframe.contentWindow || e.data?.source !== 'os-preview') return;
    if (e.data.type === 'ready') { ready = true; select(false); }
    if (e.data.type === 'select') { pickedInPreview = e.data.sid; onSelect?.(e.data.sid); }
  });

  function layout(morph = false) {
    const from = morph && !matchMedia('(prefers-reduced-motion: reduce)').matches ? iframe.getBoundingClientRect() : null;
    const avail = wrap.clientWidth - 24;
    const target = device === 'desktop' ? Math.max(avail, 1024) : DEVICES[device].width;
    const width = device === 'desktop' && avail >= 1024 ? avail : target;
    const scale = Math.min(1, avail / width);
    iframe.style.width = `${width}px`;
    iframe.style.height = `${(wrap.clientHeight - parseFloat(getComputedStyle(wrap).paddingTop) - 12) / scale}px`;
    iframe.style.transform = scale < 1 ? `scale(${scale})` : '';
    wrap.dataset.device = device;
    if (label) label.textContent = `${DEVICES[device].label}, ${Math.round(width)} px wide${scale < 1 ? `, shown at ${Math.round(scale * 100)}%` : ''}`;
    // The new size applies at once and only a transform is animated, so the page inside is laid out a single time.
    if (from?.width) {
      const to = iframe.getBoundingClientRect();
      iframe.animate([{ transform: `scale(${(scale * from.width) / to.width}, ${(scale * from.height) / to.height})` }, { transform: `scale(${scale})` }], { duration: 300, easing: 'cubic-bezier(.2, .8, .2, 1)' });
    }
  }
  new ResizeObserver(() => layout()).observe(wrap);

  store.subscribe((type) => {
    if (type === 'load') full();
    else if (['change', 'struct', 'history'].includes(type)) schedule();
    else if (type === 'select') { select(store.selectedId !== pickedInPreview); pickedInPreview = null; }
  });

  return {
    setDevice(d) { device = d; layout(true); },
    get device() { return device; },
    reload: full,
  };
}
