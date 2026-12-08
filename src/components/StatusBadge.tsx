import type { BorrowRecord } from '../../shared/types';
import { isRecordOverdue } from '../lib/format';

export function RecordStatusBadge({ record }: { record: BorrowRecord }) {
  const overdue = isRecordOverdue(record);
  const isPartial =
    record.status === 'borrowed' && record.returnedQty > 0 && record.returnedQty < record.qty;

  if (record.status === 'pending') {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-50 px-2.5 py-0.5 text-xs font-semibold text-amber-700 ring-1 ring-inset ring-amber-600/20">
        <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />
        待审批
      </span>
    );
  }
  if (record.status === 'return_pending') {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full bg-indigo-50 px-2.5 py-0.5 text-xs font-semibold text-indigo-700 ring-1 ring-inset ring-indigo-600/20">
        <span className="h-1.5 w-1.5 rounded-full bg-indigo-500 animate-pulse" />
        待验收
      </span>
    );
  }
  if (record.status === 'returned') {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-700 ring-1 ring-inset ring-emerald-600/20">
        <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
        已归还
      </span>
    );
  }
  if (record.status === 'rejected') {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-600 ring-1 ring-inset ring-slate-500/20">
        已驳回
      </span>
    );
  }
  if (overdue) {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full bg-rose-50 px-2.5 py-0.5 text-xs font-semibold text-rose-700 ring-1 ring-inset ring-rose-600/20">
        <span className="h-1.5 w-1.5 rounded-full bg-rose-500" />
        逾期未还
      </span>
    );
  }
  if (isPartial) {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full bg-sky-50 px-2.5 py-0.5 text-xs font-semibold text-sky-700 ring-1 ring-inset ring-sky-600/20">
        <span className="h-1.5 w-1.5 rounded-full bg-sky-500" />
        部分归还 ({record.returnedQty}/{record.qty})
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full bg-blue-50 px-2.5 py-0.5 text-xs font-semibold text-blue-700 ring-1 ring-inset ring-blue-600/20">
      <span className="h-1.5 w-1.5 rounded-full bg-blue-500" />
      借出中
    </span>
  );
}

export function StockStatusBadge({
  available,
  total,
  unitLabel = '件',
  archived = false,
}: {
  available: number;
  total: number;
  unitLabel?: string;
  archived?: boolean;
}) {
  if (archived) {
    return (
      <span className="inline-flex items-center rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-500 ring-1 ring-inset ring-slate-400/20">
        已停用
      </span>
    );
  }
  if (available <= 0) {
    return (
      <span className="inline-flex items-center rounded-full bg-rose-50 px-2.5 py-0.5 text-xs font-semibold text-rose-700 ring-1 ring-inset ring-rose-600/20">
        已借完
      </span>
    );
  }
  const ratio = total > 0 ? available / total : 1;
  if (ratio <= 0.25) {
    return (
      <span className="inline-flex items-center rounded-full bg-amber-50 px-2.5 py-0.5 text-xs font-semibold text-amber-700 ring-1 ring-inset ring-amber-600/20 tabular-nums">
        余 {available} {unitLabel}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-700 ring-1 ring-inset ring-emerald-600/20 tabular-nums">
      可借 {available} {unitLabel}
    </span>
  );
}
