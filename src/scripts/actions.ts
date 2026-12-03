// 메모 행 렌더링, 편집기, 메모 동작 시트, 항목 펼쳐보기 패널
import * as store from './store';
import type { Memo, MemoType } from './store';
import { COLOR_COUNT, TYPE_LABEL } from './store';
import { openRangePicker } from './picker';
import { hour24 } from './prefs';
import { addDays, diffDays, formatDateTime, formatKeyLong, formatRange, formatTimeStr, todayKey } from './time';
import { closeTop, confirmDialog, h, iconBtn, icons, openSheet, switchEl, toast } from './ui';

type EditableType = Exclude<MemoType, 'past'>;

// ───────────────────────── 메모 행

export function ddayLabel(m: Memo, today = todayKey()): string {
  const s = m.start!;
  const e = m.end!;
  if (e < today) return '지남';
  if (s <= today) return s === e ? '오늘' : '진행 중';
  const d = diffDays(today, s);
  return d === 1 ? '내일' : `D-${d}`;
}

export function memoRow(m: Memo, opts: { compact?: boolean } = {}): HTMLLIElement {
  const li = h('li', { class: `memo memo-${m.type}${m.done ? ' is-done' : ''}${opts.compact ? ' compact' : ''}`, dataset: { id: m.id } });
  const body = h('button', { type: 'button', class: 'memo-body', onclick: () => openActions(m.id) });

  if (m.type === 'daily') {
    li.append(
      h('button', {
        type: 'button',
        class: 'memo-check',
        'aria-label': m.done ? '완료 취소' : '완료 표시',
        'aria-pressed': m.done ? 'true' : 'false',
        html: icons.check,
        onclick: () => store.update(m.id, { done: !m.done }),
      }),
    );
  }
  if (m.type === 'calendar') {
    li.style.setProperty('--memo-color', `var(--c${m.color ?? 0})`);
    const dday = ddayLabel(m);
    body.append(
      h(
        'span',
        { class: 'memo-meta' },
        h('span', { class: 'memo-range', text: formatRange(m.start!, m.end!) }),
        m.time ? h('span', { class: 'memo-time', text: formatTimeStr(m.time, hour24()) }) : null,
        h('span', { class: `memo-dday${dday === '오늘' || dday === '진행 중' ? ' now' : ''}`, text: dday }),
      ),
    );
  }
  body.append(h('span', { class: 'memo-text', text: m.text }));
  li.append(body);
  return li;
}

/** 빈 항목 안내. 줄바꿈(\n) 뒤의 줄은 작은 보조 문구로 표시한다. */
export function emptyRow(text: string): HTMLLIElement {
  const [first, ...rest] = text.split('\n');
  return h('li', { class: 'memo-empty' }, first, rest.map((line) => h('span', { class: 'memo-empty-sub', text: line.trim() })));
}

// ───────────────────────── 편집기

interface EditorOpts {
  type: MemoType;
  memo?: Memo;
  start?: string;
  /** 다른 분류에서 캘린더로 옮기면서 기간을 지정 */
  moveTo?: EditableType;
}

