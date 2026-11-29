import { useCallback, useEffect, useRef, useState } from 'react';
import { cn } from '@bcsdlab/utils';
import type { Swiper as SwiperInstance } from 'swiper';
import { Swiper, SwiperSlide } from 'swiper/react';

import ChevronRightIcon from 'assets/svg/Team/chevron-right-icon.svg';
import PhotoCloseIcon from 'assets/svg/Team/x-icon.svg';
import useMediaQuery from 'utils/hooks/layout/useMediaQuery';
import useArrowKeyNavigation from 'utils/hooks/ui/useArrowKeyNavigation';
import { useBodyScrollLock } from 'utils/hooks/ui/useBodyScrollLock';
import { useEscapeKeyDown } from 'utils/hooks/ui/useEscapeKeyDown';
import { useOutsideClick } from 'utils/hooks/ui/useOutsideClick';
import { createTouchHandlers } from 'utils/ts/touchHandler';

import 'swiper/css';
import styles from './ImageModal.module.scss';

export interface ImageModalProps {
  imageList: string[];
  imageIndex: number;
  imageAlt?: string;
  imageTitle?: string;
  imageDescription?: string;
  dialogLabel?: string;
  imageSize?: 'default' | 'large';
  mobileNavigation?: boolean;
  onClose: () => void;
  onArrowClick?: (direction: -1 | 1) => void;
  onCloseButtonClick?: () => void;
}

