import { captureError } from '@koin/telemetry/runtime';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useRouter } from '@tanstack/react-router';

import { articleMutations } from 'api/articles/mutations';
import { isKoinError } from 'interfaces/APIError';
import ROUTES from 'static/routes';
import showToast from 'utils/ts/showToast';

const useDeleteLostItemChatroom = (successHref = ROUTES.LostItemChat()) => {
  const queryClient = useQueryClient();
  const router = useRouter();
  const mutation = articleMutations.blockLostItemChatroom(queryClient);

  const { mutate } = useMutation({
    ...mutation,
    onSuccess: async (...args) => {
      await mutation.onSuccess?.(...args);
      showToast('success', '채팅방이 차단되었습니다.');
      router.navigate({ href: successHref });
    },
    onError: (e) => {
      if (isKoinError(e)) {
        showToast('error', e.message);
      } else captureError(e);
    },
  });

  return { mutate };
};

export default useDeleteLostItemChatroom;
