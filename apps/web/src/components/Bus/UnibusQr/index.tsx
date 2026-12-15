import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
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
        // 유니버스 계정이다. KOIN 계정을 채워 넣거나 KOIN 계정 위에 덮어 저장하지 않게 한다.
        autoComplete="off"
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
        autoComplete="off"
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

interface QrCodeProps {
  value: string;
  expired: boolean;
  fetching: boolean;
  onRetry: () => void;
  className: string;
}

/** QR을 그린다. 만료된 QR은 단말기에 보여 주면 안 되므로 그리지 않고 새 QR을 받는 상태를 알린다. */
function QrCode({ value, expired, fetching, onRetry, className }: QrCodeProps) {
  if (!expired) {
    return <QRCodeSVG className={className} value={value} level="H" marginSize={4} title="통학버스 탑승 QR" />;
  }

  return (
    <div className={`${className} ${styles.expired}`} role="status">
      <p className={styles.expired__message}>{fetching ? '새 QR을 받는 중이에요' : 'QR이 만료됐어요'}</p>
      {!fetching && (
        <Button kind="primary-outline" size="m" onClick={onRetry}>
          새 QR 받기
        </Button>
      )}
    </div>
  );
}

interface LandscapeQrProps {
  code: ReactNode;
  /** 만료됐으면 null. */
  remainingText: string | null;
  expiresAt: string;
  onClose: () => void;
}

function LandscapeQr({ code, remainingText, expiresAt, onClose }: LandscapeQrProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);

  // 모달로 열면 브라우저가 포커스를 대화상자 안으로 옮기고 뒤 화면을 비활성화한다. 닫으면 연 버튼으로 포커스가 돌아가고 Esc로도 닫힌다.
  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);

  return (
    <dialog ref={dialogRef} className={styles.landscape} aria-label="가로로 보는 탑승 QR" onClose={onClose}>
      <div className={styles.landscape__stage}>
        {code}
        <div className={styles.landscape__side}>
          <p className={styles.landscape__remaining}>{remainingText ?? '만료됨'}</p>
          {remainingText !== null && <p className={styles.landscape__expire}>{expiresAt}까지 사용할 수 있어요</p>}
          <Button kind="primary-outline" size="l" onClick={() => dialogRef.current?.close()}>
            세로로 보기
          </Button>
        </div>
      </div>
    </dialog>
  );
}

const EXPIRED_RETRY_MS = 5000;

export default function UnibusQr() {
  const queryClient = useQueryClient();
  const qr = useQuery(unibusQueries.qr());
  const unlink = useMutation(unibusMutations.unlink(queryClient));
  const [landscape, setLandscape] = useState(false);
  const remaining = useRemainingSeconds(qr.data?.expires_at);
  const expired = remaining !== null && remaining <= 0;
  const { refetch } = qr;
  useBrightScreen(qr.isSuccess && !expired);

  // 통학버스 예약 서비스 화면처럼 만료 1초 전에 새 QR을 받는다.
  useEffect(() => {
    if (remaining === 1) refetch({ cancelRefetch: false });
  }, [remaining, refetch]);

  // 새 QR을 받지 못했거나 같은 만료 시각이 다시 온 경우, 만료된 동안에는 계속 다시 받는다.
  useEffect(() => {
    if (!expired) return undefined;
    refetch({ cancelRefetch: false });
    const timer = setInterval(() => refetch({ cancelRefetch: false }), EXPIRED_RETRY_MS);

    return () => clearInterval(timer);
  }, [expired, refetch]);

  if (qr.isPending) {
    return (
      <div className={styles.state}>
        <LoadingSpinner size="40px" />
      </div>
    );
  }

  // 받아 둔 QR이 있으면 갱신 실패는 만료 안내에서 다시 시도한다. 연결이 끊겼을 때만 연결 화면으로 돌아간다.
  if (qr.isError && isUnibusNotLinked(qr.error)) return <LinkForm />;

  if (!qr.data) {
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
  const remainingText = expired ? null : formatRemaining(remaining ?? 0);
  const code = (className: string) => (
    <QrCode
      className={className}
      value={qr.data.value}
      expired={expired}
      fetching={qr.isFetching}
      onRetry={() => refetch()}
    />
  );

  return (
    <section className={styles.qr} aria-labelledby="unibus-qr-title">
      <h2 id="unibus-qr-title" className={styles.qr__title}>
        탑승 QR
      </h2>
      <p className={styles.qr__description}>버스 단말기에 QR을 보여 주세요.</p>
      <div className={styles.qr__card}>{code(styles.qr__code)}</div>
      <p className={styles.qr__expire}>
        {remainingText === null ? (
          '새 QR이 필요해요'
        ) : (
          <>
            <strong>{remainingText}</strong> 남음 · {expiresAt}까지
          </>
        )}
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
        <LandscapeQr
          code={code(styles.landscape__code)}
          remainingText={remainingText}
          expiresAt={expiresAt}
          onClose={() => setLandscape(false)}
        />
      )}
    </section>
  );
}
