import { useEffect, useEffectEvent, useLayoutEffect, useRef } from 'react';

import type { LandList } from 'api/room/entity';
import MarkerIcon from 'components/Room/components/MarkerIcon';
import clusterRoomMarkers from 'components/Room/utils/clusterRoomMarkers';
import createRoomMarkerAnimator, { type RoomMarkerGroup } from 'components/Room/utils/createRoomMarkerAnimator';
import hasValidCoordinates from 'components/Room/utils/hasValidCoordinates';
import useLogger from 'utils/hooks/analytics/useLogger';

import styles from 'components/Room/components/MarkerIcon/MarkerIcon.module.scss';

interface MarkerProps {
  getMap: () => naver.maps.Map | null;
  lands: LandList[] | undefined;
  onSelect: (room: LandList) => void;
  onSelectCluster: (ids: number[]) => void;
  selectedRoomId: number | undefined;
}

interface ClusterMarker {
  marker: naver.maps.Marker;
  clickListener: naver.maps.MapEventListener;
}

function useMarker({ getMap, lands, onSelect, onSelectCluster, selectedRoomId }: MarkerProps) {
  const logger = useLogger();
  const markersRef = useRef<Array<{ id: number; marker: naver.maps.Marker }>>([]);
  const clustersRef = useRef(new Map<string, ClusterMarker>());
  const selectedRoomIdRef = useRef(selectedRoomId);
  const updateClustersRef = useRef<(() => void) | null>(null);
  const logClusterClick = useEffectEvent(() => {
    logger.actionEventClick({
      event_name: 'DA1',
      event_label: 'real_estate__room_list__map_cluster__click',
      value: '묶음 마커',
    });
  });

  // 지도 destroy보다 먼저 리스너, 애니메이션, 마커를 해제한다.
  useLayoutEffect(() => {
    const map = getMap();
    const maps = window.naver?.maps;
    if (!map || !lands || !maps) return;

    const removeCluster = (key: string) => {
      const cluster = clustersRef.current.get(key);
      if (!cluster) return;

      maps.Event.removeListener(cluster.clickListener);
      cluster.marker.setMap(null);
      clustersRef.current.delete(key);
    };
    const clearMarkers = () => {
      markersRef.current.forEach(({ marker }) => marker.setMap(null));
      markersRef.current = [];
      clustersRef.current.forEach((_, key) => removeCluster(key));
    };
    clearMarkers();

    const clickListeners: naver.maps.MapEventListener[] = [];
    const created = lands.flatMap((land) => {
      if (!hasValidCoordinates(land)) return [];

      const marker = new maps.Marker({
        position: new maps.LatLng(land.latitude, land.longitude),
        title: land.name,
        map,
        visible: false,
        icon: { content: MarkerIcon() },
        clickable: true,
      });
      clickListeners.push(marker.addListener('click', () => onSelect(land)));

      return [{ id: land.id, marker }];
    });

    markersRef.current = created;
    const markersById = new Map(created.map(({ id, marker }) => [id, marker]));
    const animator = createRoomMarkerAnimator(map);
    let previousZoom = map.getZoom();
    let previousSelectedId = selectedRoomIdRef.current;
    let activeClusterKeys = new Set<string>();
    const updateClusters = () => {
      const selectedId = selectedRoomIdRef.current;
      const projection = map.getProjection();
      const points =
        selectedId === undefined
          ? created.map(({ id, marker }) => {
              const point = projection.fromCoordToOffset(marker.getPosition());

              return { id, x: point.x, y: point.y };
            })
          : [];
      const groups = clusterRoomMarkers(points);
      const displayGroups: RoomMarkerGroup[] = [];
      activeClusterKeys = new Set<string>();
      if (selectedId !== undefined) {
        const selectedMarker = markersById.get(selectedId);
        if (selectedMarker) displayGroups.push({ ids: [selectedId], marker: selectedMarker });
      }

      groups.forEach((group) => {
        if (group.length === 1) {
          const marker = markersById.get(group[0].id);
          if (marker) displayGroups.push({ ids: [group[0].id], marker });

          return;
        }

        const ids = group.map(({ id }) => id);
        const key = ids.join(',');
        activeClusterKeys.add(key);
        let marker = clustersRef.current.get(key)?.marker;
        if (!marker) {
          const centerMarker = markersById.get(group[0].id);
          if (!centerMarker) return;

          marker = new maps.Marker({
            position: centerMarker.getPosition(),
            map,
            visible: false,
            icon: { content: MarkerIcon(group.length) },
            title: `건물 ${group.length}개`,
            clickable: true,
          });
          const clickListener = marker.addListener('click', () => {
            logClusterClick();
            if (map.getZoom() >= map.getMaxZoom()) {
              onSelectCluster(ids);

              return;
            }

            map.zoomBy(1, centerMarker.getPosition(), true);
          });
          clustersRef.current.set(key, { marker, clickListener });
        }
        const clusterMarker = marker;
        displayGroups.push({
          ids,
          marker: clusterMarker,
          onHide: () => {
            if (selectedRoomIdRef.current !== undefined || activeClusterKeys.has(key)) return;
            removeCluster(key);
          },
        });
      });

      const zoom = map.getZoom();
      animator.update(
        displayGroups,
        zoom !== previousZoom && selectedId === undefined && previousSelectedId === undefined,
      );
      previousZoom = zoom;
      previousSelectedId = selectedId;
      clustersRef.current.forEach(({ marker }, key) => {
        if (selectedId === undefined && !activeClusterKeys.has(key) && !marker.getVisible()) {
          removeCluster(key);
        }
      });
    };
    updateClustersRef.current = updateClusters;
    const idleListener = maps.Event.addListener(map, 'idle', updateClusters);

    return () => {
      maps.Event.removeListener([idleListener, ...clickListeners]);
      updateClustersRef.current = null;
      animator.clear();
      clearMarkers();
    };
  }, [getMap, lands, onSelect, onSelectCluster]);

  useEffect(() => {
    selectedRoomIdRef.current = selectedRoomId;
    updateClustersRef.current?.();
    markersRef.current.forEach(({ id, marker }) => {
      marker.getElement().classList.toggle(styles.selected, id === selectedRoomId);
      marker.setZIndex(id === selectedRoomId ? 1 : 0);
    });
  }, [getMap, lands, onSelect, onSelectCluster, selectedRoomId]);

  const getMarkerArray = () => markersRef.current.map(({ marker }) => marker);

  return { getMarkerArray };
}

export default useMarker;
