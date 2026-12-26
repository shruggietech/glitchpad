import { useSyncExternalStore } from 'react';

function subscribe(listener: () => void) {
  document.addEventListener('visibilitychange', listener);
  return () => document.removeEventListener('visibilitychange', listener);
}

const visible = () => document.visibilityState !== 'hidden';

export function useDocumentVisibility() {
  return useSyncExternalStore(subscribe, visible);
}
