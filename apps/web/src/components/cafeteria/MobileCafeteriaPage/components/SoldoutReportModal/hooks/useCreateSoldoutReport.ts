import { captureError } from '@koin/telemetry/runtime';
import { useMutation } from '@tanstack/react-query';

import { cafeteriaMutations } from 'api/cafeteria/mutations';
import showMobileToast from 'components/feedback/Toast/showMobileToast';
import { isKoinError } from 'interfaces/APIError';
import useUiText from 'utils/language/useUiText';

const useCreateSoldoutReport = () => {
  const t = useUiText();
  const mutation = cafeteriaMutations.createSoldoutReport();

  const { mutate, isPending } = useMutation({
    ...mutation,
    onError: (error) => {
      if (isKoinError(error)) {
        showMobileToast('error', error.message || t('dining__main__report_submit_failed__error'));
      } else {
        captureError(error);
        showMobileToast('error', t('dining__main__report_submit_failed__error'));
      }
    },
  });

  return { mutate, isPending };
};

export default useCreateSoldoutReport;
