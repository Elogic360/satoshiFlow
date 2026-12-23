'use strict';

const path = require('path');
const { loadEnv } = require('./load-env');
const { BitcoinProvider } = require('../packages/blockchain/src/BitcoinProvider');

loadEnv(path.join(__dirname, '..', '.env'));

function requireEnv(name) {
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
