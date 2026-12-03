import * as store from './store';
import type { Memo, MemoType } from './store';
import { TYPE_LABEL } from './store';
import { emptyRow, memoRow, openEditor, openSectionPanel } from './actions';
import { initCalendar, openCalendar, refreshCalendar } from './calendar';
import { formatClock, formatKeyLong, logicalDayKey, todayKey } from './time';
import { confirmDialog, h, icons, openSheet, switchEl, toast } from './ui';
import { hour24, initPrefs, resetPrefs, setHour24, subscribePrefs, theme, toggleTheme } from './prefs';

type BoardType = 'daily' | 'calendar' | 'always';
const BOARD: BoardType[] = ['daily', 'calendar', 'always'];

const EMPTY_TEXT: Record<BoardType, string> = {
  daily: '오늘의 메모를 남겨보세요.\n일일 메모는 매일 오전 4시에 "지나간 일일 메모" 항목으로 이동합니다.',
  calendar: '예정된 일정이 없어요',
  always: '항상 유지되는 메모를 남겨보세요.\n직접 삭제하지 않으면 계속 유지됩니다.',
};

function memosFor(type: BoardType): Memo[] {
  return type === 'calendar' ? store.upcomingCalendar() : store.byType(type);
}

// ───────────────────────── 메인 보드

const sections = new Map<BoardType, { root: HTMLElement; list: HTMLElement; more: HTMLButtonElement; count: HTMLElement }>();
let board: HTMLElement;

function renderBoard() {
  for (const type of BOARD) {
    const s = sections.get(type)!;
    const memos = memosFor(type);
    s.count.textContent = memos.length ? String(memos.length) : '';
    s.list.replaceChildren(...(memos.length ? memos.map((m) => memoRow(m, { compact: true })) : [emptyRow(EMPTY_TEXT[type])]));
  }
  const past = store.byType('past').length;
  const badge = document.getElementById('menu-badge')!;
  badge.hidden = past === 0;
  fitBoard();
}

/**
 * 모든 항목이 스크롤 없이 한 화면에 들어오도록 각 항목에 보여줄 메모 수를 정한다.
 * - 항목마다 최소 1개의 메모는 반드시 보여준다.
 * - 남는 공간은 항목을 번갈아 가며 한 개씩 채운다.
 * - 다 보여주지 못한 항목에는 '+N개 더 보기' 버튼을 둔다.
 */
function fitBoard() {
  const metrics = BOARD.map((type) => {
    const s = sections.get(type)!;
    s.root.style.flex = '0 0 auto';
    s.more.hidden = false;
    s.more.textContent = '+0개 더 보기';
    const items = Array.from(s.list.children) as HTMLElement[];
    items.forEach((li) => li.classList.remove('is-hidden'));
    return { type, s, items };
  });

  const boardStyle = getComputedStyle(board);
  const boardGap = parseFloat(boardStyle.rowGap) || 0;
  const avail = board.clientHeight - parseFloat(boardStyle.paddingTop) - parseFloat(boardStyle.paddingBottom) - boardGap * (BOARD.length - 1);

  const plan = metrics.map(({ type, s, items }) => {
    const listGap = parseFloat(getComputedStyle(s.list).rowGap) || 0;
    const heights = items.map((li) => li.getBoundingClientRect().height);
    const listH = heights.reduce((a, b) => a + b, 0) + listGap * Math.max(0, heights.length - 1);
    const moreH = s.more.getBoundingClientRect().height;
    const chrome = s.root.getBoundingClientRect().height - listH - moreH;
    const isEmpty = items.length === 1 && items[0].classList.contains('memo-empty');
    const n = isEmpty ? 1 : items.length;
    return { type, s, items, heights, listGap, moreH, chrome, n, shown: 1 };
  });

  const sizeOf = (p: (typeof plan)[number]) => {
    let hgt = p.chrome;
    for (let i = 0; i < p.shown; i++) hgt += p.heights[i] + (i ? p.listGap : 0);
    if (p.shown < p.n) hgt += p.moreH;
    return hgt;
  };

  let used = plan.reduce((a, p) => a + sizeOf(p), 0);
  let progress = true;
  while (progress) {
    progress = false;
    for (const p of plan) {
      if (p.shown >= p.n) continue;
      const before = sizeOf(p);
      p.shown++;
      const after = sizeOf(p);
      if (used - before + after <= avail + 0.5) {
        used += after - before;
        progress = true;
      } else p.shown--;
    }
  }

  for (const p of plan) {
    p.items.forEach((li, i) => li.classList.toggle('is-hidden', i >= p.shown));
    const hiddenCount = p.n - p.shown;
    p.s.more.hidden = hiddenCount <= 0;
    p.s.more.textContent = `+${hiddenCount}개 더 보기`;
    p.s.root.classList.toggle('has-hidden', hiddenCount > 0);
    p.s.root.style.flex = `1 0 ${Math.ceil(sizeOf(p))}px`;
  }
}

