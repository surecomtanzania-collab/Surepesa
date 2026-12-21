import { Router } from 'express';
import { z } from 'zod';
import { env } from '../../config/env';
import { prisma, TX_OPTIONS } from '../../lib/prisma';
import { FUNDING_SOURCES, PRICE_BOOKS, RAILS, quoteAll, validBands } from '../../modules/routing/engine';
import { NMB_BENCHMARK } from '../../modules/routing/price-books';
import { schedulesFor } from '../../modules/routing/routing.service';
import { audit } from '../audit';
import { requirePermission } from '../auth';

/**
 * Route planning for the Gateway Vision: what each payment would cost and earn under a price
 * book, next to what NMB charges. Simulation only. Prices are never edited: a new schedule
 * supersedes the old one, so past quotes stay explainable.
 */
export const routingAdminRouter = Router();

const query = z.object({
  book: z.enum(PRICE_BOOKS).default('TARGET'),
  down: z.enum(RAILS).optional(),
});

routingAdminRouter.get('/routing', requirePermission('fees:view'), async (req, res) => {
  const { book, down } = query.parse(req.query);
  const now = new Date();
  const [schedules, targets, recent] = await Promise.all([
    schedulesFor(book, now),
    schedulesFor('TARGET', now),
    prisma.routingSimulation.findMany({ where: { status: { not: 'QUOTED' } }, orderBy: { createdAt: 'desc' }, take: 10 }),
  ]);
  res.json({
    book,
    simulatorOpen: env.FEATURE_ROUTING_SIMULATION === 'true',
    rows: NMB_BENCHMARK.map(({ amount, fee: nmbFee }) => {
      const target = quoteAll(targets, amount, { now });
      return {
        amount,
        nmbFee,
        cells: quoteAll(schedules, amount, { now, down: down ? [down] : [] }).map((q, i) => {
          const targetFee = target[i]!.fee ?? null;
          // The question that decides the business: at the fee we want to charge, what is left?
          return { ...q, targetFee, leftAtTarget: q.available && targetFee !== null ? targetFee - q.cost! : null };
        }),
      };
    }),
    schedules: schedules.map((s) => ({ ...s, expired: Boolean(s.effectiveTo && s.effectiveTo <= now) })),
    recent: recent.map((r) => ({
      id: r.id,
      reference: r.reference,
      book: r.book,
      amount: r.amount,
      source: r.source,
      rail: r.rail,
      fee: r.fee,
      cost: r.cost,
      // Confirmation is applied when the payer's page asks; show what it already is.
      status: r.status === 'PROCESSING' && r.confirmDueAt && r.confirmDueAt <= now ? 'CONFIRMED' : r.status,
      attempts: r.attempts,
      createdAt: r.createdAt,
    })),
  });
});

const minor = z.string().regex(/^(0|[1-9][0-9]{0,14})$/).transform((v) => BigInt(v));

const tariffSchema = z
  .object({
    book: z.enum(PRICE_BOOKS),
    component: z.enum(['COLLECTION', 'EXECUTION', 'OTHER', 'MARGIN']),
    code: z.string(),
    bands: z.array(z.object({ upTo: minor.nullable(), fee: minor })).min(1).max(30),
    note: z.string().trim().min(5).max(500), // the contract or tariff guide the prices come from
    effectiveFrom: z.coerce.date().optional(),
    effectiveTo: z.coerce.date().optional(),
  })
  .superRefine((t, ctx) => {
    const codes: readonly string[] = t.component === 'COLLECTION' ? FUNDING_SOURCES : t.component === 'EXECUTION' ? RAILS : ['ALL'];
    if (!codes.includes(t.code)) ctx.addIssue({ code: 'custom', path: ['code'], message: 'Not a valid code for this component' });
    if (!validBands(t.bands)) ctx.addIssue({ code: 'custom', path: ['bands'], message: 'Amounts must go up, and only the last band can be open-ended' });
    if (t.effectiveTo && t.effectiveTo <= (t.effectiveFrom ?? new Date())) {
      ctx.addIssue({ code: 'custom', path: ['effectiveTo'], message: 'The end must be after the start' });
    }
  });

routingAdminRouter.post('/routing/tariffs', requirePermission('fees:manage'), async (req, res) => {
  const input = tariffSchema.parse(req.body);
  const bands = input.bands.map((b) => ({ upTo: b.upTo?.toString() ?? null, fee: b.fee.toString() }));
  const tariff = await prisma.$transaction(async (tx) => {
    const created = await tx.routeTariff.create({ data: { ...input, bands, createdById: req.admin!.id } });
    await audit(
      {
        actorId: req.admin!.id,
        action: 'ROUTE_TARIFF_CREATED',
        entityType: 'RouteTariff',
        entityId: created.id,
        after: { book: created.book, component: created.component, code: created.code, bands, note: created.note },
      },
      tx,
    );
    return created;
  }, TX_OPTIONS);
  res.status(201).json(tariff);
});
