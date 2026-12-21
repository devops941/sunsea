import fs from "fs";
import path from "path";
import crypto from "crypto";
import { livePrisma, dropSchemaPrisma, getSchemaPrisma } from "../../config/prisma";
import { env } from "../../config/env";
import { ApiError } from "../../utils/ApiError";
import type {
  ArchiveSequenceData,
  ArchiveTableData,
  ArchiveUploadEntry,
} from "./backupArchive.util";

const IDENT_RE = /^[a-zA-Z0-9_]+$/;
export const SCHEMA_NAME_RE = /^sunsea_restore_[a-z0-9_]+$/;

// Metadata tables stored only in public and preserved across Full Restore
export const BACKUP_META_TABLES = new Set([
  "backup_records",
  "backup_schedules",
  "restore_sessions",
  "_prisma_migrations",
]);

export const FULL_RESTORE_PRESERVED_TABLES = new Set([
  "backup_records",
  "backup_schedules",
  "restore_sessions",
  "user_sessions",
  "_prisma_migrations",
]);

// Parent-child FK relationships for selective & FY child filtering
const FY_DATE_COLUMN_MAP: Record<string, string> = {
  vouchers: "date",
  sales_orders: "orderDate",
  sales_invoices: "invoice_date",
  purchase_orders: "poDate",
  grn_invoices: "grn_date",
  expenses: "date",
  petty_cash_entries: "entryDate",
  sales_returns: "returnDate",
  purchase_returns: "returnDate",
  stock_journals: "journalDate",
  stock_adjustments: "adjustment_date",
  hourly_productions: "productionDate",
  daily_production_plans: "production_date",
  production_wastages: "recordedAt",
  goods_dispatches: "dispatchDate",
  production_orders: "order_date",
  sales_rep_daily_entries: "entryDate",
  telecaller_call_logs: "calledAt",
  telecaller_follow_ups: "scheduledAt",
  eod_stock_snapshots: "snapshotDate",
  attendance_records: "date",
  audit_log: "changedAt",
};

const FY_CHILD_RELATIONS: Record<
  string,
  { parentTable: string; fkCol: string; parentPkCol: string }
> = {
  journal_items: { parentTable: "vouchers", fkCol: "voucherId", parentPkCol: "id" },
  sales_order_items: {
    parentTable: "sales_orders",
    fkCol: "salesOrderId",
    parentPkCol: "id",
  },
  sales_invoice_items: {
    parentTable: "sales_invoices",
    fkCol: "salesInvoiceId",
    parentPkCol: "id",
  },
  sales_invoice_payments: {
    parentTable: "sales_invoices",
    fkCol: "salesInvoiceId",
    parentPkCol: "id",
  },
  purchase_order_items: {
    parentTable: "purchase_orders",
    fkCol: "purchaseOrderId",
    parentPkCol: "id",
  },
  grn_invoice_items: {
    parentTable: "grn_invoices",
    fkCol: "grnInvoiceId",
    parentPkCol: "id",
  },
  grn_invoice_payments: {
    parentTable: "grn_invoices",
    fkCol: "grnInvoiceId",
    parentPkCol: "id",
  },
  sales_return_items: {
    parentTable: "sales_returns",
    fkCol: "salesReturnId",
    parentPkCol: "id",
  },
  purchase_return_items: {
    parentTable: "purchase_returns",
    fkCol: "purchaseReturnId",
    parentPkCol: "id",
  },
  stock_journal_items: {
    parentTable: "stock_journals",
    fkCol: "stockJournalId",
    parentPkCol: "id",
  },
  stock_adjustment_items: {
    parentTable: "stock_adjustments",
    fkCol: "stockAdjustmentId",
    parentPkCol: "id",
  },
  daily_plan_operators: {
    parentTable: "daily_production_plans",
    fkCol: "dailyPlanId",
    parentPkCol: "id",
  },
  goods_dispatch_items: {
    parentTable: "goods_dispatches",
    fkCol: "dispatchId",
    parentPkCol: "id",
  },
  production_order_history: {
    parentTable: "production_orders",
    fkCol: "production_order_id",
    parentPkCol: "production_order_id",
  },
};

export const SELECTIVE_MODULE_TABLES: Record<string, string[]> = {
  ACCOUNTS: [
    "account_ledgers",
    "vouchers",
    "journal_items",
    "expenses",
    "petty_cash_entries",
    "accounting_periods",
    "sales_returns",
    "sales_return_items",
    "purchase_returns",
    "purchase_return_items",
  ],
  SALES: [
    "customer_types",
    "customer_grades",
    "customers",
    "customer_addresses",
    "sales_orders",
    "sales_order_items",
    "sales_invoices",
    "sales_invoice_items",
    "sales_invoice_payments",
    "sales_reps",
    "sales_rep_customers",
    "sales_rep_daily_entries",
    "telecallers",
    "telecaller_customers",
    "telecaller_call_logs",
    "telecaller_follow_ups",
  ],
  PURCHASE: [
    "suppliers",
    "supplier_addresses",
    "supplier_material_prices",
    "purchase_orders",
    "purchase_order_items",
    "grn_invoices",
    "grn_invoice_items",
    "grn_invoice_payments",
  ],
  INVENTORY: [
    "stores",
    "store_locations",
    "locations",
    "categories",
    "units_of_measure",
    "raw_materials",
    "raw_material_transactions",
    "finished_goods_stocks",
    "finished_goods_transactions",
    "stock_adjustments",
    "stock_adjustment_items",
    "stock_journals",
    "stock_journal_items",
    "eod_stock_snapshots",
    "products",
    "sales_products",
    "sales_product_stocks",
    "sales_product_components",
    "product_images",
  ],
  PRODUCTION: [
    "machines",
    "shifts",
    "bill_of_materials",
    "production_steps",
    "production_orders",
    "production_order_history",
    "weekly_machine_programs",
    "daily_production_plans",
    "daily_plan_operators",
    "hourly_productions",
    "production_wastages",
    "goods_dispatches",
    "goods_dispatch_items",
    "machine_oee_snapshots",
    "product_shift_records",
    "product_shift_record_operators",
    "product_capacity_history",
  ],
  PAYROLL: [
    "departments",
    "employees",
    "attendance_records",
    "employee_payroll_configs",
    "payroll_configs",
    "payroll_runs",
    "payroll_results",
    "salary_advances",
    "employee_permanent_deductions",
  ],
};

