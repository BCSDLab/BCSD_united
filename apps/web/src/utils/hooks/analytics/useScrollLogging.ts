import { useEffect, useRef } from 'react';

import useMediaQuery from 'utils/hooks/layout/useMediaQuery';

/** 사용자가 문서를 `targetPercent` 지점까지 스크롤하면 `resetKey`마다 한 번 `loggingFunc`를 부른다. */
export const useScrollLogging = (loggingFunc: () => void, { targetPercent = 0.7, resetKey = '' } = {}) => {
  const loggedRef = useRef(false);
  const isMobile = useMediaQuery();

  useEffect(() => {
    loggedRef.current = false;
  }, [resetKey]);

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;

    const onScroll = () => {
      if (loggedRef.current) return;

      const docHeight = document.body.scrollHeight - window.innerHeight;
      if (docHeight <= 0) return;

      if (window.scrollY >= docHeight * targetPercent) {
        loggingFunc();
        loggedRef.current = true;
      }
    };

    window.addEventListener('scroll', onScroll);

    return () => {
      window.removeEventListener('scroll', onScroll);
    };
  }, [loggingFunc, targetPercent, isMobile]);
};
