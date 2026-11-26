/**
 * ATELIER — DATA RELATIONSHIPS ENGINE
 * Layer 1 (data engine), pure TypeScript, browser-side only.
 *
 * PHASE 8 moves the product beyond single-CSV dashboards: datasets can be
 * JOINED (hash join, four types), UNIONED (by column name) and studied for
 * primary/foreign-key relationships — all deterministically, on this
 * device, with the evidence (match rates, fan-out, unmatched rows)
 * surfaced honestly in the previews.
 *
 * Everything here is pure and synchronous over plain grids; the callers
 * resolve datasets to their effective (prepared) views first, so a blend
 * always honours upstream transformations and calculated fields.
 */

import type {
  CellValue,
  DataColumn,
  JoinHop,
  JoinHopStats,
  JoinType,
  Relationship,
  RelationshipCandidate,
  RelationshipCardinality,
} from "./types";

/* ------------------------------------------------------------------ *
 * Grids
 * ------------------------------------------------------------------ */

/** The minimum a join/union/detection needs from a dataset. */
export interface GridLike {
  id: string;
  name: string;
  columns: DataColumn[];
  rows: CellValue[][];
}

/** Absolute cap on stored blend rows — beyond this the blend is refused. */
export const BLEND_ROW_CAP = 200_000;

/** Distinct-value cap per column during key detection (memory guard). */
const DETECT_DISTINCT_CAP = 20_000;

/** A containment below this share is not considered a relationship. */
const CONTAINMENT_THRESHOLD = 0.9;

/** Cell text used as the join key form (null/empty never match). */
function keyText(v: CellValue): string | null {
  if (v === null || v === undefined) return null;
  if (typeof v === "boolean") return v ? "true" : "false";
  const text = String(v);
  return text === "" ? null : text;
}

/* ------------------------------------------------------------------ *
 * Joins
 * ------------------------------------------------------------------ */

/** Where a blended column came from — for the preview UI. */
export interface ColumnSource {
  /** final column name in the blend */
  name: string;
  /** the original column name in its source dataset */
  original: string;
  /** dataset display name the column was pulled from */
  from: string;
  /** true when the column came from the left/base side */
  left: boolean;
}

/** What one join hop produced. */
interface HopOutcome {
  columns: DataColumn[];
  rows: CellValue[][];
  stats: JoinHopStats;
  sources: ColumnSource[];
}

/** Throw a useful error when a key field is missing. */
function columnIndex(grid: GridLike, field: string, side: string): number {
  const index = grid.columns.findIndex((c) => c.name === field);
  if (index < 0) {
    throw new Error(`${side} table “${grid.name}” has no column “${field}”.`);
  }
  return index;
}

/**
 * One deterministic hash join: `right` folded onto `left`. Column clashes
 * are qualified with the right dataset's name ("Customers.Region"); null and
 * empty keys never match (SQL semantics); left order is preserved and the
 * unmatched right rows are appended for right/outer joins.
 */
