import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { X509Certificate } from 'node:crypto';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { after, before } from 'node:test';
import { TLSSocket } from 'node:tls';
import postgres from 'postgres';
import { postgresTls } from './tls';
import type { AddressInfo, Socket } from 'node:net';
import type { Sql } from 'postgres';

const SSL_REQUEST_CODE = 80877103;

type PeerInfo = { commonName: string | undefined; fingerprint256: string | undefined };

type TlsMaterial = { ca: string; cert: string; key: string };

type FakeServer = { port: number; clients: PeerInfo[]; close: () => Promise<void> };

let root = '';
let pki = '';
let runtime = '';

const openssl = (args: string[]) => {
  execFileSync('openssl', args, { cwd: pki, stdio: 'pipe' });
};

const issue = (name: string, subject: string, extensions: string, serial: number) => {
  writeFileSync(join(pki, `${name}.ext`), extensions);
  openssl([
    'genpkey',
    '-algorithm',
    'EC',
    '-pkeyopt',
    'ec_paramgen_curve:P-256',
    '-out',
    `${name}.key`,
  ]);
  openssl(['req', '-new', '-key', `${name}.key`, '-subj', subject, '-out', `${name}.csr`]);
  openssl([
    'x509',
    '-req',
    '-in',
    `${name}.csr`,
    '-CA',
    'ca.crt',
    '-CAkey',
    'ca.key',
    '-set_serial',
    String(serial),
    '-days',
    '1',
    '-extfile',
    `${name}.ext`,
    '-out',
    `${name}.crt`,
  ]);
};

const readPki = (name: string) => readFileSync(join(pki, name), 'utf8');

const fingerprintOf = (name: string) => new X509Certificate(readPki(`${name}.crt`)).fingerprint256;

const installClient = (name: string) => {
  copyFileSync(join(pki, `${name}.crt`), join(runtime, 'tls.crt'));
  copyFileSync(join(pki, `${name}.key`), join(runtime, 'tls.key'));
};

const serverMaterial = (name: string): TlsMaterial => ({
  ca: readPki('ca.crt'),
  cert: readPki(`${name}.crt`),
  key: readPki(`${name}.key`),
});

