// src/engines/data/infer.ts
var NUMERIC_BODY = "((?:\\d{1,3}(?:,\\d{3})*|\\d+)(?:\\.\\d+)?)";
var CURRENCY_LEAD_RE = new RegExp(`^[$€£¥₹]\\s?[-+]?${NUMERIC_BODY}$`);
var CURRENCY_TRAIL_RE = new RegExp(`^[-+]?${NUMERIC_BODY}\\s?[$€£¥₹]$`);
var CURRENCY_CODE_LEAD_RE = new RegExp(`^(USD|EUR|GBP|JPY|CNY|INR|AUD|CAD|CHF)\\s?[-+]?${NUMERIC_BODY}$`, "i");
var CURRENCY_CODE_TRAIL_RE = new RegExp(`^[-+]?${NUMERIC_BODY}\\s?(USD|EUR|GBP|JPY|CNY|INR|AUD|CAD|CHF)$`, "i");
var PERCENT_RE = new RegExp(`^[-+]?${NUMERIC_BODY}\\s?%$`);
var EU_NUMERIC_BODY = "((?:\\d{1,3}(?:\\.\\d{3})*|\\d+),\\d+)";
var EU_PERCENT_RE = new RegExp(`^[-+]?${EU_NUMERIC_BODY}\\s?%$`);
var EU_CURRENCY_LEAD_RE = new RegExp(`^[$€£¥₹]\\s?[-+]?${EU_NUMERIC_BODY}$`);
var EU_CURRENCY_TRAIL_RE = new RegExp(`^[-+]?${EU_NUMERIC_BODY}\\s?[$€£¥₹]$`);
var EU_CURRENCY_CODE_LEAD_RE = new RegExp(`^(USD|EUR|GBP|JPY|CNY|INR|AUD|CAD|CHF)\\s?[-+]?${EU_NUMERIC_BODY}$`, "i");
var EU_CURRENCY_CODE_TRAIL_RE = new RegExp(`^[-+]?${EU_NUMERIC_BODY}\\s?(USD|EUR|GBP|JPY|CNY|INR|AUD|CAD|CHF)$`, "i");
var UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
var ID_SUFFIX_TOKENS = new Set([
  "id",
  "ids",
  "uuid",
  "guid",
  "sku",
  "key",
  "code",
  "ref",
  "reference",
  "no",
  "num",
  "number",
  "index",
  "seq",
  "sequence"
]);
function identifierByName(name) {
  const spaced = name.replace(/([a-z0-9])([A-Z])/g, "$1 $2");
  const tokens = spaced.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  if (tokens.length === 0)
    return false;
  return ID_SUFFIX_TOKENS.has(tokens[tokens.length - 1]);
}
var DISTINCT_CAP = 1e4;
var HEAVY_STATS_ROW_LIMIT = 500000;
var SAMPLE_SIZE = 6;
var TOP_VALUES = 8;
var UUID_PROBE_SIZE = 20;
var GEOGRAPHY_PROBE_SIZE = 20;
var GEOGRAPHY_THRESHOLD = 0.7;
var DIMENSION_MAX_DISTINCT = 50;
var NEAR_UNIQUE_RATIO = 0.95;
var HISTOGRAM_BINS = 16;
var DAY_MS = 86400000;
var GEO_DICTIONARY = new Set([
  "africa",
  "antarctica",
  "asia",
  "europe",
  "north america",
  "south america",
  "oceania",
  "north",
  "south",
  "east",
  "west",
  "central",
  "northern",
  "southern",
  "eastern",
  "western",
  "emea",
  "apac",
  "latam",
  "global",
  "national",
  "regional",
  "united states",
  "united states of america",
  "usa",
  "us",
  "u.s.",
  "america",
  "canada",
  "mexico",
  "brazil",
  "argentina",
  "chile",
  "colombia",
  "peru",
  "venezuela",
  "uruguay",
  "ecuador",
  "bolivia",
  "paraguay",
  "united kingdom",
  "uk",
  "u.k.",
  "great britain",
  "britain",
  "england",
  "scotland",
  "wales",
  "northern ireland",
  "ireland",
  "france",
  "germany",
  "italy",
  "spain",
  "portugal",
  "netherlands",
  "the netherlands",
  "belgium",
  "switzerland",
  "austria",
  "sweden",
  "norway",
  "denmark",
  "finland",
  "iceland",
  "luxembourg",
  "monaco",
  "greece",
  "turkey",
  "russia",
  "ukraine",
  "poland",
  "czech republic",
  "czechia",
  "hungary",
  "romania",
  "bulgaria",
  "croatia",
  "slovakia",
  "slovenia",
  "estonia",
  "latvia",
  "lithuania",
  "serbia",
  "belarus",
  "china",
  "japan",
  "india",
  "south korea",
  "korea",
  "north korea",
  "taiwan",
  "hong kong",
  "singapore",
  "indonesia",
  "malaysia",
  "thailand",
  "vietnam",
  "philippines",
  "pakistan",
  "bangladesh",
  "sri lanka",
  "nepal",
  "saudi arabia",
  "united arab emirates",
  "uae",
  "qatar",
  "kuwait",
  "bahrain",
  "oman",
  "israel",
  "jordan",
  "lebanon",
  "australia",
  "new zealand",
  "egypt",
  "nigeria",
  "kenya",
  "south africa",
  "morocco",
  "ghana",
  "ethiopia",
  "tanzania",
  "uganda",
  "zimbabwe",
  "senegal",
  "ivory coast",
  "alabama",
  "alaska",
  "arizona",
  "arkansas",
  "california",
  "colorado",
  "connecticut",
  "delaware",
  "florida",
  "georgia",
  "hawaii",
  "idaho",
  "illinois",
  "indiana",
  "iowa",
  "kansas",
  "kentucky",
  "louisiana",
  "maine",
  "maryland",
  "massachusetts",
  "michigan",
  "minnesota",
  "mississippi",
  "missouri",
  "montana",
  "nebraska",
  "nevada",
  "new hampshire",
  "new jersey",
  "new mexico",
  "new york",
  "north carolina",
  "north dakota",
  "ohio",
  "oklahoma",
  "oregon",
  "pennsylvania",
  "rhode island",
  "south carolina",
  "south dakota",
  "tennessee",
  "texas",
  "utah",
  "vermont",
  "virginia",
  "washington",
  "west virginia",
  "wisconsin",
  "wyoming",
  "district of columbia"
]);
function decideSemanticRole(facts) {
  if (facts.type === "date")
    return "date";
  if (facts.type === "boolean")
    return "flag";
  if (identifierByName(facts.name))
    return "identifier";
  if (facts.uuidProbe.length > 0) {
    let uuidHits = 0;
    for (const value of facts.uuidProbe) {
      if (UUID_RE.test(value))
        uuidHits++;
    }
    if (uuidHits / facts.uuidProbe.length >= 0.5)
      return "identifier";
  }
  if (facts.type !== "unknown" && facts.rowCount > 20 && facts.distinct !== null && facts.distinct === facts.rowCount) {
    return "identifier";
  }
  if (facts.type === "text") {
    if (facts.topValues.length > 0) {
      let geoHits = 0;
      for (const value of facts.topValues) {
        if (GEO_DICTIONARY.has(value.trim().toLowerCase()))
          geoHits++;
      }
      if (geoHits / facts.topValues.length >= GEOGRAPHY_THRESHOLD)
        return "geography";
    }
    if (facts.distinct !== null && facts.distinct >= 2 && facts.distinct <= DIMENSION_MAX_DISTINCT) {
      return "dimension";
    }
    return "text";
  }
  if (facts.type === "number") {
    if (facts.rowCount > 20 && facts.distinct !== null && facts.distinct / facts.rowCount >= NEAR_UNIQUE_RATIO && facts.distinct === facts.rowCount) {
      return "identifier";
    }
    return "measure";
  }
  return facts.type === "unknown" ? "unknown" : "text";
}
function quantileOf(sorted, q) {
  const n = sorted.length;
  if (n === 0)
    return 0;
  if (n === 1)
    return sorted[0];
  const pos = (n - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  if (lo === hi)
    return sorted[lo];
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}
function binValues(values, min, span) {
  const counts = new Array(HISTOGRAM_BINS).fill(0);
  for (const v of values) {
    let index = Math.floor((v - min) / span * HISTOGRAM_BINS);
    if (index >= HISTOGRAM_BINS)
      index = HISTOGRAM_BINS - 1;
    if (index < 0)
      index = 0;
    counts[index]++;
  }
  return counts;
}
function topGeographyProbe(freq) {
  if (freq.size === 0)
    return [];
  const entries = [...freq.entries()];
  entries.sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  return entries.slice(0, GEOGRAPHY_PROBE_SIZE).map(([value]) => value);
}
var ISO_DAY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
function spanInDays(a, b) {
  const ma = ISO_DAY_RE.exec(a);
  const mb = ISO_DAY_RE.exec(b);
  if (ma === null || mb === null)
    return;
  const ta = Date.UTC(Number(ma[1]), Number(ma[2]) - 1, Number(ma[3]));
  const tb = Date.UTC(Number(mb[1]), Number(mb[2]) - 1, Number(mb[3]));
  if (!Number.isFinite(ta) || !Number.isFinite(tb))
    return;
  return Math.round((tb - ta) / DAY_MS);
}
function profileDataset(columns, rows, hints) {
  const rowCount = rows.length;
  const heavyStats = rowCount <= HEAVY_STATS_ROW_LIMIT;
  const profiles = [];
  for (let c = 0;c < columns.length; c++) {
    const col = columns[c];
    let nulls = 0;
    const sample = [];
    const uuidProbe = [];
    let distinctSet = new Set;
    let distinctCapped = false;
    let min = Infinity;
    let max = -Infinity;
    let sum = 0;
    let sumSq = 0;
    let numericCount = 0;
    const numericValues = [];
    const freq = new Map;
    let totalLength = 0;
    let textCount = 0;
    let minDate = null;
    let maxDate = null;
    let trueCount = 0;
    let falseCount = 0;
    for (let r = 0;r < rowCount; r++) {
      const v = (rows[r] !== undefined ? rows[r][c] : null) ?? null;
      if (v === null || typeof v === "number" && !Number.isFinite(v)) {
        nulls++;
        continue;
      }
      if (distinctSet !== null) {
        distinctSet.add(v);
        if (distinctSet.size > DISTINCT_CAP) {
          distinctCapped = true;
          distinctSet = null;
        }
      }
      if (sample.length < SAMPLE_SIZE)
        sample.push(v);
      if (uuidProbe.length < UUID_PROBE_SIZE && typeof v === "string")
        uuidProbe.push(v);
      switch (col.type) {
        case "number": {
          if (typeof v === "number") {
            if (v < min)
              min = v;
            if (v > max)
              max = v;
            sum += v;
            sumSq += v * v;
            numericCount++;
            if (heavyStats)
              numericValues.push(v);
          }
          break;
        }
        case "text": {
          const s = typeof v === "string" ? v : String(v);
          freq.set(s, (freq.get(s) ?? 0) + 1);
          totalLength += s.length;
          textCount++;
          break;
        }
        case "date": {
          const s = typeof v === "string" ? v : String(v);
          if (minDate === null || s < minDate)
            minDate = s;
          if (maxDate === null || s > maxDate)
            maxDate = s;
          break;
        }
        case "boolean": {
          if (v === true)
            trueCount++;
          else if (v === false)
            falseCount++;
          break;
        }
        default:
          break;
      }
    }
    const profile = {
      name: col.name,
      type: col.type,
      nulls,
      distinct: distinctSet ? distinctSet.size : null,
      distinctCapped,
      sample
    };
    if (col.type === "number" && numericCount > 0) {
      profile.min = min;
      profile.max = max;
      profile.mean = sum / numericCount;
      profile.sum = sum;
      if (heavyStats) {
        numericValues.sort((a, b) => a - b);
        const mid = numericValues.length >> 1;
        profile.median = numericValues.length % 2 === 1 ? numericValues[mid] : (numericValues[mid - 1] + numericValues[mid]) / 2;
        const variance = Math.max(0, sumSq / numericCount - (sum / numericCount) ** 2);
        profile.stdDev = Math.sqrt(variance);
        const p25 = quantileOf(numericValues, 0.25);
        const p75 = quantileOf(numericValues, 0.75);
        profile.p25 = p25;
        profile.p75 = p75;
        profile.iqr = p75 - p25;
        if (profile.iqr > 0) {
          const low = p25 - 1.5 * profile.iqr;
          const high = p75 + 1.5 * profile.iqr;
          let outlierCount = 0;
          for (const v of numericValues) {
            if (v < low || v > high)
              outlierCount++;
          }
          profile.outlierCount = outlierCount;
          profile.outlierPercent = outlierCount / numericValues.length * 100;
        }
        const span = max - min;
        profile.histogram = span > 0 ? { start: min, end: max, counts: binValues(numericValues, min, span) } : { start: min, end: max, counts: [numericValues.length] };
      }
    }
    if (col.type === "text") {
      const entries = [...freq.entries()];
      entries.sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
      profile.topValues = entries.slice(0, TOP_VALUES).map(([value, count]) => ({
        value,
        count
      }));
      profile.avgLength = textCount > 0 ? totalLength / textCount : 0;
      if (textCount > 0) {
        let topSum = 0;
        for (const { count } of profile.topValues)
          topSum += count;
        profile.topValuesShare = topSum / textCount;
      }
    }
    if (col.type === "date") {
      profile.minDate = minDate ?? undefined;
      profile.maxDate = maxDate ?? undefined;
      if (minDate !== null && maxDate !== null) {
        profile.dateSpanDays = spanInDays(minDate, maxDate);
      }
    }
    if (col.type === "boolean") {
      profile.trueCount = trueCount;
      profile.falseCount = falseCount;
    }
    const hint = hints?.get(col.name);
    if (hint !== undefined) {
      if (hint.presentation !== undefined)
        profile.presentation = hint.presentation;
      if (hint.currencySymbol !== undefined)
        profile.currencySymbol = hint.currencySymbol;
      if (hint.dateFormat !== undefined)
        profile.dateFormat = hint.dateFormat;
    }
    if (distinctSet !== null) {
      profile.duplicates = rowCount - nulls - distinctSet.size;
    }
    profile.role = decideSemanticRole({
      name: col.name,
      type: col.type,
      rowCount,
      distinct: profile.distinct,
      topValues: topGeographyProbe(freq),
      uuidProbe
    });
    profiles.push(profile);
  }
  return { rowCount, columnCount: columns.length, columns: profiles };
}

// src/engines/data/intelligence.ts
var MAX_KPI_COUNT = 6;
var TOP_MEASURE_KPI_COUNT = 3;
var MAX_SUGGESTIONS = 8;
var MAX_RELATIONSHIPS = 10;
var MAX_QUALITY_NOTES = 5;
var TREND_MEASURE_COUNT = 2;
var COMPARISON_MIN_DISTINCT = 2;
var COMPARISON_MAX_DISTINCT = 25;
var COMPOSITION_MAX_DISTINCT = 7;
var CORRELATION_MEASURE_COUNT = 4;
var CORRELATION_ROW_SAMPLE = 1e5;
var CORRELATION_MIN_R = 0.45;
var DUPLICATE_ROW_LIMIT = 200000;
var UUID_PROBE_LIMIT = 20;
var GRAIN_DAY_MAX_DAYS = 90;
var GRAIN_MONTH_MAX_DAYS = 730;
var GRAIN_QUARTER_MAX_DAYS = 2920;
var MEASURE_KEYWORD_WEIGHTS = [
  { pattern: /\b(sales|revenue|turnover|income|gross)\b/i, weight: 5 },
  { pattern: /\b(profit|margin|earnings)\b/i, weight: 4 },
  { pattern: /\b(amount|total|value)\b/i, weight: 3 },
  { pattern: /\b(cost|expense|spend)\b/i, weight: 3 },
  { pattern: /\b(price|rate)\b/i, weight: 2 },
  { pattern: /\b(quantity|units|volume|count|orders)\b/i, weight: 2 }
];
var REVENUE_LIKE_RE = /\b(sales|revenue|turnover|gross)\b/i;
var PROFIT_LIKE_RE = /\b(profit|earnings)\b/i;
var COST_LIKE_RE = /\b(cost|expense|spend)\b/i;
var UNITS_LIKE_RE = /\b(units|quantity|volume|orders|count)\b/i;
var ADDITIVE_NAME_RE = /\b(sales|revenue|profit|cost|amount|total|units|quantity|count)\b/i;
var ISO_DAY_RE2 = /^(\d{4})-(\d{2})-(\d{2})$/;
function slug(name) {
  const s = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  return s === "" ? "col" : s;
}
function round2(x) {
  return Math.round(x * 100) / 100;
}
function round1(x) {
  return Math.round(x * 10) / 10;
}
function measureScore(name) {
  let score = 1;
  for (const { pattern, weight } of MEASURE_KEYWORD_WEIGHTS) {
    if (weight > score && pattern.test(name))
      score = weight;
  }
  return score;
}
function grainForDays(days) {
  if (days === undefined)
    return "month";
  if (days <= GRAIN_DAY_MAX_DAYS)
    return "day";
  if (days <= GRAIN_MONTH_MAX_DAYS)
    return "month";
  if (days <= GRAIN_QUARTER_MAX_DAYS)
    return "quarter";
  return "year";
}
function spanInDays2(a, b) {
  const ma = ISO_DAY_RE2.exec(a);
  const mb = ISO_DAY_RE2.exec(b);
  if (ma === null || mb === null)
    return;
  const ta = Date.UTC(Number(ma[1]), Number(ma[2]) - 1, Number(ma[3]));
  const tb = Date.UTC(Number(mb[1]), Number(mb[2]) - 1, Number(mb[3]));
  if (!Number.isFinite(ta) || !Number.isFinite(tb))
    return;
  return Math.round((tb - ta) / 86400000);
}
function daysOfColumn(ref) {
  const p = ref.profile;
  if (p === undefined)
    return;
  if (p.dateSpanDays !== undefined)
    return p.dateSpanDays;
  if (p.minDate !== undefined && p.maxDate !== undefined) {
    return spanInDays2(p.minDate, p.maxDate);
  }
  return;
}
function probeUuids(rows, index) {
  const probe = [];
  for (let r = 0;r < rows.length && probe.length < UUID_PROBE_LIMIT; r++) {
    const v = rows[r][index] ?? null;
    if (typeof v === "string")
      probe.push(v);
  }
  return probe;
}
function pearson(xs, ys) {
  const n = xs.length;
  if (n < 2)
    return null;
  let sumX = 0;
  let sumY = 0;
  for (let i = 0;i < n; i++) {
    sumX += xs[i];
    sumY += ys[i];
  }
  const meanX = sumX / n;
  const meanY = sumY / n;
  let numerator = 0;
  let squaresX = 0;
  let squaresY = 0;
  for (let i = 0;i < n; i++) {
    const dx = xs[i] - meanX;
    const dy = ys[i] - meanY;
    numerator += dx * dy;
    squaresX += dx * dx;
    squaresY += dy * dy;
  }
  const denominator = Math.sqrt(squaresX * squaresY);
  if (denominator === 0)
    return null;
  const r = numerator / denominator;
  return Number.isFinite(r) ? Math.max(-1, Math.min(1, r)) : null;
}
function collectPairs(rows, a, b) {
  const xs = [];
  const ys = [];
  const limit = Math.min(rows.length, CORRELATION_ROW_SAMPLE);
  for (let r = 0;r < limit; r++) {
    const row = rows[r];
    const va = row[a] ?? null;
    const vb = row[b] ?? null;
    if (typeof va === "number" && Number.isFinite(va) && typeof vb === "number" && Number.isFinite(vb)) {
      xs.push(va);
      ys.push(vb);
    }
  }
  return { xs, ys };
}
function emptyReport(rowCount) {
  return {
    measures: [],
    dimensions: [],
    dateColumns: [],
    identifiers: [],
    geography: [],
    flags: [],
    kpis: [],
    suggestions: [],
    relationships: [],
    derivedMeasures: [],
    dateGrain: null,
    quality: {
      totalRows: rowCount,
      completeRows: 0,
      duplicateRows: 0,
      missingCells: 0,
      missingPercent: 0,
      outlierColumns: [],
      notes: [rowCount === 0 ? "Dataset has no rows" : "Dataset has no columns"]
    }
  };
}
function buildIntelligence(profile, columns, rows) {
  const rowCount = rows.length;
  const columnCount = columns.length;
  if (rowCount === 0 || columnCount === 0)
    return emptyReport(rowCount);
  const refs = columns.map((col, i) => {
    const p = profile.columns[i];
    const role = p !== undefined && p.role !== undefined ? p.role : decideSemanticRole({
      name: col.name,
      type: col.type,
      rowCount,
      distinct: p !== undefined ? p.distinct ?? null : null,
      topValues: p !== undefined ? (p.topValues ?? []).map((t) => t.value) : [],
      uuidProbe: probeUuids(rows, i)
    });
    return {
      name: col.name,
      index: i,
      role,
      profile: p,
      presentation: p?.presentation ?? col.presentation,
      currencySymbol: p?.currencySymbol ?? col.currencySymbol
    };
  });
  const measures = [];
  const dimensions = [];
  const dateColumns = [];
  const identifiers = [];
  const geography = [];
  const flags = [];
  for (const ref of refs) {
    switch (ref.role) {
      case "measure":
        measures.push(ref);
        break;
      case "dimension":
        dimensions.push(ref);
        break;
      case "date":
        dateColumns.push(ref);
        break;
      case "identifier":
        identifiers.push(ref);
        break;
      case "geography":
        geography.push(ref);
        break;
      case "flag":
        flags.push(ref);
        break;
      default:
        break;
    }
  }
  const ranked = measures.map((ref) => ({ ref, score: measureScore(ref.name) }));
  ranked.sort((a, b) => b.score - a.score || a.ref.index - b.ref.index);
  const orderedMeasures = ranked.map((entry) => entry.ref);
  const primary = orderedMeasures[0];
  const second = orderedMeasures[1];
  const measureSums = new Map;
  for (const ref of measures)
    measureSums.set(ref.index, { sum: 0, count: 0 });
  for (const row of rows) {
    for (const ref of measures) {
      const v = row[ref.index] ?? null;
      if (typeof v !== "number" || !Number.isFinite(v))
        continue;
      const acc = measureSums.get(ref.index);
      if (acc === undefined)
        continue;
      acc.sum += v;
      acc.count++;
    }
  }
  const sumOf = (ref) => {
    if (ref.profile !== undefined && ref.profile.sum !== undefined)
      return ref.profile.sum;
    const acc = measureSums.get(ref.index);
    return acc !== undefined && acc.count > 0 ? acc.sum : null;
  };
  const meanOf = (ref) => {
    if (ref.profile !== undefined && ref.profile.mean !== undefined)
      return ref.profile.mean;
    const acc = measureSums.get(ref.index);
    return acc !== undefined && acc.count > 0 ? acc.sum / acc.count : null;
  };
  const findMeasure = (pattern) => orderedMeasures.find((ref) => pattern.test(ref.name));
  const revenueLike = findMeasure(REVENUE_LIKE_RE);
  const profitLike = findMeasure(PROFIT_LIKE_RE);
  const costLike = findMeasure(COST_LIKE_RE);
  const unitsLike = findMeasure(UNITS_LIKE_RE);
  const sumOrNull = (ref) => ref !== undefined ? sumOf(ref) : null;
  const derivedMeasures = [];
  if (revenueLike !== undefined && profitLike !== undefined && revenueLike.index !== profitLike.index) {
    const sRev = sumOrNull(revenueLike);
    const sProf = sumOrNull(profitLike);
    if (sRev !== null && sRev !== 0 && sProf !== null && Number.isFinite(sProf / sRev)) {
      derivedMeasures.push({
        name: "Profit margin",
        formula: `${profitLike.name} ÷ ${revenueLike.name}`,
        columns: [profitLike.name, revenueLike.name],
        value: sProf / sRev * 100,
        presentation: "percent",
        note: "Share of revenue kept as profit"
      });
    }
  }
  if (revenueLike !== undefined && costLike !== undefined && revenueLike.index !== costLike.index) {
    const sRev = sumOrNull(revenueLike);
    const sCost = sumOrNull(costLike);
    if (sRev !== null && sRev !== 0 && sCost !== null && Number.isFinite((sRev - sCost) / sRev)) {
      derivedMeasures.push({
        name: "Gross margin",
        formula: `(${revenueLike.name} − ${costLike.name}) ÷ ${revenueLike.name}`,
        columns: [revenueLike.name, costLike.name],
        value: (sRev - sCost) / sRev * 100,
        presentation: "percent",
        note: "Share of revenue left after cost"
      });
    }
  }
  if (revenueLike !== undefined && unitsLike !== undefined && revenueLike.index !== unitsLike.index) {
    const sRev = sumOrNull(revenueLike);
    const sUnits = sumOrNull(unitsLike);
    if (sRev !== null && sUnits !== null && sUnits !== 0 && Number.isFinite(sRev / sUnits)) {
      derivedMeasures.push({
        name: "Average order value",
        formula: `${revenueLike.name} ÷ ${unitsLike.name}`,
        columns: [revenueLike.name, unitsLike.name],
        value: sRev / sUnits,
        presentation: revenueLike.presentation === "currency" ? "currency" : "decimal",
        currencySymbol: revenueLike.currencySymbol,
        note: "Revenue per unit sold"
      });
    }
  }
  if (profitLike !== undefined && costLike !== undefined && profitLike.index !== costLike.index) {
    const sProf = sumOrNull(profitLike);
    const sCost = sumOrNull(costLike);
    if (sCost !== null && sCost !== 0 && sProf !== null && Number.isFinite(sProf / sCost)) {
      derivedMeasures.push({
        name: "Return on cost",
        formula: `${profitLike.name} ÷ ${costLike.name}`,
        columns: [profitLike.name, costLike.name],
        value: sProf / sCost * 100,
        presentation: "percent",
        note: "Profit generated per unit of cost"
      });
    }
  }
  const kpis = [
    {
      id: "kpi-records",
      label: "Records",
      column: "",
      agg: "count",
      value: rowCount,
      presentation: "integer",
      formula: "COUNT(*)"
    }
  ];
  for (const ref of orderedMeasures.slice(0, TOP_MEASURE_KPI_COUNT)) {
    const useAverage = ref.presentation === "percent" || ref.presentation !== "currency" && !ADDITIVE_NAME_RE.test(ref.name);
    const value = useAverage ? meanOf(ref) : sumOf(ref);
    kpis.push({
      id: `kpi-${useAverage ? "avg" : "sum"}-${slug(ref.name)}`,
      label: `${useAverage ? "Average" : "Total"} ${ref.name}`,
      column: ref.name,
      agg: useAverage ? "avg" : "sum",
      value: value ?? 0,
      presentation: ref.presentation,
      currencySymbol: ref.currencySymbol,
      formula: `${useAverage ? "AVG" : "SUM"}(${ref.name})`
    });
  }
  for (const derived of derivedMeasures) {
    if (kpis.length >= MAX_KPI_COUNT)
      break;
    kpis.push({
      id: `kpi-derived-${slug(derived.name)}`,
      label: derived.name,
      column: "",
      agg: "derived",
      value: derived.value,
      presentation: derived.presentation,
      currencySymbol: derived.currencySymbol,
      formula: derived.formula
    });
  }
  const cappedKpis = kpis.slice(0, MAX_KPI_COUNT);
  const relationships = [];
  if (primary !== undefined) {
    for (const dateRef of dateColumns) {
      const p = dateRef.profile;
      const n = p !== undefined ? p.distinct ?? rowCount - p.nulls : rowCount;
      const note = p !== undefined && p.minDate !== undefined && p.maxDate !== undefined ? `${n} distinct dates between ${p.minDate} and ${p.maxDate} — ready for time series` : `${n} distinct dates — ready for time series`;
      relationships.push({ a: primary.name, b: dateRef.name, type: "measure-date", note });
    }
  }
  const comparisonDims = [...dimensions, ...geography].map((ref) => ({ ref, distinct: ref.profile?.distinct ?? null })).filter((d) => d.distinct !== null && d.distinct >= COMPARISON_MIN_DISTINCT && d.distinct <= COMPARISON_MAX_DISTINCT);
  for (const measure of [primary, second]) {
    if (measure === undefined)
      continue;
    for (const dim of comparisonDims) {
      relationships.push({
        a: measure.name,
        b: dim.ref.name,
        type: dim.ref.role === "geography" ? "measure-geography" : "measure-dimension",
        note: `Slices ${measure.name} across ${dim.distinct} values of ${dim.ref.name}`
      });
    }
  }
  const correlationPairCounts = new Map;
  const correlationMeasures = orderedMeasures.slice(0, CORRELATION_MEASURE_COUNT);
  for (let i = 0;i < correlationMeasures.length; i++) {
    for (let j = i + 1;j < correlationMeasures.length; j++) {
      const pair = collectPairs(rows, correlationMeasures[i].index, correlationMeasures[j].index);
      const r = pearson(pair.xs, pair.ys);
      if (r === null || Math.abs(r) < CORRELATION_MIN_R)
        continue;
      const rounded = round2(r);
      correlationPairCounts.set(`${correlationMeasures[i].name}\x1F${correlationMeasures[j].name}`, pair.xs.length);
      relationships.push({
        a: correlationMeasures[i].name,
        b: correlationMeasures[j].name,
        type: "measure-measure",
        correlation: rounded,
        note: `r = ${rounded} — ${r > 0 ? "moves together" : "moves opposite"}`
      });
    }
  }
  const cappedRelationships = relationships.slice(0, MAX_RELATIONSHIPS);
  const suggestions = [];
  if (primary !== undefined) {
    const trendMeasures = orderedMeasures.slice(0, TREND_MEASURE_COUNT);
    for (const dateRef of dateColumns) {
      const p = dateRef.profile;
      const grain = grainForDays(daysOfColumn(dateRef));
      const n = p !== undefined ? p.distinct ?? rowCount - p.nulls : rowCount;
      for (let i = 0;i < trendMeasures.length; i++) {
        const measure = trendMeasures[i];
        suggestions.push({
          id: `sug-trend-${slug(measure.name)}-${slug(dateRef.name)}`,
          kind: "trend",
          title: `${measure.name} over time`,
          description: `Aggregate by ${grain} across ${n} distinct dates`,
          measure: measure.name,
          dimension: dateRef.name,
          dateGrain: grain,
          strength: i === 0 ? 0.9 : 0.85
        });
      }
    }
  }
  if (primary !== undefined) {
    for (const dim of comparisonDims) {
      suggestions.push({
        id: `sug-compare-${slug(primary.name)}-${slug(dim.ref.name)}`,
        kind: "comparison",
        title: `${primary.name} by ${dim.ref.name}`,
        description: `Compare ${dim.distinct} ${dim.ref.name} values by total ${primary.name}`,
        measure: primary.name,
        dimension: dim.ref.name,
        strength: dim.ref.role === "geography" ? 0.82 : 0.8
      });
    }
  }
  const compositionDims = [...dimensions, ...geography, ...flags].map((ref) => ({ ref, distinct: ref.profile?.distinct ?? null })).filter((d) => d.distinct !== null && d.distinct >= COMPARISON_MIN_DISTINCT && d.distinct <= COMPOSITION_MAX_DISTINCT);
  for (const dim of compositionDims) {
    suggestions.push({
      id: `sug-share-${slug(dim.ref.name)}`,
      kind: "composition",
      title: `Share of rows by ${dim.ref.name}`,
      description: `Row counts across ${dim.distinct} values`,
      dimension: dim.ref.name,
      strength: 0.6
    });
  }
  for (const rel of relationships) {
    if (rel.type !== "measure-measure")
      continue;
    const n = correlationPairCounts.get(`${rel.a}\x1F${rel.b}`) ?? 0;
    suggestions.push({
      id: `sug-corr-${slug(rel.a)}-${slug(rel.b)}`,
      kind: "correlation",
      title: `${rel.a} vs ${rel.b}`,
      description: `r = ${rel.correlation} over ${n} paired rows`,
      measure: rel.a,
      secondMeasure: rel.b,
      strength: 0.55
    });
  }
  for (const ref of orderedMeasures) {
    const p = ref.profile;
    const outliers = p?.outlierCount ?? 0;
    const range = (p?.max ?? 0) - (p?.min ?? 0);
    const iqr = p?.iqr ?? 0;
    const spread = iqr > 0 && range > 8 * iqr;
    if (outliers <= 0 && !spread)
      continue;
    suggestions.push({
      id: `sug-dist-${slug(ref.name)}`,
      kind: "distribution",
      title: `Distribution of ${ref.name}`,
      description: outliers > 0 ? `${outliers} outliers beyond 1.5×IQR` : `Wide spread across ${round2(range)}`,
      measure: ref.name,
      strength: 0.5
    });
  }
  for (const derived of derivedMeasures) {
    suggestions.push({
      id: `sug-derived-${slug(derived.name)}`,
      kind: "derived",
      title: `${derived.name} — available as a metric`,
      description: derived.formula,
      measure: derived.name,
      strength: 0.65
    });
  }
  suggestions.sort((a, b) => b.strength - a.strength);
  const cappedSuggestions = suggestions.slice(0, MAX_SUGGESTIONS);
  let dateGrain = null;
  if (dateColumns.length > 0) {
    const dateRef = dateColumns[0];
    const days = daysOfColumn(dateRef);
    const grain = grainForDays(days);
    dateGrain = {
      column: dateRef.name,
      grain,
      reason: days !== undefined ? `${days} days of data → ${grain} grain` : `Date span unknown → ${grain} grain`
    };
  }
  let completeRows = 0;
  let missingCells = 0;
  for (const row of rows) {
    let complete = true;
    for (let c = 0;c < columnCount; c++) {
      const v = row[c] ?? null;
      if (v === null) {
        complete = false;
        missingCells++;
      }
    }
    if (complete)
      completeRows++;
  }
  const missingPercent = rowCount > 0 && columnCount > 0 ? round1(missingCells / (rowCount * columnCount) * 100) : 0;
  let duplicateRows = -1;
  if (rowCount <= DUPLICATE_ROW_LIMIT) {
    const seen = new Map;
    for (const row of rows) {
      const key = row.map((v) => `${typeof v}:${String(v)}`).join("\x1F");
      seen.set(key, (seen.get(key) ?? 0) + 1);
    }
    let duplicates = 0;
    for (const count of seen.values())
      duplicates += count - 1;
    duplicateRows = duplicates;
  }
  const outlierColumns = [];
  let outlierWorstName = "";
  let outlierWorstCount = 0;
  for (const col of profile.columns) {
    const count = col.outlierCount ?? 0;
    const percent = col.outlierPercent ?? 0;
    if (count > 0 && percent >= 0.5) {
      outlierColumns.push(col.name);
      if (count > outlierWorstCount) {
        outlierWorstName = col.name;
        outlierWorstCount = count;
      }
    }
  }
  const notes = [];
  const columnsWithMissing = profile.columns.filter((col) => col.nulls > 0);
  if (columnsWithMissing.length > 0 && missingCells > 0) {
    const worst = columnsWithMissing.reduce((a, b) => b.nulls > a.nulls ? b : a);
    notes.push(`${columnsWithMissing.length} columns contain missing values (${worst.name} is ${round1(worst.nulls / rowCount * 100)}% empty)`);
  } else {
    notes.push(`All ${columnCount} columns are fully populated`);
  }
  if (duplicateRows === -1) {
    notes.push("Duplicate-row check skipped — dataset larger than 200,000 rows");
  } else if (duplicateRows > 0) {
    notes.push(`${duplicateRows} rows are exact duplicates`);
  }
  if (outlierWorstCount > 0) {
    notes.push(`${outlierWorstName} carries ${outlierWorstCount} outliers beyond 1.5×IQR`);
  }
  if (dateColumns.length > 0) {
    const p = dateColumns[0].profile;
    if (p !== undefined && p.minDate !== undefined && p.maxDate !== undefined) {
      notes.push(`Dates span ${p.minDate} → ${p.maxDate} (${daysOfColumn(dateColumns[0]) ?? "?"} days)`);
    }
  }
  const quality = {
    totalRows: rowCount,
    completeRows,
    duplicateRows,
    missingCells,
    missingPercent,
    outlierColumns,
    notes: notes.slice(0, MAX_QUALITY_NOTES)
  };
  return {
    measures: orderedMeasures.map((ref) => ref.name),
    dimensions: dimensions.map((ref) => ref.name),
    dateColumns: dateColumns.map((ref) => ref.name),
    identifiers: identifiers.map((ref) => ref.name),
    geography: geography.map((ref) => ref.name),
    flags: flags.map((ref) => ref.name),
    kpis: cappedKpis,
    suggestions: cappedSuggestions,
    relationships: cappedRelationships,
    derivedMeasures,
    dateGrain,
    quality
  };
}

// src/engines/data/relationships.ts
var DETECT_DISTINCT_CAP = 20000;
var CONTAINMENT_THRESHOLD = 0.9;
function keyText(v) {
  if (v === null || v === undefined)
    return null;
  if (typeof v === "boolean")
    return v ? "true" : "false";
  const text = String(v);
  return text === "" ? null : text;
}
function normalizeName(name) {
  return name.toLowerCase().replace(/[^a-z0-9]/g, "");
}
function singularize(name) {
  const norm = normalizeName(name);
  if (norm.endsWith("ies"))
    return norm.slice(0, -3) + "y";
  if (norm.endsWith("ses"))
    return norm.slice(0, -2);
  if (norm.endsWith("s"))
    return norm.slice(0, -1);
  return norm;
}
var GENERIC_KEYS = new Set(["id", "key", "code", "no", "nr", "number", "ref", "uid"]);
function namesPairUp(leftField, rightField, rightDatasetName) {
  const a = normalizeName(leftField);
  const b = normalizeName(rightField);
  if (a === "" || b === "")
    return false;
  if (a === b)
    return true;
  const table = singularize(rightDatasetName);
  if (GENERIC_KEYS.has(b) && table.length >= 3 && a.includes(table))
    return true;
  if (GENERIC_KEYS.has(a) && table.length >= 3 && b.includes(table))
    return false;
  if (b.length >= 3 && a.endsWith(b))
    return true;
  if (a.length >= 3 && b.endsWith(a))
    return true;
  return false;
}
function keyColumnsOf(grid) {
  const out = [];
  grid.columns.forEach((column, index) => {
    if (column.type === "date" || column.type === "boolean")
      return;
    const values = new Set;
    let nonNull = 0;
    let capped = false;
    for (const row of grid.rows) {
      const key = keyText(row[index]);
      if (key === null)
        continue;
      nonNull += 1;
      values.add(key);
      if (values.size > DETECT_DISTINCT_CAP) {
        capped = true;
        break;
      }
    }
    if (capped)
      return;
    out.push({ field: column.name, index, values, nonNull, unique: values.size === nonNull, capped });
  });
  return out;
}
function containment(a, b) {
  if (a.size === 0)
    return 0;
  let hit = 0;
  for (const v of a)
    if (b.has(v))
      hit += 1;
  return hit / a.size;
}
function detectRelationshipCandidates(grids) {
  const candidates = [];
  const keysPerGrid = grids.map(keyColumnsOf);
  for (let i = 0;i < grids.length; i += 1) {
    for (let j = 0;j < grids.length; j += 1) {
      if (i === j)
        continue;
      const left = grids[i];
      const right = grids[j];
      for (const leftCol of keysPerGrid[i]) {
        for (const rightCol of keysPerGrid[j]) {
          if (!namesPairUp(leftCol.field, rightCol.field, right.name))
            continue;
          const forward = containment(leftCol.values, rightCol.values);
          const backward = containment(rightCol.values, leftCol.values);
          const best = Math.max(forward, backward);
          if (best < CONTAINMENT_THRESHOLD)
            continue;
          let fkLeft;
          if (forward > backward)
            fkLeft = true;
          else if (backward > forward)
            fkLeft = false;
          else
            fkLeft = !leftCol.unique || rightCol.unique;
          const matchRate = Math.max(forward, backward);
          const fkCol = fkLeft ? leftCol : rightCol;
          const pkCol = fkLeft ? rightCol : leftCol;
          const fkGrid = fkLeft ? left : right;
          const pkGrid = fkLeft ? right : left;
          let cardinality;
          if (pkCol.unique && fkCol.unique)
            cardinality = "one-to-one";
          else if (pkCol.unique)
            cardinality = "many-to-one";
          else if (fkCol.unique)
            cardinality = "one-to-many";
          else
            cardinality = "many-to-many";
          const nameAgreement = normalizeName(fkCol.field) === normalizeName(pkCol.field);
          const confidence = Math.min(1, matchRate + (nameAgreement ? 0.15 : 0));
          candidates.push({
            leftDatasetId: fkGrid.id,
            leftField: fkCol.field,
            rightDatasetId: pkGrid.id,
            rightField: pkCol.field,
            cardinality,
            matchRate,
            leftDistinct: fkCol.values.size,
            rightDistinct: pkCol.values.size,
            confidence
          });
        }
      }
    }
  }
  const seen = new Map;
  for (const candidate of candidates) {
    const pairKey = [candidate.leftDatasetId, candidate.leftField, candidate.rightDatasetId, candidate.rightField].sort().join("→");
    const existing = seen.get(pairKey);
    if (existing === undefined || existing.confidence < candidate.confidence) {
      seen.set(pairKey, candidate);
    }
  }
  return [...seen.values()].sort((a, b) => b.confidence - a.confidence || a.leftField.localeCompare(b.leftField));
}

// src/workers/analysis.worker.ts
self.addEventListener("message", (event) => {
  const message = event.data;
  try {
    switch (message.kind) {
      case "detect-relationships": {
        const value = detectRelationshipCandidates(message.grids);
        reply({ id: message.id, ok: true, value });
        return;
      }
      case "intelligence": {
        const value = buildIntelligence(message.profile, message.columns, message.rows);
        reply({ id: message.id, ok: true, value });
        return;
      }
      case "profile": {
        const value = profileDataset(message.columns, message.rows, message.hints);
        reply({ id: message.id, ok: true, value });
        return;
      }
    }
  } catch (error) {
    reply({
      id: message.id,
      ok: false,
      error: error instanceof Error ? error.message : "The calculation failed."
    });
  }
});
function reply(payload) {
  self.postMessage(payload);
}
