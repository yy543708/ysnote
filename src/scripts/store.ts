import { logicalDayKey, timeToMinutes, todayKey } from './time';

export type MemoType = 'daily' | 'past' | 'calendar' | 'always';

export interface Memo {
  id: string;
  type: MemoType;
  text: string;
  createdAt: number;
  updatedAt: number;
  /** daily / past: 메모가 속한 하루 (04:00 KST 기준) */
  dayKey?: string;
  /** calendar: 기간 (YYYY-MM-DD, 양 끝 포함) */
  start?: string;
  end?: string;
  /** calendar: 시작 시각 (HH:mm). 없으면 종일 */
  time?: string;
  /** calendar: 색상 인덱스 */
  color?: number;
  /** daily: 완료 표시 */
  done?: boolean;
}

interface State {
  version: 1;
  memos: Memo[];
}

export const STORAGE_KEY = 'ysnote:v1';
export const TYPE_LABEL: Record<MemoType, string> = {
  daily: '일일 메모',
  past: '지나간 일일 메모',
  calendar: '캘린더 메모',
  always: '상시 메모',
};
export const COLOR_COUNT = 6;

let state: State = { version: 1, memos: [] };
const listeners = new Set<() => void>();

function isMemo(v: unknown): v is Memo {
  if (!v || typeof v !== 'object') return false;
  const m = v as Memo;
  return (
    typeof m.id === 'string' &&
    typeof m.text === 'string' &&
    ['daily', 'past', 'calendar', 'always'].includes(m.type)
  );
}

function parseState(raw: string | null): State {
  if (!raw) return { version: 1, memos: [] };
  try {
    const data = JSON.parse(raw);
    const memos = Array.isArray(data?.memos) ? data.memos.filter(isMemo) : [];
    return { version: 1, memos };
  } catch {
    return { version: 1, memos: [] };
  }
}