function joinOnce(
  left: GridLike,
  right: GridLike,
  leftField: string,
  rightField: string,
  joinType: JoinType,
  dropRightKey: boolean,
): HopOutcome {
  const leftKey = columnIndex(left, leftField, "Left");
  const rightKey = columnIndex(right, rightField, "Right");

  // -- the right index: key -> row numbers (null keys never join)
  const rightIndex = new Map<string, number[]>();
  for (let r = 0; r < right.rows.length; r += 1) {
    const key = keyText(right.rows[r][rightKey]);
    if (key === null) continue;
    const bucket = rightIndex.get(key);
    if (bucket === undefined) rightIndex.set(key, [r]);
    else bucket.push(r);
  }

  // -- the output schema: left columns, then the right's (minus the key when
  //    asked), clashing names qualified by the right dataset's name.
  const leftNames = new Set(left.columns.map((c) => c.name));
  const keptRight: { column: DataColumn; index: number; name: string }[] = [];
  right.columns.forEach((column, index) => {
    if (dropRightKey && index === rightKey) return;
    const name = leftNames.has(column.name) ? `${right.name}.${column.name}` : column.name;
    keptRight.push({ column, index, name });
  });

  const columns: DataColumn[] = [
    ...left.columns.map((c) => ({ ...c })),
    ...keptRight.map((k) => ({ ...k.column, name: k.name })),
  ];
  const leftWidth = left.columns.length;
  const rightWidth = keptRight.length;
  const sources: ColumnSource[] = [
    ...left.columns.map((c) => ({ name: c.name, original: c.name, from: left.name, left: true })),
    ...keptRight.map((k) => ({
      name: k.name,
      original: k.column.name,
      from: right.name,
      left: false,
    })),
  ];

  // -- the rows
  const rows: CellValue[][] = [];
  const matchedRight = new Set<number>();
  const rightHits = new Uint32Array(right.rows.length);
  let matchedLeft = 0;
  let fanOutLeft = 0;
  let fanOutRight = 0;

  /** A row padded/copied to exactly `width` cells. */
  const fit = (row: CellValue[], width: number): CellValue[] => {
    const out = row.slice(0, width);
    while (out.length < width) out.push(null);
    return out;
  };

  for (let r = 0; r < left.rows.length; r += 1) {
    const leftRow = left.rows[r];
    const key = keyText(leftRow[leftKey]);
    const hits = key === null ? undefined : rightIndex.get(key);
    if (hits !== undefined && hits.length > 0) {
      matchedLeft += 1;
      if (hits.length > 1) fanOutLeft += 1;
      const base = fit(leftRow, leftWidth);
      for (const h of hits) {
        matchedRight.add(h);
        rightHits[h] += 1;
        const rightRow = right.rows[h];
        const out = base.slice();
        for (let c = 0; c < rightWidth; c += 1) {
          out.push(keptRight[c].index < rightRow.length ? rightRow[keptRight[c].index] : null);
        }
        rows.push(out);
      }
    } else if (joinType === "left" || joinType === "outer") {
      const out = fit(leftRow, leftWidth);
      for (let c = 0; c < rightWidth; c += 1) out.push(null);
      rows.push(out);
    }
  }
  // inner drops unmatched left rows by construction (no branch pushes them).
  for (let r = 0; r < right.rows.length; r += 1) {
    if (rightHits[r] > 1) fanOutRight += 1;
  }

  // -- unmatched right rows ride along for right/outer joins
  if (joinType === "right" || joinType === "outer") {
    for (let r = 0; r < right.rows.length; r += 1) {
      if (matchedRight.has(r)) continue;
      const out: CellValue[] = [];
      for (let c = 0; c < leftWidth; c += 1) out.push(null);
      const rightRow = right.rows[r];
      for (let c = 0; c < rightWidth; c += 1) {
        out.push(keptRight[c].index < rightRow.length ? rightRow[keptRight[c].index] : null);
      }
      rows.push(out);
    }
  }

  const stats: JoinHopStats = {
    leftRows: left.rows.length,
    rightRows: right.rows.length,
    matchedLeftRows: matchedLeft,
    unmatchedLeftRows: left.rows.length - matchedLeft,
    matchedRightRows: matchedRight.size,
    unmatchedRightRows: right.rows.length - matchedRight.size,
    fanOutLeftRows: fanOutLeft,
    fanOutRightRows: fanOutRight,
    resultRows: rows.length,
    matchRate: left.rows.length > 0 ? matchedLeft / left.rows.length : 0,
  };
  return { columns, rows, stats, sources };
}

/** What a whole join chain produced. */
export interface JoinResult {
  columns: DataColumn[];
  rows: CellValue[][];
  hopStats: JoinHopStats[];
  sources: ColumnSource[];
  truncated: boolean;
}

/** A resolved hop: the hop's dataset grid plus its recipe fields. */
export interface ResolvedJoinHop extends JoinHop {
  grid: GridLike;
}

/**
 * Run a whole join chain: the base grid folded through every hop in order.
 * Deterministic, synchronous; refuses (throws) when the result would exceed
 * BLEND_ROW_CAP rows.
 */
