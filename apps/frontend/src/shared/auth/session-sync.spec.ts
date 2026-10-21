// @vitest-environment happy-dom

import { QueryClient } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ApiError } from '../api/http';
import { observeSessionIdentity, resetSessionCache, synchronizeSessionTabs } from './session-sync';

afterEach(() => vi.unstubAllGlobals());

describe('session cache isolation', () => {
  it('discards data when the server reports another account or an expired session', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const stop = observeSessionIdentity(client);
    client.setQueryData(['auth-user'], { id: 'account-a' });
    client.setQueryData(['customer-profile'], { name: 'Private A' });
    client.setQueryData(['auth-user'], { id: 'account-b' });
    expect(client.getQueryData(['customer-profile'])).toBeUndefined();
    expect(client.getQueryData(['auth-user'])).toEqual({ id: 'account-b' });
    client.setQueryData(['customer-profile'], { name: 'Private B' });
    await expect(
      client.fetchQuery({
        queryKey: ['auth-user'],
        queryFn: () => {
          throw new ApiError('Expired', 401);
        },
      }),
    ).rejects.toThrow('Expired');
    expect(client.getQueryData(['customer-profile'])).toBeUndefined();
    expect(client.getQueryData(['auth-user'])).toBeUndefined();
    stop();
    client.clear();
  });

  it('cancels old requests so late responses cannot restore private data', async () => {
    const client = new QueryClient();
    let finish: (value: string) => void = () => {};
    const response = new Promise<string>((resolve) => {
      finish = resolve;
    });
    const pending = client
      .fetchQuery({ queryKey: ['customer-profile'], queryFn: () => response })
      .catch(() => undefined);
    resetSessionCache(client);
    finish('Private data from old account');
    await pending;
    expect(client.getQueryData(['customer-profile'])).toBeUndefined();
    client.clear();
  });
});

describe('session change signals', () => {
  it('clears a receiving tab on a BroadcastChannel message and closes the channel on cleanup', () => {
    const channels: FakeChannel[] = [];
    class FakeChannel {
      onmessage: (() => void) | null = null;
      close = vi.fn();
      constructor() {
        channels.push(this);
      }
    }
    vi.stubGlobal('BroadcastChannel', FakeChannel);
    const client = new QueryClient();
    const stop = synchronizeSessionTabs(client);
    client.setQueryData(['auth-user'], { id: 'account-a' });
    client.setQueryData(['customer-profile'], { name: 'Private A' });
    const channel = channels[0];
    expect(channel).toBeDefined();
    channel?.onmessage?.();
    expect(client.getQueryData(['auth-user'])).toBeUndefined();
    expect(client.getQueryData(['customer-profile'])).toBeUndefined();
    stop();
    expect(channel?.close).toHaveBeenCalledOnce();
    client.clear();
  });

  it('immediately clears cached identity and private data in a receiving tab', () => {
    const client = new QueryClient();
    const stop = synchronizeSessionTabs(client);
    client.setQueryData(['auth-user'], { id: 'account-a' });
    client.setQueryData(['customer-profile'], { name: 'Private A' });
    window.dispatchEvent(
      new StorageEvent('storage', { key: 'hurtz-session-change', newValue: 'change' }),
    );
    expect(client.getQueryData(['auth-user'])).toBeUndefined();
    expect(client.getQueryData(['customer-profile'])).toBeUndefined();
    stop();
    client.clear();
  });

  it('checks the server on focus, including changes made by the OAuth pages', () => {
    const client = new QueryClient();
    const refetch = vi.spyOn(client, 'refetchQueries');
    const stop = synchronizeSessionTabs(client);
    window.dispatchEvent(new Event('focus'));
    expect(refetch).toHaveBeenCalledWith({ queryKey: ['auth-user'], type: 'active' });
    stop();
    client.clear();
  });
});