function initBoard() {
  board = document.getElementById('board')!;
  for (const type of BOARD) {
    const root = board.querySelector<HTMLElement>(`.sec[data-type="${type}"]`)!;
    const entry = {
      root,
      list: root.querySelector<HTMLElement>('.sec-list')!,
      more: root.querySelector<HTMLButtonElement>('.sec-more')!,
      count: root.querySelector<HTMLElement>('.sec-count')!,
    };
    sections.set(type, entry);
    root.querySelector('.sec-title')!.addEventListener('click', () => openSectionPanel(type));
    entry.more.addEventListener('click', () => openSectionPanel(type));
    root.querySelector('.sec-add')!.addEventListener('click', () => {
      if (type === 'calendar') openEditor({ type: 'calendar', start: todayKey() });
      else openEditor({ type });
    });
  }
  new ResizeObserver(() => fitBoard()).observe(board);
  document.fonts?.ready.then(() => fitBoard());
}

// ───────────────────────── 시계 & 04:00 정리

let lastLogical = '';
let lastToday = '';

function tick() {
  const now = Date.now();
  const c = formatClock(now, hour24());
  document.getElementById('clock-date')!.textContent = c.date;
  document.getElementById('clock-ampm')!.textContent = c.ampm;
  document.getElementById('clock-hm')!.textContent = c.hm;
  document.getElementById('clock-ss')!.textContent = c.ss;

  const logical = logicalDayKey(now);
  const today = todayKey(now);
  if (logical !== lastLogical) {
    const first = !lastLogical;
    lastLogical = logical;
    document.getElementById('daily-sub')!.textContent = formatKeyLong(logical);
    if (store.rollover() && !first) toast('어제의 일일 메모를 지나간 메모로 옮겼어요');
  }
  if (today !== lastToday) {
    const first = !lastToday;
    lastToday = today;
    if (!first) {
      renderBoard();
      refreshCalendar();
    }
  }
  clearTimeout(tickTimer);
  tickTimer = window.setTimeout(tick, 1000 - (Date.now() % 1000) + 5);
}
let tickTimer = 0;

// ───────────────────────── 다크 모드 버튼

function paintThemeBtn() {
  const btn = document.getElementById('theme-btn')!;
  const dark = theme() === 'dark';
  btn.innerHTML = dark ? icons.sun : icons.moon;
  btn.setAttribute('aria-label', dark ? '라이트 모드로 전환' : '다크 모드로 전환');
  btn.setAttribute('aria-pressed', String(dark));
}

// ───────────────────────── 햄버거 메뉴

