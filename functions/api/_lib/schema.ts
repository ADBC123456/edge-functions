import type { Item, SiteConfig } from '../../../shared/types';
import { parseJsonArray, rowToItem } from './helpers';

export interface EnvBindings {
  DB: D1Database;
  ADMIN_PASSWORD?: string;
  SESSION_SECRET?: string;
}

export const DEFAULT_CATEGORIES = ['电子设备', '服装道具', '图书资料', '办公用品', '活动器材', '其他'];
export const DEFAULT_UNITS = ['个人', '学院', '社团', '部门'];
export const DEFAULT_PURPOSES = ['迎新讲解', '日常讲解', '参观接待', '团日活动', '社团活动', '培训演练', '会议保障'];

let schemaReadyPromise: Promise<void> | null = null;

export async function ensureSchema(db: D1Database): Promise<void> {
  if (!schemaReadyPromise) {
    schemaReadyPromise = (async () => {
      await db.batch([
        db.prepare(`CREATE TABLE IF NOT EXISTS settings (
          key TEXT PRIMARY KEY,
          value TEXT NOT NULL,
          updated_at INTEGER NOT NULL
        )`),
        db.prepare(`CREATE TABLE IF NOT EXISTS items (
          id TEXT PRIMARY KEY,
          code TEXT NOT NULL UNIQUE,
          name TEXT NOT NULL,
          category TEXT NOT NULL DEFAULT '其他',
          spec TEXT NOT NULL DEFAULT '',
          total_qty INTEGER NOT NULL DEFAULT 1,
          damaged_qty INTEGER NOT NULL DEFAULT 0,
          location TEXT NOT NULL DEFAULT '',
          unit_label TEXT NOT NULL DEFAULT '件',
          status TEXT NOT NULL DEFAULT 'active',
          note TEXT NOT NULL DEFAULT '',
          created_at INTEGER NOT NULL,
          updated_at INTEGER NOT NULL
        )`),
        db.prepare(`CREATE INDEX IF NOT EXISTS idx_items_status ON items(status)`),
        db.prepare(`CREATE INDEX IF NOT EXISTS idx_items_category ON items(category)`),
        db.prepare(`CREATE TABLE IF NOT EXISTS records (
          id TEXT PRIMARY KEY,
          order_no TEXT NOT NULL,
          item_id TEXT NOT NULL,
          item_name TEXT NOT NULL,
          item_code TEXT NOT NULL DEFAULT '',
          unit TEXT NOT NULL DEFAULT '',
          borrower TEXT NOT NULL,
          stu_class TEXT NOT NULL DEFAULT '',
          phone TEXT NOT NULL,
          purpose TEXT NOT NULL DEFAULT '',
          qty INTEGER NOT NULL,
          returned_qty INTEGER NOT NULL DEFAULT 0,
          borrow_date TEXT NOT NULL,
          due_date TEXT NOT NULL DEFAULT '',
          returned_at TEXT NOT NULL DEFAULT '',
          status TEXT NOT NULL DEFAULT 'borrowed',
          return_condition TEXT NOT NULL DEFAULT '',
          return_note TEXT NOT NULL DEFAULT '',
          reject_reason TEXT NOT NULL DEFAULT '',
          note TEXT NOT NULL DEFAULT '',
          source TEXT NOT NULL DEFAULT 'qr',
          created_at INTEGER NOT NULL,
          updated_at INTEGER NOT NULL
        )`),
        db.prepare(`CREATE INDEX IF NOT EXISTS idx_records_order_no ON records(order_no)`),
        db.prepare(`CREATE INDEX IF NOT EXISTS idx_records_item_id ON records(item_id)`),
        db.prepare(`CREATE INDEX IF NOT EXISTS idx_records_phone ON records(phone)`),
        db.prepare(`CREATE INDEX IF NOT EXISTS idx_records_status ON records(status)`),
        db.prepare(`CREATE INDEX IF NOT EXISTS idx_records_created_at ON records(created_at DESC)`),
        db.prepare(`CREATE TABLE IF NOT EXISTS audit_logs (
          id TEXT PRIMARY KEY,
          action TEXT NOT NULL,
          actor TEXT NOT NULL,
          target_type TEXT NOT NULL,
          target_id TEXT NOT NULL DEFAULT '',
          summary TEXT NOT NULL,
          created_at INTEGER NOT NULL
        )`),
        db.prepare(`CREATE INDEX IF NOT EXISTS idx_audit_logs_created_at ON audit_logs(created_at DESC)`),
      ]);
    })().catch((err) => {
      schemaReadyPromise = null;
      throw err;
    });
  }
  await schemaReadyPromise;
}

