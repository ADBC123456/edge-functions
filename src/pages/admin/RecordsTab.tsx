import React, { useMemo, useState } from 'react';
import {
  CalendarClock,
  Check,
  CheckCircle2,
  ClipboardList,
  Copy,
  Download,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import type { BorrowRecord, Item, ReturnCondition, SiteConfig } from '../../../shared/types';
import { api } from '../../lib/api';
import {
  addDays,
  buildReminderMessage,
  conditionLabel,
  exportRecordsCsv,
  getDueHint,
  isRecordOverdue,
  todayStr,
} from '../../lib/format';
import { useToast } from '../../components/Toast';
import { RecordStatusBadge } from '../../components/StatusBadge';

interface RecordsTabProps {
  records: BorrowRecord[];
  items: Item[];
  config: SiteConfig | null;
  statusFilter: string;
  itemFilter: string;
  onStatusFilterChange: (status: string) => void;
  onClearItemFilter: () => void;
  onRefresh: () => void;
}

const PAGE_SIZE = 15;

export function RecordsTab({
  records,
  items,
  config,
  statusFilter,
  itemFilter,
  onStatusFilterChange,
  onClearItemFilter,
  onRefresh,
}: RecordsTabProps) {
  const toast = useToast();
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);

  // Return modal
  const [returnTarget, setReturnTarget] = useState<BorrowRecord | null>(null);
  const [retQty, setRetQty] = useState(1);
  const [retCond, setRetCond] = useState<ReturnCondition>('good');
  const [retNote, setRetNote] = useState('');
  const [addToDamaged, setAddToDamaged] = useState(false);

  // Reject modal
  const [rejectTarget, setRejectTarget] = useState<BorrowRecord | null>(null);
  const [rejectReason, setRejectReason] = useState('');

  // Renew modal
  const [renewTarget, setRenewTarget] = useState<BorrowRecord | null>(null);
  const [renewDue, setRenewDue] = useState('');
  const [renewNote, setRenewNote] = useState('');

  // Manual admin borrow modal
  const [manualOpen, setManualOpen] = useState(false);
  const [mItemId, setMItemId] = useState('');
  const [mQty, setMQty] = useState(1);
  const [mUnit, setMUnit] = useState('个人');
  const [mBorrower, setMBorrower] = useState('');
  const [mClass, setMClass] = useState('');
  const [mPhone, setMPhone] = useState('');
  const [mPurpose, setMPurpose] = useState('');
  const [mBorrowDate, setMBorrowDate] = useState(todayStr());
  const [mDueDate, setMDueDate] = useState(addDays(todayStr(), config?.defaultBorrowDays || 7));
  const [mNote, setMNote] = useState('');

  const [busy, setBusy] = useState(false);

  const filteredItemObj = useMemo(
    () => items.find((i) => i.id === itemFilter) || null,
    [items, itemFilter]
  );

  const statusCounts = useMemo(() => {
    const base = itemFilter ? records.filter((r) => r.itemId === itemFilter) : records;
    const counts = {
      all: base.length,
      borrowed: 0,
      pending: 0,
      return_pending: 0,
      overdue: 0,
      returned: 0,
      rejected: 0,
    };
    for (const r of base) {
      if (r.status === 'borrowed') counts.borrowed++;
      else if (r.status === 'pending') counts.pending++;
      else if (r.status === 'return_pending') counts.return_pending++;
      else if (r.status === 'returned') counts.returned++;
      else if (r.status === 'rejected') counts.rejected++;
      if (isRecordOverdue(r)) counts.overdue++;
    }
    return counts;
  }, [records, itemFilter]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return records.filter((r) => {
      if (itemFilter && r.itemId !== itemFilter) return false;
      if (statusFilter === 'overdue') {
        if (!isRecordOverdue(r)) return false;
      } else if (statusFilter && statusFilter !== 'all') {
        if (r.status !== statusFilter) return false;
      }
      if (!q) return true;
      return [
        r.orderNo,
        r.itemName,
        r.itemCode,
        r.borrower,
        r.unit,
        r.stuClass,
        r.phone,
        r.purpose,
        r.note,
      ].some((v) => String(v || '').toLowerCase().includes(q));
    });
  }, [records, statusFilter, itemFilter, search]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageItems = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  const openReturn = (r: BorrowRecord) => {
    setReturnTarget(r);
    setRetQty(Math.max(1, r.qty - r.returnedQty));
    setRetCond(r.returnCondition || 'good');
    setRetNote(r.returnNote || '');
    setAddToDamaged(false);
  };

  const submitReturn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!returnTarget) return;
    setBusy(true);
    try {
      await api.post(`/api/admin/records/${returnTarget.id}/return`, {
        returnQty: retQty,
        condition: retCond,
        returnNote: retNote.trim(),
        addToDamaged,
      });
      toast.success('归还验收完成，库存已自动更新');
      setReturnTarget(null);
      onRefresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '操作失败');
    } finally {
      setBusy(false);
    }
  };

  const handleApprove = async (r: BorrowRecord) => {
    try {
      await api.post(`/api/admin/records/${r.id}/approve`);
      toast.success(`已通过 ${r.borrower} 的借用申请`);
      onRefresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '审批失败');
    }
  };

  const submitReject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rejectTarget) return;
    setBusy(true);
    try {
      await api.post(`/api/admin/records/${rejectTarget.id}/reject`, {
        reason: rejectReason.trim(),
      });
      toast.warning('已驳回该借用申请，预占库存已释放');
      setRejectTarget(null);
      setRejectReason('');
      onRefresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '操作失败');
    } finally {
      setBusy(false);
    }
  };

  const submitRenew = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!renewTarget || !renewDue) return;
    setBusy(true);
    try {
      await api.post(`/api/admin/records/${renewTarget.id}/renew`, {
        dueDate: renewDue,
        note: renewNote.trim(),
      });
      toast.success(`应还日期已调整为 ${renewDue}`);
      setRenewTarget(null);
      onRefresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '调整失败');
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async (r: BorrowRecord) => {
    if (!window.confirm(`确定删除 ${r.borrower} 借用「${r.itemName}」的记录吗？未还记录删除后库存会自动恢复。`))
      return;
    try {
      await api.delete(`/api/admin/records/${r.id}`);
      toast.warning('记录已删除');
      onRefresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '删除失败');
    }
  };

  const openManualBorrow = () => {
    const firstAvail = items.find((i) => i.status === 'active' && i.availableQty > 0);
    setMItemId(firstAvail?.id || '');
    setMQty(1);
    setMUnit(config?.units?.[0] || '个人');
    setMBorrower('');
    setMClass('');
    setMPhone('');
    setMPurpose('');
    const t = todayStr();
    setMBorrowDate(t);
    setMDueDate(addDays(t, config?.defaultBorrowDays || 7));
    setMNote('');
    setManualOpen(true);
  };

  const submitManualBorrow = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!mItemId) {
      toast.error('请选择借出物品');
      return;
    }
    setBusy(true);
    try {
      await api.post('/api/admin/records', {
        unit: mUnit.trim(),
        borrower: mBorrower.trim(),
        stuClass: mClass.trim(),
        phone: mPhone.trim(),
        purpose: mPurpose.trim(),
        borrowDate: mBorrowDate,
        dueDate: mDueDate,
        note: mNote.trim(),
        items: [{ itemId: mItemId, qty: mQty }],
      });
      toast.success('借出记录已手动录入');
      setManualOpen(false);
      onRefresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '录入失败');
    } finally {
      setBusy(false);
    }
  };

  const copyReminder = (r: BorrowRecord) => {
    navigator.clipboard?.writeText(buildReminderMessage(r, config?.orgName)).then(
      () => toast.success(`已复制给 ${r.borrower} 的微信催还话术`),
      () => toast.error('复制失败')
    );
  };

  const activeItems = items.filter((i) => i.status === 'active');
  const selectedManualItem = activeItems.find((i) => i.id === mItemId);

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold tracking-tight text-slate-900">借还台账与审批</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            支持审批发放、部分/全部归还验收、续借延期、微信催还与 Excel 台账导出
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              exportRecordsCsv(filtered);
              toast.success(`已导出 ${filtered.length} 条记录 CSV`);
            }}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <Download className="h-3.5 w-3.5" />
            导出 CSV
          </button>
          <button
            type="button"
            onClick={openManualBorrow}
            className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2 text-xs font-bold text-white shadow-xs hover:bg-blue-700"
          >
            <Plus className="h-4 w-4" />
            代录借出
          </button>
        </div>
      </div>

      {/* Active Item Filter Chip */}
      {filteredItemObj && (
        <div className="flex items-center justify-between rounded-xl border border-blue-200 bg-blue-50 px-4 py-2.5 text-xs text-blue-900">
          <span>
            正在查看单品借还记录：<strong>{filteredItemObj.name}</strong>（{filteredItemObj.code}）
          </span>
          <button
            type="button"
            onClick={onClearItemFilter}
            className="font-bold text-blue-700 hover:underline"
          >
            清除筛选
          </button>
        </div>
      )}

      {/* Search & Status Pills */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder="搜索单号 / 物品名称 / 借用人 / 单位 / 班级 / 手机号 / 使用途径…"
            className="w-full rounded-xl border border-slate-200 bg-slate-50/50 py-2 pl-9 pr-3 text-sm focus:border-blue-500 focus:bg-white focus:outline-none"
          />
        </div>

        <div className="flex flex-wrap gap-1.5">
          {(
            [
              ['all', '全部', statusCounts.all],
              ['borrowed', '借出中', statusCounts.borrowed],
              ['pending', '待审批', statusCounts.pending],
              ['return_pending', '待验收', statusCounts.return_pending],
              ['overdue', '逾期未还', statusCounts.overdue],
              ['returned', '已归还', statusCounts.returned],
              ['rejected', '已驳回', statusCounts.rejected],
            ] as const
          ).map(([key, label, count]) => (
            <button
              key={key}
              type="button"
              onClick={() => {
                onStatusFilterChange(key);
                setPage(1);
              }}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                (statusFilter || 'all') === key
                  ? 'bg-slate-900 text-white'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              <span>{label}</span>
              <span
                className={`rounded-full px-1.5 py-0.2 text-[10px] tabular-nums ${
                  (statusFilter || 'all') === key
                    ? 'bg-white/20 text-white'
                    : key === 'overdue' && count > 0
                      ? 'bg-rose-100 text-rose-700'
                      : 'bg-white text-slate-500'
                }`}
              >
                {count}
              </span>
            </button>
          ))}
        </div>
      </div>

      {/* Records Table */}
      <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
        {pageItems.length === 0 ? (
          <div className="py-16 text-center">
            <ClipboardList className="mx-auto h-10 w-10 text-slate-300" />
            <p className="mt-3 text-sm font-semibold text-slate-600">没有符合条件的借还记录</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-slate-500">
                <tr>
                  <th className="px-4 py-3 font-semibold">单号 / 物资</th>
                  <th className="px-4 py-3 font-semibold">借用人信息</th>
                  <th className="px-4 py-3 font-semibold">途径 / 数量</th>
                  <th className="px-4 py-3 font-semibold">借出 / 应还 / 归还</th>
                  <th className="px-4 py-3 font-semibold">状态</th>
                  <th className="px-4 py-3 font-semibold">验收 / 备注</th>
                  <th className="px-4 py-3 text-right font-semibold">操作</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {pageItems.map((r) => {
                  const canReturn = r.status === 'borrowed' || r.status === 'return_pending';
                  return (
                    <tr key={r.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-1.5">
                          <span className="font-mono text-[11px] font-semibold text-slate-400">
                            {r.orderNo}
                          </span>
                          <span
                            className={`rounded px-1.5 py-0.2 text-[10px] font-medium ${
                              r.source === 'qr'
                                ? 'bg-blue-50 text-blue-700'
                                : 'bg-slate-100 text-slate-500'
                            }`}
                          >
                            {r.source === 'qr' ? '扫码' : r.source === 'admin' ? '后台' : '导入'}
                          </span>
                        </div>
                        <div className="mt-1 font-bold text-slate-900 text-sm">{r.itemName}</div>
                      </td>

                      <td className="px-4 py-3">
                        <div className="font-bold text-slate-900">
                          {r.borrower}
                          <span className="ml-1.5 font-normal text-slate-500">({r.unit})</span>
                        </div>
                        <div className="mt-0.5 text-slate-500">
                          {r.stuClass ? `${r.stuClass} · ` : ''}
                          <span className="font-mono text-slate-700">{r.phone}</span>
                        </div>
                      </td>

                      <td className="px-4 py-3">
                        <div className="font-medium text-slate-700">{r.purpose || '—'}</div>
                        <div className="mt-0.5 tabular-nums text-slate-500">
                          借 <b className="text-slate-900">{r.qty}</b>
                          {r.returnedQty > 0 && (
                            <span className="ml-1.5 text-emerald-600">已还 {r.returnedQty}</span>
                          )}
                        </div>
                      </td>

                      <td className="px-4 py-3 tabular-nums text-slate-600">
                        <div>借：{r.borrowDate}</div>
                        <div className={isRecordOverdue(r) ? 'font-bold text-rose-600' : ''}>
                          应：{r.dueDate || '—'}
                          {canReturn && r.dueDate && (
                            <span className="ml-1 text-[11px]">({getDueHint(r)})</span>
                          )}
                        </div>
                        {r.returnedAt && (
                          <div className="text-emerald-700">还：{r.returnedAt}</div>
                        )}
                      </td>

                      <td className="px-4 py-3">
                        <RecordStatusBadge record={r} />
                      </td>

                      <td className="px-4 py-3 max-w-48">
                        {r.returnCondition && (
                          <div className="font-medium text-slate-700">
                            验收：{conditionLabel(r.returnCondition)}
                          </div>
                        )}
                        <div className="truncate text-slate-500" title={[r.note, r.returnNote, r.rejectReason].filter(Boolean).join(' / ')}>
                          {[r.note, r.returnNote, r.rejectReason].filter(Boolean).join(' / ') || '—'}
                        </div>
                      </td>

                      <td className="px-4 py-3">
                        <div className="flex items-center justify-end gap-1">
                          {r.status === 'pending' && (
                            <>
                              <button
                                type="button"
                                onClick={() => handleApprove(r)}
                                className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1.5 text-xs font-bold text-white hover:bg-emerald-700"
                              >
                                <Check className="h-3.5 w-3.5" />
                                通过
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setRejectTarget(r);
                                  setRejectReason('');
                                }}
                                className="rounded-lg border border-slate-200 px-2 py-1.5 text-xs font-semibold text-slate-600 hover:bg-rose-50 hover:text-rose-600"
                              >
                                驳回
                              </button>
                            </>
                          )}

                          {canReturn && (
                            <>
                              <button
                                type="button"
                                onClick={() => openReturn(r)}
                                className="inline-flex items-center gap-1 rounded-lg bg-emerald-50 px-2.5 py-1.5 text-xs font-bold text-emerald-700 hover:bg-emerald-600 hover:text-white"
                              >
                                <CheckCircle2 className="h-3.5 w-3.5" />
                                {r.status === 'return_pending' ? '验收' : '归还'}
                              </button>
                              <button
                                type="button"
                                title="调整应还日期"
                                onClick={() => {
                                  setRenewTarget(r);
                                  setRenewDue(
                                    r.dueDate
                                      ? addDays(r.dueDate, 7)
                                      : addDays(todayStr(), 7)
                                  );
                                  setRenewNote(r.note || '');
                                }}
                                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                              >
                                <CalendarClock className="h-4 w-4" />
                              </button>
                              <button
                                type="button"
                                title="复制催还话术"
                                onClick={() => copyReminder(r)}
                                className="rounded-lg p-1.5 text-slate-500 hover:bg-blue-50 hover:text-blue-600"
                              >
                                <Copy className="h-4 w-4" />
                              </button>
                            </>
                          )}

                          <button
                            type="button"
                            title="删除记录"
                            onClick={() => handleDelete(r)}
                            className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {/* Pagination */}
        {filtered.length > PAGE_SIZE && (
          <div className="flex items-center justify-between border-t border-slate-100 px-4 py-3 text-xs text-slate-500">
            <span>
              共 {filtered.length} 条记录 · 第 {safePage} / {totalPages} 页
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={safePage <= 1}
                onClick={() => setPage(safePage - 1)}
                className="rounded-lg border border-slate-200 px-3 py-1 font-semibold disabled:opacity-40"
              >
                上一页
              </button>
              <button
                type="button"
                disabled={safePage >= totalPages}
                onClick={() => setPage(safePage + 1)}
                className="rounded-lg border border-slate-200 px-3 py-1 font-semibold disabled:opacity-40"
              >
                下一页
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Return / Partial Return Verification Modal */}
      {returnTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">物资归还验收</h3>
              <button
                type="button"
                onClick={() => setReturnTarget(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-3 rounded-xl bg-slate-50 p-3 text-xs text-slate-600">
              <div className="font-bold text-slate-900">{returnTarget.itemName}</div>
              <div className="mt-0.5">
                借用人：{returnTarget.borrower} · 借出 {returnTarget.qty} · 已还{' '}
                {returnTarget.returnedQty} · 剩余待还{' '}
                <strong className="text-blue-700">
                  {Math.max(0, returnTarget.qty - returnTarget.returnedQty)}
                </strong>
              </div>
            </div>

            <form onSubmit={submitReturn} className="mt-4 space-y-4">
              <div>
                <label className="block text-xs font-bold text-slate-700">
                  本次归还数量（支持分批部分归还）
                </label>
                <input
                  type="number"
                  min={1}
                  max={Math.max(1, returnTarget.qty - returnTarget.returnedQty)}
                  required
                  value={retQty}
                  onChange={(e) => setRetQty(parseInt(e.target.value, 10) || 1)}
                  className="mt-1.5 w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm tabular-nums"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700">验收状况</label>
                <div className="mt-2 grid grid-cols-2 gap-2">
                  {(
                    [
                      ['good', '完好无损'],
                      ['minor_wear', '轻微磨损'],
                      ['damaged', '有损坏'],
                      ['lost', '遗失'],
                    ] as const
                  ).map(([val, label]) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setRetCond(val)}
                      className={`rounded-xl border px-3 py-2 text-xs font-semibold transition ${
                        retCond === val
                          ? 'border-blue-600 bg-blue-50 text-blue-700'
                          : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              {(retCond === 'damaged' || retCond === 'lost') && (
                <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                  <input
                    type="checkbox"
                    checked={addToDamaged}
                    onChange={(e) => setAddToDamaged(e.target.checked)}
                    className="h-4 w-4 rounded border-amber-300 text-amber-600"
                  />
                  <span>将本次 {retQty} 件同步计入物资「维护/损毁不可借数」</span>
                </label>
              )}

              <div>
                <label className="block text-xs font-bold text-slate-700">验收备注（可选）</label>
                <input
                  type="text"
                  value={retNote}
                  onChange={(e) => setRetNote(e.target.value)}
                  placeholder="例如：外观完好、充电线齐全"
                  className="mt-1.5 w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm"
                />
              </div>

              <div className="flex justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setReturnTarget(null)}
                  className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-600"
                >
                  取消
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="rounded-xl bg-emerald-600 px-5 py-2 text-sm font-bold text-white hover:bg-emerald-700 disabled:opacity-60"
                >
                  {busy ? '入库中…' : '确认归还入库'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Reject Modal */}
      {rejectTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl">
            <h3 className="text-base font-bold text-slate-900">驳回借用申请</h3>
            <p className="mt-1 text-xs text-slate-500">
              驳回 {rejectTarget.borrower} 申请的「{rejectTarget.itemName}」× {rejectTarget.qty}
            </p>
            <form onSubmit={submitReject} className="mt-4 space-y-4">
              <textarea
                rows={3}
                value={rejectReason}
                onChange={(e) => setRejectReason(e.target.value)}
                placeholder="填写驳回原因（借用人查询进度时可见，例如：活动冲突暂不外借）"
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setRejectTarget(null)}
                  className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-600"
                >
                  取消
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="rounded-xl bg-rose-600 px-4 py-2 text-sm font-bold text-white hover:bg-rose-700"
                >
                  确认驳回
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Renew Modal */}
      {renewTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl">
            <h3 className="text-base font-bold text-slate-900">调整应还日期 / 续借</h3>
            <p className="mt-1 text-xs text-slate-500">
              {renewTarget.borrower} · {renewTarget.itemName}（原应还：{renewTarget.dueDate || '未设'}）
            </p>
            <form onSubmit={submitRenew} className="mt-4 space-y-4">
              <div>
                <label className="block text-xs font-bold text-slate-700">新的应还日期</label>
                <input
                  type="date"
                  required
                  value={renewDue}
                  onChange={(e) => setRenewDue(e.target.value)}
                  className="mt-1.5 w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700">备注</label>
                <input
                  type="text"
                  value={renewNote}
                  onChange={(e) => setRenewNote(e.target.value)}
                  className="mt-1.5 w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setRenewTarget(null)}
                  className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-600"
                >
                  取消
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="rounded-xl bg-blue-600 px-4 py-2 text-sm font-bold text-white hover:bg-blue-700"
                >
                  保存变更
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Admin Manual Borrow Modal */}
      {manualOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs">
          <div className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-2xl bg-white p-6 shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">管理员代录借出</h3>
              <button
                type="button"
                onClick={() => setManualOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={submitManualBorrow} className="mt-4 space-y-4">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-bold text-slate-700">借出物资 *</label>
                  <select
                    required
                    value={mItemId}
                    onChange={(e) => setMItemId(e.target.value)}
                    className="mt-1.5 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                  >
                    <option value="">请选择物品</option>
                    {activeItems.map((it) => (
                      <option key={it.id} value={it.id} disabled={it.availableQty <= 0}>
                        {it.name}（{it.code} · 可借 {it.availableQty} {it.unitLabel}）
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700">数量 *</label>
                  <input
                    type="number"
                    min={1}
                    max={selectedManualItem?.availableQty || 999}
                    required
                    value={mQty}
                    onChange={(e) => setMQty(parseInt(e.target.value, 10) || 1)}
                    className="mt-1.5 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm tabular-nums"
                  />
                </div>
              </div>

              <div className="space-y-4">
                <div>
                  <label className="block text-xs font-bold text-slate-700">借出单位 *</label>
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {(config?.units || ['个人', '学院', '社团', '部门']).map((u) => (
                      <button
                        key={u}
                        type="button"
                        onClick={() => setMUnit(u)}
                        className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
                          mUnit === u
                            ? 'bg-blue-600 text-white'
                            : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                        }`}
                      >
                        {u}
                      </button>
                    ))}
                  </div>
                  <input
                    type="text"
                    required
                    value={mUnit}
                    onChange={(e) => setMUnit(e.target.value)}
                    placeholder="点选上方或自由输入"
                    className="mt-2 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                  />
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label className="block text-xs font-bold text-slate-700">借用人姓名 *</label>
                    <input
                      type="text"
                      required
                      value={mBorrower}
                      onChange={(e) => setMBorrower(e.target.value)}
                      className="mt-1.5 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-700">班级 / 部门</label>
                    <input
                      type="text"
                      required={config?.requireClass !== false}
                      value={mClass}
                      onChange={(e) => setMClass(e.target.value)}
                      placeholder="如：22 级应急 1 班"
                      className="mt-1.5 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-700">联系电话 *</label>
                    <input
                      type="tel"
                      required
                      value={mPhone}
                      onChange={(e) => setMPhone(e.target.value)}
                      className="mt-1.5 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-700">备注</label>
                    <input
                      type="text"
                      value={mNote}
                      onChange={(e) => setMNote(e.target.value)}
                      className="mt-1.5 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700">使用途径 *</label>
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {(config?.purposes || ['迎新讲解', '日常讲解', '参观接待', '团日活动', '社团活动', '培训演练']).map(
                      (p) => (
                        <button
                          key={p}
                          type="button"
                          onClick={() => setMPurpose(p)}
                          className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
                            mPurpose === p
                              ? 'bg-blue-600 text-white'
                              : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                          }`}
                        >
                          {p}
                        </button>
                      )
                    )}
                  </div>
                  <input
                    type="text"
                    required
                    value={mPurpose}
                    onChange={(e) => setMPurpose(e.target.value)}
                    placeholder="点选上方或自由输入使用途径"
                    className="mt-2 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                  />
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label className="block text-xs font-bold text-slate-700">借出日期 *</label>
                    <input
                      type="date"
                      required
                      value={mBorrowDate}
                      onChange={(e) => setMBorrowDate(e.target.value)}
                      className="mt-1.5 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-700">预计归还日期</label>
                    <input
                      type="date"
                      value={mDueDate}
                      onChange={(e) => setMDueDate(e.target.value)}
                      className="mt-1.5 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                    />
                  </div>
                </div>
              </div>

              <div className="flex justify-end gap-2.5 border-t border-slate-100 pt-4">
                <button
                  type="button"
                  onClick={() => setManualOpen(false)}
                  className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-600"
                >
                  取消
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="rounded-xl bg-blue-600 px-5 py-2 text-sm font-bold text-white hover:bg-blue-700 disabled:opacity-60"
                >
                  {busy ? '提交中…' : '登记借出'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
