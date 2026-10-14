import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';

import { QueryPanel } from '../../../shared/components/QueryPanel';
import type { Branch } from '../../../shared/api/types';
import { createBranch, getBranches, updateBranch } from '../api/branches.api';

const WEEKDAYS = [
  [1, 'Mon'],
  [2, 'Tue'],
  [3, 'Wed'],
  [4, 'Thu'],
  [5, 'Fri'],
  [6, 'Sat'],
  [7, 'Sun'],
] as const;

function describeHours(branch: Branch): string {
  if (branch.openingHours === null || branch.openingHours.length === 0) return 'Not set';
  return branch.openingHours
    .map((period) => {
      const day = WEEKDAYS.find(([value]) => value === period.dayOfWeek);
      return `${day?.[1] ?? period.dayOfWeek} ${period.opensAt}–${period.closesAt}`;
    })
    .join(', ');
}

export function BranchesPage() {
  const queryClient = useQueryClient();
  const [actionError, setActionError] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [address, setAddress] = useState('');
  const branchesQuery = useQuery({ queryKey: ['branches'], queryFn: getBranches });

  const refresh = async (): Promise<void> => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['branches'] }),
      queryClient.invalidateQueries({ queryKey: ['vehicle-branches'] }),
    ]);
  };

  const createMutation = useMutation({
    mutationFn: () =>
      createBranch({
        name: name.trim(),
        address: address.trim() === '' ? undefined : address.trim(),
      }),
    onSuccess: async () => {
      setName('');
      setAddress('');
      await refresh();
    },
    onError: (error: Error) => setActionError(error.message),
  });

  const toggleMutation = useMutation({
    mutationFn: (branch: Branch) => updateBranch(branch.name, { isActive: !branch.isActive }),
    onSuccess: refresh,
    onError: (error: Error) => setActionError(error.message),
  });

  return (
    <div className="stack-lg">
      <section className="admin-heading">
        <div>
          <p className="eyebrow">Admin · Branches</p>
          <h1>Branches</h1>
          <p className="muted">
            Opening hours gate both quoting and hand-over. A booking outside them is rejected.
          </p>
        </div>
      </section>

      {actionError !== null && <div className="error-panel">{actionError}</div>}

      <QueryPanel
        isPending={branchesQuery.isPending}
        error={branchesQuery.error}
        loadingLabel="Loading branches…"
      >
        <section className="table-card">
          <table className="fleet-table">
            <thead>
              <tr>
                <th>Name</th>
                <th>Address</th>
                <th>Time zone</th>
                <th>Opening hours</th>
                <th>Active</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {branchesQuery.data?.map((branch) => (
                <tr key={branch.id}>
                  <td>{branch.name}</td>
                  <td>{branch.address ?? '—'}</td>
                  <td>{branch.timeZone}</td>
                  <td>{describeHours(branch)}</td>
                  <td>{branch.isActive ? 'Yes' : 'No'}</td>
                  <td>
                    <button
                      className="button button-secondary"
                      type="button"
                      disabled={toggleMutation.isPending}
                      onClick={() => {
                        setActionError(null);
                        toggleMutation.mutate(branch);
                      }}
                    >
                      {branch.isActive ? 'Deactivate' : 'Activate'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      </QueryPanel>

      <section className="fleet-editor stack-md">
        <h2>Add a branch</h2>
        <div className="form-grid">
          <label>
            Name
            <input maxLength={120} value={name} onChange={(event) => setName(event.target.value)} />
          </label>
          <label>
            Address
            <input
              maxLength={240}
              placeholder="optional"
              value={address}
              onChange={(event) => setAddress(event.target.value)}
            />
          </label>
        </div>
        <p className="muted">
          Opening hours and coordinates are not editable here yet; the backend accepts them on the
          same endpoint.
        </p>
        <button
          className="button button-primary"
          type="button"
          disabled={createMutation.isPending || name.trim() === ''}
          onClick={() => {
            setActionError(null);
            createMutation.mutate();
          }}
        >
          {createMutation.isPending ? 'Saving…' : 'Create branch'}
        </button>
      </section>
    </div>
  );
}
