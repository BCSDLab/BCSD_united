import { useLayoutEffect } from 'react';

import MarkerIcon from 'components/Room/components/MarkerIcon';
import hasValidCoordinates from 'components/Room/utils/hasValidCoordinates';

interface DetailMarkerProps {
  getMap: () => naver.maps.Map | null;
  latitude: number | null | undefined;
  longitude: number | null | undefined;
}

export default function useDetailMarker({ getMap, latitude, longitude }: DetailMarkerProps) {
  // 지도는 passive effect에서 파괴된다. SDK 내부 상태가 살아 있을 때 먼저 마커를 떼어 낸다.
  useLayoutEffect(() => {
    const map = getMap();
    const maps = window.naver?.maps;
    const coordinates = { latitude, longitude };
    if (!map || !maps || !hasValidCoordinates(coordinates)) return;

    const marker = new maps.Marker({
      position: new maps.LatLng(coordinates.latitude, coordinates.longitude),
      map,
      icon: { content: MarkerIcon() },
    });

    return () => marker.setMap(null);
  }, [getMap, latitude, longitude]);
}