export function computeJoinChain(base: GridLike, hops: ResolvedJoinHop[]): JoinResult {
  let columns = base.columns.map((c) => ({ ...c }));
  let rows = base.rows;
  const hopStats: JoinHopStats[] = [];
  const sources: ColumnSource[] = base.columns.map((c) => ({
    name: c.name,
    original: c.name,
    from: base.name,
    left: true,
  }));

  for (const hop of hops) {
    const outcome = joinOnce(
      { id: base.id, name: base.name, columns, rows },
      hop.grid,
      hop.leftField,
      hop.rightField,
      hop.joinType,
      hop.dropRightKey ?? false,
    );
    columns = outcome.columns;
    rows = outcome.rows;
    hopStats.push(outcome.stats);
    sources.push(...outcome.sources.filter((s) => !s.left));
    if (rows.length > BLEND_ROW_CAP) {
      throw new Error(
        `This join would produce ${rows.length.toLocaleString()} rows (over the ${BLEND_ROW_CAP.toLocaleString()}-row blend limit). Choose inner joins or prepare the tables first.`,
      );
    }
  }

  return { columns, rows, hopStats, sources, truncated: false };
}

/** Join two grids in one hop — the preview and the simple blends. */
export function computeJoin(
  base: GridLike,
  right: GridLike,
  leftField: string,
  rightField: string,
  joinType: JoinType,
  dropRightKey = false,
): JoinResult {
  return computeJoinChain(base, [
    { grid: right, leftField, rightField, joinType, dropRightKey, datasetId: right.id },
  ]);
}

/* ------------------------------------------------------------------ *
 * Union
 * ------------------------------------------------------------------ */

/** What a union produced — surfaced by the union preview. */
export interface UnionStats {
  partCount: number;
  /** rows each part contributed */
  partRows: number[];
  /** columns that first appeared with each part */
  columnsAddedPerPart: number[];
  totalRows: number;
  /** columns a part was missing (their cells arrive null) */
  missingColumnsPerPart: number[];
}

/** The union result. */
export interface UnionResult {
  columns: DataColumn[];
  rows: CellValue[][];
  stats: UnionStats;
}

/**
 * Stack two or more grids by COLUMN NAME: the union schema keeps columns in
 * first-appearance order; rows from a part missing a column carry null; a
 * type conflict widens the column to text (values stringified).
 */
