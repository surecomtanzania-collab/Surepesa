import { FormEvent, useState } from 'react';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { day, toMinor, when } from '../lib/format';
import { Badge, Empty, ErrorBox, Loading, PageHead, toast, useApi } from '../components/ui';

type Book = 'TARGET' | 'PUBLISHED' | 'CONTRACTED';
type Source = 'BANK_ACCOUNT' | 'MPESA' | 'AIRTEL_MONEY' | 'MIXX' | 'HALOPESA';
type Rail = 'NBC_DIRECT' | 'TIPS_VIA_NBC' | 'PROVIDER_API';
type Component = 'COLLECTION' | 'EXECUTION' | 'OTHER' | 'MARGIN';

interface Route { rail: Rail; eligible: boolean; reason?: string; collection?: string; execution?: string; other?: string; cost?: string }
interface Cell {
  source: Source; available: boolean; reason?: string; routes: Route[];
  cost?: string; margin?: string; fee?: string; targetFee: string | null; leftAtTarget: string | null;
}
interface Row { amount: string; nmbFee: string; cells: Cell[] }
interface Schedule {
  component: Component; code: string; bands: Array<{ upTo: string | null; fee: string }>; note: string;
  origin: 'BUILT_IN' | 'ENTERED'; effectiveFrom?: string; effectiveTo?: string | null; expired: boolean;
}
interface Recent {
  id: string; reference: string; book: Book; amount: string; source: Source | null; rail: Rail | null; fee: string | null; cost: string | null;
  status: 'PROCESSING' | 'CONFIRMED' | 'FAILED'; attempts: Array<{ rail: Rail; outcome: string }> | null; createdAt: string;
}
interface Data { book: Book; simulatorOpen: boolean; rows: Row[]; schedules: Schedule[]; recent: Recent[] }

const BOOKS: Record<Book, { label: string; about: string }> = {
  TARGET: { label: 'Our targets', about: 'What the vision document hopes to negotiate. Nobody has agreed to these prices.' },
  PUBLISHED: { label: "Today's public prices", about: 'ClickPesa and NMB public prices from the vision document. Mobile network charges come on top, so real costs are higher.' },
  CONTRACTED: { label: 'Signed contracts', about: 'Only prices from signed agreements. Add them below as partners send them.' },
};
const SOURCES: Record<Source, string> = { BANK_ACCOUNT: 'Bank', MPESA: 'M-Pesa', AIRTEL_MONEY: 'Airtel Money', MIXX: 'Mixx by Yas', HALOPESA: 'HaloPesa' };
const RAILS: Record<Rail, string> = { NBC_DIRECT: 'NBC direct', TIPS_VIA_NBC: 'TIPS through NBC', PROVIDER_API: 'Provider API' };
const STATUS: Record<Recent['status'], { value: string; label: string }> = {
  CONFIRMED: { value: 'SUCCESS', label: 'Paid' }, PROCESSING: { value: 'PROCESSING', label: 'In progress' }, FAILED: { value: 'FAILED', label: 'Failed' },
};

/** Whole shillings from minor units; cents only when there are any. */
function tzs(minor: string | null | undefined): string {
  if (minor == null) return '—';
  const n = Number(minor) / 100;
  return `${n < 0 ? '−' : ''}${Math.abs(n).toLocaleString('en-US', { maximumFractionDigits: 2 })}`;
}
const signed = (minor: string) => (Number(minor) > 0 ? `+${tzs(minor)}` : tzs(minor));

const LEGS: Array<{ key: string; component: Component; code: string; label: string }> = [
  ...(Object.keys(SOURCES) as Source[]).map((s) => ({ key: `COLLECTION:${s}`, component: 'COLLECTION' as const, code: s, label: `Collect from ${SOURCES[s]}` })),
  ...(Object.keys(RAILS) as Rail[]).map((r) => ({ key: `EXECUTION:${r}`, component: 'EXECUTION' as const, code: r, label: `Deliver by ${RAILS[r]}` })),
  { key: 'OTHER:ALL', component: 'OTHER', code: 'ALL', label: 'Other costs per payment' },
  { key: 'MARGIN:ALL', component: 'MARGIN', code: 'ALL', label: 'What SurePesa keeps' },
];

