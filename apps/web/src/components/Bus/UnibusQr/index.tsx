import { useEffect, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import dayjs from 'dayjs';
import { QRCodeSVG } from 'qrcode.react';

import { isUnibusNotLinked, unibusMutations, unibusQueries } from 'api/unibus/queries';
import LoadingSpinner from 'components/feedback/LoadingSpinner';
import Button from 'components/ui/Button';
import TextField from 'components/ui/TextField';
import { isKoinError } from 'interfaces/APIError';
import { maximizeScreenBrightness, restoreScreenBrightness } from 'utils/ts/nativeCommands';

import styles from './UnibusQr.module.scss';

const formatRemaining = (seconds: number) => {
  const minutes = Math.floor(seconds / 60);

  return minutes > 0 ? `${minutes}분 ${seconds % 60}초` : `${seconds}초`;
};

/** 만료까지 남은 초. 1초마다 다시 계산한다. */
function useRemainingSeconds(expiresAt: number | undefined) {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (expiresAt === undefined) return undefined;
    const timer = setInterval(() => setNow(Date.now()), 1000);

    return () => clearInterval(timer);
  }, [expiresAt]);

  return expiresAt === undefined ? null : Math.max(0, Math.ceil(expiresAt - now / 1000));
}

/**
 * QR을 보여 주는 동안 단말기가 읽기 쉽게 화면을 유지한다.
 * - 앱 웹뷰: 화면을 가장 밝게 하고, 벗어나면 시스템 밝기로 되돌린다.
 * - 브라우저: 밝기는 바꿀 수 없어 화면이 꺼지지 않게만 한다(Screen Wake Lock).
 */
function useBrightScreen(active: boolean) {
  useEffect(() => {
    if (!active) return undefined;
    maximizeScreenBrightness();
    let sentinel: WakeLockSentinel | undefined;
    let ended = false;
    const keepAwake = () => {
      // 절전 모드 등으로 거절되면 화면 유지 없이 그대로 보여 준다.
      navigator.wakeLock?.request('screen').then(
        (lock) => {
          if (ended) lock.release();
          else sentinel = lock;
        },
        () => undefined,
      );
    };
    // 탭이 가려지면 브라우저가 잠금을 풀기 때문에 다시 보일 때 새로 잡는다.
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') keepAwake();
    };
    keepAwake();
    document.addEventListener('visibilitychange', onVisibilityChange);

    return () => {
      ended = true;
      document.removeEventListener('visibilitychange', onVisibilityChange);
      sentinel?.release();
      restoreScreenBrightness();
    };
  }, [active]);
}

function LinkForm() {
  const queryClient = useQueryClient();
  const [id, setId] = useState('');
  const [password, setPassword] = useState('');
  const link = useMutation(unibusMutations.link(queryClient));

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!id.trim() || !password || link.isPending) return;
    link.mutate({ id: id.trim(), password });
  };

  // 계정이 틀렸을 때는 통학버스 예약 서비스의 안내 문구를 그대로 보여 준다.
  let failure: string | undefined;
  if (link.isError) {
    failure =
      isKoinError(link.error) && link.error.code === 'UNIBUS_LOGIN_FAILED'
        ? link.error.message
        : '통학버스 예약 서비스에 연결하지 못했어요. 잠시 후 다시 시도해 주세요.';
  }

  return (
    <form className={styles.link} onSubmit={submit}>
      <h2 className={styles.link__title}>통학버스 예약 계정 연결</h2>
      <p className={styles.link__description}>
        통학버스 예약 서비스(koreatech.unibus.kr)의 아이디와 비밀번호로 한 번 연결하면 탑승 QR을 바로 볼 수 있어요.
      </p>
      <TextField
        variant="underline"
        title="아이디"
        value={id}
        onChange={(event) => setId(event.target.value)}
        autoComplete="username"
        autoCapitalize="none"
        maxLength={100}
        required
      />
      <TextField
        variant="underline"
        title="비밀번호"
        type="password"
        value={password}
        onChange={(event) => setPassword(event.target.value)}
        autoComplete="current-password"
        maxLength={100}
        state={failure ? 'error' : 'default'}
        feedback={failure}
        required
      />
      <Button
        kind="primary-filled"
        size="l"
        type="submit"
        fullWidth
        state={!id.trim() || !password || link.isPending ? 'disabled' : 'default'}
      >
        {link.isPending ? '연결하는 중' : '연결하기'}
      </Button>
      <p className={styles.link__notice}>비밀번호는 연결할 때만 쓰고 저장하지 않아요.</p>
    </form>
  );
}

