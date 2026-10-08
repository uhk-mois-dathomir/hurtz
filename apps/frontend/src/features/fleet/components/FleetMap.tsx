import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { useEffect, useRef } from 'react';

import type { FleetVehicle } from '../../../shared/api/types';

interface FleetMapProps {
  readonly vehicles: readonly FleetVehicle[];
  readonly selectedVehicleId?: string;
  readonly onSelect: (vehicleId: string) => void;
}

const DEFAULT_CENTER: L.LatLngExpression = [50.15, 15.65];

export function FleetMap({ vehicles, selectedVehicleId, onSelect }: FleetMapProps) {
  const elementRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerRef = useRef<L.LayerGroup | null>(null);

  useEffect(() => {
    if (elementRef.current === null) return;

    const map = L.map(elementRef.current, { zoomControl: true }).setView(DEFAULT_CENTER, 8);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
      maxZoom: 19,
    }).addTo(map);

    const layer = L.layerGroup().addTo(map);
    mapRef.current = map;
    layerRef.current = layer;

    return () => {
      map.remove();
      mapRef.current = null;
      layerRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    const layer = layerRef.current;
    if (map === null || layer === null) return;

    layer.clearLayers();
    const locations: L.LatLngExpression[] = [];

    for (const vehicle of vehicles) {
      if (vehicle.latitude === null || vehicle.longitude === null) continue;

      const position: L.LatLngExpression = [vehicle.latitude, vehicle.longitude];
      locations.push(position);
      const isSelected = vehicle.id === selectedVehicleId;
      const marker = L.circleMarker(position, {
        radius: isSelected ? 10 : 7,
        weight: isSelected ? 4 : 2,
        fillOpacity: 0.85,
      });
      marker.bindTooltip(
        `${vehicle.make} ${vehicle.model}<br>${vehicle.odometerKm.toLocaleString('cs-CZ')} km · ${vehicle.status}`,
      );
      marker.on('click', () => onSelect(vehicle.id));
      marker.addTo(layer);
    }

    if (locations.length > 0) {
      map.fitBounds(L.latLngBounds(locations), { padding: [40, 40], maxZoom: 12 });
    }
  }, [vehicles, selectedVehicleId, onSelect]);

  return <div className="fleet-map" ref={elementRef} aria-label="Fleet vehicle map" />;
}