function assertIdent(name: string, label = "identifier"): string {
  if (!IDENT_RE.test(name)) {
    throw new ApiError(400, `Unsafe ${label}: ${name}`);
  }
  return `"${name}"`;
}

export function getFinancialYearBounds(fy: string): { start: Date; end: Date } {
  const match = fy.trim().match(/^(\d{4})[-/](\d{2,4})$/);
  if (!match) {
    throw new ApiError(
      400,
      'Invalid Financial Year format. Expected e.g. "2025-26".'
    );
  }
  const startYear = parseInt(match[1], 10);
  const endYearRaw = parseInt(match[2], 10);
  const endYear = endYearRaw < 100 ? Math.floor(startYear / 100) * 100 + endYearRaw : endYearRaw;

  return {
    start: new Date(Date.UTC(startYear, 3, 1, 0, 0, 0, 0)), // Apr 1
    end: new Date(Date.UTC(endYear, 2, 31, 23, 59, 59, 999)), // Mar 31
  };
}

interface ColumnMeta {
  name: string;
  dataType: string;
  udtName: string;
  isNullable: boolean;
  columnDefault: string | null;
}

interface ForeignKeyEdge {
  childTable: string;
  parentTable: string;
  childCol: string;
}

async function getPublicTableCatalog(): Promise<{
  orderedTables: string[];
  columnsByTable: Map<string, ColumnMeta[]>;
  selfFkByTable: Map<string, { childCol: string; pkCol: string }>;
}> {
  const tablesRaw: { tablename: string }[] = await livePrisma.$queryRawUnsafe(`
    SELECT tablename
    FROM pg_tables
    WHERE schemaname = 'public'
    ORDER BY tablename
  `);

  const allTables = tablesRaw
    .map((r) => r.tablename)
    .filter((t) => !BACKUP_META_TABLES.has(t));

  const colsRaw: {
    table_name: string;
    column_name: string;
    data_type: string;
    udt_name: string;
    is_nullable: string;
    is_generated: string;
    column_default: string | null;
  }[] = await livePrisma.$queryRawUnsafe(`
    SELECT table_name, column_name, data_type, udt_name, is_nullable, is_generated, column_default
    FROM information_schema.columns
    WHERE table_schema = 'public'
    ORDER BY table_name, ordinal_position
  `);

  const columnsByTable = new Map<string, ColumnMeta[]>();
  for (const c of colsRaw) {
    if (BACKUP_META_TABLES.has(c.table_name)) continue;
    // Skip PostgreSQL generated columns and tsvector (Prisma Unsupported) columns
    if (c.is_generated === "ALWAYS" || c.udt_name === "tsvector") continue;
    const list = columnsByTable.get(c.table_name) || [];
    list.push({
      name: c.column_name,
      dataType: c.data_type,
      udtName: c.udt_name,
      isNullable: c.is_nullable === "YES",
      columnDefault: c.column_default,
    });
    columnsByTable.set(c.table_name, list);
  }

  const fkRaw: {
    child_table: string;
    child_col: string;
    parent_table: string;
    parent_col: string;
  }[] = await livePrisma.$queryRawUnsafe(`
    SELECT
      tc.table_name AS child_table,
      kcu.column_name AS child_col,
      ccu.table_name AS parent_table,
      ccu.column_name AS parent_col
    FROM information_schema.table_constraints tc
    JOIN information_schema.key_column_usage kcu
      ON tc.constraint_name = kcu.constraint_name
      AND tc.table_schema = kcu.table_schema
    JOIN information_schema.constraint_column_usage ccu
      ON ccu.constraint_name = tc.constraint_name
      AND ccu.table_schema = tc.table_schema
    WHERE tc.constraint_type = 'FOREIGN KEY'
      AND tc.table_schema = 'public'
  `);

  const tableSet = new Set(allTables);
  const deps = new Map<string, Set<string>>();
  const selfFkByTable = new Map<string, { childCol: string; pkCol: string }>();

  for (const t of allTables) {
    deps.set(t, new Set());
  }

  for (const fk of fkRaw) {
    if (!tableSet.has(fk.child_table) || !tableSet.has(fk.parent_table)) continue;
    if (fk.child_table === fk.parent_table) {
      selfFkByTable.set(fk.child_table, {
        childCol: fk.child_col,
        pkCol: fk.parent_col,
      });
      continue;
    }
    deps.get(fk.child_table)?.add(fk.parent_table);
  }

  // Kahn's topological sort (parents first, children after) with cycle-breaking
  const inDegree = new Map<string, number>();
  const childrenMap = new Map<string, string[]>();
  for (const t of allTables) {
    const parents = deps.get(t)!;
    inDegree.set(t, parents.size);
    for (const p of parents) {
      const list = childrenMap.get(p) || [];
      list.push(t);
      childrenMap.set(p, list);
    }
  }

  const visited = new Set<string>();
  const orderedTables: string[] = [];
  const queue: string[] = [];
  for (const [t, deg] of inDegree.entries()) {
    if (deg === 0) queue.push(t);
  }

  while (orderedTables.length < allTables.length) {
    if (queue.length === 0) {
      // Break cycle by picking the unvisited table with the lowest remaining inDegree
      let bestTable = "";
      let bestDeg = Infinity;
      for (const t of allTables) {
        if (visited.has(t)) continue;
        const deg = inDegree.get(t) ?? 0;
        if (deg < bestDeg) {
          bestDeg = deg;
          bestTable = t;
        }
      }
      if (!bestTable) break;
      queue.push(bestTable);
    }

    const current = queue.shift()!;
    if (visited.has(current)) continue;
    visited.add(current);
    orderedTables.push(current);

    for (const child of childrenMap.get(current) || []) {
      if (visited.has(child)) continue;
      const nextDeg = (inDegree.get(child) || 1) - 1;
      inDegree.set(child, nextDeg);
      if (nextDeg <= 0) queue.push(child);
    }
  }

  return { orderedTables, columnsByTable, selfFkByTable };
}

