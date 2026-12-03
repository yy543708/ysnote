// 아래에서 위로 끌어올리는 캘린더 시트
import * as store from './store';
import type { Memo } from './store';
import { emptyRow, memoRow, openEditor } from './actions';
import { addDays, daysInMonth, diffDays, formatKeyLong, parseKey, todayKey, toKey, weekdayOf, WEEKDAYS } from './time';
import { closeTop, h, pushLayer } from './ui';
import { subscribePrefs } from './prefs';

const MAX_LANES = 3;

let sheet: HTMLElement;
let scrim: HTMLElement;
let grid: HTMLElement;
let monthLabel: HTMLElement;
let dayTitle: HTMLElement;
let dayList: HTMLElement;
let scroller: HTMLElement;

let isOpen = false;
let viewY = 0;
let viewM = 0;
let selected = '';

// ───────────────────────── 렌더링

function render() {
  if (!sheet) return;
  renderMonth();
  renderDay();
}

function renderMonth() {
  const today = todayKey();
  monthLabel.textContent = `${viewY}년 ${viewM}월`;
  const first = toKey(viewY, viewM, 1);
  const lead = weekdayOf(first);
  const gridStart = addDays(first, -lead);
  const weeks = Math.ceil((lead + daysInMonth(viewY, viewM)) / 7);
  const memos = store.byType('calendar');

  const rows: HTMLElement[] = [];
  for (let w = 0; w < weeks; w++) {
    const ws = addDays(gridStart, w * 7);
    const we = addDays(ws, 6);
    const row = h('div', { class: 'week' });
    const hidden = new Array(7).fill(0);

    // 이번 주에 걸친 메모를 줄(lane)에 배치
    const segs = memos
      .filter((m) => m.start! <= we && m.end! >= ws)
      .map((m) => {
        const s = m.start! < ws ? ws : m.start!;
        const e = m.end! > we ? we : m.end!;
        return { m, c0: diffDays(ws, s), c1: diffDays(ws, e) };
      })
      // 같은 날 시작하면 이어진 일정·종일 → 이른 시각 순으로 위에 배치
      .sort(
        (a, b) =>
          a.c0 - b.c0 ||
          store.minutesOn(a.m, addDays(ws, a.c0)) - store.minutesOn(b.m, addDays(ws, b.c0)) ||
          b.c1 - b.c0 - (a.c1 - a.c0),
      );

    const laneEnd: number[] = [];
    const bars: HTMLElement[] = [];
    for (const seg of segs) {
      let lane = laneEnd.findIndex((end) => end < seg.c0);
      if (lane < 0) {
        lane = laneEnd.length;
        laneEnd.push(seg.c1);
      } else laneEnd[lane] = seg.c1;

      if (lane >= MAX_LANES) {
        for (let c = seg.c0; c <= seg.c1; c++) hidden[c]++;
        continue;
      }
      bars.push(barEl(seg.m, seg.c0, seg.c1, lane, ws, we));
    }

    for (let i = 0; i < 7; i++) {
      const key = addDays(ws, i);
      const { m } = parseKey(key);
      const cls = ['day'];
      if (m !== viewM) cls.push('other');
      if (key === today) cls.push('today');
      if (key === selected) cls.push('selected');
      if (i === 0) cls.push('sun');
      if (i === 6) cls.push('sat');
      row.append(
        h(
          'button',
          { type: 'button', class: cls.join(' '), dataset: { key }, 'aria-label': formatKeyLong(key) },
          h('span', { class: 'num', text: parseKey(key).d }),
          hidden[i] ? h('span', { class: 'more', text: `+${hidden[i]}` }) : null,
        ),
      );
    }
    row.append(h('div', { class: 'bars' }, bars));
    rows.push(row);
  }
  grid.replaceChildren(...rows);
}

function barEl(m: Memo, c0: number, c1: number, lane: number, ws: string, we: string) {
  const contL = m.start! < ws;
  const contR = m.end! > we;
  return h('div', {
    class: `bar${contL ? ' cont-l' : ''}${contR ? ' cont-r' : ''}`,
    style: {
      left: `calc(${(c0 / 7) * 100}% + ${contL ? 0 : 2}px)`,
      width: `calc(${((c1 - c0 + 1) / 7) * 100}% - ${(contL ? 0 : 2) + (contR ? 0 : 2)}px)`,
      top: `calc(var(--bar-top) + ${lane} * var(--bar-step))`,
      background: `var(--c${m.color ?? 0})`,
    },
    text: m.text.split('\n')[0],
  });
}

function renderDay() {
  dayTitle.textContent = formatKeyLong(selected);
  const memos = store.calendarOn(selected);
  dayList.replaceChildren(...(memos.length ? memos.map((m) => memoRow(m)) : [emptyRow('이 날짜에는 메모가 없어요')]));
}

function setMonth(y: number, m: number) {
  if (m < 1) {
    y--;
    m = 12;
  } else if (m > 12) {
    y++;
    m = 1;
  }
  viewY = y;
  viewM = m;
  renderMonth();
}

function goToday() {
  const t = parseKey(todayKey());
  selected = todayKey();
  setMonth(t.y, t.m);
  renderDay();
}

// ───────────────────────── 열고 닫기 (드래그 따라가기)

function sheetHeight() {
  return sheet.getBoundingClientRect().height;
}

function setOffset(px: number | null) {
  if (px === null) {
    sheet.style.transform = '';
    scrim.style.opacity = '';
    return;
  }
  const H = sheetHeight();
  const y = Math.max(0, Math.min(H, px));
  sheet.style.transform = `translateY(${y}px)`;
  scrim.style.opacity = String(1 - y / H);
}

