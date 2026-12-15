import { notifyNative } from 'utils/ts/nativeBridge';

// 여러 도메인의 웹뷰가 함께 쓰는 앱 명령. 한 도메인에서만 쓰는 명령은 그 도메인 폴더에 둔다

export function closeWebView(): boolean {
  return notifyNative('backButtonTapped');
}

const SYSTEM_BRIGHTNESS = -1;

/** 화면을 가장 밝게 한다. 브라우저에는 밝기를 바꾸는 API가 없어 앱 웹뷰에서만 동작한다. */
export function maximizeScreenBrightness(): boolean {
  return notifyNative('setScreenBrightness', 1);
}

export function restoreScreenBrightness(): boolean {
  return notifyNative('setScreenBrightness', SYSTEM_BRIGHTNESS);
}
