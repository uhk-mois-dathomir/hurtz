import { ApiError } from '../../../shared/api/http';
import { useT } from '../../../shared/i18n/translate';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useParams } from 'react-router-dom';

import { BackLink } from '../../../shared/components/BackLink';
import { ConfirmDialog } from '../../../shared/components/ConfirmDialog';
import { Pagination } from '../../../shared/components/Pagination';
import { QueryPanel } from '../../../shared/components/QueryPanel';
import { formatDateTime } from '../../../shared/utils/date';
import { EMPTY_VALUE } from '../../../shared/utils/format';
import { formatMoney, formatNumber } from '../../../shared/utils/money';
import { getBranches } from '../../branches';
import {
  createVehicleBlock,
  deleteVehicleBlock,
  getVehicleBlocks,
  type VehicleBlock,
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
import { PageHeader } from '../../../shared/components/PageHeader';

const MAX_IMAGES = 20;
const HISTORY_PAGE_SIZE = 20;

export function FleetVehiclePage() {
  const tr = useT();
  const { vehicleId = '' } = useParams();
  const queryClient = useQueryClient();
  const [actionError, setActionError] = useState<string | null>(null);
  const [blockStart, setBlockStart] = useState('');
  const [blockEnd, setBlockEnd] = useState('');
  const [blockReason, setBlockReason] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [imageDescription, setImageDescription] = useState('');
  const [blockToRemove, setBlockToRemove] = useState<VehicleBlock>();
  const [imageIndexToRemove, setImageIndexToRemove] = useState<number>();
  const [historyPage, setHistoryPage] = useState(1);
  const [servicePage, setServicePage] = useState(1);

  const enabled = vehicleId !== '';
  const vehicleQuery = useQuery({
    queryKey: ['fleet-vehicle', vehicleId],
    queryFn: () => getFleetVehicle(vehicleId),
    enabled,
  });
  const branchesQuery = useQuery({
    queryKey: ['branches'],
    queryFn: getBranches,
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
        queryClient.invalidateQueries({ queryKey: ['vehicle', vehicleId] }),
        queryClient.invalidateQueries({ queryKey: ['fleet-vehicle-history', vehicleId] }),
        queryClient.invalidateQueries({ queryKey: ['admin-dashboard'] }),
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
    onError: (error: Error) =>
      setActionError(error instanceof ApiError ? error.getLocalizedMessage() : error.message),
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
        queryClient.invalidateQueries({ queryKey: ['fleet-vehicle', vehicleId] }),
        queryClient.invalidateQueries({ queryKey: ['fleet'] }),
        queryClient.invalidateQueries({ queryKey: ['admin-dashboard'] }),
        queryClient.invalidateQueries({ queryKey: ['vehicle-availability'] }),
      ]);
    },
    onError: (error: Error) =>
      setActionError(error instanceof ApiError ? error.getLocalizedMessage() : error.message),
  });

  const removeBlockMutation = useMutation({
    mutationFn: (blockId: string) => deleteVehicleBlock(vehicleId, blockId),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['fleet-vehicle-blocks', vehicleId] }),
        queryClient.invalidateQueries({ queryKey: ['fleet-vehicle', vehicleId] }),
        queryClient.invalidateQueries({ queryKey: ['fleet'] }),
        queryClient.invalidateQueries({ queryKey: ['admin-dashboard'] }),
        queryClient.invalidateQueries({ queryKey: ['vehicle-availability'] }),
      ]);
    },
    onError: (error: Error) =>
      setActionError(error instanceof ApiError ? error.getLocalizedMessage() : error.message),
  });

  const images = imagesQuery.data ?? [];
  const vehicle = vehicleQuery.data;

  return (
    <div className="wa-stack wa-gap-xl">
      <div className="wa-stack wa-gap-s">
        <BackLink to="/admin/fleet" label="Back to fleet" />
        <PageHeader
          title={
            vehicle === undefined
              ? tr('Vehicle')
              : `${vehicle.make} ${vehicle.model} · ${vehicle.registrationPlate}`
          }
        />
      </div>

      {actionError !== null && (
        <wa-callout variant="danger" role="alert">
          <wa-icon slot="icon" name="circle-exclamation"></wa-icon>
          {actionError}
        </wa-callout>
      )}

      <QueryPanel
        isPending={vehicleQuery.isPending}
        error={vehicleQuery.error}
        loadingLabel={tr('Loading vehicle…')}
        onRetry={() => void vehicleQuery.refetch()}
        isRetrying={vehicleQuery.isFetching}
      >
        {vehicle !== undefined && (
          <EditFleetVehicleForm
            vehicle={vehicle}
            branches={branchesQuery.data ?? []}
            onSave={(input) => saveVehicleMutation.mutateAsync(input)}
          />
        )}
      </QueryPanel>

      <wa-tab-group>
        <wa-tab panel="maintenance">
          <wa-icon name="screwdriver-wrench"></wa-icon>
          {tr('Maintenance blocks')}
        </wa-tab>
        <wa-tab panel="photos">
          <wa-icon name="images"></wa-icon>
          {tr('Photos')}
        </wa-tab>
        <wa-tab panel="service">
          <wa-icon name="clipboard-list"></wa-icon>
          {tr('Service history')}
        </wa-tab>
        <wa-tab panel="events">
          <wa-icon name="clock-rotate-left"></wa-icon>
          {tr('Event log')}
        </wa-tab>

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
                className="wa-brand wa-filled"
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

        <wa-tab-panel name="photos">
          <div className="wa-stack wa-gap-m">
            <QueryPanel
              isPending={imagesQuery.isPending}
              error={imagesQuery.error}
              loadingLabel={tr('Loading photos…')}
            >
              {images.length === 0 ? (
                <p className="muted">{tr('No photos yet.')}</p>
              ) : (
                <wa-scroller>
                  <table className="data-table wa-zebra-rows wa-hover-rows wa-tabular-nums">
                    <thead>
                      <tr>
                        <th>#</th>
                        <th>{tr('Photo')}</th>
                        <th>{tr('Description')}</th>
                        <th />
                      </tr>
                    </thead>
                    <tbody>
                      {images.map((image, index) => (
                        <tr key={image.id}>
                          <td>{image.position}</td>
                          <td>
                            <img
                              className="image-thumb"
                              src={image.url}
                              alt={image.description}
                              loading="lazy"
                            />
                            <span className="image-url">{image.url}</span>
                          </td>
                          <td>{image.description}</td>
                          <td>
                            <button
                              className="wa-neutral wa-outlined"
                              type="button"
                              disabled={imagesMutation.isPending}
                              onClick={() => {
                                setActionError(null);
                                setImageIndexToRemove(index);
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
              <h3>{tr('Add a photo')}</h3>
              <div className="form-grid">
                <label>
                  {tr('Image URL')}
                  <input
                    maxLength={2048}
                    placeholder="https://…"
                    value={imageUrl}
                    onChange={(event) => setImageUrl(event.target.value)}
                  />
                </label>
                <label>
                  {tr('Description')}
                  <input
                    maxLength={240}
                    value={imageDescription}
                    onChange={(event) => setImageDescription(event.target.value)}
                  />
                </label>
              </div>
              <button
                className="wa-brand wa-filled"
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
                <wa-icon name="plus"></wa-icon>
                <span>{tr(imagesMutation.isPending ? 'Saving…' : 'Add photo')}</span>
              </button>
              {images.length >= MAX_IMAGES && (
                <p className="muted">
                  {tr('The gallery is limited to')} {MAX_IMAGES} {tr('photos.')}
                </p>
              )}
            </div>
          </div>
        </wa-tab-panel>

        <wa-tab-panel name="service">
          <div className="wa-stack wa-gap-m">
            <QueryPanel
              isPending={serviceQuery.isPending}
              error={serviceQuery.error}
              loadingLabel={tr('Loading service records…')}
            >
              {serviceQuery.data?.items.length === 0 ? (
                <p className="muted">{tr('No service records.')}</p>
              ) : (
                <wa-scroller>
                  <table className="data-table wa-zebra-rows wa-hover-rows wa-tabular-nums">
                    <thead>
                      <tr>
                        <th>{tr('Completed')}</th>
                        <th>{tr('Result')}</th>
                        <th>{tr('Provider')}</th>
                        <th>{tr('Odometer')}</th>
                        <th>{tr('Cost')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {serviceQuery.data?.items.map((record) => (
                        <tr key={record.id}>
                          <td>{formatDateTime(record.completedAt)}</td>
                          <td>{record.result}</td>
                          <td>{record.provider ?? EMPTY_VALUE}</td>
                          <td>{formatNumber(record.odometerKm)} km</td>
                          <td>{formatMoney(record.cost, record.currency)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </wa-scroller>
              )}
              {serviceQuery.data !== undefined && (
                <Pagination
                  page={serviceQuery.data.page}
                  limit={serviceQuery.data.limit}
                  total={serviceQuery.data.total}
                  hasMore={serviceQuery.data.hasMore}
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
                  queryClient.invalidateQueries({ queryKey: ['fleet'] }),
                  queryClient.invalidateQueries({ queryKey: ['fleet-vehicle', vehicleId] }),
                  queryClient.invalidateQueries({ queryKey: ['vehicle', vehicleId] }),
                  queryClient.invalidateQueries({ queryKey: ['fleet-vehicle-history', vehicleId] }),
                  queryClient.invalidateQueries({ queryKey: ['admin-dashboard'] }),
                ]);
              }}
            />
          </div>
        </wa-tab-panel>

        <wa-tab-panel name="events">
          <div className="wa-stack wa-gap-m">
            <QueryPanel
              isPending={historyQuery.isPending}
              error={historyQuery.error}
              loadingLabel={tr('Loading history…')}
            >
              {historyQuery.data?.items.length === 0 ? (
                <p className="muted">{tr('No events recorded.')}</p>
              ) : (
                <wa-scroller>
                  <table className="data-table wa-zebra-rows wa-hover-rows wa-tabular-nums">
                    <thead>
                      <tr>
                        <th>{tr('When')}</th>
                        <th>{tr('Event')}</th>
                        <th>{tr('Status')}</th>
                        <th>{tr('Odometer')}</th>
                        <th>{tr('Branch')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {historyQuery.data?.items.map((event) => (
                        <tr key={event.id}>
                          <td>{formatDateTime(event.createdAt)}</td>
                          <td>{tr(event.eventType)}</td>
                          <td>{event.status === null ? EMPTY_VALUE : tr(event.status)}</td>
                          <td>
                            {event.odometerKm === null
                              ? EMPTY_VALUE
                              : `${formatNumber(event.odometerKm)} km`}
                          </td>
                          <td>{event.branchName ?? EMPTY_VALUE}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </wa-scroller>
              )}
              {historyQuery.data !== undefined && (
                <Pagination
                  page={historyQuery.data.page}
                  limit={historyQuery.data.limit}
                  total={historyQuery.data.total}
                  hasMore={historyQuery.data.hasMore}
                  onPageChange={setHistoryPage}
                />
              )}
            </QueryPanel>
          </div>
        </wa-tab-panel>
      </wa-tab-group>

      {blockToRemove !== undefined && (
        <ConfirmDialog
          title="Remove this maintenance block?"
          subject={`${formatDateTime(blockToRemove.startAt)} – ${formatDateTime(blockToRemove.endAt)}`}
          description="The car becomes bookable again for this interval."
          confirmLabel="Remove block"
          isPending={removeBlockMutation.isPending}
          onCancel={() => setBlockToRemove(undefined)}
          onConfirm={() => {
            const block = blockToRemove;
            setBlockToRemove(undefined);
            removeBlockMutation.mutate(block.id);
          }}
        />
      )}

      {imageIndexToRemove !== undefined && (
        <ConfirmDialog
          title="Remove this photo?"
          subject={images[imageIndexToRemove]?.description}
          description="The photo disappears from the public gallery of this car. Adding it back means entering its address again."
          confirmLabel="Remove photo"
          isPending={imagesMutation.isPending}
          onCancel={() => setImageIndexToRemove(undefined)}
          onConfirm={() => {
            const removedIndex = imageIndexToRemove;
            setImageIndexToRemove(undefined);
            imagesMutation.mutate(
              images
                .filter((_, candidate) => candidate !== removedIndex)
                .map(({ url, description }) => ({ url, description })),
            );
          }}
        />
      )}
    </div>
  );
}
