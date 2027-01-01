import { cn } from '@bcsdlab/utils';
import { useQuery } from '@tanstack/react-query';
import dayjs from 'dayjs';

import type { CityBusHistoryDirection, CityBusStation, DirectionType } from 'api/bus/entity';
import { busQueries } from 'api/bus/queries';

import styles from './CityArrivalHistory.module.scss';

const WEEKS = 3;
const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'];
const STATIONS: Array<{ value: CityBusStation; label: string }> = [
  { value: 'koreatech', label: '코리아텍' },
  { value: 'station', label: '천안역' },
  { value: 'terminal', label: '종합터미널' },
];

interface CityArrivalHistoryProps {
  busNumber: number;
  directionType: DirectionType;
  station: CityBusStation | null;
  onStationChange: (station: CityBusStation) => void;
}

const toMinutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));

/** 기준 시각과의 분 차이. 자정을 사이에 둔 경우에도 가까운 쪽으로 계산한다. */
const offsetMinutes = (time: string, base: string) =>
  ((((toMinutes(time) - toMinutes(base) + 720) % 1440) + 1440) % 1440) - 720;

const shiftTime = (base: string, minutes: number) => {
  const total = (((toMinutes(base) + minutes) % 1440) + 1440) % 1440;

  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
};

export default function CityArrivalHistory({
  busNumber,
  directionType,
  station,
  onStationChange,
}: CityArrivalHistoryProps) {
  // 천안방면(from)은 코리아텍에서 타고, 병천방면(to)은 종합터미널에서 탄다.
  const direction: CityBusHistoryDirection = directionType === 'from' ? 'south' : 'north';

  const selectedStation = station ?? (directionType === 'from' ? 'koreatech' : 'terminal');

  const { data, isPending, isError } = useQuery(
    busQueries.cityArrivalHistory({ station: selectedStation, direction, bus_number: busNumber, weeks: WEEKS }),
  );

  const span = data?.window_minutes ?? 30;
  const hasEstimates = data?.days.some((day) => day.arrivals.some((arrival) => arrival.estimated));

  return (
    <section className={styles.history} aria-labelledby="city-arrival-history-title">
      <div className={styles.history__header}>
        <div>
          <h2 id="city-arrival-history-title" className={styles.history__title}>
            지난 도착 기록
          </h2>
          <p className={styles.history__subtitle}>
            {data ? `같은 요일 ${data.base_time} 전후 ${span}분` : '같은 요일 이 시간 전후 30분'} · {busNumber}번{' '}
            {directionType === 'from' ? '천안방면' : '병천방면'}
          </p>
        </div>
        <div className={styles.history__stations} role="group" aria-label="정류장">
          {STATIONS.map((item) => (
            <button
              key={item.value}
              type="button"
              aria-pressed={item.value === selectedStation}
              className={cn({
                [styles.history__station]: true,
                [styles['history__station--selected']]: item.value === selectedStation,
              })}
              onClick={() => onStationChange(item.value)}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      {isError && <p className={styles.history__message}>도착 기록을 불러오지 못했어요.</p>}
      {!isError && (
        <ol className={styles.history__weeks}>
          {(data?.days ?? Array.from({ length: WEEKS }, () => null)).map((day, index) => {
            const arrivals = day?.arrivals ?? [];
            const date = day ? dayjs(day.date) : null;

            return (
              // eslint-disable-next-line react/no-array-index-key -- 주 순서가 고정(1주 전부터)이라 인덱스가 곧 식별자다
              <li key={index} className={styles.week}>
                <div className={styles.week__label}>
                  <strong>{index + 1}주 전</strong>
                  <span>{date ? `${date.format('M.D')} (${WEEKDAYS[date.day()]})` : ' '}</span>
                </div>
                <div className={styles.week__body}>
                  <div className={cn({ [styles.week__track]: true, [styles['week__track--loading']]: isPending })}>
                    <span className={styles.week__now} aria-hidden />
                    {data &&
                      arrivals.map((arrival) => (
                        <span
                          key={`${arrival.arrival_time}-${arrival.bus_number}`}
                          className={cn({
                            [styles.week__dot]: true,
                            [styles['week__dot--estimated']]: arrival.estimated,
                          })}
                          style={{
                            left: `${((offsetMinutes(arrival.arrival_time, data.base_time) + span) / (span * 2)) * 100}%`,
                          }}
                          aria-hidden
                        />
                      ))}
                  </div>
                  <div className={styles.week__times}>
                    {data && arrivals.length === 0 && <span className={styles.week__empty}>도착 기록 없음</span>}
                    {arrivals.map((arrival) => (
                      <span
                        key={`${arrival.arrival_time}-${arrival.bus_number}`}
                        className={cn({
                          [styles.week__time]: true,
                          [styles['week__time--estimated']]: arrival.estimated,
                        })}
                      >
                        {arrival.estimated && '약 '}
                        {arrival.arrival_time.slice(0, 5)}
                      </span>
                    ))}
                  </div>
                </div>
              </li>
            );
          })}
        </ol>
      )}

      {data && (
        <div className={styles.history__axis} aria-hidden>
          <span className={styles.history__note}>● 실측 ○ 추정</span>
          <div className={styles['history__axis-labels']}>
            <span>{shiftTime(data.base_time, -span)}</span>
            <span>지금 {data.base_time}</span>
            <span>{shiftTime(data.base_time, span)}</span>
          </div>
        </div>
      )}
      {hasEstimates && (
        <p className={styles.history__explanation}>
          ‘약’은 정류장 도착을 직접 확인하지 못해 당시 버스 위치나 도착 예정 정보로 계산한 시각이에요.
        </p>
      )}
    </section>
  );
}
