import { WorkflowEntrypoint, type WorkflowEvent, type WorkflowStep } from 'cloudflare:workers';
import { NonRetryableError } from 'cloudflare:workflows';
import { runBatch, type Run } from './collection.ts';
import { Rejected } from './source.ts';
import { serveContent } from './content.ts';
import { receiveArchive } from './notice-archive.ts';
import { flushKeywords } from './delivery.ts';

export class PublicNotices extends WorkflowEntrypoint<Env, { commit?: boolean }> {
  async run(event: WorkflowEvent<{ commit?: boolean }>, step: WorkflowStep) {
    if (this.env.MODE !== 'shadow' && !event.schedule && event.payload?.commit !== true) {
      throw new NonRetryableError('Manual imports require explicit commit');
    }
    const run: Run = (name, work, retry = true, timeout = '3 minutes') =>
      step.do(
        name,
        {
          retries: { limit: retry ? 2 : 0, delay: '5 seconds', backoff: 'exponential' },
          timeout,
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

export default {
  async scheduled(_event: ScheduledController, env: Env) {
    if (env.MODE === 'production') await flushKeywords(env);
  },
  fetch(request: Request, env: Env) {
    return new URL(request.url).pathname === '/internal/notice-archive'
      ? receiveArchive(request, env)
      : serveContent(request, env);
  },
};