export default function UnibusQr() {
  const queryClient = useQueryClient();
  const qr = useQuery(unibusQueries.qr());
  const unlink = useMutation(unibusMutations.unlink(queryClient));
  const [landscape, setLandscape] = useState(false);
  const remaining = useRemainingSeconds(qr.data?.expires_at);
  const { refetch } = qr;
  useBrightScreen(qr.isSuccess);

  // 만료되면 새 QR을 받는다. 통학버스 예약 서비스 화면도 만료 1초 전에 다시 받는다.
  useEffect(() => {
    if (remaining !== null && remaining <= 1) refetch({ cancelRefetch: false });
  }, [remaining, refetch]);

  useEffect(() => {
    if (!landscape) return undefined;
    const close = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setLandscape(false);
    };
    window.addEventListener('keydown', close);

    return () => window.removeEventListener('keydown', close);
  }, [landscape]);

  if (qr.isPending) {
    return (
      <div className={styles.state}>
        <LoadingSpinner size="40px" />
      </div>
    );
  }

  if (qr.isError) {
    if (isUnibusNotLinked(qr.error)) return <LinkForm />;

    return (
      <div className={styles.state}>
        <p className={styles.state__message}>지금은 탑승 QR을 불러올 수 없어요.</p>
        <Button kind="primary-outline" size="m" onClick={() => refetch()}>
          다시 시도
        </Button>
      </div>
    );
  }

  const expiresAt = dayjs.unix(qr.data.expires_at).format('HH:mm:ss');
  const remainingText = formatRemaining(remaining ?? 0);

  return (
    <section className={styles.qr} aria-labelledby="unibus-qr-title">
      <h2 id="unibus-qr-title" className={styles.qr__title}>
        탑승 QR
      </h2>
      <p className={styles.qr__description}>버스 단말기에 QR을 보여 주세요.</p>
      <div className={styles.qr__card}>
        <QRCodeSVG
          className={styles.qr__code}
          value={qr.data.value}
          level="H"
          marginSize={4}
          title="통학버스 탑승 QR"
        />
      </div>
      <p className={styles.qr__expire} aria-live="off">
        <strong>{remainingText}</strong> 남음 · {expiresAt}까지
      </p>
      <div className={styles.qr__actions}>
        <Button kind="primary-filled" size="l" fullWidth onClick={() => setLandscape(true)}>
          가로로 보기
        </Button>
        <Button
          kind="primary-outline"
          size="l"
          fullWidth
          state={qr.isFetching ? 'disabled' : 'default'}
          onClick={() => refetch()}
        >
          새로고침
        </Button>
      </div>
      <button type="button" className={styles.qr__unlink} disabled={unlink.isPending} onClick={() => unlink.mutate()}>
        계정 연결 해제
      </button>

      {landscape && (
        <div className={styles.landscape} role="dialog" aria-modal="true" aria-label="가로로 보는 탑승 QR">
          <div className={styles.landscape__stage}>
            <QRCodeSVG
              className={styles.landscape__code}
              value={qr.data.value}
              level="H"
              marginSize={4}
              title="통학버스 탑승 QR"
            />
            <div className={styles.landscape__side}>
              <p className={styles.landscape__remaining}>{remainingText}</p>
              <p className={styles.landscape__expire}>{expiresAt}까지 사용할 수 있어요</p>
              <Button kind="primary-outline" size="l" onClick={() => setLandscape(false)}>
                세로로 보기
              </Button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
