import { Queue, type JobSchedulerTemplateOptions, type QueueOptions, type RepeatOptions } from 'bullmq';
import type Redis from 'ioredis';

/**
 * Every indexer queue keeps at most this many finished jobs. Redis runs with a
 * hard maxmemory (set in the Helm chart) and noeviction, so a queue that keeps
 * every completed job (the BullMQ default) eventually fills it, and then every
 * queue write fails: indexing and alerts stop for all customers. Same caps as
 * the API's queues (apps/api/src/lib/queue.ts). A job that sets its own
 * removeOnComplete or removeOnFail keeps its own value.
 */
export const QUEUE_DEFAULT_JOB_OPTIONS = {
  removeOnComplete: { count: 100 },
  removeOnFail: { count: 50 },
} as const;

export function queueOptions(connection: Redis): QueueOptions {
  return { connection, defaultJobOptions: QUEUE_DEFAULT_JOB_OPTIONS };
}

/** The only way indexer code should make a BullMQ queue (a test enforces it). */
export function createQueue(name: string, connection: Redis): Queue {
  return new Queue(name, queueOptions(connection));
}

/** A recurring job, kept in Redis as a BullMQ Job Scheduler. */
export interface Schedule {
  /** Scheduler id. The jobs it makes get ids `repeat:<id>:<millis>`. */
  id: string;
  /** Job name the worker sees. */
  name: string;
  data: Record<string, unknown>;
  repeat: Omit<RepeatOptions, 'key'>;
  opts?: JobSchedulerTemplateOptions;
}

/**
 * Makes the queue's Job Schedulers exactly `schedules`: upserts each one (an
 * existing scheduler keeps its next run, so a restart does not re-run it) and
 * removes every other one, such as a schedule this code no longer declares or
 * a repeatable job BullMQ 5 left in Redis. BullMQ 6 dropped repeatable jobs
 * (`add` with `repeat`); this replaces the old remove-all-then-add on start.
 *
 * An `every` scheduler runs at once when created and then counts from that
 * moment. BullMQ 5's repeatable jobs ran on multiples of the interval instead
 * (a 6 h job at 00:00, 06:00, ... UTC), so a new one starts at the next
 * multiple to keep those times.
 */
export async function syncSchedules(queue: Queue, schedules: Schedule[]): Promise<void> {
  const wanted = new Set(schedules.map((s) => s.id));
  for (const scheduler of await queue.getJobSchedulers()) {
    if (!wanted.has(scheduler.key)) await queue.removeJobScheduler(scheduler.key);
  }
  for (const s of schedules) {
    const { every } = s.repeat;
    // Read only when the scheduler is created; an existing one keeps its next run.
    const startDate = every ? Math.floor(Date.now() / every) * every + every : undefined;
    const repeat = startDate && s.repeat.startDate === undefined ? { ...s.repeat, startDate } : s.repeat;
    await queue.upsertJobScheduler(s.id, repeat, { name: s.name, data: s.data, opts: s.opts });
  }
}
