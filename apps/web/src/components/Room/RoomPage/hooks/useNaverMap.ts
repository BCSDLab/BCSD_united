import { useCallback, useEffect, useRef, useState } from 'react';

import hasValidCoordinates from 'components/Room/utils/hasValidCoordinates';

interface MapState {
  instance: naver.maps.Map | null;
  zoomControl: boolean;
  hasError: boolean;
}

function useNaverMap(
  latitude: number | null,
  longitude: number | null,
  isLoaded: boolean = true,
  { zoomControl = true }: { zoomControl?: boolean } = {},
) {
  const [mapState, setMapState] = useState<MapState | null>(null);
  const mapRef = useRef<naver.maps.Map | null>(null);
  const coordinatesRef = useRef({ latitude, longitude });
  const hasCoordinates = hasValidCoordinates({ latitude, longitude });

  useEffect(() => {
    coordinatesRef.current = { latitude, longitude };
  }, [latitude, longitude]);

  useEffect(() => {
    const maps = window.naver?.maps;
    if (!isLoaded || !hasCoordinates || !maps) return;
    // 좌표 값이 바뀌어도 지도는 유지하고, 새 지도를 만들 때만 최신 좌표를 읽는다.
    const coordinates = coordinatesRef.current;
    if (!hasValidCoordinates(coordinates)) return;
    if (!document.getElementById('map')) return;

    let isActive = true;
    let mapInstance: naver.maps.Map | undefined;
    let initListener: naver.maps.MapEventListener | undefined;
    const initializedMap = new Promise<naver.maps.Map>((resolve) => {
      const instance = new maps.Map('map', {
        center: new maps.LatLng(coordinates.latitude, coordinates.longitude),
        maxZoom: 20,
        minZoom: 15,
        logoControl: false,
        zoomControl,
        scrollWheel: false,
        draggable: true,
        zoomControlOptions: { position: maps.Position.TOP_LEFT },
      });
      mapInstance = instance;
      mapRef.current = instance;
      initListener = maps.Event.once(instance, 'init', () => resolve(instance));
    });
    initializedMap.then(
      (instance) => {
        if (isActive && mapRef.current === instance) setMapState({ zoomControl, instance, hasError: false });
      },
      () => {
        if (isActive) setMapState({ zoomControl, instance: null, hasError: true });
      },
    );

    return () => {
      isActive = false;
      mapRef.current = null;
      if (initListener) maps.Event.removeListener(initListener);
      try {
        mapInstance?.destroy();
      } catch {
        // Naver Maps SDK 내부 _clearSwipe 타이밍 이슈 방어
      }
      setMapState(null);
    };
  }, [isLoaded, hasCoordinates, zoomControl]);

  useEffect(() => {
    const mapInstance = mapRef.current;
    const coordinates = { latitude, longitude };
    const maps = window.naver?.maps;
    if (!mapInstance || !maps || !hasValidCoordinates(coordinates)) return;

    mapInstance.setCenter(new maps.LatLng(coordinates.latitude, coordinates.longitude));
  }, [latitude, longitude]);

  const isCurrentMap = isLoaded && hasCoordinates && mapState?.zoomControl === zoomControl;
  const instance = isCurrentMap ? (mapState?.instance ?? null) : null;
  const getMap = useCallback(() => instance, [instance]);
  const hasError = isCurrentMap && !!mapState?.hasError;

  return { getMap, hasError };
}

export default useNaverMap;
