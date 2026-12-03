// 전체 화면 기간 선택기: 날짜를 드래그해서 시작~종료일을 고른다. 두 날짜를 차례로 눌러도 된다.
import * as store from './store';
import { addDays, daysInMonth, diffDays, formatKeyLong, parseKey, todayKey, toKey, weekdayOf, WEEKDAYS } from './time';
import { h, iconBtn, icons, openSheet } from './ui';

interface PickerOpts {
  start: string;
  end: string;
  /** 어느 날짜를 바꾸려고 열었는지 (안내 문구 강조용) */
  focus: 'start' | 'end';
  onDone: (start: string, end: string) => void;
}

export function openRangePicker(opts: PickerOpts) {
  let start = opts.start;
  let end = opts.end;
  let { y: viewY, m: viewM } = parseKey(opts.focus === 'end' ? end : start);
  // 탭 대기 상태: true 면 다음 탭이 종료일이 된다. '종료'를 눌러 열었으면 바로 종료일 선택부터.
  let tapPending = opts.focus === 'end';

  const today = todayKey();
  const busy = new Set<string>();
  for (const m of store.byType('calendar')) {
    for (let k = m.start!, i = 0; k <= m.end! && i < 400; k = addDays(k, 1), i++) busy.add(k);
  }

  // ── 요약
  const startVal = h('strong', { class: 'pk-val' });
  const endVal = h('strong', { class: 'pk-val' });
  const startBox = h('div', { class: 'pk-box' }, h('span', { class: 'pk-label', text: '시작' }), startVal);
  const endBox = h('div', { class: 'pk-box' }, h('span', { class: 'pk-label', text: '종료' }), endVal);
  const spanVal = h('span', { class: 'pk-span' });
  const hint = h('p', { class: 'pk-hint' });

  // ── 달력
  const monthLabel = h('h4', { class: 'pk-month' });
  const prevBtn = h('button', { type: 'button', class: 'icon-btn pk-nav', 'aria-label': '이전 달', html: icons.chevL, onclick: () => setMonth(viewM - 1) });
  const nextBtn = h('button', { type: 'button', class: 'icon-btn pk-nav', 'aria-label': '다음 달', html: icons.chevR, onclick: () => setMonth(viewM + 1) });
  const grid = h('div', { class: 'pk-grid' });

  function setMonth(m: number) {
    viewY += Math.floor((m - 1) / 12);
    viewM = ((((m - 1) % 12) + 12) % 12) + 1;
    renderGrid();
  }

  function renderGrid() {
    monthLabel.textContent = `${viewY}년 ${viewM}월`;
    const first = toKey(viewY, viewM, 1);
    const lead = weekdayOf(first);
    const gridStart = addDays(first, -lead);
    const weeks = Math.ceil((lead + daysInMonth(viewY, viewM)) / 7);
    const rows: HTMLElement[] = [];
    for (let w = 0; w < weeks; w++) {
      const row = h('div', { class: 'pk-week' });
      for (let i = 0; i < 7; i++) {
        const key = addDays(gridStart, w * 7 + i);
        const cls = ['pk-day'];
        if (parseKey(key).m !== viewM) cls.push('other');
        if (key === today) cls.push('today');
        if (i === 0) cls.push('sun');
        if (i === 6) cls.push('sat');
        if (busy.has(key)) cls.push('busy');
        row.append(h('div', { class: cls.join(' '), dataset: { key } }, h('span', { class: 'num', text: parseKey(key).d })));
      }
      rows.push(row);
    }
    grid.replaceChildren(...rows);
    paint();
  }

  function paint() {
    for (const el of grid.querySelectorAll<HTMLElement>('.pk-day')) {
      const k = el.dataset.key!;
      el.classList.toggle('in-range', k >= start && k <= end);
      el.classList.toggle('r-start', k === start);
      el.classList.toggle('r-end', k === end);
    }
    startVal.textContent = formatKeyLong(start);
    endVal.textContent = formatKeyLong(end);
    const days = diffDays(start, end) + 1;
    spanVal.textContent = days > 1 ? `${days}일` : '하루';
    startBox.classList.toggle('active', !tapPending);
    endBox.classList.toggle('active', tapPending);
    hint.textContent = tapPending ? '종료일을 누르세요. 같은 날을 다시 누르면 하루 일정이 돼요.' : '날짜를 누른 채 드래그해서 기간을 고르세요.';
  }

  // ── 드래그 선택
  let dragging = false;
  let moved = false;
  let anchor = '';
  let downKey = '';
  let flipTimer = 0;
  let flipDir = 0;

  const dayAt = (x: number, y: number) => document.elementFromPoint(x, y)?.closest<HTMLElement>('.pk-day')?.dataset.key;

  const setRange = (a: string, b: string) => {
    start = a < b ? a : b;
    end = a < b ? b : a;
  };

  const stopFlip = () => {
    clearInterval(flipTimer);
    flipTimer = 0;
    flipDir = 0;
    prevBtn.classList.remove('hover');
    nextBtn.classList.remove('hover');
  };

  grid.addEventListener('pointerdown', (e) => {
    const key = dayAt(e.clientX, e.clientY);
    if (!key || e.button !== 0) return;
    e.preventDefault();
    dragging = true;
    moved = false;
    downKey = key;
    anchor = key;
    grid.setPointerCapture(e.pointerId);
  });

  grid.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    // 드래그 중 화살표 위에 머무르면 달을 넘긴다
    const target = document.elementFromPoint(e.clientX, e.clientY);
    const dir = target?.closest('.pk-nav') === prevBtn ? -1 : target?.closest('.pk-nav') === nextBtn ? 1 : 0;
    if (dir !== flipDir) {
      stopFlip();
      if (dir) {
        flipDir = dir;
        (dir < 0 ? prevBtn : nextBtn).classList.add('hover');
        flipTimer = window.setInterval(() => setMonth(viewM + dir), 650);
      }
    }
    const key = dayAt(e.clientX, e.clientY);
    if (!key) return;
    if (!moved && key === downKey) return;
    if (!moved) {
      moved = true;
      tapPending = false;
    }
    setRange(anchor, key);
    paint();
  });

  const finish = () => {
    if (!dragging) return;
    dragging = false;
    stopFlip();
    if (!moved) {
      if (tapPending) {
        setRange(start, downKey);
        tapPending = false;
      } else {
        start = end = downKey;
        tapPending = true;
      }
    }
    paint();
  };
  grid.addEventListener('pointerup', finish);
  grid.addEventListener('pointercancel', finish);

  const body = [
    h(
      'div',
      { class: 'panel-head' },
      h('h3', { class: 'panel-title', text: '기간 선택' }),
      h('button', {
        type: 'button',
        class: 'btn btn-primary btn-sm',
        text: '완료',
        onclick: () => {
          opts.onDone(start, end);
          sheet.close();
        },
      }),
      iconBtn('close', '닫기', () => sheet.close()),
    ),
    h('div', { class: 'pk' },
      h('div', { class: 'pk-summary' }, startBox, h('span', { class: 'pk-arrow', html: icons.chevR }), endBox, spanVal),
      h('div', { class: 'pk-head' }, prevBtn, monthLabel, nextBtn),
      h('div', { class: 'pk-weekdays' }, WEEKDAYS.map((w, i) => h('span', { class: i === 0 ? 'sun' : i === 6 ? 'sat' : '', text: w }))),
      grid,
      hint,
    ),
  ];
  const sheet = openSheet(body, 'full');
  sheet.root.classList.add('layer-picker');
  renderGrid();
}
