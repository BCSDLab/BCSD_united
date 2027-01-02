import { useEffect, useRef, useState } from 'react';

interface CountdownTimerOptions {
  duration: number;
  onExpire?: () => void;
}

function useCountdownTimer({ duration, onExpire }: CountdownTimerOptions) {
  const [isRunning, setIsRunning] = useState(false);
  const [secondsLeft, setSecondsLeft] = useState<number>(0);
  const [runId, setRunId] = useState<number>(0);
  const intervalRef = useRef<NodeJS.Timeout | null>(null);
  const endTimeRef = useRef<number>(0);
  const onExpireRef = useRef(onExpire);

  const start = () => {
    if (duration <= 0) return;
    clearInterval(intervalRef.current!);
    endTimeRef.current = Date.now() + duration * 1000;
    setSecondsLeft(duration);
    setIsRunning(true);
    setRunId((prev) => prev + 1);
  };

  const stop = () => {
    clearInterval(intervalRef.current!);
    setIsRunning(false);
    setSecondsLeft(0);
  };

  useEffect(() => {
    onExpireRef.current = onExpire;
  }, [onExpire]);

  useEffect(() => {
    if (!isRunning) return;

    intervalRef.current = setInterval(() => {
      const nextSeconds = Math.max(0, Math.ceil((endTimeRef.current - Date.now()) / 1000));
      setSecondsLeft(nextSeconds);

      if (nextSeconds <= 0) {
        clearInterval(intervalRef.current!);
        setIsRunning(false);
        onExpireRef.current?.();
      }
    }, 1000);

    return () => clearInterval(intervalRef.current!);
  }, [isRunning, runId]);

  return {
    isRunning,
    secondsLeft,
    start,
    stop,
  };
}

export default useCountdownTimer;
