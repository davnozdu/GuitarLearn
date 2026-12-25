import { useEffect, useState } from 'react';

export function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const mq = window.matchMedia(query);
    const update = () => setMatches(mq.matches);
    update();
    mq.addEventListener('change', update);
    return () => mq.removeEventListener('change', update);
  }, [query]);
  return matches;
}

/** Узкий экран телефона: ноты и табы показываем крупнее, но меньше вперёд */
export const useIsPhone = () => useMediaQuery('(max-width: 639px)');

/** На телефоне и планшете в портрете список и тренажёр стоят друг под другом, а не рядом */
export function revealOnSmallScreen(el: HTMLElement | null): void {
  if (el && window.matchMedia('(max-width: 1023px)').matches) {
    el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
}

/** Пока играют на гитаре, экрана не касаются: без этого телефон гаснет и глушит микрофон */
export function useKeepScreenAwake(active: boolean): void {
  useEffect(() => {
    if (!active || !('wakeLock' in navigator)) return;
    let lock: WakeLockSentinel | null = null;
    let cancelled = false;
    const acquire = async () => {
      if (document.visibilityState !== 'visible' || (lock && !lock.released)) return;
      try {
        const next = await navigator.wakeLock.request('screen');
        if (cancelled) void next.release();
        else lock = next;
      } catch {
        // Режим энергосбережения может запретить: занятие всё равно работает
      }
    };
    void acquire();
    // Система снимает блокировку, когда вкладку сворачивают
    document.addEventListener('visibilitychange', acquire);
    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', acquire);
      void lock?.release();
    };
  }, [active]);
}
