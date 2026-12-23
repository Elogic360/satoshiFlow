import * as fs from 'fs';
import * as path from 'path';
import { LightningProvider } from '../packages/blockchain/src/LightningProvider';

function loadEnvFile() {
  const envPath = path.join(__dirname, '..', '.env');
  if (!fs.existsSync(envPath)) return;
  for (const rawLine of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    let value = line.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (process.env[key] === undefined) process.env[key] = value;
  }
}

loadEnvFile();

/**
 * Loads LND macaroon from environment only.
 * Prefer LND_MACAROON_PATH (file) over LND_MACAROON_HEX.
 * NEVER hardcode macaroon hex in source.
 */
function loadMacaroonHex(): string {
  if (process.env.LND_MACAROON_HEX) {
    return process.env.LND_MACAROON_HEX;
  }
  const macaroonPath = process.env.LND_MACAROON_PATH;
  if (!macaroonPath) {
    throw new Error(
      'Set LND_MACAROON_PATH or LND_MACAROON_HEX (see .env.example). Do not embed macaroons in source.'
    );
  }
  return fs.readFileSync(macaroonPath).toString('hex');
}

async function verify() {
  console.log('Verifying Lightning ...');
  const url = process.env.LND_REST_URL || 'https://127.0.0.1:8082';
  const macaroonHex = loadMacaroonHex();

  const ln = new LightningProvider({
    url,
    macaroonHex,
    tlsRejectUnauthorized: process.env.LND_TLS_REJECT_UNAUTHORIZED !== 'false',
    tlsCertPath: process.env.LND_TLS_CERT_PATH,
  });

  try {
    const info = await ln.getInfo();
    console.log(`LND Node Alias: ${info.alias}, Height: ${info.block_height}`);

    const invoice = await ln.createInvoice(1000, 'Test Invoice');
    console.log(`Created Invoice (1000 sats): ${invoice.payment_request}`);

    const rHashHex = Buffer.from(invoice.r_hash, 'base64').toString('hex');
    const invDetails = await ln.getInvoice(rHashHex);
    console.log(`Invoice Status: ${invDetails.state}`);
  } catch (error) {
    console.error('Lightning verification failed:', error);
    process.exitCode = 1;
  }
}

verify();
