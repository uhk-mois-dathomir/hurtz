import { useT } from '../../../shared/i18n/translate';
import { useLanguage } from '../../../shared/i18n/language';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { useEffect, useRef } from 'react';

import type { FleetVehicle } from '../../../shared/api/types';
import { createFleetTooltip } from './fleet-tooltip';

interface FleetMapProps {
  readonly vehicles: readonly FleetVehicle[];
  readonly selectedVehicleId?: string;
  readonly onSelect: (vehicleId: string) => void;
}

const DEFAULT_CENTER: L.LatLngExpression = [50.15, 15.65];
const FIT_PADDING: L.PointExpression = [40, 40];
const FIT_MAX_ZOOM = 12;

function collectPositions(vehicles: readonly FleetVehicle[]): L.LatLngTuple[] {
  const positions: L.LatLngTuple[] = [];
  for (const vehicle of vehicles) {
    if (vehicle.latitude === null || vehicle.longitude === null) continue;
    positions.push([vehicle.latitude, vehicle.longitude]);
  }
  return positions;
}

export function FleetMap({ vehicles, selectedVehicleId, onSelect }: FleetMapProps) {
  const tr = useT();
  const { language } = useLanguage();
  const elementRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerRef = useRef<L.LayerGroup | null>(null);
  const fittedPositionsRef = useRef<string | null>(null);

  useEffect(() => {
    if (elementRef.current === null) return;

    const map = L.map(elementRef.current, { zoomControl: true, zoomAnimation: false }).setView(
      DEFAULT_CENTER,
      8,
    );
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
      maxZoom: 19,
    }).addTo(map);

    const layer = L.layerGroup().addTo(map);
    mapRef.current = map;
    layerRef.current = layer;

    /**
     * Leaflet caches the container size on creation. The map sits inside a
     * `wa-card`, so the element is still being laid out when the effect runs
     * and the cached size would leave most of the map as empty grey tiles.
     */
    const resizeObserver = new ResizeObserver(() => {
      if (mapRef.current === map) map.invalidateSize();
    });
    resizeObserver.observe(elementRef.current);

    return () => {
      resizeObserver.disconnect();
      map.stop();
      map.remove();
      mapRef.current = null;
      layerRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    map.zoomControl.remove();
    map.zoomControl = L.control
      .zoom({
        zoomInTitle: language === 'cs' ? 'Přiblížit' : 'Zoom in',
        zoomOutTitle: language === 'cs' ? 'Oddálit' : 'Zoom out',
      })
      .addTo(map);
  }, [language]);

  // Markers follow both the vehicles and the selection; the view does not.
  useEffect(() => {
    const map = mapRef.current;
    const layer = layerRef.current;
    if (map === null || layer === null) return;

    layer.clearLayers();

    for (const vehicle of vehicles) {
      if (vehicle.latitude === null || vehicle.longitude === null) continue;

      const isSelected = vehicle.id === selectedVehicleId;
      const marker = L.circleMarker([vehicle.latitude, vehicle.longitude], {
        radius: isSelected ? 10 : 7,
        weight: isSelected ? 4 : 2,
        fillOpacity: 0.85,
      });
      marker.bindTooltip(createFleetTooltip(vehicle));
      marker.on('click', () => onSelect(vehicle.id));
      marker.addTo(layer);
    }
  }, [vehicles, selectedVehicleId, onSelect, language]);

  /**
   * Auto-fit runs only when the plotted set of positions actually changes.
   * Selecting a car, or re-rendering with the same fleet, must not throw away
   * the pan and zoom the operator chose.
   */
  useEffect(() => {
    const map = mapRef.current;
    if (map === null) return;

    const positions = collectPositions(vehicles);
    if (positions.length === 0) return;

    const fingerprint = positions.map(([lat, lng]) => `${lat},${lng}`).join('|');
    if (fingerprint === fittedPositionsRef.current) return;
    fittedPositionsRef.current = fingerprint;

    map.fitBounds(L.latLngBounds(positions), { padding: FIT_PADDING, maxZoom: FIT_MAX_ZOOM });
  }, [vehicles]);

  return <div className="fleet-map" ref={elementRef} aria-label={tr('Fleet vehicle map')} />;
}
