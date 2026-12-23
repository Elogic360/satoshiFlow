'use strict';

const fs = require('fs');
const path = require('path');

/**
 * Minimal .env loader (no dependency). Does not override variables already set.
 * Secrets must never be logged.
 */
function loadEnv(filePath) {
  const resolved = filePath || path.join(process.cwd(), '.env');
  if (!fs.existsSync(resolved)) return false;
  const text = fs.readFileSync(resolved, 'utf8');
  for (const rawLine of text.split(/\r?\n/)) {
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
    if (process.env[key] === undefined) {
      process.env[key] = value;
    }
  }
  return true;
}

module.exports = { loadEnv };
