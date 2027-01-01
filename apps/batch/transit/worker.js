import { WorkflowEntrypoint } from 'cloudflare:workers';
import { NonRetryableError } from 'cloudflare:workflows';
import { collectCityBuses } from '../src/city-bus.js';

/** @extends {WorkflowEntrypoint<CityBusEnv, {commit?: boolean}>} */
export class CityTimetable extends WorkflowEntrypoint {
  /** @param {import('cloudflare:workers').WorkflowEvent<{commit?:boolean}>} event @param {import('cloudflare:workers').WorkflowStep} step */
  async run(event, step) {
    const publish = this.env.PUBLISH_TIMETABLE === 'true';
    if (publish && !event.schedule && event.payload?.commit !== true) {
      throw new NonRetryableError('Manual publication requires explicit commit');
    }
    const observedAt = event.schedule?.scheduledTime ?? event.timestamp.getTime();
    const routes = await step.do(
      'collect-cheonan-bis',
      {
        retries: { limit: 2, delay: '1 minute', backoff: 'exponential' },
        timeout: '45 seconds',
      },
      () => collectCityBuses(observedAt),
    );
    if (!publish) return routes;
    await step.do('publish-complete-timetable', async () => {
      if (!this.env.BATCH_KV || Date.now() - observedAt > 30 * 60_000)
        throw new NonRetryableError('Missing KV or stale timetable');
      await this.env.BATCH_KV.put('koin:bus:city:v2', JSON.stringify(routes), { expirationTtl: 36 * 3600 });
    });
    return routes.map(({ busNumber, direction, updatedAt, records }) => ({
      busNumber,
      direction,
      updatedAt,
      counts: records.map((day) => day.departInfo.length),
    }));
  }
}
