import assert from 'node:assert/strict';
import { test } from 'node:test';

const databaseUrl = process.env.DATABASE_URL;

test(
  '오래 걸리는 작업이 있어도 뒤에 온 작업을 먼저 처리한다',
  { skip: !databaseUrl, timeout: 60_000 },
  async () => {
    process.env.FEDIFY_QUEUE_DATABASE_URL = databaseUrl!;
    const { fedifyQueue, closeFedifyQueue } = await import('./queue');
    assert.ok(fedifyQueue);

    const controller = new AbortController();
    let listening: Promise<void> | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const processed: string[] = [];
    let markFastProcessed!: () => void;
    const fastProcessed = new Promise<void>((resolve) => {
      markFastProcessed = resolve;
    });
    let markAllProcessed!: () => void;
    const allProcessed = new Promise<void>((resolve) => {
      markAllProcessed = resolve;
    });

    try {
      await fedifyQueue.enqueue({ name: 'slow' });
      await fedifyQueue.enqueue({ name: 'fast' });

      listening = fedifyQueue.listen(
        async (message) => {
          const { name } = message as { name: string };
          if (name === 'slow') {
            await fastProcessed;
            processed.push(name);
          } else if (name === 'fast') {
            processed.push(name);
            markFastProcessed();
          } else {
            return;
          }
          if (processed.length === 2) {
            markAllProcessed();
          }
        },
        { signal: controller.signal },
      );

      await Promise.race([
        allProcessed,
        new Promise<never>((_, reject) => {
          timer = setTimeout(
            () => reject(new Error('The fast job did not finish while the slow job was waiting.')),
            10_000,
          );
        }),
      ]);
      assert.deepEqual(processed, ['fast', 'slow']);
    } finally {
      clearTimeout(timer);
      controller.abort();
      markFastProcessed();
      await listening?.catch(() => undefined);
      await closeFedifyQueue();
    }
  },
);
