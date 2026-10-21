import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';

import { Pagination } from '../../../shared/components/Pagination';
import { QueryPanel } from '../../../shared/components/QueryPanel';
import { formatDateTime } from '../../../shared/utils/date';
import { formatMoney } from '../../../shared/utils/money';
import {
  createVehicleBlock,
  deleteVehicleBlock,
  getVehicleBlocks,
} from '../../reservations/api/reservation-admin.api';
import {
  getFleetVehicle,
  getServiceRecords,
  getVehicleHistory,
  getVehicleImages,
  replaceVehicleImages,
  updateFleetVehicle,
  type UpdateFleetVehicleInput,
} from '../api/fleet.api';
import { EditFleetVehicleForm } from '../components/EditFleetVehicleForm';
import { ServiceRecordForm } from '../components/ServiceRecordForm';

const MAX_IMAGES = 20;
const HISTORY_PAGE_SIZE = 20;

export function FleetVehiclePage() {
  const { vehicleId = '' } = useParams();
  const queryClient = useQueryClient();
  const [actionError, setActionError] = useState<string | null>(null);
  const [blockStart, setBlockStart] = useState('');
  const [blockEnd, setBlockEnd] = useState('');
  const [blockReason, setBlockReason] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [imageDescription, setImageDescription] = useState('');
  const [historyPage, setHistoryPage] = useState(1);
  const [servicePage, setServicePage] = useState(1);

  const enabled = vehicleId !== '';
  const vehicleQuery = useQuery({
    queryKey: ['fleet-vehicle', vehicleId],
    queryFn: () => getFleetVehicle(vehicleId),
    enabled,
  });
  const imagesQuery = useQuery({
    queryKey: ['fleet-vehicle-images', vehicleId],
    queryFn: () => getVehicleImages(vehicleId),
    enabled,
  });
  const historyQuery = useQuery({
    queryKey: ['fleet-vehicle-history', vehicleId, historyPage],
    queryFn: () => getVehicleHistory(vehicleId, { page: historyPage, limit: HISTORY_PAGE_SIZE }),
    enabled,
  });
  const serviceQuery = useQuery({
    queryKey: ['fleet-service-records', vehicleId, servicePage],
    queryFn: () => getServiceRecords(vehicleId, { page: servicePage, limit: HISTORY_PAGE_SIZE }),
    enabled,
  });
  const blocksQuery = useQuery({
    queryKey: ['fleet-vehicle-blocks', vehicleId],
    queryFn: () => getVehicleBlocks(vehicleId),
    enabled,
  });

  const saveVehicleMutation = useMutation({
    mutationFn: (input: UpdateFleetVehicleInput) => updateFleetVehicle(vehicleId, input),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['fleet-vehicle', vehicleId] }),
        queryClient.invalidateQueries({ queryKey: ['fleet'] }),
        queryClient.invalidateQueries({ queryKey: ['vehicle-branches'] }),
        queryClient.invalidateQueries({ queryKey: ['vehicle-availability'] }),
      ]);
    },
  });

  const imagesMutation = useMutation({
    mutationFn: (images: ReadonlyArray<{ url: string; description: string }>) =>
      replaceVehicleImages(vehicleId, { images: [...images] }),
    onSuccess: async () => {
      setImageUrl('');
      setImageDescription('');
      await queryClient.invalidateQueries({ queryKey: ['fleet-vehicle-images', vehicleId] });
    },
    onError: (error: Error) => setActionError(error.message),
  });

  const blockMutation = useMutation({
    mutationFn: () =>
      createVehicleBlock(vehicleId, {
        startAt: new Date(blockStart).toISOString(),
        endAt: new Date(blockEnd).toISOString(),
        reason: blockReason.trim(),
      }),
    onSuccess: async () => {
      setBlockStart('');
      setBlockEnd('');
      setBlockReason('');
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['fleet-vehicle-blocks', vehicleId] }),
        queryClient.invalidateQueries({ queryKey: ['vehicle-availability'] }),
      ]);
    },
    onError: (error: Error) => setActionError(error.message),
  });

  const removeBlockMutation = useMutation({
    mutationFn: (blockId: string) => deleteVehicleBlock(vehicleId, blockId),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['fleet-vehicle-blocks', vehicleId] }),
        queryClient.invalidateQueries({ queryKey: ['vehicle-availability'] }),
      ]);
    },
    onError: (error: Error) => setActionError(error.message),
  });

  const images = imagesQuery.data ?? [];
  const vehicle = vehicleQuery.data;

  return (
    <div className="stack-lg">
      <section className="admin-heading">
        <div>
          <p className="eyebrow">Admin · Fleet</p>
          <h1>
            {vehicle === undefined
              ? 'Vehicle'
              : `${vehicle.make} ${vehicle.model} · ${vehicle.registrationPlate}`}
          </h1>
          <Link to="/admin/fleet">← Back to fleet</Link>
        </div>
      </section>

      {actionError !== null && <div className="error-panel">{actionError}</div>}

      <QueryPanel
        isPending={vehicleQuery.isPending}
        error={vehicleQuery.error}
        loadingLabel="Loading vehicle…"
      >
        {vehicle !== undefined && (
          <div className="stack-lg">
            <EditFleetVehicleForm
              vehicle={vehicle}
              onSave={(input) => saveVehicleMutation.mutateAsync(input)}
            />
            <section className="detail-card stack-md">
              <h2>Rental terms</h2>
              <dl className="spec-grid">
                <div>
                  <dt className="muted">Deposit</dt>
                  <dd>{formatMoney(vehicle.depositAmount, vehicle.currency)}</dd>
                </div>
                <div>
                  <dt className="muted">Included km / day</dt>
                  <dd>{vehicle.includedKmPerDay ?? 'Unlimited'}</dd>
                </div>
                <div>
                  <dt className="muted">Extra km / late hour</dt>
                  <dd>
                    {formatMoney(vehicle.extraKmRate, vehicle.currency)} ·{' '}
                    {formatMoney(vehicle.lateReturnHourlyRate, vehicle.currency)}
                  </dd>
                </div>
              </dl>
            </section>
          </div>
        )}
      </QueryPanel>

      <section className="detail-card stack-md">
        <h2>Maintenance blocks</h2>
        <p className="muted">
          A block makes the car unavailable for the whole interval. Overlapping blocks are rejected
          by the database.
        </p>
        <QueryPanel
          isPending={blocksQuery.isPending}
          error={blocksQuery.error}
          loadingLabel="Loading blocks…"
        >
          {blocksQuery.data?.length === 0 ? (
            <p className="muted">No maintenance planned.</p>
          ) : (
            <table className="fleet-table">
              <thead>
                <tr>
                  <th>From</th>
                  <th>To</th>
                  <th>Reason</th>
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
                        className="button button-secondary"
                        type="button"
                        disabled={removeBlockMutation.isPending}
                        onClick={() => {
                          setActionError(null);
                          removeBlockMutation.mutate(block.id);
                        }}
                      >
                        Remove
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </QueryPanel>

        <div className="fleet-editor stack-md">
          <h3>Plan maintenance</h3>
          <div className="form-grid">
            <label>
              From
              <input
                type="datetime-local"
                value={blockStart}
                onChange={(event) => setBlockStart(event.target.value)}
              />
            </label>
            <label>
              To
              <input
                type="datetime-local"
                value={blockEnd}
                onChange={(event) => setBlockEnd(event.target.value)}
              />
            </label>
          </div>
          <label>
            Reason
            <input
              maxLength={240}
              value={blockReason}
              onChange={(event) => setBlockReason(event.target.value)}
            />
          </label>
          <button
            className="button button-primary"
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
            {blockMutation.isPending ? 'Saving…' : 'Add block'}
          </button>
        </div>
      </section>

      <section className="detail-card stack-md">
        <h2>Photos</h2>
        <QueryPanel
          isPending={imagesQuery.isPending}
          error={imagesQuery.error}
          loadingLabel="Loading photos…"
        >
          {images.length === 0 ? (
            <p className="muted">No photos yet.</p>
          ) : (
            <table className="fleet-table">
              <thead>
                <tr>
                  <th>#</th>
                  <th>URL</th>
                  <th>Description</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {images.map((image, index) => (
                  <tr key={image.id}>
                    <td>{image.position}</td>
                    <td>{image.url}</td>
                    <td>{image.description}</td>
                    <td>
                      <button
                        className="button button-secondary"
                        type="button"
                        disabled={imagesMutation.isPending}
                        onClick={() => {
                          setActionError(null);
                          imagesMutation.mutate(
                            images
                              .filter((_, candidate) => candidate !== index)
                              .map(({ url, description }) => ({ url, description })),
                          );
                        }}
                      >
                        Remove
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </QueryPanel>

        <div className="fleet-editor stack-md">
          <h3>Add a photo</h3>
          <div className="form-grid">
            <label>
              Image URL
              <input
                maxLength={2048}
                placeholder="https://…"
                value={imageUrl}
                onChange={(event) => setImageUrl(event.target.value)}
              />
            </label>
            <label>
              Description
              <input
                maxLength={240}
                value={imageDescription}
                onChange={(event) => setImageDescription(event.target.value)}
              />
            </label>
          </div>
          <button
            className="button button-primary"
            type="button"
            disabled={
              imagesMutation.isPending ||
              imageUrl.trim() === '' ||
              imageDescription.trim() === '' ||
              images.length >= MAX_IMAGES
            }
            onClick={() => {
              setActionError(null);
              imagesMutation.mutate([
                ...images.map(({ url, description }) => ({ url, description })),
                { url: imageUrl.trim(), description: imageDescription.trim() },
              ]);
            }}
          >
            {imagesMutation.isPending ? 'Saving…' : 'Add photo'}
          </button>
          {images.length >= MAX_IMAGES && (
            <p className="muted">The gallery is limited to {MAX_IMAGES} photos.</p>
          )}
        </div>
      </section>

      <section className="detail-card stack-md">
        <h2>Service history</h2>
        <QueryPanel
          isPending={serviceQuery.isPending}
          error={serviceQuery.error}
          loadingLabel="Loading service records…"
        >
          {serviceQuery.data?.items.length === 0 ? (
            <p className="muted">No service records.</p>
          ) : (
            <table className="fleet-table">
              <thead>
                <tr>
                  <th>Completed</th>
                  <th>Result</th>
                  <th>Provider</th>
                  <th>Odometer</th>
                  <th>Cost</th>
                </tr>
              </thead>
              <tbody>
                {serviceQuery.data?.items.map((record) => (
                  <tr key={record.id}>
                    <td>{formatDateTime(record.completedAt)}</td>
                    <td>{record.result}</td>
                    <td>{record.provider ?? '—'}</td>
                    <td>{record.odometerKm.toLocaleString('cs-CZ')} km</td>
                    <td>{formatMoney(record.cost, record.currency)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {serviceQuery.data !== undefined && (
            <Pagination
              page={serviceQuery.data.page}
              limit={serviceQuery.data.limit}
              total={serviceQuery.data.total}
              onPageChange={setServicePage}
            />
          )}
        </QueryPanel>
        <ServiceRecordForm
          vehicleId={vehicleId}
          blocks={blocksQuery.data ?? []}
          onSaved={async () => {
            await Promise.all([
              queryClient.invalidateQueries({ queryKey: ['fleet-service-records', vehicleId] }),
              queryClient.invalidateQueries({ queryKey: ['fleet-vehicle', vehicleId] }),
            ]);
          }}
        />
      </section>

      <section className="detail-card stack-md">
        <h2>Event log</h2>
        <QueryPanel
          isPending={historyQuery.isPending}
          error={historyQuery.error}
          loadingLabel="Loading history…"
        >
          {historyQuery.data?.items.length === 0 ? (
            <p className="muted">No events recorded.</p>
          ) : (
            <table className="fleet-table">
              <thead>
                <tr>
                  <th>When</th>
                  <th>Event</th>
                  <th>Status</th>
                  <th>Odometer</th>
                  <th>Branch</th>
                </tr>
              </thead>
              <tbody>
                {historyQuery.data?.items.map((event) => (
                  <tr key={event.id}>
                    <td>{formatDateTime(event.createdAt)}</td>
                    <td>{event.eventType}</td>
                    <td>{event.status ?? '—'}</td>
                    <td>
                      {event.odometerKm === null
                        ? '—'
                        : `${event.odometerKm.toLocaleString('cs-CZ')} km`}
                    </td>
                    <td>{event.branchName ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {historyQuery.data !== undefined && (
            <Pagination
              page={historyQuery.data.page}
              limit={historyQuery.data.limit}
              total={historyQuery.data.total}
              onPageChange={setHistoryPage}
            />
          )}
        </QueryPanel>
      </section>
    </div>
  );
}
