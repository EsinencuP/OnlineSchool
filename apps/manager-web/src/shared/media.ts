import { useCallback, useSyncExternalStore } from 'react';

/** The same border as in the styles: below it a wide drawing becomes a list. */
const PHONE = '(max-width: 760px)';

export function useMedia(query: string) {
  const subscribe = useCallback(
    (listener: () => void) => {
      const media = window.matchMedia(query);
      media.addEventListener('change', listener);
      return () => media.removeEventListener('change', listener);
    },
    [query],
  );
  return useSyncExternalStore(subscribe, () => window.matchMedia(query).matches);
}
export const usePhone = () => useMedia(PHONE);