function serializeCellValue(value: any, col: ColumnMeta): any {
  if (value === null || value === undefined) return null;
  if (typeof value === "bigint") return value.toString();
  if (value instanceof Date) return value.toISOString();
  if (Buffer.isBuffer(value)) {
    return { __sunseaType: "bytes", base64: value.toString("base64") };
  }
  if (
    typeof value === "object" &&
    typeof value.toFixed === "function" &&
    typeof value.toString === "function"
  ) {
    // Prisma.Decimal
    return value.toString();
  }
  if (col.udtName === "json" || col.udtName === "jsonb") {
    return { __sunseaType: "json", value };
  }
  return value;
}

export async function getCurrentSchemaVersion(): Promise<string> {
  const tablesRaw: { tablename: string }[] = await livePrisma.$queryRawUnsafe(`
    SELECT tablename
    FROM pg_tables
    WHERE schemaname = 'public'
    ORDER BY tablename
  `);
  const colsRaw: { table_name: string; column_name: string; udt_name: string }[] =
    await livePrisma.$queryRawUnsafe(`
      SELECT table_name, column_name, udt_name
      FROM information_schema.columns
      WHERE table_schema = 'public'
      ORDER BY table_name, column_name
    `);
  const sig = JSON.stringify({
    tables: tablesRaw.map((t) => t.tablename),
    cols: colsRaw,
  });
  return `pg-${tablesRaw.length}t-${crypto.createHash("sha256").update(sig).digest("hex").slice(0, 12)}`;
}

async function collectLocalUploads(): Promise<ArchiveUploadEntry[]> {
  const root = env.UPLOAD_DIR;
  if (!fs.existsSync(root)) return [];

  const entries: ArchiveUploadEntry[] = [];
  const walk = async (dir: string) => {
    const items = await fs.promises.readdir(dir, { withFileTypes: true });
    for (const item of items) {
      const fullPath = path.join(dir, item.name);
      if (item.isDirectory()) {
        await walk(fullPath);
      } else if (item.isFile()) {
        const stat = await fs.promises.stat(fullPath);
        // Cap individual inline asset size to 20MB to avoid memory spikes
        if (stat.size <= 20 * 1024 * 1024) {
          const buf = await fs.promises.readFile(fullPath);
          const rel = path.relative(root, fullPath).replace(/\\/g, "/");
          entries.push({
            relativePath: rel,
            base64Content: buf.toString("base64"),
            size: stat.size,
          });
        }
      }
    }
  };

  await walk(root);
  return entries;
}

export async function restoreLocalUploads(uploads: ArchiveUploadEntry[]): Promise<number> {
  if (!uploads || uploads.length === 0) return 0;
  const root = path.resolve(env.UPLOAD_DIR);
  await fs.promises.mkdir(root, { recursive: true });

  let count = 0;
  for (const entry of uploads) {
    const normalizedRel = entry.relativePath.replace(/^\/+/, "");
    const targetPath = path.resolve(root, normalizedRel);
    // Path traversal guard
    if (!targetPath.startsWith(root + path.sep) && targetPath !== root) {
      continue;
    }
    await fs.promises.mkdir(path.dirname(targetPath), { recursive: true });
    await fs.promises.writeFile(
      targetPath,
      Buffer.from(entry.base64Content, "base64")
    );
    count++;
  }
  return count;
}

/**
 * Exports database tables + sequences + local uploads according to scope:
 * - FULL: all business & auth tables
 * - FINANCIAL_YEAR: masters/config + date-filtered transactions for the FY (with FK closure)
 * - SELECTIVE: core auth/company masters + requested module tables
 */
