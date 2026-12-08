import {
  AlertTriangle,
  ArrowRight,
  BellRing,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Package,
  PackageCheck,
  RefreshCw,
  TrendingUp,
  X,
} from 'lucide-react';
import type { BorrowRecord, DashboardData } from '../../../shared/types';
import { buildReminderMessage, formatDateTime, getDueHint } from '../../lib/format';
import { useToast } from '../../components/Toast';
import { RecordStatusBadge } from '../../components/StatusBadge';

interface DashboardTabProps {
  data: DashboardData | null;
  orgName: string;
  loading: boolean;
  onRefresh: () => void;
  onNavigateTab: (tab: string, filter?: string) => void;
  onQuickApprove: (record: BorrowRecord) => void;
  onQuickReject: (record: BorrowRecord) => void;
  onQuickReturn: (record: BorrowRecord) => void;
}

export function DashboardTab({
  data,
  orgName,
  loading,
  onRefresh,
  onNavigateTab,
  onQuickApprove,
  onQuickReject,
  onQuickReturn,
}: DashboardTabProps) {
  const toast = useToast();

  if (loading && !data) {
    return (
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">
          {[1, 2, 3, 4, 5].map((i) => (
            <div key={i} className="h-28 animate-pulse rounded-2xl border border-slate-200 bg-white" />
          ))}
        </div>
        <div className="h-72 animate-pulse rounded-2xl border border-slate-200 bg-white" />
      </div>
    );
  }

  if (!data) return null;

  const { stats } = data;
  const maxTrend = Math.max(
    1,
    ...data.trend14Days.map((d) => Math.max(d.borrowed, d.returned))
  );

  const copyReminder = (rec: BorrowRecord) => {
    const msg = buildReminderMessage(rec, orgName);
    navigator.clipboard?.writeText(msg).then(
      () => toast.success(`已复制给 ${rec.borrower} 的微信催还话术`),
      () => toast.error('复制失败')
    );
  };

  const pendingActionTotal = stats.pendingApprovalCount + stats.returnPendingCount;

  return (
    <div className="space-y-6">
      {/* Header Row */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold tracking-tight text-slate-900">运营总览</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            实时掌握库存分布、借还趋势、逾期预警与待处理审批
          </p>
        </div>
        <button
          type="button"
          onClick={onRefresh}
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          刷新数据
        </button>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 gap-3.5 lg:grid-cols-5">
        <button
          type="button"
          onClick={() => onNavigateTab('items')}
          className="rounded-2xl border border-slate-200 bg-white p-4 text-left transition hover:border-blue-300 hover:shadow-xs"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500">在库物资</span>
            <Package className="h-4 w-4 text-blue-600" />
          </div>
          <div className="mt-2.5 flex items-baseline gap-1.5">
            <span className="text-2xl font-extrabold text-slate-900 tabular-nums">
              {stats.availableUnits}
            </span>
            <span className="text-xs text-slate-400">/ {stats.totalUnits} 件</span>
          </div>
          <div className="mt-1.5 text-[11px] text-slate-400">
            共 {stats.itemKinds} 种在架物资
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigateTab('records', 'borrowed')}
          className="rounded-2xl border border-slate-200 bg-white p-4 text-left transition hover:border-blue-300 hover:shadow-xs"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500">当前借出</span>
            <TrendingUp className="h-4 w-4 text-sky-600" />
          </div>
          <div className="mt-2.5 flex items-baseline gap-1.5">
            <span className="text-2xl font-extrabold text-slate-900 tabular-nums">
              {stats.activeOrders}
            </span>
            <span className="text-xs text-slate-400">笔 · {stats.borrowedUnits} 件</span>
          </div>
          <div className="mt-1.5 text-[11px] text-slate-400">尚未完结的借用单</div>
        </button>

        <button
          type="button"
          onClick={() => onNavigateTab('records', 'overdue')}
          className={`rounded-2xl border p-4 text-left transition hover:shadow-xs ${
            stats.overdueCount > 0
              ? 'border-rose-200 bg-rose-50/50 hover:border-rose-300'
              : 'border-slate-200 bg-white hover:border-slate-300'
          }`}
        >
          <div className="flex items-center justify-between">
            <span
              className={`text-xs font-semibold ${
                stats.overdueCount > 0 ? 'text-rose-700' : 'text-slate-500'
              }`}
            >
              逾期未还
            </span>
            <AlertTriangle
              className={`h-4 w-4 ${stats.overdueCount > 0 ? 'text-rose-600' : 'text-slate-400'}`}
            />
          </div>
          <div className="mt-2.5 flex items-baseline gap-1.5">
            <span
              className={`text-2xl font-extrabold tabular-nums ${
                stats.overdueCount > 0 ? 'text-rose-700' : 'text-slate-900'
              }`}
            >
              {stats.overdueCount}
            </span>
            <span className="text-xs text-slate-400">笔</span>
          </div>
          <div className="mt-1.5 text-[11px] text-slate-500">
            3 天内将到期：{stats.dueSoonCount} 笔
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigateTab('records', 'pending')}
          className={`rounded-2xl border p-4 text-left transition hover:shadow-xs ${
            stats.pendingApprovalCount > 0
              ? 'border-amber-200 bg-amber-50/50 hover:border-amber-300'
              : 'border-slate-200 bg-white hover:border-slate-300'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-600">待审批申请</span>
            <Clock
              className={`h-4 w-4 ${
                stats.pendingApprovalCount > 0 ? 'text-amber-600' : 'text-slate-400'
              }`}
            />
          </div>
          <div className="mt-2.5 flex items-baseline gap-1.5">
            <span className="text-2xl font-extrabold text-slate-900 tabular-nums">
              {stats.pendingApprovalCount}
            </span>
            <span className="text-xs text-slate-400">笔</span>
          </div>
          <div className="mt-1.5 text-[11px] text-slate-400">扫码提交待发放</div>
        </button>

        <button
          type="button"
          onClick={() => onNavigateTab('records', 'return_pending')}
          className={`col-span-2 lg:col-span-1 rounded-2xl border p-4 text-left transition hover:shadow-xs ${
            stats.returnPendingCount > 0
              ? 'border-indigo-200 bg-indigo-50/50 hover:border-indigo-300'
              : 'border-slate-200 bg-white hover:border-slate-300'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-600">归还待验收</span>
            <PackageCheck
              className={`h-4 w-4 ${
                stats.returnPendingCount > 0 ? 'text-indigo-600' : 'text-slate-400'
              }`}
            />
          </div>
          <div className="mt-2.5 flex items-baseline gap-1.5">
            <span className="text-2xl font-extrabold text-slate-900 tabular-nums">
              {stats.returnPendingCount}
            </span>
            <span className="text-xs text-slate-400">笔</span>
          </div>
          <div className="mt-1.5 text-[11px] text-slate-400">借用人已发起归还</div>
        </button>
      </div>

      {/* Actionable Pending Queue (Approvals & Return Verification) */}
      {pendingActionTotal > 0 && (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
          {data.pendingRecords.length > 0 && (
            <div className="rounded-2xl border border-amber-200 bg-white overflow-hidden">
              <div className="flex items-center justify-between border-b border-amber-100 bg-amber-50/60 px-4 py-3">
                <h3 className="text-sm font-bold text-amber-950">
                  待审批借出申请 ({data.pendingRecords.length})
                </h3>
                <button
                  type="button"
                  onClick={() => onNavigateTab('records', 'pending')}
                  className="text-xs font-semibold text-amber-800 hover:underline"
                >
                  查看全部
                </button>
              </div>
              <div className="divide-y divide-slate-100">
                {data.pendingRecords.slice(0, 5).map((r) => (
                  <div
                    key={r.id}
                    className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
                  >
                    <div className="min-w-0">
                      <div className="text-sm font-bold text-slate-900">
                        {r.itemName} × {r.qty}
                        <span className="ml-2 font-mono text-xs font-normal text-slate-400">
                          {r.orderNo}
                        </span>
                      </div>
                      <div className="mt-0.5 text-xs text-slate-500">
                        {r.borrower}（{r.unit} · {r.stuClass || '无班级'}）· {r.purpose} · 应还{' '}
                        {r.dueDate || '未设'}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => onQuickApprove(r)}
                        className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-700"
                      >
                        <Check className="h-3.5 w-3.5" />
                        通过
                      </button>
                      <button
                        type="button"
                        onClick={() => onQuickReject(r)}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-600 hover:bg-rose-50 hover:text-rose-600 hover:border-rose-200"
                      >
                        <X className="h-3.5 w-3.5" />
                        驳回
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {data.returnPendingRecords.length > 0 && (
            <div className="rounded-2xl border border-indigo-200 bg-white overflow-hidden">
              <div className="flex items-center justify-between border-b border-indigo-100 bg-indigo-50/60 px-4 py-3">
                <h3 className="text-sm font-bold text-indigo-950">
                  自助归还待验收 ({data.returnPendingRecords.length})
                </h3>
                <button
                  type="button"
                  onClick={() => onNavigateTab('records', 'return_pending')}
                  className="text-xs font-semibold text-indigo-800 hover:underline"
                >
                  查看全部
                </button>
              </div>
              <div className="divide-y divide-slate-100">
                {data.returnPendingRecords.slice(0, 5).map((r) => (
                  <div
                    key={r.id}
                    className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
                  >
                    <div className="min-w-0">
                      <div className="text-sm font-bold text-slate-900">
                        {r.itemName} × {Math.max(1, r.qty - r.returnedQty)}
                      </div>
                      <div className="mt-0.5 text-xs text-slate-500">
                        {r.borrower}（{r.phone}）{r.returnNote ? `· 备注：${r.returnNote}` : ''}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => onQuickReturn(r)}
                      className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-indigo-700"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      确认入库
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Overdue & Due Soon Alerts */}
      {(data.overdueRecords.length > 0 || data.dueSoonRecords.length > 0) && (
        <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
          <div className="flex items-center justify-between border-b border-slate-100 px-5 py-3.5">
            <div className="flex items-center gap-2">
              <BellRing className="h-4 w-4 text-rose-600" />
              <h3 className="text-sm font-bold text-slate-900">
                逾期与即将到期提醒（{data.overdueRecords.length + data.dueSoonRecords.length}）
              </h3>
            </div>
            <span className="text-xs text-slate-400">支持一键复制微信催还话术</span>
          </div>

          <div className="divide-y divide-slate-100">
            {[...data.overdueRecords, ...data.dueSoonRecords].slice(0, 8).map((r) => (
              <div
                key={r.id}
                className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 hover:bg-slate-50/70"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <RecordStatusBadge record={r} />
                    <span className="text-sm font-bold text-slate-900">
                      {r.itemName} × {Math.max(1, r.qty - r.returnedQty)}
                    </span>
                    <span className="text-xs font-semibold text-rose-600 tabular-nums">
                      {getDueHint(r)}（应还 {r.dueDate}）
                    </span>
                  </div>
                  <div className="mt-1 text-xs text-slate-500">
                    借用人：{r.borrower} · {r.unit} {r.stuClass ? `· ${r.stuClass}` : ''} · 电话{' '}
                    <span className="font-mono text-slate-700">{r.phone}</span>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => copyReminder(r)}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    <Copy className="h-3.5 w-3.5" />
                    复制催还
                  </button>
                  <button
                    type="button"
                    onClick={() => onQuickReturn(r)}
                    className="inline-flex items-center gap-1 rounded-lg bg-emerald-50 px-3 py-1.5 text-xs font-bold text-emerald-700 hover:bg-emerald-600 hover:text-white"
                  >
                    归还
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Charts Row: 14-day Trend + Category Utilization */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        {/* 14-day Trend Bar Chart */}
        <div className="lg:col-span-2 rounded-2xl border border-slate-200 bg-white p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-slate-900">近 14 天借还趋势</h3>
              <p className="text-xs text-slate-400">按每日借出 / 归还总件数统计</p>
            </div>
            <div className="flex items-center gap-4 text-xs text-slate-500">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-xs bg-blue-500" />
                借出件数
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-xs bg-emerald-400" />
                归还件数
              </span>
            </div>
          </div>

          <div className="mt-5 flex h-44 items-end gap-1.5 sm:gap-2">
            {data.trend14Days.map((day) => {
              const bh = Math.round((day.borrowed / maxTrend) * 100);
              const rh = Math.round((day.returned / maxTrend) * 100);
              return (
                <div
                  key={day.date}
                  className="group relative flex flex-1 flex-col items-center h-full justify-end"
                >
                  <div className="pointer-events-none absolute -top-8 z-10 hidden whitespace-nowrap rounded-lg bg-slate-900 px-2 py-1 text-[11px] font-medium text-white shadow-md group-hover:block">
                    {day.date}：借 {day.borrowed} / 还 {day.returned}
                  </div>
                  <div className="flex w-full items-end justify-center gap-0.5 h-36">
                    <div
                      style={{ height: `${Math.max(day.borrowed > 0 ? 8 : 2, bh)}%` }}
                      className={`w-2 sm:w-2.5 rounded-t transition-all ${
                        day.borrowed > 0 ? 'bg-blue-500 group-hover:bg-blue-600' : 'bg-slate-100'
                      }`}
                    />
                    <div
                      style={{ height: `${Math.max(day.returned > 0 ? 8 : 2, rh)}%` }}
                      className={`w-2 sm:w-2.5 rounded-t transition-all ${
                        day.returned > 0
                          ? 'bg-emerald-400 group-hover:bg-emerald-500'
                          : 'bg-slate-100'
                      }`}
                    />
                  </div>
                  <span className="mt-1.5 text-[10px] text-slate-400 tabular-nums">
                    {day.label.slice(3)}
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        {/* Category Inventory Breakdown */}
        <div className="rounded-2xl border border-slate-200 bg-white p-5">
          <h3 className="text-sm font-bold text-slate-900">分类库存分布</h3>
          <p className="text-xs text-slate-400">各类别当前在库率</p>

          <div className="mt-4 space-y-3.5">
            {data.categoryStats.length === 0 ? (
              <p className="py-8 text-center text-xs text-slate-400">暂无物资数据</p>
            ) : (
              data.categoryStats.slice(0, 6).map((cat) => {
                const availPct = cat.total > 0 ? Math.round((cat.available / cat.total) * 100) : 0;
                return (
                  <div key={cat.category}>
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-slate-700">{cat.category}</span>
                      <span className="text-slate-500 tabular-nums">
                        在库 <b className="text-slate-900">{cat.available}</b> / {cat.total}
                      </span>
                    </div>
                    <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-slate-100">
                      <div
                        style={{ width: `${availPct}%` }}
                        className={`h-full rounded-full transition-all ${
                          availPct <= 25
                            ? 'bg-rose-500'
                            : availPct <= 60
                              ? 'bg-amber-500'
                              : 'bg-blue-600'
                        }`}
                      />
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>

      {/* Bottom Row: Recent Records + Audit Timeline */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        <div className="lg:col-span-2 rounded-2xl border border-slate-200 bg-white overflow-hidden">
          <div className="flex items-center justify-between border-b border-slate-100 px-5 py-3.5">
            <h3 className="text-sm font-bold text-slate-900">最新借还动态</h3>
            <button
              type="button"
              onClick={() => onNavigateTab('records')}
              className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 hover:text-blue-700"
            >
              全部台账
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
          {data.recentRecords.length === 0 ? (
            <div className="py-12 text-center text-xs text-slate-400">
              还没有借还记录，可将二维码发给同学扫码体验
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-500">
                  <tr>
                    <th className="px-4 py-2.5 font-semibold">物品</th>
                    <th className="px-4 py-2.5 font-semibold">借用人</th>
                    <th className="px-4 py-2.5 font-semibold">数量</th>
                    <th className="px-4 py-2.5 font-semibold">借出 / 应还</th>
                    <th className="px-4 py-2.5 font-semibold">状态</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.recentRecords.slice(0, 7).map((r) => (
                    <tr key={r.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-2.5 font-semibold text-slate-900">{r.itemName}</td>
                      <td className="px-4 py-2.5 text-slate-600">
                        {r.borrower}
                        <span className="ml-1 text-slate-400">({r.unit})</span>
                      </td>
                      <td className="px-4 py-2.5 font-semibold tabular-nums">{r.qty}</td>
                      <td className="px-4 py-2.5 text-slate-500 tabular-nums">
                        {r.borrowDate} → {r.dueDate || '—'}
                      </td>
                      <td className="px-4 py-2.5">
                        <RecordStatusBadge record={r} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Audit Logs */}
        <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
          <div className="flex items-center justify-between border-b border-slate-100 px-5 py-3.5">
            <h3 className="text-sm font-bold text-slate-900">操作日志</h3>
            <button
              type="button"
              onClick={() => onNavigateTab('settings', 'logs')}
              className="text-xs font-semibold text-slate-500 hover:text-slate-900"
            >
              更多
            </button>
          </div>
          <div className="divide-y divide-slate-100 max-h-80 overflow-y-auto">
            {data.recentLogs.length === 0 ? (
              <div className="py-10 text-center text-xs text-slate-400">暂无日志</div>
            ) : (
              data.recentLogs.slice(0, 10).map((l) => (
                <div key={l.id} className="px-4 py-3">
                  <p className="text-xs leading-relaxed text-slate-700">{l.summary}</p>
                  <div className="mt-1 flex items-center justify-between text-[11px] text-slate-400">
                    <span>{l.actor}</span>
                    <span className="tabular-nums">{formatDateTime(l.createdAt)}</span>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
