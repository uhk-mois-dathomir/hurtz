import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';

import { QueryPanel } from '../../../shared/components/QueryPanel';
import { disconnectApp, getConnectedApps } from '../api/auth.api';

export const CONNECTED_APPS_QUERY_KEY = ['connected-apps'] as const;

/** AI assistants that hold an OAuth grant for this account. */
export function ConnectedAppsPanel() {
  const queryClient = useQueryClient();
  const [actionError, setActionError] = useState<string | null>(null);
  const appsQuery = useQuery({ queryKey: CONNECTED_APPS_QUERY_KEY, queryFn: getConnectedApps });

  const revokeMutation = useMutation({
    mutationFn: disconnectApp,
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: CONNECTED_APPS_QUERY_KEY });
    },
    onError: (error: Error) => setActionError(error.message),
  });

  return (
    <section className="form-card stack-md">
      <h2>Connected applications</h2>
      <p className="muted">
        Applications such as ChatGPT that may read your bookings and make reservations on your
        behalf. Removing access revokes their tokens immediately.
      </p>
      {actionError !== null && <div className="error-panel">{actionError}</div>}
      <QueryPanel
        isPending={appsQuery.isPending}
        error={appsQuery.error}
        loadingLabel="Loading applications…"
      >
        {appsQuery.data?.length === 0 ? (
          <p className="muted">No application has access to your account.</p>
        ) : (
          <table className="fleet-table">
            <thead>
              <tr>
                <th>Application</th>
                <th aria-label="Actions" />
              </tr>
            </thead>
            <tbody>
              {appsQuery.data?.map((app) => (
                <tr key={app.clientId}>
                  <td>{app.clientName}</td>
                  <td>
                    <button
                      className="button button-secondary"
                      type="button"
                      disabled={revokeMutation.isPending}
                      onClick={() => {
                        setActionError(null);
                        revokeMutation.mutate(app.clientId);
                      }}
                    >
                      Remove access
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </QueryPanel>
    </section>
  );
}
