import { useParams } from 'react-router-dom';
import { BackLink } from '../../../shared/components/BackLink';
import { ConfirmDialog } from '../../../shared/components/ConfirmDialog';
import { QueryPanel } from '../../../shared/components/QueryPanel';
import { PageHeader } from '../../../shared/components/PageHeader';
import { formatDateTime } from '../../../shared/utils/date';
import { EditFleetVehicleForm } from '../components/EditFleetVehicleForm';
import { useFleetVehicle } from '../hooks/useFleetVehicle';
import { VehicleMaintenancePanel } from '../components/VehicleMaintenancePanel';
import { VehicleImagesPanel } from '../components/VehicleImagesPanel';
import { VehicleServiceHistory } from '../components/VehicleServiceHistory';
import { VehicleEventHistory } from '../components/VehicleEventHistory';

export function FleetVehiclePage() {
  const { vehicleId = '' } = useParams();
  const model = useFleetVehicle(vehicleId);
  const {
    tr,
    actionError,
    vehicle,
    vehicleQuery,
    branchesQuery,
    saveVehicleMutation,
    blockToRemove,
    setBlockToRemove,
    removeBlockMutation,
    imageIndexToRemove,
    setImageIndexToRemove,
    imagesMutation,
    images,
  } = model;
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

        <VehicleMaintenancePanel model={model} />

        <VehicleImagesPanel model={model} />

        <VehicleServiceHistory model={model} />

        <VehicleEventHistory model={model} />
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
