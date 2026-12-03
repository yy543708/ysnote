// 작은 DOM 헬퍼와 레이어(시트/다이얼로그) 관리

type Child = Node | string | number | null | undefined | false;
type Props = Record<string, unknown>;

export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Props | null = null, ...children: (Child | Child[])[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (props) {
    for (const [k, v] of Object.entries(props)) {
      if (v === undefined || v === null || v === false) continue;
      if (k === 'class') el.className = String(v);
      else if (k === 'text') el.textContent = String(v);
      else if (k === 'html') el.innerHTML = String(v);
      else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
      else if (k === 'dataset' && typeof v === 'object') Object.assign(el.dataset, v);
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v as EventListener);
      else if (k in el && typeof v !== 'string') (el as unknown as Record<string, unknown>)[k] = v;
      else el.setAttribute(k, v === true ? '' : String(v));
    }
  }
  for (const c of children.flat()) {
    if (c === null || c === undefined || c === false) continue;
    el.append(c instanceof Node ? c : String(c));
  }
  return el;
}

export const icons = {
  plus: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>',
  close: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>',
  chevL: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 6l-6 6 6 6"/></svg>',
  chevR: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 6l6 6-6 6"/></svg>',
  calendar: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3.5" y="5" width="17" height="15" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/></svg>',
  moon: '<svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/></svg>',
  sun: '<svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4"/></svg>',
  check: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
};

export function iconBtn(icon: keyof typeof icons, label: string, onClick: () => void, cls = '') {
  return h('button', { class: `icon-btn ${cls}`, type: 'button', 'aria-label': label, html: icons[icon], onclick: onClick });
}

/** iOS 설정 앱 스타일의 켬/끔 스위치 */
export function switchEl(checked: boolean, label: string, onChange: (v: boolean) => void): HTMLButtonElement {
  const btn = h('button', {
    type: 'button',
    class: 'switch',
    role: 'switch',
    'aria-label': label,
    'aria-checked': checked ? 'true' : 'false',
  });
  btn.append(h('span', { class: 'switch-knob' }));
  btn.addEventListener('click', () => {
    const v = btn.getAttribute('aria-checked') !== 'true';
    btn.setAttribute('aria-checked', String(v));
    onChange(v);
  });
  return btn;
}

// ───────────────────────── 레이어 스택 (뒤로가기 버튼으로 닫기 지원)

interface LayerEntry {
  close: () => void;
}
const stack: LayerEntry[] = [];
const waiting: (() => void)[] = [];

if (typeof window !== 'undefined') {
  if (history.state?.ysLayer) history.replaceState(null, '');
  window.addEventListener('popstate', () => {
    const top = stack.pop();
    top?.close();
    waiting.shift()?.();
  });
}

export function pushLayer(close: () => void) {
  stack.push({ close });
  history.pushState({ ysLayer: stack.length }, '');
}

/** 가장 위 레이어를 닫는다 (history.back 을 통해) */
export function closeTop(): Promise<void> {
  return new Promise((resolve) => {
    if (!stack.length) return resolve();
    waiting.push(resolve);
    history.back();
  });
}

export function layerCount() {
  return stack.length;
}

// ───────────────────────── 시트

export type SheetKind = 'bottom' | 'dialog' | 'full' | 'drawer';

export interface SheetHandle {
  root: HTMLElement;
  panel: HTMLElement;
  close: () => Promise<void>;
}

export function openSheet(content: Node | Node[], kind: SheetKind = 'bottom', onClosed?: () => void): SheetHandle {
  const panel = h('div', { class: `panel panel-${kind}`, role: 'dialog', 'aria-modal': 'true' });
  panel.append(...(Array.isArray(content) ? content : [content]));
  const scrim = h('div', { class: 'layer-scrim' });
  const root = h('div', { class: `layer layer-${kind}` }, scrim, panel);
  document.body.append(root);
  requestAnimationFrame(() => requestAnimationFrame(() => root.classList.add('open')));

  let closed = false;
  const doClose = () => {
    if (closed) return;
    closed = true;
    root.classList.remove('open');
    const done = () => {
      root.remove();
      onClosed?.();
    };
    panel.addEventListener('transitionend', done, { once: true });
    setTimeout(done, 400);
  };
  pushLayer(doClose);
  const handle: SheetHandle = {
    root,
    panel,
    close: () => (closed ? Promise.resolve() : closeTop()),
  };
  scrim.addEventListener('click', () => handle.close());
  return handle;
}

// ───────────────────────── 토스트

let toastTimer = 0;
export function toast(message: string, action?: { label: string; run: () => void }) {
  let el = document.getElementById('toast');
  if (!el) {
    el = h('div', { id: 'toast', class: 'toast', role: 'status' });
    document.body.append(el);
  }
  el.replaceChildren(h('span', { text: message }));
  if (action) {
    el.append(
      h('button', {
        type: 'button',
        class: 'toast-action',
        text: action.label,
        onclick: () => {
          action.run();
          el!.classList.remove('show');
        },
      }),
    );
  }
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => el!.classList.remove('show'), 4000);
}

// ───────────────────────── 확인 다이얼로그

export function confirmDialog(opts: { title: string; message: string; confirm: string; danger?: boolean; requireCheck?: string }): Promise<boolean> {
  return new Promise((resolve) => {
    let result = false;
    const okBtn = h('button', { type: 'button', class: `btn ${opts.danger ? 'btn-danger' : 'btn-primary'}`, text: opts.confirm });
    const check = opts.requireCheck
      ? h('label', { class: 'check-row' }, h('input', { type: 'checkbox' }), h('span', { text: opts.requireCheck }))
      : null;
    if (check) {
      okBtn.disabled = true;
      check.querySelector('input')!.addEventListener('change', (e) => {
        okBtn.disabled = !(e.target as HTMLInputElement).checked;
      });
    }
    const body = h(
      'div',
      { class: 'dialog-body' },
      h('h3', { class: 'dialog-title', text: opts.title }),
      h('p', { class: `dialog-msg ${opts.danger ? 'danger' : ''}`, text: opts.message }),
      check,
      h('div', { class: 'btn-row' }, h('button', { type: 'button', class: 'btn', text: '취소', onclick: () => sheet.close() }), okBtn),
    );
    const sheet = openSheet(body, 'dialog', () => resolve(result));
    okBtn.addEventListener('click', () => {
      result = true;
      sheet.close();
    });
  });
}
