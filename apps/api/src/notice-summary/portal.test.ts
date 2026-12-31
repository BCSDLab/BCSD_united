import assert from 'node:assert/strict';
import test from 'node:test';
import { isPortalBoard, portalPostNumber } from './portal';

const base = 'https://portal.koreatech.ac.kr/ctt/bb/bulletin';
const article = (b: number, p: number) => `${base}?b=${b}&ls=60&ln=1&dm=r&p=${p}`;

test('only confirmed anonymous Awoounri boards and their unambiguous HTTPS KOIN URLs map to post numbers', () => {
  for (const [koin, portal] of [
    [5, 14],
    [6, 15],
    [7, 16],
  ]) {
    assert.equal(isPortalBoard(koin), true);
    assert.equal(portalPostNumber(koin, article(portal, 37787)), 37787);
  }
  for (const board of [4, 8, 9, 12, 13, -1, 5.5]) {
    assert.equal(isPortalBoard(board), false);
    assert.equal(portalPostNumber(board, article(14, 37787)), null);
  }
  for (const invalid of [
    null,
    37787,
    'http://portal.koreatech.ac.kr/ctt/bb/bulletin?b=14&dm=r&p=37787',
    'https://portal.koreatech.ac.kr.evil.test/ctt/bb/bulletin?b=14&dm=r&p=37787',
    'https://user@portal.koreatech.ac.kr/ctt/bb/bulletin?b=14&dm=r&p=37787',
    ' https://portal.koreatech.ac.kr/ctt/bb/bulletin?b=14&dm=r&p=37787',
    'https://portal.koreatech.ac.kr/ctt/bb/../bb/bulletin?b=14&dm=r&p=37787',
    'https://portal.koreatech.ac.kr/ctt/bb/bulletin?b=15&dm=r&p=37787',
    `${base}?b=14&dm=m&p=37787`,
    `${base}?b=14&dm=r&p=0`,
    `${base}?b=14&dm=r&p=-1`,
    `${base}?b=14&dm=r&p=9007199254740992`,
    `${base}?b=14&b=14&dm=r&p=37787`,
    `${base}?b=14&dm=r&p=37787&p=37788`,
    `${base}?b=14&dm=r&p=37787&redirect=https://evil.test`,
    `${base}?b=14&dm=r&p=37787#fragment`,
    `${base}/other?b=14&dm=r&p=37787`,
  ])
    assert.equal(portalPostNumber(5, invalid), null, String(invalid));
});
