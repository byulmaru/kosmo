import { parentPort } from 'node:worker_threads';
import { stopTestTemporalRuntime } from '../../../../packages/core/temporal/test-runtime';

parentPort?.postMessage(process.env.TEMPORAL_ADDRESS);

await stopTestTemporalRuntime();
