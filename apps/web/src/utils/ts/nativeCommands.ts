import { notifyNative } from 'utils/ts/nativeBridge';

const SYSTEM_BRIGHTNESS = -1;

/** 화면을 가장 밝게 한다. 브라우저에는 밝기를 바꾸는 API가 없어 앱 웹뷰에서만 동작한다. */
export function maximizeScreenBrightness(): boolean {
  return notifyNative('setScreenBrightness', 1);
}

export function restoreScreenBrightness(): boolean {
  return notifyNative('setScreenBrightness', SYSTEM_BRIGHTNESS);
}