export async function exportDatabaseSnapshot(options: {
  scope: "FULL" | "FINANCIAL_YEAR" | "SELECTIVE";
  financialYear?: string;
  modules?: string[];
}): Promise<{
  tables: ArchiveTableData[];
  sequences: ArchiveSequenceData[];
  uploads: ArchiveUploadEntry[];
  tableRowCounts: Record<string, number>;
  rowCountTotal: number;
  schemaVersion: string;
}> {
  const { orderedTables, columnsByTable } = await getPublicTableCatalog();
  const schemaVersion = await getCurrentSchemaVersion();

  let allowedSelectiveSet: Set<string> | null = null;
  if (options.scope === "SELECTIVE" && options.modules && options.modules.length > 0) {
    // Always preserve core company + users + roles + stores + currencies for referential context
    allowedSelectiveSet = new Set([
      "companies",
      "business_places",
      "admins",
      "users",
      "roles",
      "permissions",
      "role_permissions",
      "departments",
      "system_settings",
      "invoice_settings",
      "email_configs",
      "whatsapp_configs",
      "account_ledgers",
      "customers",
      "suppliers",
      "employees",
      "stores",
      "locations",
      "products",
      "sales_products",
      "raw_materials",
    ]);
    for (const mod of options.modules) {
      for (const tbl of SELECTIVE_MODULE_TABLES[mod] || []) {
        allowedSelectiveSet.add(tbl);
      }
    }
  }

  let fyBounds: { start: Date; end: Date } | null = null;
  if (options.scope === "FINANCIAL_YEAR") {
    if (!options.financialYear) {
      throw new ApiError(400, "Financial Year is required for FY Backup.");
    }
    fyBounds = getFinancialYearBounds(options.financialYear);
  }

  // Track kept parent IDs per table when filtering by Financial Year
  const keptParentIds = new Map<string, any[]>();
  const tables: ArchiveTableData[] = [];
  const tableRowCounts: Record<string, number> = {};
  let rowCountTotal = 0;

  const selectResults = new Map<string, Record<string, any>[]>();
  const tablesToFetch = orderedTables.filter(
    (t) => (!allowedSelectiveSet || allowedSelectiveSet.has(t)) && (columnsByTable.get(t)?.length || 0) > 0
  );

  // Separate non-child tables (fetch in parallel batches of 6 for high throughput)
  const nonChildTables = tablesToFetch.filter((t) => !(fyBounds && FY_CHILD_RELATIONS[t]));
  const childTables = tablesToFetch.filter((t) => Boolean(fyBounds && FY_CHILD_RELATIONS[t]));

  for (let i = 0; i < nonChildTables.length; i += 6) {
    const chunk = nonChildTables.slice(i, i + 6);
    await Promise.all(
      chunk.map(async (tableName) => {
        const cols = columnsByTable.get(tableName) || [];
        const safeTable = assertIdent(tableName, "table");
        const selectColsSql = cols.map((c) => assertIdent(c.name, "column")).join(", ");
        let rawRows: Record<string, any>[] = [];

        if (fyBounds && FY_DATE_COLUMN_MAP[tableName]) {
          const dateCol = FY_DATE_COLUMN_MAP[tableName];
          if (cols.some((c) => c.name === dateCol)) {
            const safeCol = assertIdent(dateCol, "column");
            rawRows = await livePrisma.$queryRawUnsafe(
              `SELECT ${selectColsSql} FROM "public".${safeTable} WHERE ${safeCol} >= $1 AND ${safeCol} <= $2`,
              fyBounds.start,
              fyBounds.end
            );
            const relEntry = Object.values(FY_CHILD_RELATIONS).find((r) => r.parentTable === tableName);
            const pkCol = relEntry?.parentPkCol || "id";
            if (cols.some((c) => c.name === pkCol)) {
              keptParentIds.set(tableName, rawRows.map((r) => r[pkCol]));
            }
          } else {
            rawRows = await livePrisma.$queryRawUnsafe(
              `SELECT ${selectColsSql} FROM "public".${safeTable}`
            );
          }
        } else {
          rawRows = await livePrisma.$queryRawUnsafe(
            `SELECT ${selectColsSql} FROM "public".${safeTable}`
          );
        }
        selectResults.set(tableName, rawRows);
      })
    );
  }

  for (let i = 0; i < childTables.length; i += 6) {
    const chunk = childTables.slice(i, i + 6);
    await Promise.all(
      chunk.map(async (tableName) => {
        const cols = columnsByTable.get(tableName) || [];
        const safeTable = assertIdent(tableName, "table");
        const selectColsSql = cols.map((c) => assertIdent(c.name, "column")).join(", ");
        const rel = FY_CHILD_RELATIONS[tableName];
        const parentIds = keptParentIds.get(rel.parentTable);
        let rawRows: Record<string, any>[] = [];

        if (parentIds && parentIds.length === 0) {
          rawRows = [];
        } else if (parentIds && parentIds.length > 0) {
          const allChildRows: Record<string, any>[] =
            await livePrisma.$queryRawUnsafe(`SELECT ${selectColsSql} FROM "public".${safeTable}`);
          const idSet = new Set(parentIds.map((v) => String(v)));
          rawRows = allChildRows.filter((r) => idSet.has(String(r[rel.fkCol])));
        } else {
          rawRows = await livePrisma.$queryRawUnsafe(
            `SELECT ${selectColsSql} FROM "public".${safeTable}`
          );
        }
        selectResults.set(tableName, rawRows);
      })
    );
  }

  for (const tableName of orderedTables) {
    const rawRows = selectResults.get(tableName);
    if (!rawRows) continue;
    const cols = columnsByTable.get(tableName) || [];

    const serializedRows = rawRows.map((row) => {
      const out: Record<string, any> = {};
      for (const col of cols) {
        out[col.name] = serializeCellValue(row[col.name], col);
      }
      return out;
    });

    tables.push({
      name: tableName,
      columns: cols.map((c) => ({
        name: c.name,
        dataType: c.dataType,
        udtName: c.udtName,
        isNullable: c.isNullable,
      })),
      rows: serializedRows,
    });

    tableRowCounts[tableName] = serializedRows.length;
    rowCountTotal += serializedRows.length;
  }

  // Export sequences for serial/bigserial identity preservation
  const seqRaw: {
    sequencename: string;
    last_value: bigint | number | null;
  }[] = await livePrisma.$queryRawUnsafe(`
    SELECT sequencename, last_value
    FROM pg_sequences
    WHERE schemaname = 'public'
  `);

  const sequences: ArchiveSequenceData[] = seqRaw
    .filter((s) => s.last_value !== null && s.last_value !== undefined)
    .map((s) => ({
      tableName: "",
      columnName: "",
      sequenceName: s.sequencename,
      lastValue: String(s.last_value),
    }));

  const uploads = await collectLocalUploads();

  return {
    tables,
    sequences,
    uploads,
    tableRowCounts,
    rowCountTotal,
    schemaVersion,
  };
}

