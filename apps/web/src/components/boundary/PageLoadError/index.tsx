import { type ErrorComponentProps, useRouter } from '@tanstack/react-router';

import Layout from 'components/layout';
import Button from 'components/ui/Button';
import { isAssetLoadError } from 'utils/routing/assetError';

export default function PageLoadError({ error, reset }: ErrorComponentProps) {
  const router = useRouter();
  const retry = () => {
    // 강제 이동으로 입력 중인 내용을 잃지 않도록 사용자가 재시도한 경우에만 문서를 교체한다.
    if (isAssetLoadError(error, window.location.origin)) {
      window.location.reload();

      return;
    }
    reset();
    void router.invalidate();
  };

  return (
    <Layout>
      <main>
        <h1>
          <span role="alert">페이지를 불러오지 못했습니다.</span>
        </h1>
        <Button kind="primary-outline" size="m" onClick={retry}>
          다시 시도
        </Button>
      </main>
    </Layout>
  );
}
