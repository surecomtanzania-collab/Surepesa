import { Band, Book, Component, FundingSource, Rail, Schedule } from './engine';

/**
 * Built-in planning prices, all taken from the Gateway Vision deck (21 Dec 2026). They are NOT
 * SurePesa's contracted rates. Prices staff enter (route_tariffs) replace these one schedule at
 * a time. The CONTRACTED book starts empty on purpose: it only holds signed prices.
 */
const tzs = (major: number) => BigInt(major) * 100n;
const bands = (...rows: Array<[upTo: number | null, fee: number]>): Band[] =>
  rows.map(([upTo, fee]) => ({ upTo: upTo === null ? null : tzs(upTo), fee: tzs(fee) }));

const schedule = (component: Component, code: FundingSource | Rail | 'ALL', b: Band[], note: string): Schedule => ({
  component, code, bands: b, note, origin: 'BUILT_IN',
});

// Page 22 chart: customer fee target minus processing cost target.
const MARGIN = schedule('MARGIN', 'ALL',
  bands([5_000, 50], [10_000, 100], [50_000, 150], [200_000, 200], [500_000, 300], [1_000_000, 500], [2_000_000, 600]),
  'Page 22: fee target minus cost target');
const OTHER = schedule('OTHER', 'ALL',
  bands([5_000, 20], [10_000, 30], [50_000, 50], [2_000_000, 100]),
  'Page 13 gives 100 at TZS 100,000; smaller bills are our assumption');
const BANK = schedule('COLLECTION', 'BANK_ACCOUNT', bands([null, 0]), 'Assumes the NBC delivery price includes the bank debit');

const TARGET: Schedule[] = [
  BANK,
  schedule('COLLECTION', 'MPESA', bands([2_000_000, 400]), 'Page 15 quotes 900 at TZS 100,000 (page 19 says 500); applied to every amount'),
  schedule('COLLECTION', 'AIRTEL_MONEY', bands([2_000_000, 200]), 'Page 15 quotes 700 at TZS 100,000; applied to every amount'),
  schedule('COLLECTION', 'MIXX', bands([2_000_000, 300]), 'Page 15 quotes 800 at TZS 100,000; applied to every amount'),
  schedule('EXECUTION', 'NBC_DIRECT',
    bands([5_000, 30], [10_000, 70], [50_000, 100], [200_000, 200], [500_000, 300], [1_000_000, 400], [2_000_000, 500]),
    'Page 13 (200 at TZS 100,000) and page 22 cost targets'),
  schedule('EXECUTION', 'TIPS_VIA_NBC',
    bands([5_000, 180], [10_000, 220], [50_000, 250], [200_000, 350], [500_000, 450], [1_000_000, 550], [2_000_000, 650]),
    'Page 13: 350 at TZS 100,000; other amounts keep the same 150 gap'),
  schedule('EXECUTION', 'PROVIDER_API',
    bands([5_000, 630], [10_000, 670], [50_000, 700], [200_000, 800], [500_000, 900], [1_000_000, 1_000], [2_000_000, 1_100]),
    'Page 13: 800 at TZS 100,000; other amounts keep the same 600 gap'),
  OTHER,
  MARGIN,
];

// The deck lists prices at sample amounts; each one is applied up to the next sample.
const CLICKPESA = bands([10_000, 920], [50_000, 2_136], [100_000, 3_240], [200_000, 3_660], [500_000, 4_820], [1_000_000, 7_210]);
const CLICKPESA_NOTE = 'Page 7: ClickPesa public price; network charges come on top, so the real cost is higher';

const PUBLISHED: Schedule[] = [
  BANK,
  schedule('COLLECTION', 'MPESA', CLICKPESA, CLICKPESA_NOTE),
  schedule('COLLECTION', 'AIRTEL_MONEY', CLICKPESA, CLICKPESA_NOTE),
  schedule('COLLECTION', 'HALOPESA', CLICKPESA, CLICKPESA_NOTE),
  schedule('COLLECTION', 'MIXX',
    bands([10_000, 1_140], [50_000, 3_096], [100_000, 5_240], [200_000, 4_598], [500_000, 9_000], [1_000_000, 12_000]), CLICKPESA_NOTE),
  schedule('EXECUTION', 'NBC_DIRECT',
    bands([10_000, 0], [30_000, 200], [100_000, 500], [200_000, 1_000], [300_000, 1_500], [500_000, 2_500], [1_000_000, 3_000]),
    'Page 6: NMB retail bill price, standing in until NBC quotes one'),
  OTHER,
  MARGIN,
];

export const BUILT_IN: Record<Book, Schedule[]> = { TARGET, PUBLISHED, CONTRACTED: [] };

/** What a customer pays NMB for the same bill (page 6), at the deck's sample amounts. */
export const NMB_BENCHMARK: ReadonlyArray<{ amount: bigint; fee: bigint }> = [
  [10_000, 0], [30_000, 200], [100_000, 500], [200_000, 1_000], [300_000, 1_500], [500_000, 2_500], [1_000_000, 3_000],
].map(([amount, fee]) => ({ amount: tzs(amount!), fee: tzs(fee!) }));