export function openEditor(opts: EditorOpts) {
  const { memo } = opts;
  const targetType: MemoType = opts.moveTo ?? opts.type;
  const isCal = targetType === 'calendar';

  const title = opts.moveTo
    ? `${TYPE_LABEL[opts.moveTo]}로 이동`
    : memo
      ? '메모 수정'
      : `새 ${TYPE_LABEL[opts.type]}`;

  const ta = h('textarea', { class: 'editor-text', placeholder: '메모를 입력하세요', rows: 5, maxlength: 5000 });
  ta.value = memo?.text ?? '';

  const editingCal = !opts.moveTo && memo?.type === 'calendar';
  let start = (editingCal ? memo?.start : undefined) ?? opts.start ?? todayKey();
  let end = (editingCal ? memo?.end : undefined) ?? start;
  let color = memo?.color ?? Math.floor(Math.random() * COLOR_COUNT);
  let allDay = editingCal ? !memo?.time : false;

  // 시작/종료일: 버튼을 누르면 전체 화면 기간 선택기가 열린다
  const dateBtn = (which: 'start' | 'end') => {
    const val = h('span', { class: 'date-val' });
    const btn = h(
      'button',
      {
        type: 'button',
        class: 'date-btn',
        'aria-label': which === 'start' ? '시작일 선택' : '종료일 선택',
        onclick: () =>
          openRangePicker({
            start,
            end,
            focus: which,
            onDone: (s, e) => {
              start = s;
              end = e;
              updateDates();
            },
          }),
      },
      h('span', { class: 'field-label', text: which === 'start' ? '시작' : '종료' }),
      h('span', { class: 'date-row' }, val, h('span', { class: 'date-icon', html: icons.calendar })),
    );
    return { btn, val };
  };
  const startBtn = dateBtn('start');
  const endBtn = dateBtn('end');
  const spanInfo = h('p', { class: 'field-hint' });
  const updateDates = () => {
    startBtn.val.textContent = formatKeyLong(start);
    endBtn.val.textContent = formatKeyLong(end);
    const days = diffDays(start, end) + 1;
    spanInfo.textContent = days > 1 ? `${days}일간 이어지는 일정` : '하루 일정';
  };
  updateDates();

  // 시각
  const timeIn = h('input', { type: 'time', class: 'field-input time-input', value: (editingCal && memo?.time) || '09:00', 'aria-label': '시각' });
  timeIn.addEventListener('change', () => {
    if (!timeIn.value) timeIn.value = '09:00';
  });
  const allDaySwitch = switchEl(allDay, '종일', (v) => {
    allDay = v;
    timeIn.disabled = v;
  });
  timeIn.disabled = allDay;
  const timeRow = h(
    'div',
    { class: 'time-row' },
    h('span', { class: 'field-label', text: '시간' }),
    timeIn,
    h('label', { class: 'switch-label' }, h('span', { text: '종일' }), allDaySwitch),
  );

  const quick = h(
    'div',
    { class: 'chip-row' },
    ...[
      ['하루', 0],
      ['3일', 2],
      ['1주', 6],
    ].map(([label, n]) =>
      h('button', {
        type: 'button',
        class: 'chip',
        text: label as string,
        onclick: () => {
          end = addDays(start, n as number);
          updateDates();
        },
      }),
    ),
  );

  const swatches = h('div', { class: 'swatches', role: 'radiogroup', 'aria-label': '색상' });
  const paintSwatches = () => {
    swatches.replaceChildren(
      ...Array.from({ length: COLOR_COUNT }, (_, i) =>
        h('button', {
          type: 'button',
          class: 'swatch',
          role: 'radio',
          'aria-checked': i === color ? 'true' : 'false',
          'aria-label': `색상 ${i + 1}`,
          style: { background: `var(--c${i})` },
          onclick: () => {
            color = i;
            paintSwatches();
          },
        }),
      ),
    );
  };
  paintSwatches();

  const calFields = isCal
    ? h(
        'div',
        { class: 'editor-cal' },
        h('div', { class: 'field-grid' }, startBtn.btn, endBtn.btn),
        h('div', { class: 'span-row' }, spanInfo, quick),
        timeRow,
        swatches,
      )
    : null;

  const save = async () => {
    const text = ta.value.trim();
    if (!text) {
      ta.focus();
      ta.classList.remove('shake');
      void ta.offsetWidth;
      ta.classList.add('shake');
      return;
    }
    const time = isCal && !allDay ? timeIn.value || '09:00' : undefined;
    if (memo && opts.moveTo) {
      store.update(memo.id, { text });
      store.move(memo.id, opts.moveTo, { start, end, time, color });
      toast(`${TYPE_LABEL[opts.moveTo]}로 옮겼어요`);
    } else if (memo) {
      store.update(memo.id, isCal ? { text, start, end, time, color } : { text });
    } else {
      store.add({ type: opts.type as EditableType, text, start, end, time, color });
    }
    await sheet.close();
  };

  ta.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) save();
  });

  const body = h(
    'form',
    {
      class: 'editor',
      onsubmit: (e: Event) => {
        e.preventDefault();
        save();
      },
    },
    h('div', { class: 'panel-head' }, h('h3', { class: 'panel-title', text: title }), iconBtn('close', '닫기', () => sheet.close())),
    ta,
    calFields,
    h(
      'div',
      { class: 'btn-row' },
      h('button', { type: 'button', class: 'btn', text: '취소', onclick: () => sheet.close() }),
      h('button', { type: 'submit', class: 'btn btn-primary', text: '저장' }),
    ),
  );
  const sheet = openSheet(body, 'dialog');
  sheet.root.classList.add('layer-editor');
  // 사용자 제스처 안에서 바로 포커스해야 모바일 키보드가 올라온다
  if (!memo || !opts.moveTo) ta.focus({ preventScroll: true });
}

// ───────────────────────── 메모 동작 시트

function deleteWithUndo(id: string) {
  const removed = store.remove(id);
  if (removed) toast('메모를 삭제했어요', { label: '실행 취소', run: () => store.restore(removed) });
}

