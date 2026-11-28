import { invalidateRentalData } from '../../../shared/api/invalidate-rental-data';
import { queryKeys } from '../../../shared/api/query-keys';
import { ApiError } from '../../../shared/api/http';
import { useT } from '../../../shared/i18n/translate';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';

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

export const MAX_IMAGES = 20;
const HISTORY_PAGE_SIZE = 20;

export function useFleetVehicle(vehicleId: string) {
  const tr = useT();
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
    queryKey: [queryKeys.fleetVehicle, vehicleId],
    queryFn: () => getFleetVehicle(vehicleId),
    enabled,
  });
  const branchesQuery = useQuery({
    queryKey: [queryKeys.branches],
    queryFn: getBranches,
  });
  const imagesQuery = useQuery({
    queryKey: [queryKeys.fleetVehicleImages, vehicleId],
    queryFn: () => getVehicleImages(vehicleId),
    enabled,
  });
  const historyQuery = useQuery({
    queryKey: [queryKeys.fleetVehicleHistory, vehicleId, historyPage],
    queryFn: () => getVehicleHistory(vehicleId, { page: historyPage, limit: HISTORY_PAGE_SIZE }),
    enabled,
  });
  const serviceQuery = useQuery({
    queryKey: [queryKeys.fleetServiceRecords, vehicleId, servicePage],
    queryFn: () => getServiceRecords(vehicleId, { page: servicePage, limit: HISTORY_PAGE_SIZE }),
    enabled,
  });
  const blocksQuery = useQuery({
    queryKey: [queryKeys.fleetVehicleBlocks, vehicleId],
    queryFn: () => getVehicleBlocks(vehicleId),
    enabled,
  });

  const saveVehicleMutation = useMutation({
    mutationFn: (input: UpdateFleetVehicleInput) => updateFleetVehicle(vehicleId, input),
    onSuccess: async () => {
      await invalidateRentalData(queryClient);
    },
  });

  const imagesMutation = useMutation({
    mutationFn: (images: ReadonlyArray<{ url: string; description: string }>) =>
      replaceVehicleImages(vehicleId, {
        images: images.map(({ url, description }) => ({ url, description })),
      }),
    onSuccess: async () => {
      setImageUrl('');
      setImageDescription('');
      await invalidateRentalData(queryClient);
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
      await invalidateRentalData(queryClient);
    },
    onError: (error: Error) =>
      setActionError(error instanceof ApiError ? error.getLocalizedMessage() : error.message),
  });

  const removeBlockMutation = useMutation({
    mutationFn: (blockId: string) => deleteVehicleBlock(vehicleId, blockId),
    onSuccess: async () => {
      await invalidateRentalData(queryClient);
    },
    onError: (error: Error) =>
      setActionError(error instanceof ApiError ? error.getLocalizedMessage() : error.message),
  });

  const images = imagesQuery.data ?? [];
  const vehicle = vehicleQuery.data;

  return {
    tr,
    queryClient,
    actionError,
    setActionError,
    blockStart,
    setBlockStart,
    blockEnd,
    setBlockEnd,
    blockReason,
    setBlockReason,
    imageUrl,
    setImageUrl,
    imageDescription,
    setImageDescription,
    blockToRemove,
    setBlockToRemove,
    imageIndexToRemove,
    setImageIndexToRemove,
    historyPage,
    setHistoryPage,
    servicePage,
    setServicePage,
    vehicleQuery,
    branchesQuery,
    imagesQuery,
    historyQuery,
    serviceQuery,
    blocksQuery,
    saveVehicleMutation,
    imagesMutation,
    blockMutation,
    removeBlockMutation,
    images,
    vehicle,
    vehicleId,
  };
}
export type FleetVehicleModel = ReturnType<typeof useFleetVehicle>;