function domOpen() {
  isOpen = true;
  document.body.classList.add('cal-open');
  sheet.setAttribute('aria-hidden', 'false');
  setOffset(null);
}

function domClose() {
  isOpen = false;
  document.body.classList.remove('cal-open');
  sheet.setAttribute('aria-hidden', 'true');
  setOffset(null);
}

export function openCalendar(key?: string) {
  if (key) {
    selected = key;
    const p = parseKey(key);
    viewY = p.y;
    viewM = p.m;
  }
  render();
  if (isOpen) return;
  domOpen();
  pushLayer(domClose);
  scroller.scrollTop = 0;
}

function closeCalendar() {
  if (!isOpen) return;
  closeTop();
}

/** 세로 드래그 공통 처리 */
function attachDrag(handle: HTMLElement, mode: 'open' | 'close', onTap?: () => void) {
  let startY = 0;
  let startT = 0;
  let lastY = 0;
  let active = false;
  let moved = false;

  handle.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    if (mode === 'close' && (e.target as HTMLElement).closest('button')) return;
    active = true;
    moved = false;
    startY = lastY = e.clientY;
    startT = performance.now();
    handle.setPointerCapture(e.pointerId);
  });
  handle.addEventListener('pointermove', (e) => {
    if (!active) return;
    lastY = e.clientY;
    const dy = lastY - startY;
    if (!moved && Math.abs(dy) < 6) return;
    if (!moved) {
      moved = true;
      sheet.classList.add('dragging');
      if (mode === 'open') {
        render();
        document.body.classList.add('cal-peek');
      }
    }
    const H = sheetHeight();
    setOffset(mode === 'open' ? H + Math.min(0, dy) : Math.max(0, dy));
  });
  const end = () => {
    if (!active) return;
    active = false;
    sheet.classList.remove('dragging');
    document.body.classList.remove('cal-peek');
    const dy = lastY - startY;
    const v = dy / Math.max(1, performance.now() - startT); // px/ms
    if (!moved) {
      setOffset(null);
      onTap?.();
      return;
    }
    if (mode === 'open') {
      if (dy < -60 || v < -0.4) openCalendar();
      else setOffset(null);
    } else {
      // 닫힐 때는 현재 위치에서 그대로 내려가도록 인라인 transform 을 domClose 에서 해제
      if (dy > 90 || v > 0.5) closeCalendar();
      else setOffset(null);
    }
  };
  handle.addEventListener('pointerup', end);
  handle.addEventListener('pointercancel', end);
}

/** 좌우 스와이프로 달 이동 */
function attachMonthSwipe(el: HTMLElement) {
  let x0 = 0;
  let y0 = 0;
  let tracking = false;
  el.addEventListener('pointerdown', (e) => {
    tracking = true;
    x0 = e.clientX;
    y0 = e.clientY;
  });
  el.addEventListener('pointerup', (e) => {
    if (!tracking) return;
    tracking = false;
    const dx = e.clientX - x0;
    const dy = e.clientY - y0;
    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) {
      suppressClick = true;
      setMonth(viewY, viewM + (dx < 0 ? 1 : -1));
      grid.classList.remove('slide-l', 'slide-r');
      void grid.offsetWidth;
      grid.classList.add(dx < 0 ? 'slide-l' : 'slide-r');
    }
  });
  el.addEventListener('pointercancel', () => (tracking = false));
}
let suppressClick = false;

export function initCalendar() {
  sheet = document.getElementById('cal-sheet')!;
  scrim = document.getElementById('cal-scrim')!;
  grid = document.getElementById('cal-grid')!;
  monthLabel = document.getElementById('cal-month')!;
  dayTitle = document.getElementById('cal-day-title')!;
  dayList = document.getElementById('cal-day-list')!;
  scroller = document.getElementById('cal-scroll')!;

  document.getElementById('cal-weekdays')!.replaceChildren(...WEEKDAYS.map((w, i) => h('span', { class: i === 0 ? 'sun' : i === 6 ? 'sat' : '', text: w })));

  const t = parseKey(todayKey());
  viewY = t.y;
  viewM = t.m;
  selected = todayKey();

  document.getElementById('cal-prev')!.addEventListener('click', () => setMonth(viewY, viewM - 1));
  document.getElementById('cal-next')!.addEventListener('click', () => setMonth(viewY, viewM + 1));
  document.getElementById('cal-today')!.addEventListener('click', goToday);
  document.getElementById('cal-close')!.addEventListener('click', closeCalendar);
  document.getElementById('cal-add')!.addEventListener('click', () => openEditor({ type: 'calendar', start: selected }));
  scrim.addEventListener('click', closeCalendar);

  grid.addEventListener('click', (e) => {
    if (suppressClick) {
      suppressClick = false;
      return;
    }
    const day = (e.target as HTMLElement).closest<HTMLElement>('.day');
    if (!day) return;
    const key = day.dataset.key!;
    const { y, m } = parseKey(key);
    selected = key;
    if (y !== viewY || m !== viewM) setMonth(y, m);
    else renderMonth();
    renderDay();
  });
  attachMonthSwipe(grid);

  attachDrag(document.getElementById('dock')!, 'open', () => openCalendar());
  attachDrag(document.getElementById('cal-grip')!, 'close');

  store.subscribe(render);
  subscribePrefs(render);
  render();
}

/** 날짜가 바뀌었을 때 오늘 표시 갱신 */
export function refreshCalendar() {
  render();
}