function ImageModal({
  imageList,
  imageIndex,
  imageAlt = '상점이미지',
  imageTitle,
  imageDescription,
  dialogLabel = '이미지 확대 보기',
  imageSize = 'default',
  mobileNavigation = false,
  onClose,
  onArrowClick,
  onCloseButtonClick,
}: ImageModalProps) {
  const isMobile = useMediaQuery();
  const isMobileNavigation = mobileNavigation && isMobile;
  const isDesktopGallery = imageSize === 'large' && !isMobile;
  const isRoomGallery = isMobileNavigation || isDesktopGallery;
  const [selectedIndex, setSelectedIndex] = useState(imageIndex);
  const [scale, setScale] = useState(1);
  const [translate, setTranslate] = useState({ x: 0, y: 0 });
  const startDistanceRef = useRef(0);
  const startTranslateRef = useRef({ x: 0, y: 0 });
  const startTouchRef = useRef<{ x: number; y: number } | null>(null);
  const imageRef = useRef<HTMLImageElement>(null);
  const swiperRef = useRef<SwiperInstance | null>(null);
  const mobileContainerRef = useRef<HTMLDivElement | null>(null);

  const navigateImage = useCallback(
    (move: number) => {
      if (isMobileNavigation && scale !== 1) return;
      const swiper = swiperRef.current;
      if (isRoomGallery && swiper) {
        swiper.slideTo(Math.max(0, Math.min(swiper.activeIndex + move, imageList.length - 1)));

        return;
      }
      setSelectedIndex((prevIndex) => {
        const newIndex = prevIndex + move;

        return Math.max(0, Math.min(newIndex, imageList.length - 1));
      });
    },
    [imageList.length, scale, isMobileNavigation, isRoomGallery],
  );

  const handleArrowClick = (direction: -1 | 1) => {
    navigateImage(direction);
    onArrowClick?.(direction);
  };

  const handleCloseClick = () => {
    onCloseButtonClick?.();
    onClose();
  };

  const { backgroundRef } = useOutsideClick({ onOutsideClick: onClose });
  useEscapeKeyDown({ onEscape: onClose });
  useBodyScrollLock();

  useArrowKeyNavigation({ navigateImage });

  useEffect(() => {
    const imageEl = isMobileNavigation ? mobileContainerRef.current : imageRef.current;
    if (!imageEl) return () => {};

    const { handleTouchStart, handleTouchMove, handleTouchEnd } = createTouchHandlers({
      scale,
      setScale,
      translate,
      setTranslate,
      startDistanceRef,
      startTranslateRef,
      startTouchRef,
    });

    imageEl.addEventListener('touchstart', handleTouchStart, { passive: false });
    imageEl.addEventListener('touchmove', handleTouchMove, { passive: false });
    imageEl.addEventListener('touchend', handleTouchEnd);

    return () => {
      imageEl.removeEventListener('touchstart', handleTouchStart);
      imageEl.removeEventListener('touchmove', handleTouchMove);
      imageEl.removeEventListener('touchend', handleTouchEnd);
    };
  }, [scale, translate, isMobileNavigation, isDesktopGallery, selectedIndex]);

  const renderImage = (src: string, isSelected = true) => (
    // 이미지마다 크기가 다르고 핀치 줌이 DOM ref를 직접 사용한다.
    <img
      ref={isSelected ? imageRef : undefined}
      className={cn({
        [styles.image]: true,
        [styles['image--large']]: imageSize === 'large',
        [styles['desktop-gallery__image']]: isDesktopGallery,
      })}
      src={src}
      alt={imageAlt}
      draggable={isMobileNavigation ? false : undefined}
      onLoad={isDesktopGallery ? () => swiperRef.current?.updateAutoHeight() : undefined}
      style={{
        transform: `translate(${translate.x}px, ${translate.y}px) scale(${scale})`,
      }}
    />
  );

  const image = isRoomGallery ? (
    <Swiper
      className={styles.slides}
      initialSlide={selectedIndex}
      autoHeight={!isMobileNavigation}
      allowTouchMove={isMobileNavigation && scale === 1}
      touchEventsTarget="container"
      focusableElements="input, select, option, textarea, video, label"
      onSwiper={(swiper) => {
        swiperRef.current = swiper;
      }}
      onSlideChange={({ activeIndex }) => setSelectedIndex(activeIndex)}
      onClick={(swiper, event) => {
        if (isMobileNavigation && event.target === swiper.slides[swiper.activeIndex]) onClose();
      }}
    >
      {imageList.map((src, index) => (
        <SwiperSlide
          // eslint-disable-next-line react/no-array-index-key -- 같은 URL의 사진도 각 순서의 슬라이드로 구분한다.
          key={index}
          aria-hidden={index !== selectedIndex}
          onMouseDown={(event) => {
            if (!isMobileNavigation && event.target === event.currentTarget) onClose();
          }}
        >
          {isMobileNavigation ? (
            <div className={styles['mobile-gallery__photo']}>
              {renderImage(src, index === selectedIndex)}
              {index === selectedIndex && scale === 1 && imageList.length > 1 && (
                <>
                  <button
                    type="button"
                    className={`${styles['mobile-gallery__tap']} ${styles['mobile-gallery__tap--previous']}`}
                    aria-label="이전 건물 사진"
                    aria-disabled={selectedIndex === 0}
                    onClick={() => navigateImage(-1)}
                  />
                  <button
                    type="button"
                    className={`${styles['mobile-gallery__tap']} ${styles['mobile-gallery__tap--next']}`}
                    aria-label="다음 건물 사진"
                    aria-disabled={selectedIndex === imageList.length - 1}
                    onClick={() => navigateImage(1)}
                  />
                </>
              )}
            </div>
          ) : (
            renderImage(src, index === selectedIndex)
          )}
        </SwiperSlide>
      ))}
    </Swiper>
  ) : (
    renderImage(imageList[selectedIndex])
  );

  return (
    <div
      className={cn({
        [styles.background]: true,
        [styles['background--desktop-gallery']]: isDesktopGallery,
      })}
      ref={backgroundRef}
      role={isMobileNavigation || isDesktopGallery ? 'dialog' : undefined}
      aria-modal={isMobileNavigation || isDesktopGallery ? true : undefined}
      aria-label={isMobileNavigation || isDesktopGallery ? dialogLabel : undefined}
    >
      {!isMobileNavigation && !isDesktopGallery && selectedIndex !== 0 && (
        <button
          type="button"
          aria-label="이전 이미지"
          className={cn({
            [styles['arrow-button']]: true,
            [styles['arrow-button--prev']]: true,
          })}
          onClick={() => handleArrowClick(-1)}
        />
      )}
      {!isMobileNavigation && !isDesktopGallery && selectedIndex !== imageList.length - 1 && (
        <button
          type="button"
          aria-label="다음 이미지"
          className={cn({
            [styles['arrow-button']]: true,
            [styles['arrow-button--next']]: true,
          })}
          onClick={() => handleArrowClick(1)}
        />
      )}
      {isDesktopGallery && (
        <>
          <div className={styles['desktop-header']}>
            <div className={styles['desktop-header__text']}>
              {imageTitle && <h2 className={styles['desktop-header__title']}>{imageTitle}</h2>}
              {imageDescription && <p className={styles['desktop-header__description']}>{imageDescription}</p>}
            </div>
            <button
              type="button"
              className={styles['desktop-header__close']}
              aria-label="이미지 닫기"
              onClick={handleCloseClick}
            >
              <PhotoCloseIcon width={40} height={40} aria-hidden />
            </button>
          </div>
          <div className={styles['desktop-gallery']}>
            <div className={styles['desktop-gallery__stage']}>
              {image}
              {imageList.length > 1 && (
                <>
                  <button
                    type="button"
                    className={styles['desktop-gallery__previous']}
                    aria-label="이전 이미지"
                    disabled={selectedIndex === 0}
                    onClick={() => handleArrowClick(-1)}
                  >
                    <ChevronRightIcon width={40} height={40} aria-hidden />
                  </button>
                  <button
                    type="button"
                    className={styles['desktop-gallery__next']}
                    aria-label="다음 이미지"
                    disabled={selectedIndex === imageList.length - 1}
                    onClick={() => handleArrowClick(1)}
                  >
                    <ChevronRightIcon width={40} height={40} aria-hidden />
                  </button>
                </>
              )}
            </div>
            {imageList.length > 1 && (
              <p className={styles['desktop-gallery__count']} aria-live="polite">
                {selectedIndex + 1} / {imageList.length}
              </p>
            )}
          </div>
        </>
      )}
      {isMobileNavigation && (
        <div ref={mobileContainerRef} className={styles['mobile-gallery']}>
          {image}
        </div>
      )}
      {!isDesktopGallery && !isMobileNavigation && image}
      {!isDesktopGallery && (
        <button className={styles.close} type="button" aria-label="이미지 닫기" onClick={handleCloseClick} />
      )}
    </div>
  );
}

export default ImageModal;
