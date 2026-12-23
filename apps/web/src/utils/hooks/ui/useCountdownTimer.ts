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
  const remainingRef = useRef<number>(0);

  const start = () => {
    if (duration <= 0) return;
    clearInterval(intervalRef.current!);
    remainingRef.current = duration;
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
    if (!isRunning) return;

    intervalRef.current = setInterval(() => {
      const nextSeconds = Math.max(0, remainingRef.current - 1);
      remainingRef.current = nextSeconds;
      setSecondsLeft(nextSeconds);

      if (nextSeconds <= 0) {
        clearInterval(intervalRef.current!);
        setIsRunning(false);
        onExpire?.();
      }
    }, 1000);

    return () => clearInterval(intervalRef.current!);
  }, [isRunning, runId, onExpire]);

  return {
    isRunning,
    secondsLeft,
    start,
    stop,
  };
}

export default useCountdownTimer;
