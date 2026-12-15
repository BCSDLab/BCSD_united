import APIClient from 'utils/ts/apiClient';

import { LinkUnibus, UnibusQr, UnlinkUnibus } from './APIDetail';

export const getUnibusQr = APIClient.of(UnibusQr);

export const putUnibusSession = APIClient.of(LinkUnibus);

export const deleteUnibusSession = APIClient.of(UnlinkUnibus);
