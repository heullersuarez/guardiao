import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';

const outputDir = '/tmp/guardiao-finance-check';
execFileSync('npx', ['tsc', '--ignoreConfig', 'src/lib/finance.ts', '--target', 'ES2020', '--module', 'commonjs', '--outDir', outputDir, '--skipLibCheck'], { stdio: 'inherit' });
const require = createRequire(import.meta.url);
const { generateInstallments, isOverdue, rebuildFutureInstallments } = require(resolve(outputDir, 'finance.js'));

const regular = generateInstallments(1_200_000, 12, '2026-11-10');
assert.equal(regular.length, 12);
assert.ok(regular.every((part) => part.amount === 100_000));
assert.equal(regular.reduce((sum, part) => sum + part.amount, 0), 1_200_000);

const remainder = generateInstallments(12_001, 3, '2026-11-10');
assert.deepEqual(remainder.map((part) => part.amount), [4_001, 4_000, 4_000]);
assert.equal(remainder.reduce((sum, part) => sum + part.amount, 0), 12_001);

assert.deepEqual(
  generateInstallments(300, 3, '2027-01-31').map((part) => part.due),
  ['2027-01-31', '2027-02-28', '2027-03-31'],
);
assert.deepEqual(
  generateInstallments(300, 3, '2028-01-31').map((part) => part.due),
  ['2028-01-31', '2028-02-29', '2028-03-31'],
);

assert.equal(isOverdue('2026-10-09', '2026-10-10'), true);
assert.equal(isOverdue('2026-10-10', '2026-10-10'), false);
assert.equal(isOverdue('2026-10-11', '2026-10-10'), false);

const oldPaid = { number: 1, amount: 5_000, due: '2026-10-01', paidAt: '2026-10-02' };
const edited = rebuildFutureInstallments([oldPaid, { number: 2, amount: 5_000, due: '2026-11-01' }], 24_000, 3, '2026-12-15');
assert.deepEqual(edited[0], oldPaid);
assert.deepEqual(edited.map((part) => [part.amount, part.due]), [[5_000, '2026-10-01'], [8_000, '2027-01-15'], [8_000, '2027-02-15']]);
assert.throws(() => rebuildFutureInstallments([oldPaid], 10_000, 0, '2026-11-10'));
const laterPaid = { number: 5, amount: 2_000, due: '2027-02-01', paidAt: '2027-02-03' };
assert.throws(() => rebuildFutureInstallments([laterPaid], 10_000, 4, '2026-11-10'));
assert.deepEqual(rebuildFutureInstallments([laterPaid], 10_000, 5, '2026-11-10')[4], laterPaid);

assert.throws(() => generateInstallments(0, 2, '2026-11-10'));
assert.throws(() => generateInstallments(100, 0, '2026-11-10'));
assert.throws(() => generateInstallments(100, 1, '2026-02-30'));

console.log('finance checks passed');
