import { queryKeys } from '../api/query-keys';
import type { QueryClient } from '@tanstack/react-query';

import { ApiError } from '../api/http';

const CHANNEL_NAME = 'hurtz-session';
const STORAGE_KEY = 'hurtz-session-change';
const LOCAL_EVENT = 'hurtz-session-change';
const AUTH_KEY = [queryKeys.authUser] as const;

/** Only an invalidation signal crosses tabs. The httpOnly cookie stays server-owned. */
export function announceSessionChange(): void {
  window.dispatchEvent(new Event(LOCAL_EVENT));
  if (typeof BroadcastChannel !== 'undefined') {
    const channel = new BroadcastChannel(CHANNEL_NAME);
    channel.postMessage('changed');
    channel.close();
  } else {
    try {
      localStorage.setItem(STORAGE_KEY, crypto.randomUUID());
    } catch {
      // Storage may be disabled. Refetching on focus still reconciles the session.
    }
  }
}

export function resetSessionCache(client: QueryClient): void {
  // Cancellation prevents responses started under the old identity repopulating the cache.
  void client.cancelQueries();
  client.getMutationCache().clear();
  void client.resetQueries();
}

export function observeSessionIdentity(client: QueryClient): () => void {
  let previousIdentity: string | null | undefined;
  return client.getQueryCache().subscribe(() => {
    const state = client.getQueryState<unknown, Error>(AUTH_KEY);
    if (state === undefined) return;
    const { data, error, status } = state;
    let identity: string | null;
    if (
      status === 'success' &&
      typeof data === 'object' &&
      data !== null &&
      'id' in data &&
      typeof data.id === 'string'
    ) {
      identity = data.id;
    } else if (status === 'error' && error instanceof ApiError && error.status === 401) {
      identity = null;
    } else {
      return;
    }
    const changed = previousIdentity !== undefined && previousIdentity !== identity;
    previousIdentity = identity;
    // A failed refetch can retain the previous successful data in TanStack Query.
    if (identity === null && data !== undefined) {
      void client.resetQueries({ queryKey: AUTH_KEY, exact: true });
    }
    if (changed) {
      const privateQueries = {
        predicate: (query: { queryKey: readonly unknown[] }) => query.queryKey[0] !== AUTH_KEY[0],
      };
      void client.cancelQueries(privateQueries);
      client.getMutationCache().clear();
      void client.resetQueries(privateQueries);
    }
  });
}

export function synchronizeSessionTabs(client: QueryClient): () => void {
  const unsubscribe = observeSessionIdentity(client);
  const changed = () => resetSessionCache(client);
  const focused = () => {
    void client.refetchQueries({ queryKey: AUTH_KEY, type: 'active' });
  };
  const storageChanged = (event: StorageEvent) => {
    if (event.key === STORAGE_KEY) changed();
  };
  const channel =
    typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel(CHANNEL_NAME);
  if (channel !== null) channel.onmessage = changed;
  window.addEventListener(LOCAL_EVENT, changed);
  window.addEventListener('storage', storageChanged);
  window.addEventListener('focus', focused);
  return () => {
    unsubscribe();
    channel?.close();
    window.removeEventListener(LOCAL_EVENT, changed);
    window.removeEventListener('storage', storageChanged);
    window.removeEventListener('focus', focused);
  };
}
