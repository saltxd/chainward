import { Queue } from 'bullmq';
import { LOOK_QUEUE, type LookJob } from '@chainward/decode';
import { getRedis } from './redis.js';

interface AppQueues {
  baseTxProcess: Queue;
  balancePoll: Queue;
  alertEvaluate: Queue;
  alertDeliver: Queue;
  riskCheck: Queue;
  payoutLook: Queue<LookJob>;
}

let _queues: AppQueues | null = null;

const defaultJobOptions = {
  removeOnComplete: { count: 100 },
  removeOnFail: { count: 50 },
};

export function getQueues(): AppQueues {
  if (!_queues) {
    const connection = getRedis();
    _queues = {
      baseTxProcess: new Queue('base-tx-process', { connection, defaultJobOptions }),
      balancePoll: new Queue('balance-poll', { connection, defaultJobOptions }),
      alertEvaluate: new Queue('alert-evaluate', { connection, defaultJobOptions }),
      alertDeliver: new Queue('alert-deliver', { connection, defaultJobOptions }),
      riskCheck: new Queue('risk-check', { connection, defaultJobOptions }),
      // The job holds somebody's payout list: nothing of it is kept once it has run.
      payoutLook: new Queue(LOOK_QUEUE, { connection, defaultJobOptions: { removeOnComplete: true, removeOnFail: true } }),
    };
  }
  return _queues;
}
