import { Prisma, RoutingSimulation } from '@prisma/client';
import { AppError } from '../../lib/errors';
import { fromMinorUnits } from '../../lib/money';
import { prisma } from '../../lib/prisma';
import { newQrToken, newTransactionReference } from '../../lib/reference';
import { simulatedBiller } from '../../providers/simulated-biller';
import { Attempt, Band, Book, FundingSource, Rail, Route, Schedule, SourceQuote, executeRoutes, quoteAll } from './engine';
import { BUILT_IN } from './price-books';

/**
 * Simulated government-bill payments over the route engine. Always the sandbox biller, always
 * its own tables: nothing here can reach a wallet, the ledger or a real provider.
 *
 * Sandbox control numbers choose what happens after the payer approves:
 *   ends 333  the cheapest rail rejects before any debit -> next route, same customer fee
 *   ends 111  every rail rejects -> fails, nothing charged
 *   ends 555  the final confirmation is slow -> stays pending, never retried
 */
export const QUOTE_TTL_MS = 5 * 60_000;
const CONFIRM_MS = 4_000;
const SLOW_CONFIRM_MS = 20_000;

// ─────────────────────── prices ───────────────────────

const parseBands = (json: Prisma.JsonValue): Band[] =>
  (json as Array<{ upTo: string | null; fee: string }>).map((b) => ({ upTo: b.upTo === null ? null : BigInt(b.upTo), fee: BigInt(b.fee) }));

/** Schedules in force: the newest entered one per leg that has started, else the built-in one. */
export async function schedulesFor(book: Book, now = new Date()): Promise<Schedule[]> {
  const rows = await prisma.routeTariff.findMany({
    where: { book, effectiveFrom: { lte: now } },
    orderBy: [{ effectiveFrom: 'desc' }, { createdAt: 'desc' }],
  });
  const merged = new Map<string, Schedule>();
  for (const r of rows) {
    const key = `${r.component}:${r.code}`;
    if (merged.has(key)) continue;
    merged.set(key, {
      component: r.component,
      code: r.code,
      bands: parseBands(r.bands),
      note: r.note,
      origin: 'ENTERED',
      effectiveFrom: r.effectiveFrom,
      effectiveTo: r.effectiveTo,
    });
  }
  // An expired entered price is not replaced by the older built-in one: the route is disabled.
  for (const s of BUILT_IN[book]) {
    const key = `${s.component}:${s.code}`;
    if (!merged.has(key)) merged.set(key, s);
  }
  return [...merged.values()];
}

// ─────────────────────── quote ───────────────────────

const store = (value: unknown) =>
  JSON.parse(JSON.stringify(value, (_k, v: unknown) => (typeof v === 'bigint' ? v.toString() : v))) as Prisma.InputJsonValue;
const asBig = (v: unknown) => (v === undefined || v === null ? undefined : BigInt(v as string));

function loadQuotes(json: Prisma.JsonValue): SourceQuote[] {
  return (json as unknown as SourceQuote[]).map((q) => ({
    ...q,
    cost: asBig(q.cost),
    margin: asBig(q.margin),
    fee: asBig(q.fee),
    total: asBig(q.total),
    routes: q.routes.map((r: Route) => ({
      ...r,
      collection: asBig(r.collection),
      execution: asBig(r.execution),
      other: asBig(r.other),
      cost: asBig(r.cost),
    })),
  }));
}

/** Looks a control number up and locks prices for every funding source. */
export async function quoteBill(rawReference: string, book: Book, down: readonly Rail[] = []): Promise<RoutingSimulation> {
  const reference = rawReference.replace(/\s+/g, '');
  const resolved = await simulatedBiller.resolveControlNumber(reference);
  if (!resolved) throw new AppError('CONTROL_NUMBER_NOT_RESOLVED', 'We could not find this control number. Check it and try again.', 404);
  const bill = await simulatedBiller.inquire(resolved.billerCode, reference);
  if (bill.status !== 'VERIFIED' || bill.amount === undefined) {
    throw new AppError('BILL_NOT_PAYABLE', bill.failureReason ?? 'This bill cannot be paid', 422);
  }
  return prisma.routingSimulation.create({
    data: {
      token: newQrToken(),
      book,
      reference,
      institution: resolved.billerCode === 'GEPG' ? 'Demo government office' : 'Demo school',
      payerName: bill.beneficiaryName,
      description: bill.description,
      amount: bill.amount,
      billValidUntil: bill.validUntil,
      quotes: store(quoteAll(await schedulesFor(book), bill.amount, { down })),
      quoteExpiresAt: new Date(Date.now() + QUOTE_TTL_MS),
    },
  });
}

// ─────────────────────── pay ───────────────────────