function getColumnCast(
  col: { dataType: string; udtName: string },
  targetSchema: string,
  enumSet?: Set<string>
): string {
  const { dataType, udtName } = col;
  if (dataType === "USER-DEFINED") {
    return `::${assertIdent(targetSchema, "schema")}.${assertIdent(udtName, "enum")}`;
  }
  if (dataType === "ARRAY") {
    const elemUdt = udtName.startsWith("_") ? udtName.slice(1) : udtName;
    if (enumSet?.has(elemUdt) || /[A-Z]/.test(elemUdt)) {
      return `::${assertIdent(targetSchema, "schema")}.${assertIdent(elemUdt, "enum")}[]`;
    }
    switch (elemUdt) {
      case "int2":
        return "::smallint[]";
      case "int4":
        return "::int[]";
      case "int8":
        return "::bigint[]";
      case "numeric":
        return "::numeric[]";
      case "bool":
        return "::boolean[]";
      case "uuid":
        return "::uuid[]";
      default:
        return "::text[]";
    }
  }
  switch (udtName) {
    case "int2":
      return "::smallint";
    case "int4":
      return "::int";
    case "int8":
      return "::bigint";
    case "numeric":
      return "::numeric";
    case "float4":
      return "::real";
    case "float8":
      return "::double precision";
    case "bool":
      return "::boolean";
    case "uuid":
      return "::uuid";
    case "date":
      return "::date";
    case "timestamp":
      return "::timestamp";
    case "timestamptz":
      return "::timestamptz";
    case "json":
      return "::json";
    case "jsonb":
      return "::jsonb";
    case "bytea":
      return "::bytea";
    default:
      return "::text";
  }
}

function deserializeParamValue(
  raw: any,
  col: { dataType: string; udtName: string }
): any {
  if (raw === null || raw === undefined) return null;

  if (typeof raw === "object" && raw.__sunseaType === "bytes") {
    return Buffer.from(raw.base64, "base64");
  }
  if (typeof raw === "object" && raw.__sunseaType === "json") {
    return JSON.stringify(raw.value);
  }
  if (col.udtName === "json" || col.udtName === "jsonb") {
    return JSON.stringify(raw);
  }
  if (col.udtName === "date" || col.udtName === "timestamp" || col.udtName === "timestamptz") {
    return new Date(raw);
  }
  return raw;
}

async function insertTableRowsParameterized(
  tx: any,
  targetSchema: string,
  table: ArchiveTableData,
  existingColumns: Set<string>,
  selfFk?: { childCol: string; pkCol: string }
): Promise<void> {
  if (!table.rows || table.rows.length === 0) return;

  const validCols = table.columns.filter((c) => existingColumns.has(c.name));
  if (validCols.length === 0) return;

  const safeSchema = assertIdent(targetSchema, "schema");
  const safeTable = assertIdent(table.name, "table");
  const colListSql = validCols.map((c) => assertIdent(c.name, "column")).join(", ");

  // Order rows parent-first if there is a self-referencing FK
  let orderedRows = table.rows;
  if (selfFk) {
    const remaining = [...table.rows];
    const insertedIds = new Set<string>();
    const sorted: Record<string, any>[] = [];
    let guard = 0;
    while (remaining.length > 0 && guard < table.rows.length + 5) {
      guard++;
      let progressed = false;
      for (let i = 0; i < remaining.length; i++) {
        const row = remaining[i];
        const parentVal = row[selfFk.childCol];
        if (parentVal === null || parentVal === undefined || insertedIds.has(String(parentVal))) {
          sorted.push(row);
          if (row[selfFk.pkCol] !== undefined && row[selfFk.pkCol] !== null) {
            insertedIds.add(String(row[selfFk.pkCol]));
          }
          remaining.splice(i, 1);
          i--;
          progressed = true;
        }
      }
      if (!progressed) {
        sorted.push(...remaining);
        break;
      }
    }
    orderedRows = sorted;
  }

  // Keep parameter count safely below PostgreSQL 65535 limit
  const maxRowsPerBatch = Math.max(1, Math.min(200, Math.floor(30000 / validCols.length)));

  for (let offset = 0; offset < orderedRows.length; offset += maxRowsPerBatch) {
    const batch = orderedRows.slice(offset, offset + maxRowsPerBatch);
    const params: any[] = [];
    const valueTuples: string[] = [];

    let paramIdx = 1;
    for (const row of batch) {
      const placeholders: string[] = [];
      for (const col of validCols) {
        const cast = getColumnCast(col, targetSchema);
        placeholders.push(`$${paramIdx}${cast}`);
        params.push(deserializeParamValue(row[col.name], col));
        paramIdx++;
      }
      valueTuples.push(`(${placeholders.join(", ")})`);
    }

    const sql = `INSERT INTO ${safeSchema}.${safeTable} (${colListSql}) VALUES ${valueTuples.join(", ")}`;
    await tx.$executeRawUnsafe(sql, ...params);
  }
}

