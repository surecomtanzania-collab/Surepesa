import { describe, expect, it } from 'vitest';
import { classify, probeApps, SUREPESA_APPS } from '../src/admin/app-directory';

describe('SurePesa app directory', () => {
  it('lists each app once, with an https address', () => {
    const keys = SUREPESA_APPS.map((a) => a.key);
    expect(new Set(keys).size).toBe(keys.length);
    for (const app of SUREPESA_APPS) expect(app.url).toMatch(/^https:\/\//);
  });

  it('treats sign-in protection as reachable and server errors as down', () => {
    expect(classify(200)).toBe('up');
    expect(classify(302)).toBe('protected');
    expect(classify(401)).toBe('protected');
    expect(classify(404)).toBe('down');
    expect(classify(503)).toBe('down');
  });

  it('never touches the network under test', async () => {
    let calls = 0;
    const probes = await probeApps((async () => { calls++; return new Response(null); }) as typeof fetch);
    expect(calls).toBe(0);
    expect(probes.every((p) => p.status === 'skipped')).toBe(true);
  });
});
