import { useEffect, useState } from 'react';
import { cn } from '@bcsdlab/utils';

import type { DiningPlace } from 'api/dinings/entity';
import CloseIcon from 'assets/svg/cafeteria/soldout-report-close-icon.svg';
import { useCafeteriaParams } from 'components/cafeteria/hooks/useCafeteriaParams';
import useDinings from 'components/cafeteria/hooks/useDinings';
import { getSoldoutPlaces } from 'components/cafeteria/utils/filter';
import showMobileToast from 'components/feedback/Toast/showMobileToast';
import { SOLDOUT_REPORT_PLACES } from 'static/cafeteria';
import useLogger from 'utils/hooks/analytics/useLogger';
import { useBodyScrollLock } from 'utils/hooks/ui/useBodyScrollLock';
import { useOutsideClick } from 'utils/hooks/ui/useOutsideClick';
import useUploadFile from 'utils/hooks/uploadFile/useUploadFile';
import useUiText from 'utils/language/useUiText';

import PhotoCapture from './components/PhotoCapture';
import useCreateSoldoutReport from './hooks/useCreateSoldoutReport';
import styles from './SoldoutReportModal.module.css';

interface SoldoutReportModalProps {
  initialPlace?: DiningPlace;
  variantLabel: string;
  onClose: () => void;
}

export default function SoldoutReportModal({ initialPlace, variantLabel, onClose }: SoldoutReportModalProps) {
  const t = useUiText();
  const logger = useLogger();
  const { date, diningType } = useCafeteriaParams();
  const { dinings } = useDinings(date.current());
  const soldoutPlaces = getSoldoutPlaces(dinings, diningType);
  const availablePlaces = SOLDOUT_REPORT_PLACES.filter((place) => !soldoutPlaces.includes(place));
  const [selectedPlace, setSelectedPlace] = useState<DiningPlace | null>(
    initialPlace && !soldoutPlaces.includes(initialPlace) ? initialPlace : (availablePlaces[0] ?? null),
  );
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [photoPreviewUrl, setPhotoPreviewUrl] = useState<string | null>(null);
  const { uploadFile, isPending: isUploading } = useUploadFile({
    errorMessage: t('dining__main__report_photo_upload_failed__error'),
  });
  const { mutate: createSoldoutReport, isPending: isSubmitting } = useCreateSoldoutReport();

  useBodyScrollLock();

  useEffect(
    () => () => {
      if (photoPreviewUrl) URL.revokeObjectURL(photoPreviewUrl);
    },
    [photoPreviewUrl],
  );

  const handlePlaceSelect = (place: DiningPlace) => {
    if (variantLabel === 'A안') {
      logger.actionEventClick({
        event_name: 'DA1',
        screen_view: 'cafeteria',
        event_category: 'select',
        event_label: 'cafeteria__dining__soldout__select',
        value: `A안_${place}`,
      });
    }
    setSelectedPlace(place);
  };

  const handlePhotoCapture = (file: File) => {
    logger.actionEventClick({
      event_name: 'DA1',
      screen_view: 'cafeteria',
      event_label: 'cafeteria__dining__soldout__photo',
      value: `${variantLabel}_${selectedPlace ?? ''}`,
    });

    if (photoPreviewUrl) URL.revokeObjectURL(photoPreviewUrl);
    setPhotoFile(file);
    setPhotoPreviewUrl(URL.createObjectURL(file));
  };

  const canSubmit = !!selectedPlace && !!photoFile;
  const isProcessing = isUploading || isSubmitting;

  const handleSubmit = async () => {
    if (!canSubmit || !selectedPlace || !photoFile || isProcessing) return;

    const targetDining = dinings.find((dining) => dining.place === selectedPlace && dining.type === diningType);
    if (!targetDining) {
      showMobileToast('error', t('dining__main__report_dining_not_found__error'));

      return;
    }

    logger.actionEventClick({
      event_name: 'DA1',
      screen_view: 'cafeteria',
      event_category: 'submit',
      event_label: 'cafeteria__dining__soldout__submit',
      value: `${variantLabel}_${selectedPlace}`,
    });

    let imageUrl: string;
    try {
      const uploaded = await uploadFile({ domain: 'coop', file: photoFile });
      imageUrl = uploaded.file_url;
    } catch {
      return;
    }
    createSoldoutReport(
      { diningId: targetDining.id, imageUrl },
      {
        onSuccess: () => {
          showMobileToast(
            'success',
            t('dining__main__report_submitted__toast', {
              corner_name: targetDining.display_place ?? selectedPlace,
            }),
          );
          onClose();
        },
      },
    );
  };

  const handleClose = () => {
    logger.actionEventClick({
      event_name: 'DA1',
      screen_view: 'cafeteria',
      event_label: 'cafeteria__dining__soldout__exit',
      value: selectedPlace ? `${variantLabel}_${selectedPlace}_이탈` : `${variantLabel}_이탈`,
    });
    onClose();
  };

  const { backgroundRef } = useOutsideClick({ onOutsideClick: handleClose });

  return (
    <div className={styles.background} ref={backgroundRef}>
      <div className={styles.container}>
        <div className={styles.container__header}>
          <span className={styles.container__title}>{t('dining__main__report_submission__title')}</span>
          <button
            type="button"
            className={styles.container__close}
            aria-label={t('dining__main__report_close__a11y')}
            onClick={handleClose}
          >
            <CloseIcon />
          </button>
        </div>

        <div className={styles.section}>
          <span className={styles.section__label}>{t('dining__main__report_course_selection__title')}</span>
          <div className={styles.chips}>
            {SOLDOUT_REPORT_PLACES.map((place) => {
              const isSoldout = soldoutPlaces.includes(place);
              const isLockedByVariant = variantLabel === 'B안' && place !== selectedPlace;

              return (
                <button
                  key={place}
                  type="button"
                  className={cn({
                    [styles.chip]: true,
                    [styles['chip--selected']]: place === selectedPlace,
                    [styles['chip--soldout']]: isSoldout || isLockedByVariant,
                  })}
                  disabled={isSoldout || isLockedByVariant}
                  onClick={() => handlePlaceSelect(place)}
                >
                  {dinings.find((dining) => dining.place === place)?.display_place ?? place}
                </button>
              );
            })}
          </div>
        </div>

        <div className={styles.section}>
          <span className={styles.section__label}>{t('dining__main__report_photo_capture__title')}</span>
          <div className={styles.photo}>
            <PhotoCapture previewUrl={photoPreviewUrl} onCapture={handlePhotoCapture} />
            <div className={styles.photo__guide}>
              <ul>
                <li>{t('dining__main__report_photo_counter_sign__description')}</li>
                <li>{t('dining__main__report_photo_tray_notice__description')}</li>
                <li>{t('dining__main__report_photo_sold_out__description')}</li>
                <li>{t('dining__main__report_photo_rejection__description')}</li>
                <li>{t('dining__main__report_photo_in_app_only__description')}</li>
              </ul>
            </div>
          </div>
        </div>

        <button
          type="button"
          className={cn({
            [styles.submit]: true,
            [styles['submit--active']]: canSubmit,
          })}
          disabled={!canSubmit || isProcessing}
          onClick={handleSubmit}
        >
          {t('dining__main__report_submit_confirm__button')}
        </button>
      </div>
    </div>
  );
}