export function computeUnion(parts: GridLike[]): UnionResult {
  if (parts.length === 0) throw new Error("A union needs at least one dataset.");
  if (parts.length === 1) {
    return {
      columns: parts[0].columns.map((c) => ({ ...c })),
      rows: parts[0].rows.map((r) => r.slice()),
      stats: {
        partCount: 1,
        partRows: [parts[0].rows.length],
        columnsAddedPerPart: [parts[0].columns.length],
        totalRows: parts[0].rows.length,
        missingColumnsPerPart: [0],
      },
    };
  }

  // -- schema: name -> { order, type decisions }
  interface SchemaEntry {
    name: string;
    type: string;
    presentation?: string;
    currencySymbol?: string;
    dateFormat?: string;
    firstIndex: number;
  }
  const schema = new Map<string, SchemaEntry>();
  const columnsAddedPerPart: number[] = [];
  parts.forEach((part, p) => {
    let added = 0;
    for (const column of part.columns) {
      const existing = schema.get(column.name);
      if (existing === undefined) {
        schema.set(column.name, {
          name: column.name,
          type: column.type,
          presentation: column.presentation,
          currencySymbol: column.currencySymbol,
          dateFormat: column.dateFormat,
          firstIndex: p,
        });
        added += 1;
      } else if (existing.type !== column.type) {
        // A type conflict widens to text — values are stringified.
        existing.type = "text";
        existing.presentation = undefined;
        existing.currencySymbol = undefined;
        existing.dateFormat = undefined;
      }
    }
    columnsAddedPerPart.push(added);
  });

  const names = [...schema.keys()];
  const columns: DataColumn[] = names.map((name) => {
    const entry = schema.get(name)!;
    const column: DataColumn = { name, type: entry.type as DataColumn["type"] };
    if (entry.presentation !== undefined) column.presentation = entry.presentation as DataColumn["presentation"];
    if (entry.currencySymbol !== undefined) column.currencySymbol = entry.currencySymbol;
    if (entry.dateFormat !== undefined) column.dateFormat = entry.dateFormat;
    return column;
  });

  // -- rows: each part mapped by name; absent columns null; widening
  //    stringifies values from a differently-typed source.
  const rows: CellValue[][] = [];
  const partRows: number[] = [];
  const missingColumnsPerPart: number[] = [];
  for (const part of parts) {
    const indexByName = new Map(part.columns.map((c, i) => [c.name, i]));
    const widened = new Set(
      [...schema.entries()]
        .filter(([, entry]) => entry.type === "text")
        .map(([name]) => name),
    );
    const partTypes = new Map(part.columns.map((c) => [c.name, c.type]));
    let missing = 0;
    for (const name of names) if (!indexByName.has(name)) missing += 1;
    missingColumnsPerPart.push(missing);
    for (const row of part.rows) {
      const out: CellValue[] = names.map((name) => {
        const index = indexByName.get(name);
        if (index === undefined) return null;
        const value = index < row.length ? row[index] : null;
        if (value === null || value === undefined) return null;
        return widened.has(name) && partTypes.get(name) !== "text" ? String(value) : value;
      });
      rows.push(out);
    }
    partRows.push(part.rows.length);
  }

  if (rows.length > BLEND_ROW_CAP) {
    throw new Error(
      `This union would produce ${rows.length.toLocaleString()} rows (over the ${BLEND_ROW_CAP.toLocaleString()}-row blend limit).`,
    );
  }

  return {
    columns,
    rows,
    stats: {
      partCount: parts.length,
      partRows,
      columnsAddedPerPart,
      totalRows: rows.length,
      missingColumnsPerPart,
    },
  };
}

/* ------------------------------------------------------------------ *
 * Primary & foreign key detection
 * ------------------------------------------------------------------ */

/** lowercase, punctuation-free field name — "Customer ID" → "customerid". */
function normalizeName(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]/g, "");
}

/** The singular form of a dataset name, loosely ("Customers" → "customer"). */
function singularize(name: string): string {
  const norm = normalizeName(name);
  if (norm.endsWith("ies")) return norm.slice(0, -3) + "y";
  if (norm.endsWith("ses")) return norm.slice(0, -2);
  if (norm.endsWith("s")) return norm.slice(0, -1);
  return norm;
}

/** Generic key column names ("id", "code", "key", …). */
const GENERIC_KEYS = new Set(["id", "key", "code", "no", "nr", "number", "ref", "uid"]);

/**
 * Do two column NAMES look like they could hold the same key? Strict gates:
 * equal after normalization; or a generic key qualified by its table's name
 * ("Customers.ID" ↔ "Orders.CustomerID"); or one name ending in the other.
 */
function namesPairUp(
  leftField: string,
  rightField: string,
  rightDatasetName: string,
): boolean {
  const a = normalizeName(leftField);
  const b = normalizeName(rightField);
  if (a === "" || b === "") return false;
  if (a === b) return true;
  const table = singularize(rightDatasetName);
  if (GENERIC_KEYS.has(b) && table.length >= 3 && a.includes(table)) return true;
  if (GENERIC_KEYS.has(a) && table.length >= 3 && b.includes(table)) return false; // handled from the other orientation
  if (b.length >= 3 && a.endsWith(b)) return true;
  if (a.length >= 3 && b.endsWith(a)) return true;
  return false;
}

/** One candidate key column, with its distinct value set. */
interface KeyColumn {
  field: string;
  index: number;
  values: Set<string>;
  nonNull: number;
  unique: boolean;
  capped: boolean;
}

