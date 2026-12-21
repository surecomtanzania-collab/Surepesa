import { describe, expect, it } from 'vitest';
import { FUNDING_SOURCES, Schedule, executeRoutes, priceOf, quoteAll, quoteSource, validBands } from '../src/modules/routing/engine';
import { BUILT_IN, NMB_BENCHMARK } from '../src/modules/routing/price-books';

const tzs = (n: number) => BigInt(n) * 100n;
const fee = (book: 'TARGET' | 'PUBLISHED', source: (typeof FUNDING_SOURCES)[number], amount: number) =>
  quoteSource(BUILT_IN[book], source, tzs(amount));

describe('route engine', () => {
  it('reproduces the vision document at TZS 100,000 (pages 13 and 15)', () => {
    expect(fee('TARGET', 'BANK_ACCOUNT', 100_000).fee).toBe(tzs(500));
    expect(fee('TARGET', 'MPESA', 100_000).fee).toBe(tzs(900));
    expect(fee('TARGET', 'AIRTEL_MONEY', 100_000).fee).toBe(tzs(700));
    expect(fee('TARGET', 'MIXX', 100_000).fee).toBe(tzs(800));
    const bank = fee('TARGET', 'BANK_ACCOUNT', 100_000);
    expect(bank.routes.map((r) => [r.rail, r.execution])).toEqual([['NBC_DIRECT', tzs(200)], ['TIPS_VIA_NBC', tzs(350)], ['PROVIDER_API', tzs(800)]]);
    expect(bank.margin).toBe(tzs(200));
  });

  it.each([[5_000, 50, 100], [10_000, 100, 200], [50_000, 150, 300], [100_000, 300, 500], [200_000, 300, 500], [500_000, 400, 700], [1_000_000, 500, 1_000], [2_000_000, 600, 1_200]])(
    'matches the page 22 chart for a bank-funded bill of %i', (amount, cost, customer) => {
      const q = fee('TARGET', 'BANK_ACCOUNT', amount);
      expect([q.cost, q.fee]).toEqual([tzs(cost), tzs(customer)]);
    });

  it('shows the loss when target fees meet public M-Pesa prices', () => {
    const target = fee('TARGET', 'MPESA', 100_000);
    const real = fee('PUBLISHED', 'MPESA', 100_000);
    expect(real.cost).toBe(tzs(3_240 + 500 + 100));
    expect(target.fee! - real.cost!).toBe(-tzs(2_940));
  });

  it('never guesses: a missing, out-of-range or expired price disables the route', () => {
    expect(fee('TARGET', 'HALOPESA', 100_000)).toMatchObject({ available: false, reason: 'No price yet' });
    expect(fee('PUBLISHED', 'MPESA', 1_000_001)).toMatchObject({ available: false, reason: 'No price for this amount' });
    expect(quoteAll(BUILT_IN.CONTRACTED, tzs(100_000)).every((q) => !q.available)).toBe(true);
    const old: Schedule = { component: 'OTHER', code: 'ALL', bands: [{ upTo: null, fee: 0n }], note: '', origin: 'ENTERED', effectiveTo: new Date(0) };
    expect(priceOf(old, 1n)).toEqual({ reason: 'Price expired' });
  });

  it('uses the next route when one is down, at its real cost', () => {
    const q = quoteSource(BUILT_IN.TARGET, 'BANK_ACCOUNT', tzs(100_000), { down: ['NBC_DIRECT'] });
    expect(q.routes[0]!.rail).toBe('TIPS_VIA_NBC');
    expect(q.fee).toBe(tzs(650));
    expect(q.routes.at(-1)).toMatchObject({ rail: 'NBC_DIRECT', eligible: false, reason: 'Not responding' });
  });

  it('falls back only within the agreed fee, and never charges more', () => {
    const q = fee('TARGET', 'BANK_ACCOUNT', 100_000);
    const second = executeRoutes(q, (_r, i) => i === 0);
    expect(second.route!.rail).toBe('TIPS_VIA_NBC'); // costs 450, the customer agreed to 500
    const none = executeRoutes(q, (_r, i) => i <= 1);
    expect(none.route).toBeNull(); // the provider API costs 900
    expect(none.attempts.map((a) => a.outcome)).toEqual(['REJECTED', 'REJECTED', 'SKIPPED']);
  });

  it('keeps the built-in schedules well formed and covers every benchmark amount from a bank', () => {
    for (const s of [...BUILT_IN.TARGET, ...BUILT_IN.PUBLISHED]) expect(validBands(s.bands), `${s.component} ${s.code}`).toBe(true);
    for (const b of NMB_BENCHMARK) expect(quoteSource(BUILT_IN.PUBLISHED, 'BANK_ACCOUNT', b.amount).available).toBe(true);
    expect(validBands([{ upTo: 10n, fee: 1n }, { upTo: 10n, fee: 1n }])).toBe(false);
    expect(validBands([{ upTo: null, fee: 1n }, { upTo: 10n, fee: 1n }])).toBe(false);
    expect(validBands([])).toBe(false);
  });
});