/** Confirms payments whose simulated confirmation has arrived and frees their control number. */
async function settleDue(where: Prisma.RoutingSimulationWhereInput): Promise<void> {
  const now = new Date();
  await prisma.routingSimulation.updateMany({
    where: { ...where, status: 'PROCESSING', confirmDueAt: { lte: now } },
    data: { status: 'CONFIRMED', confirmedAt: now, activeReference: null },
  });
}

async function byToken(token: string): Promise<RoutingSimulation> {
  const sim = await prisma.routingSimulation.findUnique({ where: { token } });
  if (!sim) throw new AppError('SIMULATION_NOT_FOUND', 'Look up the bill again', 404);
  return sim;
}

export async function loadSimulation(token: string): Promise<RoutingSimulation> {
  await settleDue({ token });
  return byToken(token);
}

/** The payer approved one funding source. Repeating the call returns the same payment. */
export async function authorise(token: string, source: FundingSource): Promise<RoutingSimulation> {
  const sim = await loadSimulation(token);
  if (sim.status !== 'QUOTED') return sim;
  if (sim.quoteExpiresAt <= new Date()) {
    throw new AppError('QUOTE_EXPIRED', 'These prices have expired. Check the new prices before you pay.', 409);
  }
  const quote = loadQuotes(sim.quotes).find((q) => q.source === source);
  if (!quote?.available) throw new AppError('SOURCE_UNAVAILABLE', 'This way to pay is not available for this bill', 409);

  const { route, attempts } = executeRoutes(
    quote,
    (_rail, index) => sim.reference.endsWith('111') || (sim.reference.endsWith('333') && index === 0),
  );
  await settleDue({ reference: sim.reference });
  const now = Date.now();
  try {
    // Only the first caller moves it out of QUOTED; the unique activeReference stops a second
    // quote for the same bill from being paid while this one is in flight.
    await prisma.routingSimulation.updateMany({
      where: { id: sim.id, status: 'QUOTED' },
      data: {
        source,
        fee: quote.fee,
        attempts: store(attempts),
        authorisedAt: new Date(now),
        ...(route
          ? {
              status: 'PROCESSING' as const,
              rail: route.rail,
              cost: route.cost,
              activeReference: sim.reference,
              receiptNumber: newTransactionReference().replace('SPX-', 'SIM-'),
              confirmDueAt: new Date(now + (sim.reference.endsWith('555') ? SLOW_CONFIRM_MS : CONFIRM_MS)),
            }
          : { status: 'FAILED' as const, failureReason: 'The payment could not be delivered at the price you agreed to. Nothing was charged.' }),
      },
    });
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
      throw new AppError('BILL_PAYMENT_IN_PROGRESS', 'This bill is already being paid. Wait for that payment to finish.', 409);
    }
    throw err;
  }
  return byToken(token);
}

// ─────────────────────── what the payer sees ───────────────────────

const major = (v: bigint) => fromMinorUnits(v, 2);

/** Fees and totals only. SurePesa's costs, margin and the rejected routes stay internal. */
export function presentToPayer(sim: RoutingSimulation) {
  const quotes = loadQuotes(sim.quotes);
  const fees = quotes.filter((q) => q.available).map((q) => q.fee!);
  const attempts = (sim.attempts as unknown as Attempt[] | null) ?? [];
  return {
    simulation: true,
    token: sim.token,
    priceBook: sim.book,
    status: sim.status,
    currency: 'TZS',
    quoteExpiresAt: sim.quoteExpiresAt,
    bill: {
      controlNumber: sim.reference,
      institution: sim.institution,
      payerName: sim.payerName,
      description: sim.description,
      amount: major(sim.amount),
      validUntil: sim.billValidUntil,
    },
    options: quotes.map((q) => ({
      source: q.source,
      available: q.available,
      reason: q.available ? undefined : q.reason,
      fee: q.available ? major(q.fee!) : null,
      total: q.available ? major(q.total!) : null,
      cheapest: q.available && fees.every((f) => q.fee! <= f),
    })),
    payment: sim.source && {
      source: sim.source,
      fee: sim.fee === null ? null : major(sim.fee),
      total: sim.fee === null ? null : major(sim.amount + sim.fee),
      usedFallback: sim.rail !== null && attempts.some((a) => a.outcome === 'REJECTED'),
      slow: sim.status === 'PROCESSING' && sim.authorisedAt !== null && Date.now() - sim.authorisedAt.getTime() > 2 * CONFIRM_MS,
      // A receipt only exists once the bill issuer confirmed: no early success.
      receiptNumber: sim.status === 'CONFIRMED' ? sim.receiptNumber : null,
      confirmedAt: sim.confirmedAt,
      failureReason: sim.failureReason,
    },
  };
}