function readStorage(): string | null {
  try {
    return localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

function persist() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch (e) {
    console.error('저장 실패', e);
  }
}

function emit() {
  listeners.forEach((fn) => fn());
}

function commit() {
  persist();
  emit();
}

export function init() {
  state = parseState(readStorage());
  rollover(false);
  // 다른 탭에서 변경된 경우 동기화
  window.addEventListener('storage', (e) => {
    if (e.key !== STORAGE_KEY && e.key !== null) return;
    state = parseState(readStorage());
    emit();
  });
}

export function subscribe(fn: () => void) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function all(): Memo[] {
  return state.memos;
}

export function get(id: string): Memo | undefined {
  return state.memos.find((m) => m.id === id);
}

export function byType(type: MemoType): Memo[] {
  const list = state.memos.filter((m) => m.type === type);
  switch (type) {
    case 'daily':
      return list.sort((a, b) => Number(!!a.done) - Number(!!b.done) || a.createdAt - b.createdAt);
    case 'always':
      return list.sort((a, b) => b.updatedAt - a.updatedAt);
    case 'calendar':
      return list.sort(compareCalendar);
    case 'past':
      return list.sort((a, b) => (b.dayKey ?? '').localeCompare(a.dayKey ?? '') || a.createdAt - b.createdAt);
  }
}

/** 시작일 → 시각(종일이 먼저) → 종료일 순 */
export function compareCalendar(a: Memo, b: Memo): number {
  return (
    (a.start ?? '').localeCompare(b.start ?? '') ||
    timeToMinutes(a.time) - timeToMinutes(b.time) ||
    (a.end ?? '').localeCompare(b.end ?? '') ||
    a.createdAt - b.createdAt
  );
}

/** 특정 날짜 안에서의 정렬 키: 이전부터 이어진 일정·종일 일정이 먼저, 그다음 시각 순 */
export function minutesOn(m: Memo, key: string): number {
  return m.start! < key ? -1 : timeToMinutes(m.time);
}

/** 메인 화면용 캘린더 메모: 오늘 이후로 끝나는 것만 */
export function upcomingCalendar(): Memo[] {
  const today = todayKey();
  return byType('calendar').filter((m) => (m.end ?? m.start ?? '') >= today);
}

/** 특정 날짜에 걸친 캘린더 메모 */
export function calendarOn(key: string): Memo[] {
  return byType('calendar')
    .filter((m) => m.start! <= key && key <= m.end!)
    .sort((a, b) => minutesOn(a, key) - minutesOn(b, key) || compareCalendar(a, b));
}

function uid() {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID();
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export interface NewMemo {
  type: Exclude<MemoType, 'past'>;
  text: string;
  start?: string;
  end?: string;
  time?: string;
  color?: number;
}

export function add(input: NewMemo): Memo {
  const now = Date.now();
  const memo: Memo = { id: uid(), type: input.type, text: input.text, createdAt: now, updatedAt: now };
  if (input.type === 'daily') memo.dayKey = logicalDayKey(now);
  if (input.type === 'calendar') {
    memo.start = input.start ?? todayKey(now);
    memo.end = input.end ?? memo.start;
    if (input.time) memo.time = input.time;
    memo.color = input.color ?? 0;
  }
  state.memos.push(memo);
  commit();
  return memo;
}

export function update(id: string, patch: Partial<Omit<Memo, 'id' | 'createdAt'>>) {
  const m = get(id);
  if (!m) return;
  Object.assign(m, patch, { updatedAt: Date.now() });
  commit();
}

export function remove(id: string): Memo | undefined {
  const idx = state.memos.findIndex((m) => m.id === id);
  if (idx < 0) return;
  const [removed] = state.memos.splice(idx, 1);
  commit();
  return removed;
}

export function restore(memo: Memo) {
  if (get(memo.id)) return;
  state.memos.push(memo);
  commit();
}

export function removeMany(ids: string[]) {
  const set = new Set(ids);
  state.memos = state.memos.filter((m) => !set.has(m.id));
  commit();
}

/** 다른 분류로 이동 */
export function move(id: string, to: Exclude<MemoType, 'past'>, range?: { start: string; end: string; time?: string; color?: number }) {
  const m = get(id);
  if (!m) return;
  const now = Date.now();
  m.type = to;
  m.updatedAt = now;
  if (to === 'daily') {
    m.dayKey = logicalDayKey(now);
    m.done = false;
  }
  if (to === 'calendar') {
    m.start = range?.start ?? todayKey(now);
    m.end = range?.end ?? m.start;
    m.color = range?.color ?? m.color ?? 0;
    if (range?.time) m.time = range.time;
    else delete m.time;
  }
  if (to !== 'calendar') {
    delete m.start;
    delete m.end;
    delete m.time;
  }
  if (to !== 'daily') {
    delete m.dayKey;
    delete m.done;
  }
  commit();
}

/** 04:00 KST 가 지난 일일 메모를 '지나간 일일 메모'로 일괄 이동 */
export function rollover(notify = true): boolean {
  const current = logicalDayKey();
  let changed = false;
  for (const m of state.memos) {
    if (m.type === 'daily' && (m.dayKey ?? '') < current) {
      m.type = 'past';
      if (!m.dayKey) m.dayKey = current;
      changed = true;
    }
  }
  if (changed) {
    persist();
    if (notify) emit();
  }
  return changed;
}

export function clearAll() {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    /* noop */
  }
  state = { version: 1, memos: [] };
  emit();
}

export function exportJSON(): string {
  return JSON.stringify({ app: 'ysnote', exportedAt: new Date().toISOString(), ...state }, null, 2);
}

export function importJSON(text: string): number {
  const next = parseState(text);
  if (!next.memos.length) {
    const data = JSON.parse(text); // 형식 오류면 throw
    if (!Array.isArray(data?.memos)) throw new Error('invalid');
  }
  state = next;
  rollover(false);
  commit();
  return next.memos.length;
}
