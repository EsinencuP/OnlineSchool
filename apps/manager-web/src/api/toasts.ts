import { useSyncExternalStore } from 'react';
import type { Toast } from '../shared/Shell';

const SHOW_MS = 4200;
let toasts: Toast[] = [];
let last = 0;
const listeners = new Set<() => void>();
const change = (next: Toast[]) => {
  toasts = next;
  listeners.forEach((listener) => listener());
};
export const dismissToast = (id: number) => change(toasts.filter((x) => x.id !== id));
export function notify(text: string, tone: Toast['tone'] = 'ok') {
  const id = ++last;
  change([...toasts.slice(-2), { id, tone, text }]);
  setTimeout(() => dismissToast(id), SHOW_MS);
}
export const useToasts = () =>
  useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    () => toasts,
  );
