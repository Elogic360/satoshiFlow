import * as fs from 'fs';
import * as path from 'path';
import { BitcoinProvider } from '../packages/blockchain/src/BitcoinProvider';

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

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing required env var ${name} (see .env.example)`);
  }
  return value;
}

async function verify() {
  console.log('Verifying Bitcoin ...');
  const btc = new BitcoinProvider({
    url: process.env.BITCOIN_RPC_URL || 'http://127.0.0.1:18447/',
    user: requireEnv('BITCOIN_RPC_USER'),
    pass: requireEnv('BITCOIN_RPC_PASSWORD'),
  });

  try {
    const bal = await btc.getBalance();
    console.log(`Current Balance: ${bal}`);

    const address = await btc.getNewAddress();
    console.log(`Generated Address: ${address}`);

    // Dev/regtest only: sendToAddress requires a funded hot wallet.
    // Production SatoshiFlow must use watch-only descriptors (disable_private_keys=true).
    const txid = await btc.sendToAddress(address, 1.5);
    console.log(`Sent 1.5 BTC to ${address}, txid: ${txid}`);

    const mined = await btc.mineBlocks(1, address);
    console.log(`Mined 1 block: ${mined[0]}`);

    const tx = await btc.getTransaction(txid);
    console.log(`Transaction confirmations: ${tx.confirmations}`);
  } catch (error) {
    console.error('Bitcoin verification failed:', error);
    process.exitCode = 1;
  }
}

verify();
