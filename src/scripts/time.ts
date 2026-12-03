// 모든 시간 계산은 KST(UTC+9, 서머타임 없음) 기준으로 한다.
// 사용자의 기기 시간대와 무관하게 동작하도록 UTC 오프셋을 직접 더한 뒤 getUTC* 로 읽는다.

export const KST_OFFSET_MS = 9 * 60 * 60 * 1000;
export const ROLLOVER_HOUR = 4; // 매일 04:00 KST 에 일일 메모 정리
const DAY_MS = 24 * 60 * 60 * 1000;

export const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'] as const;

export interface KstParts {
  y: number;
  m: number; // 1-12
  d: number;
  wd: number; // 0=일
  hh: number;
  mm: number;
  ss: number;
}

const pad = (n: number) => String(n).padStart(2, '0');

export function kstParts(ms: number = Date.now()): KstParts {
  const t = new Date(ms + KST_OFFSET_MS);
  return {
    y: t.getUTCFullYear(),
    m: t.getUTCMonth() + 1,
    d: t.getUTCDate(),
    wd: t.getUTCDay(),
    hh: t.getUTCHours(),
    mm: t.getUTCMinutes(),
    ss: t.getUTCSeconds(),
  };
}

/** YYYY-MM-DD */
export function toKey(y: number, m: number, d: number): string {
  return `${y}-${pad(m)}-${pad(d)}`;
}

export function parseKey(key: string): { y: number; m: number; d: number } {
  const [y, m, d] = key.split('-').map(Number);
  return { y, m, d };
}

/** 오늘 날짜(KST 자정 기준) */
export function todayKey(ms: number = Date.now()): string {
  const p = kstParts(ms);
  return toKey(p.y, p.m, p.d);
}

/** 일일 메모가 속하는 '하루'. 04:00 KST 를 하루의 시작으로 본다. */
export function logicalDayKey(ms: number = Date.now()): string {
  return todayKey(ms - ROLLOVER_HOUR * 60 * 60 * 1000);
}

/** 다음 04:00 KST 의 epoch ms */
export function nextRolloverMs(ms: number = Date.now()): number {
  const { y, m, d } = parseKey(logicalDayKey(ms));
  return Date.UTC(y, m - 1, d + 1, ROLLOVER_HOUR) - KST_OFFSET_MS;
}

export function addDays(key: string, n: number): string {
  const { y, m, d } = parseKey(key);
  const t = new Date(Date.UTC(y, m - 1, d) + n * DAY_MS);
  return toKey(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate());
}

export function diffDays(a: string, b: string): number {
  const pa = parseKey(a);
  const pb = parseKey(b);
  return Math.round((Date.UTC(pb.y, pb.m - 1, pb.d) - Date.UTC(pa.y, pa.m - 1, pa.d)) / DAY_MS);
}

export function weekdayOf(key: string): number {
  const { y, m, d } = parseKey(key);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

export function daysInMonth(y: number, m: number): number {
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

/** 12월 3일 (목) */
export function formatKeyLong(key: string): string {
  const { m, d } = parseKey(key);
  return `${m}월 ${d}일 (${WEEKDAYS[weekdayOf(key)]})`;
}

/** 12.3 */
export function formatKeyShort(key: string): string {
  const { m, d } = parseKey(key);
  return `${m}.${d}`;
}

export function formatRange(start: string, end: string): string {
  if (start === end) return formatKeyShort(start);
  return `${formatKeyShort(start)} – ${formatKeyShort(end)}`;
}

/** 시·분을 12/24시간제로. 12시간제는 앞에 '오전'/'오후' 를 붙인다. */
export function formatHM(hh: number, mm: number, hour24: boolean): { ampm: string; hm: string } {
  if (hour24) return { ampm: '', hm: `${pad(hh)}:${pad(mm)}` };
  const h12 = hh % 12 === 0 ? 12 : hh % 12;
  return { ampm: hh < 12 ? '오전' : '오후', hm: `${h12}:${pad(mm)}` };
}

/** "15:30" → "오후 3:30" 또는 "15:30" */
export function formatTimeStr(time: string, hour24: boolean): string {
  const [hh, mm] = time.split(':').map(Number);
  const r = formatHM(hh, mm, hour24);
  return r.ampm ? `${r.ampm} ${r.hm}` : r.hm;
}

export function timeToMinutes(time: string | undefined): number {
  if (!time) return -1;
  const [hh, mm] = time.split(':').map(Number);
  return hh * 60 + mm;
}

export function formatClock(ms: number = Date.now(), hour24 = false): { date: string; ampm: string; hm: string; ss: string } {
  const p = kstParts(ms);
  return {
    date: `${p.y}년 ${p.m}월 ${p.d}일 ${WEEKDAYS[p.wd]}요일`,
    ...formatHM(p.hh, p.mm, hour24),
    ss: pad(p.ss),
  };
}

export function formatDateTime(ms: number, hour24 = false): string {
  const p = kstParts(ms);
  return `${p.y}.${p.m}.${p.d} ${formatTimeStr(`${p.hh}:${p.mm}`, hour24)}`;
}
