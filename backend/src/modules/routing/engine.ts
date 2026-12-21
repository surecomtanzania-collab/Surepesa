/**
 * Payment route engine (Gateway Vision, 21 Dec 2026). Pure functions: no database, no network.
 *
 * A payment has a funding source (the account the customer already uses) and a rail that
 * delivers it. What a route costs SurePesa is the sum of three priced legs:
 *
 *   COLLECTION (by source) + EXECUTION (by rail) + OTHER (receipts, callbacks, support)
 *
 * and the customer's fee is that cost plus the MARGIN. A route is only usable when every leg
 * has a price in force for the amount: an incomplete or expired price is never guessed.
 */
export const FUNDING_SOURCES = ['BANK_ACCOUNT', 'MPESA', 'AIRTEL_MONEY', 'MIXX', 'HALOPESA'] as const;
export type FundingSource = (typeof FUNDING_SOURCES)[number];

export const RAILS = ['NBC_DIRECT', 'TIPS_VIA_NBC', 'PROVIDER_API'] as const;
export type Rail = (typeof RAILS)[number];

export const PRICE_BOOKS = ['TARGET', 'PUBLISHED', 'CONTRACTED'] as const;
export type Book = (typeof PRICE_BOOKS)[number];

export type Component = 'COLLECTION' | 'EXECUTION' | 'OTHER' | 'MARGIN';

/** `fee` applies up to and including `upTo`; null = no upper limit. Minor units. */
export interface Band {
  upTo: bigint | null;
  fee: bigint;
}

export interface Schedule {
  component: Component;
  code: string; // a funding source, a rail, or ALL
  bands: Band[];
  note: string;
  origin: 'BUILT_IN' | 'ENTERED';
  effectiveFrom?: Date;
  effectiveTo?: Date | null;
}

export interface Route {
  rail: Rail;
  eligible: boolean;
  reason?: string;
  collection?: bigint;
  execution?: bigint;
  other?: bigint;
  cost?: bigint;
}

export interface SourceQuote {
  source: FundingSource;
  available: boolean;
  reason?: string;
  routes: Route[]; // eligible first, cheapest first
  cost?: bigint;
  margin?: bigint;
  fee?: bigint;
  total?: bigint;
}

/** Bands must rise in amount, and only the last may be open-ended. */
export function validBands(bands: Band[]): boolean {
  return (
    bands.length > 0 &&
    bands.every((b, i) => {
      const previous = i === 0 ? 0n : bands[i - 1]!.upTo;
      return b.fee >= 0n && previous !== null && (b.upTo === null || b.upTo > previous);
    })
  );
}

/** The fee for an amount, or a reason there is none. Expired schedules never price anything. */
export function priceOf(schedule: Schedule | undefined, amount: bigint, now = new Date()): { fee: bigint } | { reason: string } {
  if (!schedule) return { reason: 'No price yet' };
  if (schedule.effectiveTo && schedule.effectiveTo <= now) return { reason: 'Price expired' };
  const band = schedule.bands.find((b) => b.upTo === null || amount <= b.upTo);
  return band ? { fee: band.fee } : { reason: 'No price for this amount' };
}

const find = (schedules: Schedule[], component: Component, code: string) =>
  schedules.find((s) => s.component === component && s.code === code);

/** Prices every rail for one funding source, then picks the cheapest usable one. */
export function quoteSource(
  schedules: Schedule[],
  source: FundingSource,
  amount: bigint,
  options: { down?: readonly Rail[]; now?: Date } = {},
): SourceQuote {
  const now = options.now ?? new Date();
  const collection = priceOf(find(schedules, 'COLLECTION', source), amount, now);
  const other = priceOf(find(schedules, 'OTHER', 'ALL'), amount, now);
  const margin = priceOf(find(schedules, 'MARGIN', 'ALL'), amount, now);

  const routes = RAILS.map((rail): Route => {
    if (options.down?.includes(rail)) return { rail, eligible: false, reason: 'Not responding' };
    const execution = priceOf(find(schedules, 'EXECUTION', rail), amount, now);
    if ('reason' in collection) return { rail, eligible: false, reason: `Collection: ${collection.reason.toLowerCase()}` };
    if ('reason' in execution) return { rail, eligible: false, reason: `Delivery: ${execution.reason.toLowerCase()}` };
    if ('reason' in other) return { rail, eligible: false, reason: `Other costs: ${other.reason.toLowerCase()}` };
    return {
      rail,
      eligible: true,
      collection: collection.fee,
      execution: execution.fee,
      other: other.fee,
      cost: collection.fee + execution.fee + other.fee,
    };
  }).sort((a, b) => {
    if (a.eligible !== b.eligible) return a.eligible ? -1 : 1;
    if (!a.eligible || a.cost === b.cost) return RAILS.indexOf(a.rail) - RAILS.indexOf(b.rail);
    return a.cost! < b.cost! ? -1 : 1;
  });

  const best = routes[0]!;
  if (!best.eligible) {
    const reason = 'reason' in collection ? collection.reason : 'No route available right now';
    return { source, available: false, reason, routes };
  }
  if ('reason' in margin) return { source, available: false, reason: 'SurePesa fee not set', routes };
  const fee = best.cost! + margin.fee;
  return { source, available: true, routes, cost: best.cost, margin: margin.fee, fee, total: amount + fee };
}

export const quoteAll = (schedules: Schedule[], amount: bigint, options?: { down?: readonly Rail[]; now?: Date }) =>
  FUNDING_SOURCES.map((source) => quoteSource(schedules, source, amount, options));

export interface Attempt {
  rail: Rail;
  outcome: 'ACCEPTED' | 'REJECTED' | 'SKIPPED';
  note: string;
}

/**
 * Tries the routes in order. Moving to the next one is only safe because the failed rail
 * REJECTED the instruction before any debit; an unknown result must never be retried here.
 * The customer's fee is fixed, so a fallback that costs more than the fee is skipped.
 */
export function executeRoutes(quote: Pick<SourceQuote, 'routes' | 'fee'>, rejects: (rail: Rail, index: number) => boolean) {
  const attempts: Attempt[] = [];
  for (const [index, route] of quote.routes.filter((r) => r.eligible).entries()) {
    if (route.cost! > quote.fee!) {
      attempts.push({ rail: route.rail, outcome: 'SKIPPED', note: 'Costs more than the fee the customer agreed to' });
      continue;
    }
    if (rejects(route.rail, index)) {
      attempts.push({ rail: route.rail, outcome: 'REJECTED', note: 'Declined before any money was taken' });
      continue;
    }
    attempts.push({ rail: route.rail, outcome: 'ACCEPTED', note: index === 0 ? 'Cheapest route' : 'Fallback route, same customer fee' });
    return { route, attempts };
  }
  return { route: null, attempts };
}
