import { Rejected, requireSuccess } from './source.ts';

// These action IDs and article_id values are consumed by the existing KOIN approval bot.
const rules = [
  {
    action: 'bus',
    label: '버스',
    match:
      /^(?=.*(?:통학|셔틀).*?버스)(?=.*운행(?:계획)?\s*(?:안내|알림))(?=.*(?:20\d{2}학년도\s*[12]학기|(?:20\d{2}(?:학년도|년)?\s*)?(?:하계|동계)\s*(?:계절학기\s*[,·]?\s*)?방학(?:\s*기간)?))/,
  },
  {
    action: 'coop',
    label: '생협',
    match:
      /^(?=.*(?:생협|생활협동조합))(?=.*사업장\s*운영시간\s*안내)(?=.*(?:\d{2,4}(?:학년도)?\s*[-.]?\s*[12]학기|(?:하계|동계)\s*방학))/,
  },
  {
    action: 'lecture',
    label: '강의',
    match:
      /^(?:\[수강신청\]\s*20\d{2}학년도\s*[12]학기\s*(?:(?:정규|예비)\s*)?수강신청\s*안내|\[계절학기\]\s*20\d{2}학년도\s*(?:하계|동계)\s*계절학기\s*(?:\d+차\s*)?수강신청\s*안내)/,
  },
];

export type Alert = {
  action: string;
  body: {
    text: string;
    blocks: {
      type: string;
      text?: { type: string; text: string };
      elements?: {
        type: string;
        text: { type: string; text: string };
        style?: string;
        action_id: string;
        value: string;
      }[];
    }[];
  };
};

export function alertsFor(title: string, id: number): Alert[] {
  const link = `https://koreatech.in/articles/${id}`;
  const value = JSON.stringify({ article_id: id });
  return rules
    .filter(({ match }) => match.test(title))
    .map(({ action, label }) => {
      const text = `${label} 공지가 올라왔어요. <${link}|게시글 링크>\n업데이트 작업을 진행할까요?`;
      return {
        action,
        body: {
          text,
          blocks: [
            { type: 'section', text: { type: 'mrkdwn', text } },
            {
              type: 'actions',
              elements: [
                {
                  type: 'button',
                  text: { type: 'plain_text', text: '예' },
                  style: 'primary',
                  action_id: `${action}:detected`,
                  value,
                },
                {
                  type: 'button',
                  text: { type: 'plain_text', text: '아니요' },
                  action_id: `${action}:detected_ignore`,
                  value,
                },
              ],
            },
          ],
        },
      };
    });
}

export async function sendAlert(hook: string, body: Alert['body']): Promise<number> {
  if (!/^https:\/\/hooks\.slack\.com\/services\/[\w-]+\/[\w-]+\/[\w-]+$/.test(hook))
    throw new Rejected('Invalid approval webhook');
  let response: Response;
  try {
    response = await fetch(hook, {
      method: 'POST',
      redirect: 'manual',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    throw new Error('Approval delivery uncertain');
  }
  if (response.status === 429) {
    await response.body?.cancel();
    const after = response.headers.get('Retry-After') ?? '';
    if (!/^[1-9]\d{0,2}$/.test(after) || Number(after) > 300) throw new Rejected('Invalid approval retry interval');
    return Number(after);
  }
  await requireSuccess(response, 'approval');
  if ((await response.text()).trim() !== 'ok') throw new Rejected('Approval not acknowledged');
  return 0;
}
