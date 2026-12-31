import { WorkflowEntrypoint } from 'cloudflare:workers';
import { NonRetryableError } from 'cloudflare:workflows';
import { runBatch } from './collection.js';
import { Rejected } from './source.js';
import { serveContent } from './content.js';

/** @extends {WorkflowEntrypoint<Env, {commit?: boolean}>} */
export class PublicNotices extends WorkflowEntrypoint {
  /** @param {import('cloudflare:workers').WorkflowEvent<{commit?: boolean}>} event @param {import('cloudflare:workers').WorkflowStep} step */
  async run(event, step) {
    if (this.env.MODE !== 'shadow' && !event.schedule && event.payload?.commit !== true) {
      throw new NonRetryableError('Manual imports require explicit commit');
    }
    /** @type {import('./collection.js').Run} */
    const run = (name, work, retry = true) =>
      step.do(
        name,
        {
          retries: { limit: retry ? 2 : 0, delay: '5 seconds', backoff: 'exponential' },
          timeout: '3 minutes',
        },
        async () => {
          try {
            return await work();
          } catch (error) {
            if (error instanceof Rejected) throw new NonRetryableError(error.message);
            throw error;
          }
        },
      );
    return runBatch({
      env: this.env,
      run,
      sleep: (name, seconds) => step.sleep(name, `${seconds} seconds`),
      observedAt: event.schedule?.scheduledTime ?? event.timestamp.getTime(),
      instanceId: event.instanceId,
    });
  }
}

export default { fetch: serveContent };