/**
 * Creates an isolated PostgreSQL schema `sunsea_restore_<tag>`, clones enums &
 * table definitions from `public`, and populates all archived data cleanly.
 */
export async function populateIsolatedViewSchema(
  schemaName: string,
  tables: ArchiveTableData[]
): Promise<void> {
  if (!SCHEMA_NAME_RE.test(schemaName)) {
    throw new ApiError(400, `Invalid isolated schema name: ${schemaName}`);
  }

  const safeSchema = assertIdent(schemaName, "schema");
  const { orderedTables, columnsByTable, selfFkByTable } =
    await getPublicTableCatalog();

  // 1. Fetch all custom enum types in public schema
  const enumRows: { enum_name: string; enum_label: string }[] =
    await livePrisma.$queryRawUnsafe(`
      SELECT t.typname AS enum_name, e.enumlabel AS enum_label
      FROM pg_type t
      JOIN pg_enum e ON t.oid = e.enumtypid
      JOIN pg_namespace n ON n.oid = t.typnamespace
      WHERE n.nspname = 'public'
      ORDER BY t.typname, e.enumsortorder
    `);

  const enumsMap = new Map<string, string[]>();
  for (const r of enumRows) {
    const arr = enumsMap.get(r.enum_name) || [];
    arr.push(r.enum_label);
    enumsMap.set(r.enum_name, arr);
  }

  // Batch all DDL statements into a single PostgreSQL DO block to avoid 300+ WAN round trips
  const ddlStatements: string[] = [
    `DROP SCHEMA IF EXISTS ${safeSchema} CASCADE`,
    `CREATE SCHEMA ${safeSchema}`,
  ];

  // 2. Create enum types inside isolated schema so Prisma enum queries resolve
  for (const [enumName, labels] of enumsMap.entries()) {
    const safeEnum = assertIdent(enumName, "enum");
    const labelsSql = labels
      .map((l) => `'${l.replace(/'/g, "''")}'`)
      .join(", ");
    ddlStatements.push(
      `CREATE TYPE ${safeSchema}.${safeEnum} AS ENUM (${labelsSql})`
    );
  }

  // 3. Clone every business table structure & remap enum columns to target schema
  for (const tableName of orderedTables) {
    const safeTable = assertIdent(tableName, "table");
    ddlStatements.push(
      `CREATE TABLE ${safeSchema}.${safeTable} (LIKE "public".${safeTable} INCLUDING DEFAULTS INCLUDING CONSTRAINTS INCLUDING INDEXES)`
    );

    const cols = columnsByTable.get(tableName) || [];
    for (const col of cols) {
      const isEnumScalar = col.dataType === "USER-DEFINED" && enumsMap.has(col.udtName);
      const elemUdt = col.dataType === "ARRAY" && col.udtName.startsWith("_") ? col.udtName.slice(1) : "";
      const isEnumArray = Boolean(elemUdt && enumsMap.has(elemUdt));
      if (isEnumScalar || isEnumArray) {
        const safeCol = assertIdent(col.name, "column");
        const safeEnum = assertIdent(isEnumScalar ? col.udtName : elemUdt, "enum");
        const typeExpr = isEnumArray ? `${safeSchema}.${safeEnum}[]` : `${safeSchema}.${safeEnum}`;
        const castExpr = isEnumArray ? `${safeCol}::text[]::${typeExpr}` : `${safeCol}::text::${typeExpr}`;
        ddlStatements.push(
          `ALTER TABLE ${safeSchema}.${safeTable} ALTER COLUMN ${safeCol} DROP DEFAULT`
        );
        ddlStatements.push(
          `ALTER TABLE ${safeSchema}.${safeTable} ALTER COLUMN ${safeCol} TYPE ${typeExpr} USING ${castExpr}`
        );
        if (isEnumScalar && col.columnDefault && !col.columnDefault.includes("nextval(")) {
          const enumLitMatch = col.columnDefault.match(/^'([^']+)'/);
          if (enumLitMatch) {
            const lit = enumLitMatch[1].replace(/'/g, "''");
            ddlStatements.push(
              `ALTER TABLE ${safeSchema}.${safeTable} ALTER COLUMN ${safeCol} SET DEFAULT '${lit}'::${safeSchema}.${safeEnum}`
            );
          }
        }
      }
    }
  }

  const doBody = ddlStatements
    .map((stmt) => `EXECUTE '${stmt.replace(/'/g, "''")}';`)
    .join("\n");
  await livePrisma.$executeRawUnsafe(
    `DO $sunsea_ddl$\nBEGIN\n${doBody}\nEND\n$sunsea_ddl$;`
  );

  // 4. Insert archived rows in FK-safe order
  const tableDataMap = new Map(tables.map((t) => [t.name, t]));
  await livePrisma.$transaction(
    async (tx) => {
      for (const tableName of orderedTables) {
        const archiveTable = tableDataMap.get(tableName);
        if (!archiveTable || archiveTable.rows.length === 0) continue;
        const existingCols = new Set(
          (columnsByTable.get(tableName) || []).map((c) => c.name)
        );
        await insertTableRowsParameterized(
          tx,
          schemaName,
          archiveTable,
          existingCols,
          selfFkByTable.get(tableName)
        );
      }
    },
    { maxWait: 20000, timeout: 120000 }
  );

  // Warm schema-scoped Prisma client connection once ready
  getSchemaPrisma(schemaName);
}

/**
 * Drops an isolated View Restore schema cleanly and closes its Prisma pool.
 */
