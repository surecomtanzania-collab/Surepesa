import { Router } from 'express';
import { z } from 'zod';
import { AppError } from '../../lib/errors';
import { FUNDING_SOURCES, PRICE_BOOKS, RAILS } from './engine';
import { authorise, loadSimulation, presentToPayer, quoteBill } from './routing.service';

/**
 * Simulated "Pay a government bill" (public, sandbox only): /v1/routing
 *
 *   POST /bills                 control number -> verified bill + a price per funding source
 *   GET  /bills/:token          status
 *   POST /bills/:token/approve  the payer approved one source (safe to repeat)
 *
 * Mounted only when FEATURE_ROUTING_SIMULATION is on (default: everywhere except production).
 */
export const routingRouter = Router();

// Each look-up writes a row and needs no sign-in, so cap them per address.
const WINDOW_MS = 10 * 60_000;
const MAX_LOOKUPS = 60;
const lookups = new Map<string, { count: number; resetAt: number }>();

function assertNotTooMany(ip: string): void {
  const now = Date.now();
  if (lookups.size > 5_000) for (const [k, v] of lookups) if (v.resetAt <= now) lookups.delete(k);
  const entry = lookups.get(ip);
  if (!entry || entry.resetAt <= now) {
    lookups.set(ip, { count: 1, resetAt: now + WINDOW_MS });
    return;
  }
  if (++entry.count > MAX_LOOKUPS) throw new AppError('TOO_MANY_REQUESTS', 'Too many look-ups. Wait a few minutes.', 429);
}

const token = z.string().regex(/^[0-9A-Z]{20}$/);

routingRouter.post('/bills', async (req, res) => {
  assertNotTooMany(req.ip ?? 'unknown');
  const input = z
    .object({
      controlNumber: z.string().trim().regex(/^[0-9 ]{4,40}$/, 'Enter the numbers only'),
      priceBook: z.enum(PRICE_BOOKS).default('TARGET'),
      down: z.array(z.enum(RAILS)).max(RAILS.length).default([]),
    })
    .parse(req.body);
  res.status(201).json(presentToPayer(await quoteBill(input.controlNumber, input.priceBook, input.down)));
});

routingRouter.get('/bills/:token', async (req, res) => {
  res.json(presentToPayer(await loadSimulation(token.parse(req.params.token))));
});

routingRouter.post('/bills/:token/approve', async (req, res) => {
  const { source } = z.object({ source: z.enum(FUNDING_SOURCES) }).parse(req.body);
  res.json(presentToPayer(await authorise(token.parse(req.params.token), source)));
});
