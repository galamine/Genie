/**
 * Gives an invoice number to every visa charge that has none. Safe to run again. `npm run db:push -w @genie/api` runs it.
 */
import { numberOldCharges } from '../lib/ledger.js';

console.log(`Visa charges given an invoice number: ${await numberOldCharges()}`);
