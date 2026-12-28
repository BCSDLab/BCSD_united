import { useRef } from 'react';

import CameraAddIcon from 'assets/svg/cafeteria/soldout-report-camera-icon.svg';
import useUiText from 'utils/language/useUiText';

import styles from './PhotoCapture.module.css';

interface PhotoCaptureProps {
  previewUrl: string | null;
  onCapture: (file: File) => void;
}

export default function PhotoCapture({ previewUrl, onCapture }: PhotoCaptureProps) {
  const t = useUiText();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleBoxClick = () => {
    fileInputRef.current?.click();
  };

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    onCapture(file);
    e.target.value = '';
  };

  return (
    <>
      <button
        type="button"
        className={styles['camera-box']}
        aria-label={t('dining__main__report_photo_capture__a11y')}
        onClick={handleBoxClick}
      >
        {previewUrl ? (
          <img
            src={previewUrl}
            alt={t('dining__main__report_photo_preview__a11y')}
            className={styles['preview-image']}
          />
        ) : (
          <>
            <CameraAddIcon />
            <span className={styles['camera-text']}>{t('dining__main__report_photo_capture__button')}</span>
          </>
        )}
      </button>
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        className={styles['file-input']}
        onChange={handleChange}
      />
    </>
  );
}
