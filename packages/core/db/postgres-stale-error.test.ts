import assert from 'node:assert/strict';
import net from 'node:net';
import test from 'node:test';
import postgres from 'postgres';

const message = (type: string, body: Buffer = Buffer.alloc(0)) => {
  const header = Buffer.alloc(5);
  header.write(type, 0);
  header.writeInt32BE(body.length + 4, 1);
  return Buffer.concat([header, body]);
};
const cstring = (value: string) => Buffer.from(`${value}\0`);
const ready = Buffer.concat([
  message('R', Buffer.from([0, 0, 0, 0])),
  message('Z', Buffer.from('I')),
]);

test('a reconnected postgres.js connection does not replay the previous connection error', async () => {
  let connections = 0;
  const server = net.createServer((socket) => {
    const connectionNumber = ++connections;
    let started = false;
    socket.on('data', () => {
      if (!started) {
        started = true;
        socket.write(ready);
      } else if (connectionNumber === 1) {
        const fields = Buffer.concat([
          cstring('SERROR'),
          cstring('C57P01'),
          cstring('Mterminating connection due to administrator command'),
          Buffer.from([0]),
        ]);
        socket.end(message('E', fields));
      } else {
        socket.write(
          Buffer.concat([message('C', cstring('SELECT 0')), message('Z', Buffer.from('I'))]),
        );
      }
    });
    socket.on('error', () => {});
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as net.AddressInfo;
  const sql = postgres({ host: '127.0.0.1', port, max: 1, prepare: false, fetch_types: false });

  try {
    await assert.rejects(sql`select 1`.simple(), { code: 'CONNECTION_CLOSED' });
    assert.deepEqual([...(await sql`select 1`.simple())], []);
  } finally {
    await sql.end({ timeout: 0 });
    server.close();
  }
});
