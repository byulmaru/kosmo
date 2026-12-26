import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import type { AddressInfo, Socket } from 'node:net';

type TlsRequestServer = { port: number; close: () => Promise<void> };

const errorCodes = (error: unknown): unknown[] => {
  const codes: unknown[] = [];
  let current: unknown = error;
  while (current && typeof current === 'object') {
    codes.push((current as { code?: unknown }).code);
    current = (current as { cause?: unknown }).cause;
  }
  return codes;
};

const startTlsRequestServer = (): Promise<TlsRequestServer> => {
  const sockets = new Set<Socket>();
  const server = createServer((socket: Socket) => {
    sockets.add(socket);
    socket.on('error', () => {});
    socket.on('close', () => sockets.delete(socket));
    socket.once('data', (chunk: Buffer) => {
      if (chunk.length === 8 && chunk.readInt32BE(4) === 80877103) {
        socket.write('S');
        return;
      }
      socket.destroy();
    });
  });

  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      resolve({
        port: (server.address() as AddressInfo).port,
        close: () =>
          new Promise<void>((done) => {
            for (const socket of sockets) {
              socket.destroy();
            }
            server.close(() => done());
          }),
      });
    });
  });
};

test('FEDIFY_QUEUE_DATABASE_TLS_DIR 파일이 없으면 큐 enqueue가 TLS 인증서 파일 오류로 실패한다', async () => {
  const server = await startTlsRequestServer();
  const previousUrl = process.env.FEDIFY_QUEUE_DATABASE_URL;
  const previousTlsDirectory = process.env.FEDIFY_QUEUE_DATABASE_TLS_DIR;
  process.env.FEDIFY_QUEUE_DATABASE_URL = `postgres://kosmo_fedify_queue@127.0.0.1:${server.port}/db`;
  process.env.FEDIFY_QUEUE_DATABASE_TLS_DIR = join(tmpdir(), `kosmo-missing-tls-${randomUUID()}`);

  try {
    const { closeFedifyQueue, fedifyQueue } = await import('./queue');
    assert.ok(fedifyQueue);

    const error = await fedifyQueue.enqueue({ messageId: randomUUID() }).then(
      () => undefined,
      (failure: unknown) => failure,
    );
    assert.ok(error, 'enqueue should reject when a TLS file is missing');
    assert.ok(errorCodes(error).includes('ENOENT'), `unexpected error: ${String(error)}`);

    await closeFedifyQueue();
  } finally {
    if (previousUrl === undefined) {
      delete process.env.FEDIFY_QUEUE_DATABASE_URL;
    } else {
      process.env.FEDIFY_QUEUE_DATABASE_URL = previousUrl;
    }
    if (previousTlsDirectory === undefined) {
      delete process.env.FEDIFY_QUEUE_DATABASE_TLS_DIR;
    } else {
      process.env.FEDIFY_QUEUE_DATABASE_TLS_DIR = previousTlsDirectory;
    }

    await server.close();
  }
});