/** The key columns of a grid: non-date/non-boolean, capped distinct values. */
function keyColumnsOf(grid: GridLike): KeyColumn[] {
  const out: KeyColumn[] = [];
  grid.columns.forEach((column, index) => {
    if (column.type === "date" || column.type === "boolean") return;
    const values = new Set<string>();
    let nonNull = 0;
    let capped = false;
    for (const row of grid.rows) {
      const key = keyText(row[index]);
      if (key === null) continue;
      nonNull += 1;
      values.add(key);
      if (values.size > DETECT_DISTINCT_CAP) {
        capped = true;
        break;
      }
    }
    if (capped) return; // too wide to reason about as a key
    out.push({ field: column.name, index, values, nonNull, unique: values.size === nonNull, capped });
  });
  return out;
}

/** Share of a's values found in b's value set. */
function containment(a: Set<string>, b: Set<string>): number {
  if (a.size === 0) return 0;
  let hit = 0;
  for (const v of a) if (b.has(v)) hit += 1;
  return hit / a.size;
}

/**
 * Detect primary/foreign-key relationships across the datasets — every
 * pair, every plausible column pair, verified against the actual values.
 * Deterministic, evidence-bearing, honest: a candidate is only proposed
 * when the containment of one side's values in the other's is ≥ 0.9.
 */
export function detectRelationshipCandidates(grids: GridLike[]): RelationshipCandidate[] {
  const candidates: RelationshipCandidate[] = [];
  const keysPerGrid = grids.map(keyColumnsOf);

  for (let i = 0; i < grids.length; i += 1) {
    for (let j = 0; j < grids.length; j += 1) {
      if (i === j) continue;
      const left = grids[i];
      const right = grids[j];
      for (const leftCol of keysPerGrid[i]) {
        for (const rightCol of keysPerGrid[j]) {
          if (!namesPairUp(leftCol.field, rightCol.field, right.name)) continue;

          const forward = containment(leftCol.values, rightCol.values);
          const backward = containment(rightCol.values, leftCol.values);
          const best = Math.max(forward, backward);
          if (best < CONTAINMENT_THRESHOLD) continue;

          // Orient: the FK side is the one whose values all resolve in the
          // other's; when both resolve completely (a full value overlap), the
          // REPEATING side is the foreign key — "many" rows citing "one".
          let fkLeft: boolean;
          if (forward > backward) fkLeft = true;
          else if (backward > forward) fkLeft = false;
          else fkLeft = !leftCol.unique || rightCol.unique;
          const matchRate = Math.max(forward, backward);
          const fkCol = fkLeft ? leftCol : rightCol;
          const pkCol = fkLeft ? rightCol : leftCol;
          const fkGrid = fkLeft ? left : right;
          const pkGrid = fkLeft ? right : left;

          let cardinality: RelationshipCardinality;
          if (pkCol.unique && fkCol.unique) cardinality = "one-to-one";
          else if (pkCol.unique) cardinality = "many-to-one";
          else if (fkCol.unique) cardinality = "one-to-many";
          else cardinality = "many-to-many";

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
            confidence,
          });
        }
      }
    }
  }

  // Deduplicate (A.f ↔ B.g and B.g ↔ A.f describe the same edge) keeping
  // the higher-confidence orientation; sort by confidence then names.
  const seen = new Map<string, RelationshipCandidate>();
  for (const candidate of candidates) {
    const pairKey = [candidate.leftDatasetId, candidate.leftField, candidate.rightDatasetId, candidate.rightField]
      .sort()
      .join("→");
    const existing = seen.get(pairKey);
    if (existing === undefined || existing.confidence < candidate.confidence) {
      seen.set(pairKey, candidate);
    }
  }
  return [...seen.values()].sort(
    (a, b) => b.confidence - a.confidence || a.leftField.localeCompare(b.leftField),
  );
}

/* ------------------------------------------------------------------ *
 * The unified workspace planner
 * ------------------------------------------------------------------ */

/** The plan for one "unified analytical workspace" blend. */
export interface WorkspacePlan {
  baseDatasetId: string;
  hops: { datasetId: string; leftField: string; rightField: string }[];
  /** human sentences about what the plan did and skipped */
  notes: string[];
}

/**
 * Plan the default unified workspace: the fact table (the dataset with the
 * most many-to-one edges — the table that *references* the others) left
 * joined with every directly-connected dimension. Tables whose join would
 * multiply the fact's rows (the fact is the referenced side — a payments
 * stream, say) are left out with a note: they can be blended by hand.
 */
