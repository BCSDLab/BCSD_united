import { createFileRoute } from '@tanstack/react-router';

import UnibusQr from 'components/Bus/UnibusQr';
import Layout from 'components/layout';
import MobilePageHeader from 'components/layout/MobilePageHeader';

function RouteComponent() {
  return (
    <Layout mobileHeader="page">
      <MobilePageHeader title="통학버스 QR" />
      <UnibusQr />
    </Layout>
  );
}

export const Route = createFileRoute('/bus/qr/')({
  // 탑승 QR은 KOIN 계정에 연결해 둔 통학버스 예약 계정으로 받는다.
  staticData: { requireAuth: true },
  component: RouteComponent,
});
