import { useT } from '../../../shared/i18n/translate';
import { ApiError } from '../../../shared/api/http';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';

import { ConfirmDialog } from '../../../shared/components/ConfirmDialog';
import { QueryPanel } from '../../../shared/components/QueryPanel';
import type { Branch } from '../../../shared/api/types';
import { EMPTY_VALUE } from '../../../shared/utils/format';
import { createBranch, getAllBranches, updateBranch } from '../api/branches.api';
import { BranchForm, WEEKDAYS, type BranchFormOutput } from '../components/BranchForm';

function describeHours(branch: Branch, tr: (value: string) => string): string {
  if (branch.openingHours === null) return tr('Unrestricted');
  if (branch.openingHours.length === 0) return tr('Closed all week');
  return branch.openingHours
    .map((period) => {
      const day = WEEKDAYS.find(([value]) => value === period.dayOfWeek);
      return `${day === undefined ? period.dayOfWeek : tr(day[1])} ${period.opensAt}–${period.closesAt}`;
    })
    .join(', ');
}

function describeCoordinates(branch: Branch): string {
  if (branch.latitude === null || branch.longitude === null) return EMPTY_VALUE;
  return `${branch.latitude.toFixed(4)}, ${branch.longitude.toFixed(4)}`;
}

export function BranchesPage() {
  const tr = useT();
  const queryClient = useQueryClient();
  const [actionError, setActionError] = useState<string | null>(null);
  const [selectedBranchName, setSelectedBranchName] = useState<string>();
  // Deactivation hides a branch from customers, so it asks first.
  const [branchToDeactivate, setBranchToDeactivate] = useState<Branch>();

  // The administration list includes deactivated branches; the public endpoint
  // hides them, which would make a deactivated branch impossible to restore.
  const branchesQuery = useQuery({ queryKey: ['admin-branches'], queryFn: getAllBranches });
  const selectedBranch = branchesQuery.data?.find((branch) => branch.name === selectedBranchName);

  const refresh = async (): Promise<void> => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['admin-branches'] }),
      queryClient.invalidateQueries({ queryKey: ['branches'] }),
      queryClient.invalidateQueries({ queryKey: ['vehicle-branches'] }),
    ]);
  };

  const toggleMutation = useMutation({
    mutationFn: (branch: Branch) => updateBranch(branch.name, { isActive: !branch.isActive }),
    onSuccess: refresh,
    onError: (error: Error) =>
      setActionError(error instanceof ApiError ? error.getLocalizedMessage() : error.message),
  });

  const saveBranch = async (input: BranchFormOutput): Promise<void> => {
    setActionError(null);
    if (selectedBranch === undefined) return;
    const saved = await updateBranch(selectedBranch.name, input);
    // A rename changes the identifier used by the endpoint, so follow it.
    setSelectedBranchName(saved.name);
    await refresh();
  };

  const addBranch = async (input: BranchFormOutput): Promise<void> => {
    setActionError(null);
    await createBranch(input);
    await refresh();
  };

  return (
    <div className="wa-stack wa-gap-xl">
      <section className="wa-split">
        <div>
          <p className="eyebrow">{tr('Admin · Branches')}</p>
          <h1>{tr('Branches')}</h1>
          <p className="muted">
            {tr(
              'Opening hours gate both quoting and hand-over. A booking outside them is rejected. Coordinates feed the weather forecast shown with a vehicle.',
            )}
          </p>
        </div>
      </section>

      {actionError !== null && (
        <wa-callout variant="danger" role="alert">
          <wa-icon slot="icon" name="circle-exclamation"></wa-icon>
          {actionError}
        </wa-callout>
      )}

      <QueryPanel
        isPending={branchesQuery.isPending}
        error={branchesQuery.error}
        loadingLabel={tr('Loading branches…')}
        onRetry={() => void branchesQuery.refetch()}
        isRetrying={branchesQuery.isFetching}
      >
        <wa-card>
          <wa-scroller>
            <table className="data-table wa-zebra-rows wa-hover-rows wa-tabular-nums">
              <thead>
                <tr>
                  <th>{tr('Name')}</th>
                  <th>{tr('Address')}</th>
                  <th>{tr('Coordinates')}</th>
                  <th>{tr('Time zone')}</th>
                  <th>{tr('Opening hours')}</th>
                  <th>{tr('Active')}</th>
                  <th aria-label={tr('Actions')} />
                </tr>
              </thead>
              <tbody>
                {branchesQuery.data?.map((branch) => (
                  <tr
                    key={branch.id}
                    className={branch.name === selectedBranchName ? 'is-selected' : undefined}
                  >
                    <td>{branch.name}</td>
                    <td>{branch.address ?? EMPTY_VALUE}</td>
                    <td>{describeCoordinates(branch)}</td>
                    <td>{branch.timeZone}</td>
                    <td>{describeHours(branch, tr)}</td>
                    <td>
                      <wa-tag
                        variant={branch.isActive ? 'success' : 'neutral'}
                        appearance="filled"
                        size="s"
                        pill
                      >
                        {tr(branch.isActive ? 'Yes' : 'No')}
                      </wa-tag>
                    </td>
                    <td>
                      <div className="wa-cluster wa-gap-s">
                        <button
                          className="wa-neutral wa-outlined"
                          type="button"
                          onClick={() => {
                            setActionError(null);
                            setSelectedBranchName(branch.name);
                          }}
                        >
                          <wa-icon name="pen"></wa-icon>
                          <span>{tr('Edit')}</span>
                        </button>
                        <button
                          className="wa-neutral wa-outlined"
                          type="button"
                          disabled={toggleMutation.isPending}
                          onClick={() => {
                            setActionError(null);
                            if (branch.isActive) {
                              setBranchToDeactivate(branch);
                              return;
                            }
                            toggleMutation.mutate(branch);
                          }}
                        >
                          {tr(branch.isActive ? 'Deactivate' : 'Activate')}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </wa-scroller>
        </wa-card>
      </QueryPanel>

      {selectedBranch !== undefined && (
        <BranchForm
          key={selectedBranch.id}
          title={`${tr('Edit')} ${selectedBranch.name}`}
          submitLabel={tr('Save branch')}
          branch={selectedBranch}
          onSubmit={saveBranch}
        />
      )}

      <BranchForm
        title={tr('Add a branch')}
        submitLabel={tr('Create branch')}
        onSubmit={addBranch}
      />

      {branchToDeactivate !== undefined && (
        <ConfirmDialog
          title="Deactivate this branch?"
          subject={branchToDeactivate.name}
          description="Customers stop seeing the branch and its cars in the catalogue. Existing reservations are kept, and the branch can be activated again from this table."
          confirmLabel="Deactivate branch"
          isPending={toggleMutation.isPending}
          onCancel={() => setBranchToDeactivate(undefined)}
          onConfirm={() => {
            const branch = branchToDeactivate;
            setBranchToDeactivate(undefined);
            toggleMutation.mutate(branch);
          }}
        />
      )}
    </div>
  );
}
