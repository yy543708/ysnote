// 화면 설정 (테마, 24시간제). 메모 데이터와 별도의 키에 저장한다.

export type Theme = 'light' | 'dark';

interface Prefs {
  theme?: Theme; // 지정하지 않으면 시스템 설정을 따른다
  hour24: boolean;
}

export const PREFS_KEY = 'ysnote:prefs';
const THEME_COLOR: Record<Theme, string> = { light: '#f4f3ef', dark: '#141517' };

let prefs: Prefs = { hour24: false };
const listeners = new Set<() => void>();
const media = typeof window !== 'undefined' ? window.matchMedia('(prefers-color-scheme: dark)') : null;

function load(): Prefs {
  try {
    const data = JSON.parse(localStorage.getItem(PREFS_KEY) ?? '{}');
    return {
      theme: data.theme === 'light' || data.theme === 'dark' ? data.theme : undefined,
      hour24: data.hour24 === true,
    };
  } catch {
    return { hour24: false };
  }
}

function save() {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {
    /* noop */
  }
}

function emit() {
  listeners.forEach((fn) => fn());
}

export function theme(): Theme {
  return prefs.theme ?? (media?.matches ? 'dark' : 'light');
}

function applyTheme() {
  const t = theme();
  document.documentElement.dataset.theme = t;
  document.getElementById('theme-color')?.setAttribute('content', THEME_COLOR[t]);
}

export function initPrefs() {
  prefs = load();
  applyTheme();
  media?.addEventListener('change', () => {
    if (!prefs.theme) {
      applyTheme();
      emit();
    }
  });
  window.addEventListener('storage', (e) => {
    if (e.key !== PREFS_KEY && e.key !== null) return;
    prefs = load();
    applyTheme();
    emit();
  });
}

export function subscribePrefs(fn: () => void) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function toggleTheme() {
  prefs.theme = theme() === 'dark' ? 'light' : 'dark';
  save();
  applyTheme();
  emit();
}

export function hour24(): boolean {
  return prefs.hour24;
}

export function setHour24(v: boolean) {
  prefs.hour24 = v;
  save();
  emit();
}

/** 모든 데이터 삭제 시 설정도 초기화 */
export function resetPrefs() {
  try {
    localStorage.removeItem(PREFS_KEY);
  } catch {
    /* noop */
  }
  prefs = { hour24: false };
  applyTheme();
  emit();
}
