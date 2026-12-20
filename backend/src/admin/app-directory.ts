import { env } from '../config/env';

/**
 * Every SurePesa product that faces a customer, merchant, agent or staff member.
 * The admin System page probes each one so operations can see at a glance what is up.
 */
export interface SurePesaApp {
  key: string;
  name: string;
  audience: string;
  url: string;
}

export const SUREPESA_APPS: SurePesaApp[] = [
  { key: 'api', name: 'Gateway API', audience: 'Every app', url: 'https://surepesa-api.vercel.app/health' },
  { key: 'landing', name: 'Landing page', audience: 'Public', url: 'https://surepesa-landing.vercel.app/' },
  { key: 'merchant', name: 'Merchant dashboard', audience: 'Businesses', url: 'https://surepesa-merchant.vercel.app/' },
  { key: 'pos', name: 'POS terminal', audience: 'Cashiers', url: 'https://surepesa-pos.vercel.app/' },
  { key: 'admin', name: 'Admin console', audience: 'SURECOM staff', url: 'https://surepesa-admin.vercel.app/' },
  { key: 'wakala', name: 'Wakala & Business V2', audience: 'Agents, outlets', url: 'https://surepesa-mobile.vercel.app/' },
  { key: 'diner', name: 'Diner', audience: 'Restaurants, guests', url: 'https://diner-delta.vercel.app/' },
  { key: 'commerce', name: 'Commerce', audience: 'Online sellers', url: 'https://commerce-eta-swart-98.vercel.app/' },
  { key: 'wallet', name: 'Personal wallet (paused)', audience: 'Existing customers', url: 'https://surepesa-app.vercel.app/' },
];

export type AppProbeStatus = 'up' | 'protected' | 'down' | 'skipped';

export interface AppProbe extends SurePesaApp {
  status: AppProbeStatus;
  httpStatus: number | null;
  latencyMs: number;
}

/**
 * One GET per app, without following redirects. A redirect or 401/403 means the app is
 * answering behind Vercel sign-in protection, which counts as reachable ("protected").
 * Tests never call the network, so probes are skipped there.
 */
export async function probeApps(fetchImpl: typeof fetch = fetch): Promise<AppProbe[]> {
  if (env.NODE_ENV === 'test') {
    return SUREPESA_APPS.map((a) => ({ ...a, status: 'skipped', httpStatus: null, latencyMs: 0 }));
  }
  return Promise.all(
    SUREPESA_APPS.map(async (app): Promise<AppProbe> => {
      const started = Date.now();
      try {
        const res = await fetchImpl(app.url, { redirect: 'manual', signal: AbortSignal.timeout(8_000) });
        await res.body?.cancel().catch(() => undefined);
        return { ...app, status: classify(res.status), httpStatus: res.status, latencyMs: Date.now() - started };
      } catch {
        return { ...app, status: 'down', httpStatus: null, latencyMs: Date.now() - started };
      }
    }),
  );
}

export function classify(httpStatus: number): AppProbeStatus {
  if (httpStatus >= 200 && httpStatus < 300) return 'up';
  if ((httpStatus >= 300 && httpStatus < 400) || httpStatus === 401 || httpStatus === 403) return 'protected';
  return 'down';
}
