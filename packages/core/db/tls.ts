import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const readTlsFile = (directory: string, name: string): string =>
  readFileSync(join(directory, name), 'utf8');

export const postgresTls = (directory: string | undefined) => {
  if (!directory) {
    return {};
  }

  return {
    ssl: {
      get ca() {
        return readTlsFile(directory, 'ca.crt');
      },
      get cert() {
        return readTlsFile(directory, 'tls.crt');
      },
      get key() {
        return readTlsFile(directory, 'tls.key');
      },
    },
  };
};
