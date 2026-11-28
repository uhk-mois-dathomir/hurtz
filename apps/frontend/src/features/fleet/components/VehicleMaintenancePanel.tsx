import type { FleetVehicleModel } from '../hooks/useFleetVehicle';
import { QueryPanel } from '../../../shared/components/QueryPanel';
import { formatDateTime } from '../../../shared/utils/date';

export function VehicleMaintenancePanel({ model }: { readonly model: FleetVehicleModel }) {
  const {
    tr,
    blocksQuery,
    blockStart,
    setBlockStart,
    blockEnd,
    setBlockEnd,
    blockReason,
    setBlockReason,
    blockMutation,
    removeBlockMutation,
    setActionError,
    setBlockToRemove,
  } = model;
  return (
    <wa-tab-panel name="maintenance">
      <div className="wa-stack wa-gap-m">
        <p className="muted">
          {tr(
            'A block makes the car unavailable for the whole interval. Overlapping blocks are rejected by the database.',
          )}
        </p>
        <QueryPanel
          isPending={blocksQuery.isPending}
          error={blocksQuery.error}
          loadingLabel={tr('Loading blocks…')}
        >
          {blocksQuery.data?.length === 0 ? (
            <p className="muted">{tr('No maintenance planned.')}</p>
          ) : (
            <wa-scroller>
              <table className="data-table wa-zebra-rows wa-hover-rows wa-tabular-nums">
                <thead>
                  <tr>
                    <th>{tr('From')}</th>
                    <th>{tr('To')}</th>
                    <th>{tr('Reason')}</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {blocksQuery.data?.map((block) => (
                    <tr key={block.id}>
                      <td>{formatDateTime(block.startAt)}</td>
                      <td>{formatDateTime(block.endAt)}</td>
                      <td>{block.reason}</td>
                      <td>
                        <button
                          className="wa-neutral wa-outlined"
                          type="button"
                          disabled={removeBlockMutation.isPending}
                          onClick={() => {
                            setActionError(null);
                            setBlockToRemove(block);
                          }}
                        >
                          {tr('Remove')}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </wa-scroller>
          )}
        </QueryPanel>

        <div className="wa-stack wa-gap-m">
          <h3>{tr('Plan maintenance')}</h3>
          <div className="form-grid">
            <label>
              {tr('From')}{' '}
              <input
                type="datetime-local"
                value={blockStart}
                onChange={(event) => setBlockStart(event.target.value)}
              />
            </label>
            <label>
              {tr('To')}
              <input
                type="datetime-local"
                value={blockEnd}
                onChange={(event) => setBlockEnd(event.target.value)}
              />
            </label>
          </div>
          <label>
            {tr('Reason')}{' '}
            <input
              maxLength={240}
              value={blockReason}
              onChange={(event) => setBlockReason(event.target.value)}
            />
          </label>
          <button
            className="wa-brand wa-accent"
            type="button"
            disabled={
              blockMutation.isPending ||
              blockStart === '' ||
              blockEnd === '' ||
              blockReason.trim() === ''
            }
            onClick={() => {
              setActionError(null);
              blockMutation.mutate();
            }}
          >
            <wa-icon name="plus"></wa-icon>
            <span>{tr(blockMutation.isPending ? 'Saving…' : 'Add block')}</span>
          </button>
        </div>
      </div>
    </wa-tab-panel>
  );
}
