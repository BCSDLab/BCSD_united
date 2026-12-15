import type { APIResponse } from 'interfaces/APIResponse';

export interface UnibusLinkRequest {
  id: string;
  password: string;
}

export interface UnibusQrResponse extends APIResponse {
  /** QR에 그대로 담는 값. 통학버스 예약 서비스 화면의 QR과 같다. */
  value: string;
  /** 만료 시각(Unix 초). */
  expires_at: number;
}

export type UnibusEmptyResponse = APIResponse;