/**
 * Route planning for the Gateway Vision: the fee, cost and profit of a government bill for every
 * amount and funding source, under target, public or signed prices. Simulation only.
 */
export function RoutingPage() {
  const { can } = useAuth();
  const [book, setBook] = useState<Book>('TARGET');
  const [down, setDown] = useState<Rail | ''>('');
  const [view, setView] = useState<'fee' | 'left'>('fee');
  const [picked, setPicked] = useState<{ amount: string; source: Source }>({ amount: '10000000', source: 'MPESA' });
  const { data, error, loading, reload } = useApi(() => api<Data>(`/routing?book=${book}${down ? `&down=${down}` : ''}`), [book, down]);

  const row = data?.rows.find((r) => r.amount === picked.amount);
  const cell = row?.cells.find((c) => c.source === picked.source);

  return (
    <>
      <PageHead
        title="Route planning"
        subtitle="What a government bill would cost to deliver, what we would charge and what is left. A simulation: no real payments."
        actions={
          <div className="seg" role="group" aria-label="Prices to use">
            {(Object.keys(BOOKS) as Book[]).map((b) => (
              <button key={b} type="button" aria-pressed={book === b} onClick={() => setBook(b)}>{BOOKS[b].label}</button>
            ))}
          </div>
        }
      />
      {error != null && <ErrorBox error={error} />}
      {loading && !data && <div className="card"><Loading /></div>}
      {data && (
        <div className="grid" style={{ gridTemplateColumns: 'minmax(0, 1fr)' }}>
          <div className="card">
            <div className="card-head" style={{ flexWrap: 'wrap' }}>
              <div className="seg" role="group" aria-label="Show">
                <button type="button" aria-pressed={view === 'fee'} onClick={() => setView('fee')}>Customer fee</button>
                <button type="button" aria-pressed={view === 'left'} onClick={() => setView('left')}>Left at our target fee</button>
              </div>
              <label className="toolbar" style={{ fontSize: 13 }}>
                If this route stops working
                <select value={down} onChange={(e) => setDown(e.target.value as Rail | '')}>
                  <option value="">None</option>
                  {(Object.keys(RAILS) as Rail[]).map((r) => <option key={r} value={r}>{RAILS[r]}</option>)}
                </select>
              </label>
            </div>
            <p className="muted" style={{ margin: 0, padding: '12px 18px 4px', fontSize: 13.5 }}>
              {BOOKS[book].about}{' '}
              {view === 'fee'
                ? 'Each fee covers our cost plus what we keep. The small number compares it with NMB.'
                : 'If we charge the target fee, this is what remains after paying partners. A minus means we lose money on every payment.'}
            </p>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th className="num">Bill (TZS)</th><th className="num">NMB fee</th>
                    {(Object.keys(SOURCES) as Source[]).map((s) => <th key={s} className="num">{SOURCES[s]}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {data.rows.map((r) => (
                    <tr key={r.amount}>
                      <td className="num" style={{ fontWeight: 700 }}>{tzs(r.amount)}</td>
                      <td className="num muted">{r.nmbFee === '0' ? 'Free' : tzs(r.nmbFee)}</td>
                      {r.cells.map((c) => (
                        <td key={c.source} className="num">
                          <PlanCell cell={c} nmbFee={r.nmbFee} view={view} label={`${SOURCES[c.source]}, bill of ${tzs(r.amount)}`}
                            pressed={picked.amount === r.amount && picked.source === c.source}
                            onPick={() => setPicked({ amount: r.amount, source: c.source })} />
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {row && cell && <Decision key={`${book}${row.amount}${cell.source}${down}`} row={row} cell={cell} />}

          <div className="card">
            <div className="card-head"><h2>Prices in use</h2><span className="muted">{BOOKS[book].label}</span></div>
            {data.schedules.length === 0 ? <Empty>No signed prices yet, so no route can be priced.</Empty> : (
              <div className="table-wrap">
                <table>
                  <thead><tr><th>Price</th><th>Amounts and fees (TZS)</th><th>Where it comes from</th></tr></thead>
                  <tbody>
                    {LEGS.map((leg) => ({ leg, s: data.schedules.find((x) => x.component === leg.component && x.code === leg.code) })).map(({ leg, s }) => (
                      <tr key={leg.key}>
                        <td style={{ fontWeight: 600 }}>{leg.label}{s?.expired && <> <span className="badge bad">Expired</span></>}</td>
                        <td>{s ? <Bands bands={s.bands} /> : <span className="muted">No price yet</span>}</td>
                        <td className="muted" style={{ minWidth: 200 }}>
                          {s?.note ?? '—'}
                          {s?.effectiveFrom && <div>Since {day(s.effectiveFrom)}{s.effectiveTo && `, until ${day(s.effectiveTo)}`}</div>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {can('fees:manage') && <PriceForm key={book} book={book} schedules={data.schedules} onSaved={reload} />}

          <div className="card">
            <div className="card-head"><h2>Recent simulated payments</h2><span className="muted">{data.simulatorOpen ? 'From the Pay a government bill page' : 'The customer page is switched off on this server'}</span></div>
            {data.recent.length === 0 ? <Empty>No simulated payments yet.</Empty> : (
              <div className="table-wrap">
                <table>
                  <thead><tr><th>Control number</th><th className="num">Bill</th><th>Paid from</th><th>Route</th><th className="num">Fee</th><th className="num">We keep</th><th>Status</th><th>Date</th></tr></thead>
                  <tbody>
                    {data.recent.map((r) => (
                      <tr key={r.id}>
                        <td className="mono">{r.reference}</td>
                        <td className="num">{tzs(r.amount)}</td>
                        <td>{r.source ? SOURCES[r.source] : '—'}</td>
                        <td>{r.rail ? RAILS[r.rail] : '—'}{r.rail && r.attempts?.some((a) => a.outcome === 'REJECTED') && <div className="muted" style={{ fontSize: 12.5 }}>Fallback used</div>}</td>
                        <td className="num">{r.status === 'FAILED' ? '—' : tzs(r.fee)}</td>
                        <td className="num">{r.fee !== null && r.cost !== null ? tzs(String(Number(r.fee) - Number(r.cost))) : '—'}</td>
                        <td><Badge {...STATUS[r.status]} /></td>
                        <td className="muted">{when(r.createdAt)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}

function PlanCell({ cell, nmbFee, view, pressed, label, onPick }: {
  cell: Cell; nmbFee: string; view: 'fee' | 'left'; pressed: boolean; label: string; onPick: () => void;
}) {
  let main = 'No price';
  let sub = '';
  let tone = 'var(--muted)';
  if (view === 'fee' && cell.available) {
    const diff = Number(cell.fee) - Number(nmbFee);
    main = tzs(cell.fee);
    sub = diff === 0 ? 'Same as NMB' : `${tzs(String(Math.abs(diff)))} ${diff < 0 ? 'cheaper' : 'dearer'}`;
    tone = diff < 0 ? 'var(--good)' : diff > 0 ? 'var(--bad)' : 'var(--muted)';
  } else if (view === 'left' && cell.available) {
    if (cell.leftAtTarget === null) { main = '—'; sub = 'No target fee'; }
    else {
      main = signed(cell.leftAtTarget);
      sub = `Fee ${tzs(cell.targetFee)}`;
    }
  }
  const mainTone = view === 'left' && cell.leftAtTarget !== null ? (Number(cell.leftAtTarget) < 0 ? 'var(--bad)' : 'var(--good)') : cell.available ? 'var(--ink)' : 'var(--muted)';
  return (
    <button type="button" className="plan-cell" aria-pressed={pressed} aria-label={`${label}: ${main}${sub ? `, ${sub}` : ''}. Show details`} onClick={onPick}>
      <b style={{ color: mainTone }}>{main}</b>
      {sub && <small style={{ color: view === 'left' ? 'var(--muted)' : tone }}>{sub}</small>}
    </button>
  );
}

function Bands({ bands }: { bands: Schedule['bands'] }) {
  return (
    <span style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 14px', fontVariantNumeric: 'tabular-nums' }}>
      {bands.map((b, i) => (
        <span key={i} style={{ whiteSpace: 'nowrap' }}><span className="muted">{b.upTo === null ? (i === 0 ? 'Any amount' : 'Above that') : `Up to ${tzs(b.upTo)}`}:</span> <b>{tzs(b.fee)}</b></span>
      ))}
    </span>
  );
}

/** How the engine chose, and what a month of these payments would earn. */
function Decision({ row, cell }: { row: Row; cell: Cell }) {
  const [fee, setFee] = useState(String(Number(cell.targetFee ?? cell.fee ?? 0) / 100));
  const [perDay, setPerDay] = useState('24000');
  const [fixed, setFixed] = useState('20000000');
  const read = (s: string) => { const v = toMinor(s); return v === null ? null : Number(v) / 100; };
  const [f, n, x] = [read(fee), read(perDay), read(fixed)];
  const cost = cell.cost === undefined ? null : Number(cell.cost) / 100;
  const ok = cost !== null && f !== null && n !== null && x !== null;
  const left = ok ? f - cost : 0;
  const month = ok ? left * n * 30 - x : 0;
  const whole = (v: number) => `${v < 0 ? '−' : ''}${Math.abs(Math.round(v)).toLocaleString('en-US')}`;

  return (
    <div className="card">
      <div className="card-head"><h2>{SOURCES[cell.source]} pays a bill of TZS {tzs(row.amount)}</h2></div>
      <div className="table-wrap">
        <table>
          <thead><tr><th>Route</th><th className="num">Collect</th><th className="num">Deliver</th><th className="num">Other</th><th className="num">Our cost</th><th>Decision</th></tr></thead>
          <tbody>
            {cell.routes.map((r, i) => (
              <tr key={r.rail}>
                <td style={{ fontWeight: 600 }}>{RAILS[r.rail]}</td>
                <td className="num">{tzs(r.collection)}</td><td className="num">{tzs(r.execution)}</td><td className="num">{tzs(r.other)}</td>
                <td className="num" style={{ fontWeight: 700 }}>{tzs(r.cost)}</td>
                <td>{!r.eligible ? <span className="muted">Not used. {r.reason}</span>
                  : i === 0 ? <span className="badge good">Cheapest, used first</span>
                  : cell.fee !== undefined && Number(r.cost) <= Number(cell.fee) ? <span className="badge info">Fallback</span>
                  : <span className="muted">Too costly for the quoted fee</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {cost !== null && (
        <div className="card-pad grid" style={{ gap: 14, borderTop: '1px solid var(--border)' }}>
          <div className="plan-calc">
            <label className="field">Fee we charge (TZS)<input className="input" inputMode="decimal" value={fee} onChange={(e) => setFee(e.target.value)} /></label>
            <label className="field">Payments a day<input className="input" inputMode="numeric" value={perDay} onChange={(e) => setPerDay(e.target.value)} /></label>
            <label className="field">Fixed costs a month (TZS)<input className="input" inputMode="numeric" value={fixed} onChange={(e) => setFixed(e.target.value)} /></label>
          </div>
          {!ok ? <div className="alert warn">Enter numbers only.</div> : (
            <div className={`alert ${month >= 0 && left > 0 ? 'good' : 'bad'}`} aria-live="polite">
              {left > 0
                ? `Each payment leaves TZS ${whole(left)}. Over 30 days that is ${month >= 0 ? 'a profit' : 'a loss'} of TZS ${whole(Math.abs(month))} before tax. Break-even is ${whole(Math.ceil(x / (left * 30)))} payments a day.`
                : left === 0
                  ? `Each payment leaves nothing, so the fixed costs are a loss of TZS ${whole(x)} a month at any volume.`
                  : `Each payment loses TZS ${whole(-left)}, so more customers means a bigger loss: TZS ${whole(-month)} a month at this volume.`}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function PriceForm({ book, schedules, onSaved }: { book: Book; schedules: Schedule[]; onSaved: () => void }) {
  const current = (key: string) => {
    const s = schedules.find((x) => `${x.component}:${x.code}` === key);
    return s ? s.bands.map((b) => ({ upTo: b.upTo === null ? '' : String(Number(b.upTo) / 100), fee: String(Number(b.fee) / 100) })) : [{ upTo: '', fee: '' }];
  };
  const [leg, setLeg] = useState('COLLECTION:MPESA');
  const [rows, setRows] = useState(() => current('COLLECTION:MPESA'));
  const [note, setNote] = useState('');
  const [until, setUntil] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const bands = rows.map((r) => ({ upTo: r.upTo.trim() === '' ? null : toMinor(r.upTo), fee: toMinor(r.fee), open: r.upTo.trim() === '' }));
  const problem = bands.some((b) => b.fee === null || (!b.open && b.upTo === null)) ? 'Enter every amount and fee as a number.'
    : bands.some((b, i) => b.open && i < bands.length - 1) ? 'Only the last row can leave the amount empty.'
    : bands.some((b, i) => b.upTo !== null && Number(b.upTo) <= (i === 0 ? 0 : Number(bands[i - 1]!.upTo))) ? 'Amounts must go up from row to row.'
    : note.trim().length < 5 ? 'Say where the price comes from.' : null;
  const edit = (i: number, change: Partial<{ upTo: string; fee: string }>) => setRows(rows.map((r, j) => (j === i ? { ...r, ...change } : r)));

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (problem) return;
    const chosen = LEGS.find((l) => l.key === leg)!;
    setBusy(true);
    setError(null);
    try {
      await api('/routing/tariffs', {
        method: 'POST',
        body: {
          book, component: chosen.component, code: chosen.code, note: note.trim(),
          bands: bands.map((b) => ({ upTo: b.upTo, fee: b.fee })),
          ...(until ? { effectiveTo: new Date(`${until}T23:59:59+03:00`).toISOString() } : {}),
        },
      });
      toast(`${chosen.label}: new price saved.`);
      setNote(''); setUntil('');
      onSaved();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="card" onSubmit={submit}>
      <div className="card-head"><h2>Enter a new price</h2><span className="muted">Goes into “{BOOKS[book].label}” and replaces the price in use</span></div>
      <div className="card-pad grid" style={{ gap: 14 }}>
        <div className="form-grid">
          <label className="field">
            Price for
            <select value={leg} onChange={(e) => { setLeg(e.target.value); setRows(current(e.target.value)); }}>
              {LEGS.map((l) => <option key={l.key} value={l.key}>{l.label}</option>)}
            </select>
          </label>
          <label className="field">
            Valid until (optional)
            <input className="input" type="date" value={until} onChange={(e) => setUntil(e.target.value)} />
            <span className="muted" style={{ fontWeight: 400 }}>After this date the route switches off until you enter a new price.</span>
          </label>
        </div>
        <div className="grid" style={{ gap: 8 }}>
          {rows.map((r, i) => (
            <div key={i} className="plan-band">
              <label className="field">{i === 0 ? 'Bills up to (TZS)' : <span className="sr-only">Bills up to, row {i + 1}</span>}
                <input className="input" inputMode="decimal" value={r.upTo} placeholder="Empty = no limit" onChange={(e) => edit(i, { upTo: e.target.value })} /></label>
              <label className="field">{i === 0 ? 'Price per payment (TZS)' : <span className="sr-only">Price per payment, row {i + 1}</span>}
                <input className="input" inputMode="decimal" value={r.fee} onChange={(e) => edit(i, { fee: e.target.value })} /></label>
              <button type="button" className="btn sm" disabled={rows.length === 1} aria-label={`Remove row ${i + 1}`} onClick={() => setRows(rows.filter((_, j) => j !== i))}>Remove</button>
            </div>
          ))}
          <div><button type="button" className="btn sm" disabled={rows.length >= 30} onClick={() => setRows([...rows, { upTo: '', fee: '' }])}>Add a row</button></div>
        </div>
        <label className="field">
          Where this price comes from
          <input className="input" value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} placeholder="e.g. NBC offer letter, 12 Jan 2027" />
        </label>
        {error != null && <ErrorBox error={error} />}
        <div className="toolbar" style={{ justifyContent: 'flex-end' }}>
          {problem && <span className="muted" style={{ fontSize: 13 }}>{problem}</span>}
          <button className="btn primary" type="submit" disabled={problem !== null || busy}>{busy ? 'Saving…' : 'Save price'}</button>
        </div>
      </div>
    </form>
  );
}