const startFakeServer = (material: TlsMaterial): Promise<FakeServer> =>
  new Promise((resolve, reject) => {
    const clients: PeerInfo[] = [];
    const sockets = new Set<Socket>();

    const server = createServer((socket: Socket) => {
      sockets.add(socket);
      socket.on('error', () => {});
      socket.on('close', () => sockets.delete(socket));

      socket.once('data', (chunk: Buffer) => {
        if (chunk.length !== 8 || chunk.readInt32BE(4) !== SSL_REQUEST_CODE) {
          socket.destroy();
          return;
        }

        socket.write('S');

        const tlsSocket = new TLSSocket(socket, {
          isServer: true,
          ca: material.ca,
          cert: material.cert,
          key: material.key,
          requestCert: true,
          rejectUnauthorized: true,
        });
        tlsSocket.on('error', () => {});
        tlsSocket.on('secure', () => {
          const peer = tlsSocket.getPeerCertificate();
          clients.push({
            commonName: typeof peer.subject?.CN === 'string' ? peer.subject.CN : undefined,
            fingerprint256: peer.fingerprint256,
          });
        });

        let startupSeen = false;
        tlsSocket.on('data', () => {
          if (!startupSeen) {
            startupSeen = true;
            tlsSocket.write(
              Buffer.from([
                0x52, 0x00, 0x00, 0x00, 0x08, 0x00, 0x00, 0x00, 0x00, 0x5a, 0x00, 0x00, 0x00, 0x05,
                0x49,
              ]),
            );
            return;
          }
          tlsSocket.destroy();
        });
      });
    });

    server.on('error', reject);
    server.listen(0, () => {
      resolve({
        port: (server.address() as AddressInfo).port,
        clients,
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

const connect = (port: number, tls: ReturnType<typeof postgresTls>): Sql =>
  postgres(`postgres://kosmo_fedify_queue@localhost:${port}/db`, {
    password: 'test-password',
    connect_timeout: 2,
    max: 1,
    ...tls,
  });

const attempt = (sql: Sql): Promise<unknown> =>
  sql`select 1`.then(
    () => undefined,
    (error: unknown) => error,
  );

const errorCodes = (error: unknown): unknown[] => {
  const codes: unknown[] = [];
  let current: unknown = error;
  while (current && typeof current === 'object') {
    codes.push((current as { code?: unknown }).code);
    current = (current as { cause?: unknown }).cause;
  }
  return codes;
};

before(() => {
  root = mkdtempSync(join(tmpdir(), 'kosmo-pg-tls-'));
  pki = join(root, 'pki');
  runtime = join(root, 'runtime');
  mkdirSync(pki);
  mkdirSync(runtime);

  openssl(['genpkey', '-algorithm', 'EC', '-pkeyopt', 'ec_paramgen_curve:P-256', '-out', 'ca.key']);
  openssl([
    'req',
    '-x509',
    '-new',
    '-key',
    'ca.key',
    '-subj',
    '/CN=kosmo-test-ca',
    '-days',
    '1',
    '-addext',
    'basicConstraints=critical,CA:TRUE',
    '-addext',
    'keyUsage=critical,keyCertSign',
    '-out',
    'ca.crt',
  ]);
  issue(
    'server',
    '/CN=localhost',
    'subjectAltName=DNS:localhost\nextendedKeyUsage=serverAuth\n',
    10,
  );
  issue(
    'server-other',
    '/CN=other.example',
    'subjectAltName=DNS:other.example\nextendedKeyUsage=serverAuth\n',
    11,
  );
  issue('client-1', '/CN=kosmo_runtime', 'extendedKeyUsage=clientAuth\n', 1);
  issue('client-2', '/CN=kosmo_runtime', 'extendedKeyUsage=clientAuth\n', 2);

  copyFileSync(join(pki, 'ca.crt'), join(runtime, 'ca.crt'));
});

after(() => {
  rmSync(root, { recursive: true, force: true });
});

test('presents the client certificate from the TLS directory', async () => {
  installClient('client-1');
  const server = await startFakeServer(serverMaterial('server'));
  const sql = connect(server.port, postgresTls(runtime));
  try {
    await attempt(sql);
    const peer = server.clients.at(-1);
    assert.equal(peer?.commonName, 'kosmo_runtime');
    assert.equal(peer?.fingerprint256, fingerprintOf('client-1'));
  } finally {
    await sql.end({ timeout: 0 });
    await server.close();
  }
});

test('reads the certificate files again for a new connection after rotation', async () => {
  installClient('client-1');
  const server = await startFakeServer(serverMaterial('server'));
  const sql = connect(server.port, postgresTls(runtime));
  try {
    await attempt(sql);
    assert.equal(server.clients.at(-1)?.fingerprint256, fingerprintOf('client-1'));

    installClient('client-2');
    await attempt(sql);
    const peer = server.clients.at(-1);
    assert.equal(server.clients.length, 2);
    assert.equal(peer?.commonName, 'kosmo_runtime');
    assert.equal(peer?.fingerprint256, fingerprintOf('client-2'));
  } finally {
    await sql.end({ timeout: 0 });
    await server.close();
  }
});

test('rejects a server certificate that does not match the host', async () => {
  installClient('client-1');
  const server = await startFakeServer(serverMaterial('server-other'));
  const sql = connect(server.port, postgresTls(runtime));
  try {
    const error = await attempt(sql);
    assert.ok(
      errorCodes(error).includes('ERR_TLS_CERT_ALTNAME_INVALID'),
      `unexpected error: ${String(error)}`,
    );
  } finally {
    await sql.end({ timeout: 0 });
    await server.close();
  }
});

test('rejects the query when a TLS file is missing', async () => {
  installClient('client-1');
  rmSync(join(runtime, 'tls.crt'));
  const server = await startFakeServer(serverMaterial('server'));
  const sql = connect(server.port, postgresTls(runtime));
  try {
    const error = await attempt(sql);
    assert.ok(error instanceof Error);
    assert.ok(errorCodes(error).includes('ENOENT'), `unexpected error: ${String(error)}`);
    assert.equal(server.clients.length, 0);
  } finally {
    await sql.end({ timeout: 0 });
    await server.close();
  }
});

test('returns no TLS options when the directory is unset or empty', () => {
  assert.deepEqual(postgresTls(undefined), {});
  assert.deepEqual(postgresTls(''), {});
});
