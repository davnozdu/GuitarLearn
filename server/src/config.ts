import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Resolve project root whether running from src/ via tsx or dist/server/src/ via node
const projectRoot = __dirname.includes(`${path.sep}dist${path.sep}`)
  ? path.resolve(__dirname, '../../../..')
  : path.resolve(__dirname, '../..');

export interface AppConfig {
  version: string;
  dataDir: string;
  dbPath: string;
  certsDir: string;
  recordingsDir: string;
  songsDir: string;
  clientDistDir: string;
  httpPort: number;
  httpsPort: number;
  enableTls: boolean;
  serverHost: string;
}

export function loadConfig(): AppConfig {
  const dataDir = process.env.DATA_DIR
    ? path.resolve(process.env.DATA_DIR)
    : path.join(projectRoot, 'data');

  const dbDir = path.join(dataDir, 'db');
  const certsDir = path.join(dataDir, 'certs');
  const recordingsDir = path.join(dataDir, 'recordings');
  const songsDir = path.join(dataDir, 'songs');

  for (const dir of [dataDir, dbDir, certsDir, recordingsDir, songsDir]) {
    fs.mkdirSync(dir, { recursive: true });
  }

  const clientDistDir = process.env.CLIENT_DIST_DIR
    ? path.resolve(process.env.CLIENT_DIST_DIR)
    : path.join(projectRoot, 'client', 'dist');

  return {
    version: '1.0.0',
    dataDir,
    dbPath: path.join(dbDir, 'guitarlearn.sqlite'),
    certsDir,
    recordingsDir,
    songsDir,
    clientDistDir,
    httpPort: Number(process.env.HTTP_PORT || 8080),
    httpsPort: Number(process.env.HTTPS_PORT || 8443),
    enableTls: (process.env.ENABLE_TLS ?? 'false').toLowerCase() === 'true',
    serverHost: (process.env.SERVER_HOST || 'localhost').trim(),
  };
}