export async function dropIsolatedViewSchema(schemaName: string): Promise<void> {
  if (!SCHEMA_NAME_RE.test(schemaName)) {
    return;
  }
  await dropSchemaPrisma(schemaName);
  const safeSchema = assertIdent(schemaName, "schema");
  await livePrisma.$executeRawUnsafe(`DROP SCHEMA IF EXISTS ${safeSchema} CASCADE`);
}

/**
 * Disaster Recovery: Atomically replaces all business tables in `public`
 * (never merges!) while preserving backup history, schedules, restore sessions,
 * and active auth sessions.
 */
export async function applyFullRestoreToPublic(
  tables: ArchiveTableData[],
  sequences: ArchiveSequenceData[]
): Promise<void> {
  const { orderedTables, columnsByTable, selfFkByTable } =
    await getPublicTableCatalog();

  const targetTables = orderedTables.filter(
    (t) => !FULL_RESTORE_PRESERVED_TABLES.has(t)
  );
  const tableDataMap = new Map(tables.map((t) => [t.name, t]));

  await livePrisma.$transaction(
    async (tx) => {
      // Preserve active user sessions across TRUNCATE ... CASCADE on users/admins
      const activeSessions = await tx
        .$queryRawUnsafe<
          Array<{
            id: string;
            userId: string | null;
            adminId: bigint | null;
            sessionToken: string;
            ipAddress: string | null;
            userAgent: string | null;
            deviceLabel: string | null;
            loginAt: Date;
            logoutAt: Date | null;
            expiresAt: Date;
            isActive: boolean;
            createdAt: Date;
            updatedAt: Date;
          }>
        >(`SELECT * FROM "public"."user_sessions" WHERE "isActive" = true`)
        .catch(() => []);

      // Allow inserting cyclic FK graphs cleanly within this transaction when DB role permits
      await tx.$executeRawUnsafe(`SAVEPOINT sp_repl_role`);
      try {
        await tx.$executeRawUnsafe(`SET LOCAL session_replication_role = 'replica'`);
        await tx.$executeRawUnsafe(`RELEASE SAVEPOINT sp_repl_role`);
      } catch {
        await tx.$executeRawUnsafe(`ROLLBACK TO SAVEPOINT sp_repl_role`);
        await tx.$executeRawUnsafe(`SET CONSTRAINTS ALL DEFERRED`).catch(() => {});
      }

      if (targetTables.length > 0) {
        const truncateList = targetTables
          .map((t) => `"public".${assertIdent(t, "table")}`)
          .join(", ");
        await tx.$executeRawUnsafe(
          `TRUNCATE TABLE ${truncateList} RESTART IDENTITY CASCADE`
        );
      }

      for (const tableName of targetTables) {
        const archiveTable = tableDataMap.get(tableName);
        if (!archiveTable || archiveTable.rows.length === 0) continue;
        const existingCols = new Set(
          (columnsByTable.get(tableName) || []).map((c) => c.name)
        );
        await insertTableRowsParameterized(
          tx,
          "public",
          archiveTable,
          existingCols,
          selfFkByTable.get(tableName)
        );
      }

      // Re-attach preserved active sessions whose user/admin exists in restored DB
      if (activeSessions.length > 0) {
        for (const s of activeSessions) {
          await tx
            .$executeRawUnsafe(
              `INSERT INTO "public"."user_sessions" ("id", "userId", "adminId", "sessionToken", "ipAddress", "userAgent", "deviceLabel", "loginAt", "logoutAt", "expiresAt", "isActive", "createdAt", "updatedAt")
               SELECT $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13
               WHERE ($2::text IS NULL OR EXISTS (SELECT 1 FROM "public"."users" WHERE "userId" = $2))
                 AND ($3::bigint IS NULL OR EXISTS (SELECT 1 FROM "public"."admins" WHERE "id" = $3))
               ON CONFLICT DO NOTHING`,
              s.id,
              s.userId,
              s.adminId,
              s.sessionToken,
              s.ipAddress,
              s.userAgent,
              s.deviceLabel,
              s.loginAt,
              s.logoutAt,
              s.expiresAt,
              s.isActive,
              s.createdAt,
              s.updatedAt
            )
            .catch(() => {});
        }
      }

      // Reset PostgreSQL sequences to restored high-water marks
      for (const seq of sequences) {
        if (!IDENT_RE.test(seq.sequenceName)) continue;
        const val = BigInt(seq.lastValue || "1");
        if (val >= 1n) {
          await tx.$executeRawUnsafe(
            `SELECT setval('"public".${assertIdent(seq.sequenceName, "sequence")}', ${val.toString()}, true)`
          );
        }
      }
    },
    { maxWait: 20000, timeout: 180000 }
  );
}

/**
 * TallyPrime `Verify Data` parity — non-destructive diagnostic scan checking:
 *  - Voucher double-entry balance (debit == credit)
 *  - Negative or orphan inventory balances
 *  - Customer/Supplier ledger linkage
 *  - Accounting periods status
 *  - Schema fingerprint & active restore schemas
 */