export function planUnifiedWorkspace(
  grids: { id: string; name: string }[],
  relationships: Relationship[],
): WorkspacePlan | null {
  const ids = new Set(grids.map((g) => g.id));
  const usable = relationships.filter(
    (rel) => ids.has(rel.leftDatasetId) && ids.has(rel.rightDatasetId),
  );
  if (usable.length === 0) return null;

  // The fact table: the dataset that is the FOREIGN KEY side of the most
  // many-to-one edges — the table that references the others.
  const fkCount = new Map<string, number>();
  for (const rel of usable) {
    if (rel.leftDatasetId !== rel.rightDatasetId) {
      fkCount.set(rel.leftDatasetId, (fkCount.get(rel.leftDatasetId) ?? 0) + 1);
    }
  }
  let factId: string | null = null;
  let best = 0;
  for (const [id, count] of fkCount) {
    if (count > best) {
      best = count;
      factId = id;
    }
  }
  if (factId === null) return null;

  const hops: WorkspacePlan["hops"] = [];
  const notes: string[] = [];
  const skipped: string[] = [];

  for (const rel of usable) {
    if (rel.leftDatasetId !== factId) {
      // The fact is the referenced side here (or an unrelated edge): joining
      // would fan out the fact's rows — skip with a note.
      if (rel.rightDatasetId === factId) {
        const name = grids.find((g) => g.id === rel.leftDatasetId)?.name ?? "A table";
        if (!skipped.includes(name)) skipped.push(name);
      }
      continue;
    }
    if (rel.rightDatasetId === factId) continue;
    hops.push({
      datasetId: rel.rightDatasetId,
      leftField: rel.leftField,
      rightField: rel.rightField,
    });
  }

  if (hops.length === 0) return null;
  if (skipped.length > 0) {
    notes.push(
      `${skipped.join(", ")} ${skipped.length === 1 ? "was" : "were"} not folded in — joining would multiply the fact table's rows. Blend by hand in the model editor if you need it.`,
    );
  }
  notes.push(
    `Left joins keep every ${grids.find((g) => g.id === factId)?.name ?? "fact"} row; unmatched dimensions arrive empty.`,
  );
  return { baseDatasetId: factId, hops, notes };
}

/* ------------------------------------------------------------------ *
 * Naming & display helpers
 * ------------------------------------------------------------------ */

/** The default name for a blend: "Orders × Customers" / "Union of A, B, C". */
export function blendName(
  recipe: { kind: "join"; baseDatasetId: string; hops: JoinHop[] } | { kind: "union"; datasetIds: string[] },
  nameOf: (datasetId: string) => string,
): string {
  if (recipe.kind === "union") {
    const names = recipe.datasetIds.map(nameOf);
    if (names.length === 0) return "Union";
    if (names.length === 1) return `Union of ${names[0]}`;
    return `Union of ${names.slice(0, -1).join(", ")} & ${names[names.length - 1]}`;
  }
  const base = nameOf(recipe.baseDatasetId) || "Blend";
  const dims = recipe.hops.map((h) => nameOf(h.datasetId)).filter(Boolean);
  if (dims.length === 0) return base;
  return `${base} × ${dims.join(" × ")}`;
}

/** One human sentence describing a recipe ("Orders left-joined with Customers on CustomerID…"). */
export function describeRecipe(
  recipe: { kind: "join"; baseDatasetId: string; hops: JoinHop[] } | { kind: "union"; datasetIds: string[] },
  nameOf: (datasetId: string) => string,
): string {
  if (recipe.kind === "union") {
    return `Union of ${recipe.datasetIds.map(nameOf).join(" + ")}`;
  }
  const parts = recipe.hops.map(
    (hop) =>
      `${nameOf(hop.datasetId)} on ${hop.leftField} = ${hop.rightField} (${hop.joinType}-join)`,
  );
  return `${nameOf(recipe.baseDatasetId)} ${parts.length > 0 ? "← " + parts.join("; ") : "alone"}`;
}
