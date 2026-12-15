import { type APIRequest, HTTP_METHOD } from 'interfaces/APIRequest';

import type { UnibusEmptyResponse, UnibusLinkRequest, UnibusQrResponse } from './entity';

export class UnibusQr<R extends UnibusQrResponse> implements APIRequest<R> {
  method = HTTP_METHOD.GET;

  path = '/unibus/qrcode';

  response!: R;

  auth = true;
}

export class LinkUnibus<R extends UnibusEmptyResponse> implements APIRequest<R> {
  method = HTTP_METHOD.PUT;

  path = '/unibus/session';

  response!: R;

  auth = true;

  constructor(public data: UnibusLinkRequest) {}
}

export class UnlinkUnibus<R extends UnibusEmptyResponse> implements APIRequest<R> {
  method = HTTP_METHOD.DELETE;

  path = '/unibus/session';

  response!: R;

  auth = true;
}
