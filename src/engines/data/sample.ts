/**
 * ATELIER — SAMPLE DATASET
 * Layer 1 (data engine), browser-side only.
 *
 * A deterministic boutique sales dataset (seeded LCG — no Math.random)
 * so demos and future golden tests are reproducible. One row per
 * day × region × category × channel over the last 120 days:
 * 120 × 5 × 4 × 2 = 4800 rows.
 */

const SEED = 20240614;

/** Deterministic linear congruential generator mapped to [0, 1). */
function lcg(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
}

/** Round to two decimals (no thousands separators anywhere in the CSV). */
function round2(x: number): number {
  return Math.round(x * 100) / 100;
}

/** Format a Date as a local ISO date (YYYY-MM-DD). */
function isoDate(d: Date): string {
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${m}-${day}`;
}

const REGIONS = ["Regent Street", "Marais", "Ginza", "SoHo", "Midtown"];
const CATEGORIES: Array<{ name: string; price: number }> = [
  { name: "Ready-to-wear", price: 220 },
  { name: "Accessories", price: 90 },
  { name: "Footwear", price: 150 },
  { name: "Jewellery", price: 420 },
];
const CHANNELS = ["In-store", "Online"];
const DAYS = 120;
/** Amplitude of the seasonal wave (sin(day / 18)). */
const SEASONAL_AMPLITUDE = 0.15;

/**
 * Build the sample dataset as a ready-to-import CSV File.
 * Deterministic given the current date (the 120-day window ends today).
 */
export function createSampleFile(): File {
  const rand = lcg(SEED);

  // 120 consecutive ISO dates ending "today" (local time).
  const dates: string[] = [];
  const today = new Date();
  for (let i = DAYS - 1; i >= 0; i--) {
    const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() - i);
    dates.push(isoDate(d));
  }

  const lines: string[] = ["Date,Region,Category,Channel,Units,Revenue,Cost"];
  let day = 0;
  for (const date of dates) {
    for (const region of REGIONS) {
      for (const category of CATEGORIES) {
        for (const channel of CHANNELS) {
          const units = 5 + Math.floor(rand() * 76); // 5..80
          const revenue = round2(
            units * category.price * (1 + SEASONAL_AMPLITUDE * Math.sin(day / 18)),
          );
          const cost = round2(revenue * (0.42 + rand() * 0.13)); // 42%..55%
          lines.push(
            `${date},${region},${category.name},${channel},${units},${revenue},${cost}`,
          );
        }
      }
    }
    day++;
  }

  return new File([lines.join("\n") + "\n"], "boutique-sales-sample.csv", {
    type: "text/csv",
  });
}

/* ------------------------------------------------------------------ *
 * RELATIONAL SAMPLE — the classic four-table quartet
 *
 * customers (60) ──< orders (400) >── products (12), settled by
 * payments (~430): one payment per order plus a second installment
 * for ~30 seeded orders, so orders→payments stays one-to-many on
 * purpose. Foreign keys are drawn from the parent key spaces only,
 * so every join is clean by construction. Same determinism
 * discipline as createSampleFile: one seeded LCG stream and dates
 * anchored to today — never Math.random, never Date.now in values.
 * ------------------------------------------------------------------ */

const RELATIONAL_SEED = 20250811;
const RELATIONAL_DAYS = 120;
const CUSTOMER_COUNT = 60;
const ORDER_COUNT = 400;

/** First names — 30; surnames — 29 (coprime, so all 60 pairs differ). */
const FIRST_NAMES = [
  "Amelie", "Clara", "Hugo", "Ines", "Leo",
  "Margaux", "Noe", "Odette", "Pierre", "Romane",
  "Simon", "Therese", "Ugo", "Victor", "Wren",
  "Yann", "Zoe", "Adele", "Bruno", "Camille",
  "Delphine", "Etienne", "Fanny", "Gilles", "Heloise",
  "Ivan", "Jeanne", "Kevin", "Lucie", "Manon",
];

const LAST_NAMES = [
  "Moreau", "Bellamy", "Chevalier", "Laurent", "Dufour",
  "Escoffier", "Faure", "Girard", "Herve", "Isaure",
  "Joubert", "Klein", "Lambert", "Moulin", "Nakamura",
  "Ollivier", "Perrin", "Quentin", "Rousseau", "Sato",
  "Thorne", "Ullrich", "Verne", "Weber", "Xavier",
  "Yvert", "Zacharie", "Aubry", "Binoche",
];

/** Boutique cities with a fixed region each — regions stay chartable. */
const CITY_REGIONS: ReadonlyArray<{ city: string; region: string }> = [
  { city: "Paris", region: "North" },
  { city: "Lyon", region: "Central" },
  { city: "Marseille", region: "South" },
  { city: "Bordeaux", region: "West" },
  { city: "Lille", region: "North" },
  { city: "Strasbourg", region: "East" },
  { city: "Nantes", region: "West" },
  { city: "Toulouse", region: "South" },
  { city: "Dijon", region: "Central" },
  { city: "Rennes", region: "West" },
  { city: "Nice", region: "South" },
  { city: "Reims", region: "North" },
];

/** Twelve plausible boutique products — three per category. */
const PRODUCTS: ReadonlyArray<{
  id: string;
  name: string;
  category: string;
  price: number;
  cost: number;
}> = [
  { id: "P01", name: "Silk Scarf", category: "Accessories", price: 90, cost: 38 },
  { id: "P02", name: "Leather Belt", category: "Accessories", price: 110, cost: 48 },
  { id: "P03", name: "Cashmere Shawl", category: "Accessories", price: 189.5, cost: 82 },
  { id: "P04", name: "Silk Blouse", category: "Ready-to-wear", price: 238.5, cost: 117.25 },
  { id: "P05", name: "Wool Coat", category: "Ready-to-wear", price: 480, cost: 240 },
  { id: "P06", name: "Linen Dress", category: "Ready-to-wear", price: 209.75, cost: 95.5 },
  { id: "P07", name: "Suede Ankle Boot", category: "Footwear", price: 260, cost: 130 },
  { id: "P08", name: "Leather Loafer", category: "Footwear", price: 180, cost: 90 },
  { id: "P09", name: "Court Heel", category: "Footwear", price: 319.75, cost: 152.5 },
  { id: "P10", name: "Gold Cuff", category: "Jewellery", price: 420, cost: 210 },
  { id: "P11", name: "Pearl Necklace", category: "Jewellery", price: 379.25, cost: 182.25 },
  { id: "P12", name: "Silver Ring", category: "Jewellery", price: 140, cost: 63 },
];

/** Customer segments — 60% retail, 25% wholesale, 15% VIP. */
const SEGMENT_BANDS: ReadonlyArray<{ below: number; value: string }> = [
  { below: 0.6, value: "Retail" },
  { below: 0.85, value: "Wholesale" },
  { below: 1.01, value: "VIP" },
];

/** Discount steps — most orders sail out undiscounted. */
const DISCOUNT_BANDS: ReadonlyArray<{ below: number; value: number }> = [
  { below: 0.3, value: 0 },
  { below: 0.5, value: 5 },
  { below: 0.65, value: 10 },
  { below: 0.78, value: 15 },
  { below: 0.9, value: 20 },
  { below: 1.01, value: 25 },
];

const PAY_METHODS = ["Card", "Cash", "Transfer"];

/**
 * Seeded pick against cumulative bands — a roll in [0, 1) selects the
 * first band whose upper edge exceeds it. Deterministic by call order.
 */
function bandPick<T>(roll: number, bands: ReadonlyArray<{ below: number; value: T }>): T {
  for (const band of bands) {
    if (roll < band.below) return band.value;
  }
  return bands[bands.length - 1].value;
}

/** One placed order — what the payment ledger needs to settle it. */
interface PlacedOrder {
  id: number;
  /** days after the window opens (0 = RELATIONAL_DAYS − 1 days ago) */
  offset: number;
  unitPrice: number;
  units: number;
  discount: number;
}

/** Assemble a CSV File exactly the way createSampleFile does. */
function csvFile(lines: string[], name: string): File {
  return new File([lines.join("\n") + "\n"], name, { type: "text/csv" });
}

/**
 * Build the four-table relational sample — customers, products, orders,
 * payments — as ready-to-import CSV Files. Deterministic given the
 * current date (the 120-day order window ends today); every foreign
 * key exists in its parent table.
 */
export function createRelationalSampleFiles(): File[] {
  const rand = lcg(RELATIONAL_SEED);
  const today = new Date();

  /** ISO date `offset` days after the window opens (0 = 119 days ago). */
  const dayISO = (offset: number): string =>
    isoDate(
      new Date(
        today.getFullYear(),
        today.getMonth(),
        today.getDate() - (RELATIONAL_DAYS - 1) + offset,
      ),
    );

  // ---- customers ------------------------------------------------------
  const customerLines: string[] = ["CustomerID,Name,Segment,City,Region,JoinedDate"];
  for (let i = 0; i < CUSTOMER_COUNT; i++) {
    const name = `${FIRST_NAMES[i % FIRST_NAMES.length]} ${
      LAST_NAMES[(i * 7 + 3) % LAST_NAMES.length]
    }`;
    const segment = bandPick(rand(), SEGMENT_BANDS);
    const place = CITY_REGIONS[Math.floor(rand() * CITY_REGIONS.length)];
    const joined = isoDate(
      new Date(
        2022 + Math.floor(rand() * 3), // 2022..2024
        Math.floor(rand() * 12),
        1 + Math.floor(rand() * 28),
      ),
    );
    customerLines.push(
      `C${String(i + 1).padStart(3, "0")},${name},${segment},${place.city},${place.region},${joined}`,
    );
  }

  // ---- products -------------------------------------------------------
  const productLines: string[] = ["ProductID,ProductName,Category,UnitPrice,UnitCost"];
  for (const product of PRODUCTS) {
    productLines.push(
      `${product.id},${product.name},${product.category},${round2(product.price)},${round2(product.cost)}`,
    );
  }

  // ---- orders ---------------------------------------------------------
  const orderLines: string[] = [
    "OrderID,Date,CustomerID,ProductID,Channel,Units,DiscountPct",
  ];
  const placed: PlacedOrder[] = [];
  for (let i = 0; i < ORDER_COUNT; i++) {
    // Consecutive-ish days: an even sweep with seeded jitter, ending today.
    const offset = Math.min(
      RELATIONAL_DAYS - 1,
      Math.floor((i * RELATIONAL_DAYS) / ORDER_COUNT + rand()),
    );
    const customerId = `C${String(1 + Math.floor(rand() * CUSTOMER_COUNT)).padStart(3, "0")}`;
    const product = PRODUCTS[Math.floor(rand() * PRODUCTS.length)];
    const channel = CHANNELS[Math.floor(rand() * CHANNELS.length)];
    const units = 1 + Math.floor(rand() * 10); // 1..10
    const discount = bandPick(rand(), DISCOUNT_BANDS);
    const id = 10001 + i;
    orderLines.push(
      `${id},${dayISO(offset)},${customerId},${product.id},${channel},${units},${discount}`,
    );
    placed.push({ id, offset, unitPrice: product.price, units, discount });
  }

  // ---- payments -------------------------------------------------------
  const paymentLines: string[] = ["PaymentID,OrderID,Method,PaidAmount,PaidDate"];
  let paySeq = 1000; // the first payment is PAY-1001
  for (const order of placed) {
    const total = round2(order.units * order.unitPrice * (1 - order.discount / 100));
    // ~30 orders settle in two installments (~60/40): orders → payments is
    // one-to-many by design, and the two parts sum to the order total.
    const split = rand() < 0.075;
    const first = split ? round2(total * (0.58 + rand() * 0.06)) : total;
    const second = split ? round2(total - first) : null;
    const amounts = second === null ? [first] : [first, second];
    for (const amount of amounts) {
      const method = PAY_METHODS[Math.floor(rand() * PAY_METHODS.length)];
      const lag = Math.floor(rand() * 15); // settles 0..14 days after the order
      paymentLines.push(
        `PAY-${++paySeq},${order.id},${method},${amount},${dayISO(order.offset + lag)}`,
      );
    }
  }

  return [
    csvFile(customerLines, "customers-sample.csv"),
    csvFile(productLines, "products-sample.csv"),
    csvFile(orderLines, "orders-sample.csv"),
    csvFile(paymentLines, "payments-sample.csv"),
  ];
}
