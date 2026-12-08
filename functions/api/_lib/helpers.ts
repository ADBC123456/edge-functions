import type { BorrowRecord, Item, RecordStatus, ReturnCondition } from '../../../shared/types';

export function uid(prefix: string): string {
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  const rand = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${prefix}_${Date.now().toString(36)}_${rand}`;
}

export function todayStr(): string {
  // Always compute date in Asia/Shanghai (UTC+8)
  const now = new Date(Date.now() + 8 * 60 * 60 * 1000);
  return now.toISOString().slice(0, 10);
}

export function addDaysStr(baseDate: string, days: number): string {
  const [y, m, d] = baseDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}

export function daysBetween(startDate: string, endDate: string): number {
  const [y1, m1, d1] = startDate.split('-').map(Number);
  const [y2, m2, d2] = endDate.split('-').map(Number);
  const t1 = Date.UTC(y1, m1 - 1, d1);
  const t2 = Date.UTC(y2, m2 - 1, d2);
  return Math.round((t2 - t1) / 86400000);
}

export function makeOrderNo(): string {
  const day = todayStr().replace(/-/g, '');
  const bytes = new Uint8Array(2);
  crypto.getRandomValues(bytes);
  const suffix = Array.from(bytes, (b) => b.toString(16).padStart(2, '0'))
    .join('')
    .toUpperCase();
  return `BR${day}-${suffix}`;
}

export function parseJsonArray(raw: string | undefined, fallback: string[]): string[] {
  if (!raw) return fallback;
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed.map((v) => String(v).trim()).filter(Boolean);
    }
  } catch {
    // ignore malformed json
  }
  return fallback;
}

export function rowToItem(row: Record<string, unknown>): Item {
  const totalQty = Number(row.total_qty ?? 0);
  const damagedQty = Number(row.damaged_qty ?? 0);
  const borrowedQty = Number(row.borrowed_qty ?? 0);
  const reservedQty = Number(row.reserved_qty ?? 0);
  const availableQty = Math.max(0, totalQty - damagedQty - borrowedQty - reservedQty);

  return {
    id: String(row.id),
    code: String(row.code ?? ''),
    name: String(row.name ?? ''),
    category: String(row.category ?? '其他'),
    spec: String(row.spec ?? ''),
    totalQty,
    damagedQty,
    borrowedQty,
    reservedQty,
    availableQty,
    location: String(row.location ?? ''),
    unitLabel: String(row.unit_label ?? '件'),
    status: row.status === 'archived' ? 'archived' : 'active',
    note: String(row.note ?? ''),
    createdAt: Number(row.created_at ?? 0),
    updatedAt: Number(row.updated_at ?? 0),
  };
}

export function rowToRecord(row: Record<string, unknown>): BorrowRecord {
  return {
    id: String(row.id),
    orderNo: String(row.order_no ?? ''),
    itemId: String(row.item_id ?? ''),
    itemName: String(row.item_name ?? ''),
    itemCode: String(row.item_code ?? ''),
    unitLabel: row.unit_label ? String(row.unit_label) : undefined,
    unit: String(row.unit ?? ''),
    borrower: String(row.borrower ?? ''),
    stuClass: String(row.stu_class ?? ''),
    phone: String(row.phone ?? ''),
    purpose: String(row.purpose ?? ''),
    qty: Number(row.qty ?? 1),
    returnedQty: Number(row.returned_qty ?? 0),
    borrowDate: String(row.borrow_date ?? ''),
    dueDate: String(row.due_date ?? ''),
    returnedAt: String(row.returned_at ?? ''),
    status: String(row.status ?? 'borrowed') as RecordStatus,
    returnCondition: String(row.return_condition ?? '') as ReturnCondition,
    returnNote: String(row.return_note ?? ''),
    rejectReason: String(row.reject_reason ?? ''),
    note: String(row.note ?? ''),
    source: (String(row.source ?? 'qr') as 'qr' | 'admin' | 'import'),
    createdAt: Number(row.created_at ?? 0),
    updatedAt: Number(row.updated_at ?? 0),
  };
}

export async function logAudit(
  db: D1Database,
  action: string,
  actor: string,
  targetType: string,
  targetId: string,
  summary: string
): Promise<void> {
  await db
    .prepare(
      `INSERT INTO audit_logs (id, action, actor, target_type, target_id, summary, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(uid('log'), action, actor, targetType, targetId, summary, Date.now())
    .run();
}