export async function runDataVerificationCheck(): Promise<{
  checkedAt: string;
  overallStatus: "HEALTHY" | "WARNINGS" | "ISSUES_FOUND";
  schemaVersion: string;
  checks: {
    key: string;
    label: string;
    status: "PASS" | "WARN" | "FAIL";
    count: number;
    details: string;
    sampleIds?: string[];
  }[];
  summary: {
    totalTables: number;
    activeRestoreSchemas: number;
    unbalancedVouchers: number;
    negativeStockItems: number;
    openAccountingPeriods: number;
  };
}> {
  const schemaVersion = await getCurrentSchemaVersion();

  const [
    unbalancedRaw,
    emptyVouchersRaw,
    negRmRaw,
    negFgRaw,
    unlinkedCustomersCount,
    unlinkedSuppliersCount,
    openPeriods,
    tablesCountRaw,
    activeRestoresCount,
  ] = await Promise.all([
    livePrisma.$queryRawUnsafe<{ voucherNo: string; diff: string }[]>(`
      SELECT v."voucherNo",
        ABS(COALESCE(SUM(ji."debitAmount"), 0) - COALESCE(SUM(ji."creditAmount"), 0))::text AS diff
      FROM "public"."vouchers" v
      JOIN "public"."journal_items" ji ON ji."voucherId" = v.id
      GROUP BY v.id, v."voucherNo"
      HAVING ABS(COALESCE(SUM(ji."debitAmount"), 0) - COALESCE(SUM(ji."creditAmount"), 0)) > 0.05
      LIMIT 25
    `),
    livePrisma.$queryRawUnsafe<{ voucherNo: string }[]>(`
      SELECT v."voucherNo"
      FROM "public"."vouchers" v
      LEFT JOIN "public"."journal_items" ji ON ji."voucherId" = v.id
      WHERE ji.id IS NULL
      LIMIT 25
    `),
    livePrisma.rawMaterial.findMany({
      where: { onHandQty: { lt: 0 } },
      select: { rawMaterialId: true },
      take: 25,
    }),
    livePrisma.finishedGoodsStock.findMany({
      where: { onHandQty: { lt: 0 } },
      select: { storeId: true, productItemId: true },
      take: 25,
    }),
    livePrisma.customer.count({ where: { accountLedger: { is: null }, deletedAt: null } }),
    livePrisma.supplier.count({ where: { accountLedger: { is: null }, deletedAt: null } }),
    livePrisma.accountingPeriod.findMany({
      where: { isClosed: false },
      orderBy: { startDate: "asc" },
    }),
    livePrisma.$queryRawUnsafe<{ cnt: bigint }[]>(`
      SELECT COUNT(*)::bigint AS cnt
      FROM pg_tables
      WHERE schemaname = 'public' AND tablename NOT IN ('backup_records', 'backup_schedules', 'restore_sessions', '_prisma_migrations')
    `),
    livePrisma.restoreSession.count({
      where: { mode: "VIEW_RESTORE", status: { in: ["ACTIVE", "FILE_ONLY_REMOVED"] } },
    }),
  ]);

  const negStockTotal = negRmRaw.length + negFgRaw.length;
  const checks: {
    key: string;
    label: string;
    status: "PASS" | "WARN" | "FAIL";
    count: number;
    details: string;
    sampleIds?: string[];
  }[] = [
    {
      key: "voucher-balance",
      label: "Double-Entry Voucher Balance Check",
      status: unbalancedRaw.length === 0 ? "PASS" : "FAIL",
      count: unbalancedRaw.length,
      details:
        unbalancedRaw.length === 0
          ? "All posted vouchers have matching Debit & Credit totals."
          : `${unbalancedRaw.length} voucher(s) have a Debit/Credit mismatch (> 0.05).`,
      sampleIds: unbalancedRaw.map((r) => `${r.voucherNo} (diff ${r.diff})`),
    },
    {
      key: "voucher-lines",
      label: "Vouchers Without Journal Lines",
      status: emptyVouchersRaw.length === 0 ? "PASS" : "WARN",
      count: emptyVouchersRaw.length,
      details:
        emptyVouchersRaw.length === 0
          ? "Every voucher header has at least one journal line."
          : `${emptyVouchersRaw.length} voucher(s) contain zero journal lines.`,
      sampleIds: emptyVouchersRaw.map((r) => r.voucherNo),
    },
    {
      key: "negative-stock",
      label: "Negative Stock Integrity Check",
      status: negStockTotal === 0 ? "PASS" : "WARN",
      count: negStockTotal,
      details:
        negStockTotal === 0
          ? "No negative raw-material or finished-goods stock rows found."
          : `${negRmRaw.length} raw material and ${negFgRaw.length} finished good stock row(s) are below zero.`,
    },
    {
      key: "party-ledgers",
      label: "Customer & Supplier Ledger Linkage",
      status: unlinkedCustomersCount + unlinkedSuppliersCount === 0 ? "PASS" : "WARN",
      count: unlinkedCustomersCount + unlinkedSuppliersCount,
      details:
        unlinkedCustomersCount + unlinkedSuppliersCount === 0
          ? "All active Customers and Suppliers are linked to account ledgers."
          : `${unlinkedCustomersCount} customer(s) and ${unlinkedSuppliersCount} supplier(s) lack a linked Account Ledger.`,
    },
    {
      key: "accounting-periods",
      label: "Financial Year / Accounting Periods",
      status: openPeriods.length > 0 ? "PASS" : "WARN",
      count: openPeriods.length,
      details:
        openPeriods.length > 0
          ? `Active open period(s): ${openPeriods.map((p) => p.periodName).join(", ")}`
          : "No open accounting periods configured yet.",
    },
  ];

  const hasFail = checks.some((c) => c.status === "FAIL");
  const hasWarn = checks.some((c) => c.status === "WARN");

  return {
    checkedAt: new Date().toISOString(),
    overallStatus: hasFail ? "ISSUES_FOUND" : hasWarn ? "WARNINGS" : "HEALTHY",
    schemaVersion,
    checks,
    summary: {
      totalTables: Number(tablesCountRaw[0]?.cnt || 0),
      activeRestoreSchemas: activeRestoresCount,
      unbalancedVouchers: unbalancedRaw.length,
      negativeStockItems: negStockTotal,
      openAccountingPeriods: openPeriods.length,
    },
  };
}