function openMenu() {
  const pastCount = store.byType('past').length;
  const go = (fn: () => void) => async () => {
    await sheet.close();
    fn();
  };
  const row = (label: string, fn: () => void, opts: { badge?: string; cls?: string; sub?: string } = {}) =>
    h(
      'button',
      { type: 'button', class: `menu-item ${opts.cls ?? ''}`, onclick: go(fn) },
      h('span', { class: 'menu-label' }, h('span', { text: label }), opts.sub ? h('small', { text: opts.sub }) : null),
      opts.badge ? h('span', { class: 'menu-badge', text: opts.badge }) : null,
    );

  const body = h(
    'nav',
    { class: 'menu' },
    h('div', { class: 'menu-head' }, h('strong', { text: '메뉴' })),
    h(
      'div',
      { class: 'menu-group' },
      row('지나간 일일 메모', () => openSectionPanel('past'), { badge: pastCount ? String(pastCount) : '' }),
      row('캘린더', () => openCalendar()),
    ),
    h(
      'div',
      { class: 'menu-group' },
      h('p', { class: 'menu-caption', text: '표시' }),
      h(
        'label',
        { class: 'menu-item menu-switch' },
        h('span', { class: 'menu-label' }, h('span', { text: '24시간제' }), h('small', { text: '끄면 오전/오후로 표시합니다' })),
        switchEl(hour24(), '24시간제', setHour24),
      ),
    ),
    h(
      'div',
      { class: 'menu-group' },
      h('p', { class: 'menu-caption', text: '전체 보기' }),
      ...(['daily', 'calendar', 'always'] as MemoType[]).map((t) => row(TYPE_LABEL[t], () => openSectionPanel(t))),
    ),
    h(
      'div',
      { class: 'menu-group' },
      h('p', { class: 'menu-caption', text: '데이터' }),
      row('백업 파일로 내보내기', exportData),
      row('백업 파일 가져오기', importData),
      row('지나간 일일 메모 모두 삭제', clearPast, { cls: 'danger', sub: pastCount ? `${pastCount}개 · 복구할 수 없습니다` : '삭제할 메모가 없습니다' }),
      row('모든 데이터 삭제', clearData, { cls: 'danger', sub: '복구할 수 없습니다' }),
    ),
    h('p', {
      class: 'menu-foot',
      text: '일일 메모는 매일 오전 4:00(KST)에 ‘지나간 일일 메모’로 옮겨집니다. 모든 메모는 이 브라우저(localStorage)에만 저장됩니다.',
    }),
  );
  const sheet = openSheet(body, 'drawer');
}

function exportData() {
  const blob = new Blob([store.exportJSON()], { type: 'application/json' });
  const a = h('a', { href: URL.createObjectURL(blob), download: `ysnote-${todayKey()}.json` });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

function importData() {
  const input = h('input', { type: 'file', accept: 'application/json,.json' });
  input.addEventListener('change', async () => {
    const file = input.files?.[0];
    if (!file) return;
    const text = await file.text();
    const ok = await confirmDialog({
      title: '백업 가져오기',
      message: '현재 저장된 메모가 모두 백업 파일의 내용으로 바뀝니다. 기존 메모는 복구할 수 없습니다.',
      confirm: '가져오기',
      danger: true,
    });
    if (!ok) return;
    try {
      const n = store.importJSON(text);
      toast(`메모 ${n}개를 가져왔어요`);
    } catch {
      toast('올바른 백업 파일이 아니에요');
    }
  });
  input.click();
}

async function clearPast() {
  const past = store.byType('past');
  if (!past.length) {
    toast('지나간 일일 메모가 없어요');
    return;
  }
  const ok = await confirmDialog({
    title: '지나간 일일 메모 모두 삭제',
    message: `지나간 일일 메모 ${past.length}개를 모두 삭제합니다. 삭제한 메모는 복구할 수 없습니다.`,
    confirm: '삭제',
    danger: true,
  });
  if (ok) {
    store.removeMany(past.map((m) => m.id));
    toast('지나간 일일 메모를 모두 삭제했어요');
  }
}

async function clearData() {
  const ok = await confirmDialog({
    title: '모든 데이터 삭제',
    message: '일일·지나간·캘린더·상시 메모를 포함해 이 브라우저에 저장된 모든 데이터(localStorage)를 삭제합니다. 삭제한 데이터는 복구할 수 없습니다.',
    confirm: '영구 삭제',
    danger: true,
    requireCheck: '복구할 수 없다는 것을 이해했습니다',
  });
  if (ok) {
    store.clearAll();
    resetPrefs();
    toast('모든 데이터를 삭제했어요');
  }
}

// ───────────────────────── 시작

function start() {
  initPrefs();
  store.init();
  initBoard();
  initCalendar();
  document.getElementById('menu-btn')!.addEventListener('click', openMenu);
  document.getElementById('theme-btn')!.addEventListener('click', toggleTheme);
  paintThemeBtn();
  subscribePrefs(() => {
    paintThemeBtn();
    renderBoard();
    tick();
  });
  store.subscribe(renderBoard);
  renderBoard();
  tick();
  // 백그라운드에서 돌아왔을 때 04:00 정리 즉시 확인
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') store.rollover();
  });
  document.documentElement.classList.add('ready');
}

start();
