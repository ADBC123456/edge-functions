import type { BorrowRecord, ReturnCondition } from '../../shared/types';

export function todayStr(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function addDays(baseDate: string, days: number): string {
  const [y, m, d] = baseDate.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  dt.setDate(dt.getDate() + days);
  const yy = dt.getFullYear();
  const mm = String(dt.getMonth() + 1).padStart(2, '0');
  const dd = String(dt.getDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

export function daysBetween(start: string, end: string): number {
  const [y1, m1, d1] = start.split('-').map(Number);
  const [y2, m2, d2] = end.split('-').map(Number);
  return Math.round(
    (new Date(y2, m2 - 1, d2).getTime() - new Date(y1, m1 - 1, d1).getTime()) / 86400000
  );
}

export function isRecordOverdue(r: BorrowRecord): boolean {
  if (r.status !== 'borrowed' && r.status !== 'return_pending') return false;
  if (!r.dueDate) return false;
  return r.dueDate < todayStr();
}

export function getDueHint(r: BorrowRecord): string {
  if (r.status === 'returned') return r.returnedAt ? `${r.returnedAt} 已还` : '已归还';
  if (r.status === 'rejected') return '已驳回';
  if (r.status === 'pending') return '等待审批';
  if (r.status === 'return_pending') return '待验收';
  if (!r.dueDate) return '未设应还日';
  const diff = daysBetween(todayStr(), r.dueDate);
  if (diff < 0) return `已逾期 ${-diff} 天`;
  if (diff === 0) return '今天到期';
  if (diff <= 3) return `${diff} 天后到期`;
  return `剩余 ${diff} 天`;
}

export function formatDateTime(ts: number): string {
  if (!ts) return '—';
  const d = new Date(ts);
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const mi = String(d.getMinutes()).padStart(2, '0');
  return `${d.getFullYear()}-${mm}-${dd} ${hh}:${mi}`;
}

export function conditionLabel(c: ReturnCondition): string {
  switch (c) {
    case 'good':
      return '完好无损';
    case 'minor_wear':
      return '轻微磨损';
    case 'damaged':
      return '有损坏';
    case 'lost':
      return '遗失';
    default:
      return '—';
  }
}

export function buildReminderMessage(r: BorrowRecord, orgName?: string): string {
  const remaining = Math.max(1, r.qty - r.returnedQty);
  const unitLabel = r.unitLabel || '件';
  const overdue = isRecordOverdue(r);
  const days = r.dueDate ? Math.abs(daysBetween(todayStr(), r.dueDate)) : 0;
  const prefix = orgName ? `【${orgName}】` : '【物资归还提醒】';
  if (overdue) {
    return `${prefix}您好 ${r.borrower} 同学，您于 ${r.borrowDate} 借用的「${r.itemName}」×${remaining}${unitLabel}（单号 ${r.orderNo}）应于 ${r.dueDate} 归还，现已逾期 ${days} 天，请尽快归还或扫码申请续借，谢谢配合！`;
  }
  return `${prefix}您好 ${r.borrower} 同学，温馨提醒您借用的「${r.itemName}」×${remaining}${unitLabel}（单号 ${r.orderNo}）预计归还日期为 ${r.dueDate || '近期'}，用完后请及时归还哦，谢谢！`;
}

export function downloadBlob(content: string | Blob, filename: string, mime?: string): void {
  const blob = content instanceof Blob ? content : new Blob([content], { type: mime || 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 3000);
}

export function exportRecordsCsv(records: BorrowRecord[]): void {
  const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const statusMap: Record<string, string> = {
    pending: '待审批',
    borrowed: '借出中',
    return_pending: '待验收',
    returned: '已归还',
    rejected: '已驳回',
  };
  const header = [
    '借出单号',
    '资产编号',
    '物品名称',
    '借出单位',
    '借用人',
    '班级/部门',
    '联系电话',
    '使用途径',
    '借出数量',
    '已还数量',
    '借出日期',
    '预计归还',
    '实际归还',
    '状态',
    '验收情况',
    '来源',
    '备注',
  ];
  const rows = records.map((r) => [
    r.orderNo,
    r.itemCode,
    r.itemName,
    r.unit,
    r.borrower,
    r.stuClass,
    r.phone,
    r.purpose,
    r.qty,
    r.returnedQty,
    r.borrowDate,
    r.dueDate,
    r.returnedAt,
    isRecordOverdue(r) ? '逾期未还' : statusMap[r.status] || r.status,
    conditionLabel(r.returnCondition),
    r.source === 'qr' ? '扫码自助' : r.source === 'admin' ? '后台录入' : '导入',
    [r.note, r.returnNote, r.rejectReason].filter(Boolean).join(' / '),
  ]);
  const csv = '\ufeff' + [header, ...rows].map((line) => line.map(esc).join(',')).join('\r\n');
  downloadBlob(csv, `借还台账-${todayStr()}.csv`, 'text/csv;charset=utf-8');
}