export function openActions(id: string) {
  const m = store.get(id);
  if (!m) return;

  const metaParts: string[] = [TYPE_LABEL[m.type]];
  if (m.type === 'calendar') {
    metaParts.push(m.start === m.end ? formatKeyLong(m.start!) : `${formatKeyLong(m.start!)} – ${formatKeyLong(m.end!)}`);
    metaParts.push(m.time ? formatTimeStr(m.time, hour24()) : '종일');
  }
  if (m.type === 'past' && m.dayKey) metaParts.push(formatKeyLong(m.dayKey));
  metaParts.push(`작성 ${formatDateTime(m.createdAt, hour24())}`);

  const run = (fn: () => void) => async () => {
    await sheet.close();
    fn();
  };

  const item = (label: string, fn: () => void, cls = '') => h('button', { type: 'button', class: `action ${cls}`, text: label, onclick: run(fn) });

  const actions: HTMLElement[] = [];
  actions.push(item('수정', () => openEditor({ type: m.type, memo: m })));
  if (m.type === 'daily') actions.push(item(m.done ? '완료 취소' : '완료 표시', () => store.update(m.id, { done: !m.done })));

  const moveTargets: EditableType[] = (['daily', 'calendar', 'always'] as EditableType[]).filter((t) => t !== m.type);
  for (const t of moveTargets) {
    const label = m.type === 'past' && t === 'daily' ? '오늘의 일일 메모로 되돌리기' : `${TYPE_LABEL[t]}로 이동${t === 'calendar' ? '…' : ''}`;
    actions.push(
      item(label, () => {
        if (t === 'calendar') openEditor({ type: m.type, memo: m, moveTo: 'calendar' });
        else {
          store.move(m.id, t);
          toast(`${TYPE_LABEL[t]}로 옮겼어요`);
        }
      }),
    );
  }
  actions.push(item('삭제', () => deleteWithUndo(m.id), 'danger'));

  const body = h(
    'div',
    { class: 'actions' },
    h('div', { class: 'grabber' }),
    h('div', { class: 'action-preview' }, h('p', { class: 'action-text', text: m.text }), h('p', { class: 'action-meta', text: metaParts.join(' · ') })),
    h('div', { class: 'action-list' }, actions),
  );
  const sheet = openSheet(body, 'bottom');
}

// ───────────────────────── 항목 펼쳐보기 패널

export function openSectionPanel(type: MemoType) {
  const list = h('div', { class: 'panel-scroll' });
  const count = h('span', { class: 'panel-count' });
  const extra = h('div', { class: 'panel-head-actions' });

  const render = () => {
    list.replaceChildren();
    if (type === 'past') {
      const memos = store.byType('past');
      count.textContent = String(memos.length);
      if (!memos.length) list.append(h('ul', { class: 'memo-list' }, emptyRow('지나간 일일 메모가 없어요')));
      const groups = new Map<string, Memo[]>();
      for (const m of memos) {
        const k = m.dayKey ?? '';
        if (!groups.has(k)) groups.set(k, []);
        groups.get(k)!.push(m);
      }
      for (const [k, ms] of groups) {
        list.append(
          h(
            'section',
            { class: 'group' },
            h('h4', { class: 'group-title' }, h('span', { text: k ? formatKeyLong(k) : '날짜 없음' }), h('span', { class: 'group-count', text: `${ms.length}` })),
            h('ul', { class: 'memo-list' }, ms.map((m) => memoRow(m))),
          ),
        );
      }
      extra.replaceChildren(
        memos.length
          ? h('button', {
              type: 'button',
              class: 'text-btn danger',
              text: '모두 삭제',
              onclick: async () => {
                const ok = await confirmDialog({
                  title: '지나간 일일 메모 모두 삭제',
                  message: `지나간 일일 메모 ${memos.length}개를 삭제합니다. 삭제한 메모는 복구할 수 없습니다.`,
                  confirm: '삭제',
                  danger: true,
                });
                if (ok) {
                  store.removeMany(memos.map((m) => m.id));
                  toast('지나간 일일 메모를 모두 삭제했어요');
                }
              },
            })
          : '',
      );
      return;
    }

    if (type === 'calendar') {
      // 오늘보다 지난 캘린더 메모는 표시하지 않는다 (캘린더 화면에서는 볼 수 있음)
      const upcoming = store.upcomingCalendar();
      count.textContent = String(upcoming.length);
      list.append(h('ul', { class: 'memo-list' }, upcoming.length ? upcoming.map((m) => memoRow(m)) : emptyRow('예정된 캘린더 메모가 없어요')));
    } else {
      const memos = store.byType(type);
      count.textContent = String(memos.length);
      list.append(h('ul', { class: 'memo-list' }, memos.length ? memos.map((m) => memoRow(m)) : emptyRow('메모가 없어요')));
    }
    extra.replaceChildren(iconBtn('plus', `${TYPE_LABEL[type]} 추가`, () => openEditor({ type }), 'accent'));
  };

  render();
  const unsub = store.subscribe(render);
  const body = [
    h(
      'div',
      { class: 'panel-head' },
      h('h3', { class: 'panel-title' }, h('span', { class: `type-dot dot-${type}` }), TYPE_LABEL[type], count),
      extra,
      iconBtn('close', '닫기', () => sheet.close()),
    ),
    list,
  ];
  const sheet = openSheet(body, 'full', () => unsub());
}

export { closeTop };
