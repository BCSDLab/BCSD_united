import { captureError } from '@koin/telemetry/runtime';
import { useMutation, useQueryClient } from '@tanstack/react-query';

import { agreeGraduationCredits } from 'api/graduationCalculator';
import { graduationCalculatorQueryKeys } from 'api/graduationCalculator/queries';
import { isHttpError, isKoinError } from 'interfaces/APIError';

export default function useAgreeGraduationCreidts() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: () => agreeGraduationCredits(),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: graduationCalculatorQueryKeys.all }),
    onError: (error) => {
      if (!isHttpError(error) && !isKoinError(error)) captureError(error);
    },
  });
}