export async function getAllSettingsMap(db: D1Database): Promise<Record<string, string>> {
  const { results } = await db.prepare('SELECT key, value FROM settings').all();
  const map: Record<string, string> = {};
  for (const row of results) {
    map[String(row.key)] = String(row.value);
  }
  return map;
}

export async function setSettingsBatch(
  db: D1Database,
  entries: Record<string, string>
): Promise<void> {
  const now = Date.now();
  const stmts = Object.entries(entries).map(([key, value]) =>
    db
      .prepare(
        `INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
      )
      .bind(key, value, now)
  );
  if (stmts.length > 0) {
    await db.batch(stmts);
  }
}

export async function getSiteConfig(
  db: D1Database,
  env: EnvBindings
): Promise<{ config: SiteConfig; map: Record<string, string> }> {
  const map = await getAllSettingsMap(db);
  const isInitialized = Boolean(env.ADMIN_PASSWORD?.trim() || map.admin_password_hash);
  const defaultDays = parseInt(map.default_borrow_days || '7', 10);

  const config: SiteConfig = {
    siteName: map.site_name || '云借还 · 物资借还登记系统',
    orgName: map.org_name || '物资管理中心',
    siteNotice:
      map.site_notice ??
      '请准确填写借用人信息并按时归还；归还时请扫码提交或交由管理员核验入库。',
    requireApproval: map.require_approval === '1',
    requireReturnVerify: map.require_return_verify !== '0', // default true
    defaultBorrowDays: Number.isFinite(defaultDays) && defaultDays >= 1 ? defaultDays : 7,
    requireClass: map.require_class !== '0', // default true
    categories: parseJsonArray(map.categories, DEFAULT_CATEGORIES),
    units: parseJsonArray(map.units, DEFAULT_UNITS),
    purposes: parseJsonArray(map.purposes, DEFAULT_PURPOSES),
    isInitialized,
  };

  return { config, map };
}

export async function getItemsWithStock(
  db: D1Database,
  includeArchived = false
): Promise<Item[]> {
  const whereClause = includeArchived ? '' : `WHERE i.status = 'active'`;
  const sql = `
    SELECT
      i.*,
      COALESCE(agg.borrowed_qty, 0) AS borrowed_qty,
      COALESCE(agg.reserved_qty, 0) AS reserved_qty
    FROM items i
    LEFT JOIN (
      SELECT
        item_id,
        SUM(CASE WHEN status IN ('borrowed', 'return_pending') THEN MAX(0, qty - returned_qty) ELSE 0 END) AS borrowed_qty,
        SUM(CASE WHEN status = 'pending' THEN MAX(0, qty - returned_qty) ELSE 0 END) AS reserved_qty
      FROM records
      WHERE status IN ('pending', 'borrowed', 'return_pending')
      GROUP BY item_id
    ) agg ON agg.item_id = i.id
    ${whereClause}
    ORDER BY i.created_at DESC
  `;
  const { results } = await db.prepare(sql).all();
  return results.map((r) => rowToItem(r as Record<string, unknown>));
}

export async function getSingleItemWithStock(
  db: D1Database,
  idOrCode: string
): Promise<Item | null> {
  const sql = `
    SELECT
      i.*,
      COALESCE(agg.borrowed_qty, 0) AS borrowed_qty,
      COALESCE(agg.reserved_qty, 0) AS reserved_qty
    FROM items i
    LEFT JOIN (
      SELECT
        item_id,
        SUM(CASE WHEN status IN ('borrowed', 'return_pending') THEN MAX(0, qty - returned_qty) ELSE 0 END) AS borrowed_qty,
        SUM(CASE WHEN status = 'pending' THEN MAX(0, qty - returned_qty) ELSE 0 END) AS reserved_qty
      FROM records
      WHERE status IN ('pending', 'borrowed', 'return_pending')
      GROUP BY item_id
    ) agg ON agg.item_id = i.id
    WHERE i.id = ? OR UPPER(i.code) = UPPER(?)
    LIMIT 1
  `;
  const row = await db.prepare(sql).bind(idOrCode, idOrCode).first();
  return row ? rowToItem(row as Record<string, unknown>) : null;
}

export async function nextItemCode(db: D1Database): Promise<string> {
  const { results } = await db.prepare(`SELECT code FROM items WHERE code LIKE 'AST-%'`).all();
  let maxNum = 0;
  for (const r of results) {
    const m = String(r.code || '').match(/^AST-(\d+)$/i);
    if (m) {
      const n = parseInt(m[1], 10);
      if (n > maxNum) maxNum = n;
    }
  }
  return `AST-${String(maxNum + 1).padStart(3, '0')}`;
}
