import React, { useMemo, useState } from 'react';
import {
  Copy,
  Download,
  Edit3,
  History,
  MapPin,
  Package,
  Plus,
  QrCode,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type { Item, SiteConfig } from '../../../shared/types';
import { api } from '../../lib/api';
import { useToast } from '../../components/Toast';
import { StockStatusBadge } from '../../components/StatusBadge';
import { QrCodeImage, downloadQrPosterPng } from '../../components/QrCodeCanvas';

interface ItemsTabProps {
  items: Item[];
  config: SiteConfig | null;
  onRefresh: () => void;
  onViewItemRecords: (itemId: string) => void;
}

interface ItemFormState {
  id?: string;
  code: string;
  name: string;
  category: string;
  spec: string;
  totalQty: number;
  damagedQty: number;
  location: string;
  unitLabel: string;
  status: 'active' | 'archived';
  note: string;
}

const EMPTY_FORM: ItemFormState = {
  code: '',
  name: '',
  category: '电子设备',
  spec: '',
  totalQty: 1,
  damagedQty: 0,
  location: '',
  unitLabel: '件',
  status: 'active',
  note: '',
};

export function ItemsTab({ items, config, onRefresh, onViewItemRecords }: ItemsTabProps) {
  const toast = useToast();
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [stockFilter, setStockFilter] = useState<'all' | 'available' | 'out' | 'archived'>('all');

  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState<ItemFormState>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [qrItem, setQrItem] = useState<Item | null>(null);
  const [seeding, setSeeding] = useState(false);

  const allCategories = useMemo(() => {
    const set = new Set<string>(config?.categories || []);
    items.forEach((it) => set.add(it.category || '其他'));
    return Array.from(set);
  }, [items, config]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((it) => {
      if (categoryFilter && it.category !== categoryFilter) return false;
      if (stockFilter === 'available' && (it.status !== 'active' || it.availableQty <= 0))
        return false;
      if (stockFilter === 'out' && (it.status !== 'active' || it.availableQty > 0)) return false;
      if (stockFilter === 'archived' && it.status !== 'archived') return false;
      if (!q) return true;
      return [it.code, it.name, it.category, it.spec, it.location, it.note].some((v) =>
        String(v || '').toLowerCase().includes(q)
      );
    });
  }, [items, search, categoryFilter, stockFilter]);

  const openCreate = () => {
    setForm({
      ...EMPTY_FORM,
      category: config?.categories?.[0] || '电子设备',
    });
    setModalOpen(true);
  };

  const openEdit = (it: Item) => {
    setForm({
      id: it.id,
      code: it.code,
      name: it.name,
      category: it.category,
      spec: it.spec,
      totalQty: it.totalQty,
      damagedQty: it.damagedQty,
      location: it.location,
      unitLabel: it.unitLabel,
      status: it.status,
      note: it.note,
    });
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      if (form.id) {
        await api.put(`/api/admin/items/${form.id}`, form);
        toast.success('物资信息已更新');
      } else {
        await api.post('/api/admin/items', form);
        toast.success('新物资已入库');
      }
      setModalOpen(false);
      onRefresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '保存失败');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (it: Item) => {
    if (!window.confirm(`确定永久删除物资「${it.name}」(${it.code}) 吗？`)) return;
    try {
      await api.delete(`/api/admin/items/${it.id}`);
      toast.success('物资已删除');
      onRefresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '删除失败');
    }
  };

  const handleSeedDemo = async () => {
    setSeeding(true);
    try {
      const res = await api.post<{ seededCount: number }>('/api/admin/items/seed-demo');
      if (res.seededCount > 0) {
        toast.success(`已导入 ${res.seededCount} 种示例物资`);
        onRefresh();
      } else {
        toast.info('示例物资均已存在');
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '导入失败');
    } finally {
      setSeeding(false);
    }
  };

  const itemQrUrl = (it: Item) =>
    `${window.location.origin}/item/${encodeURIComponent(it.code)}`;

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold tracking-tight text-slate-900">物资资产管理</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            管理库存数量、存放位置、损毁维护状态，并生成每件物资的专属二维码
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {items.length === 0 && (
            <button
              type="button"
              disabled={seeding}
              onClick={handleSeedDemo}
              className="inline-flex items-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50 px-3.5 py-2 text-xs font-bold text-blue-700 hover:bg-blue-100"
            >
              <Sparkles className="h-3.5 w-3.5" />
              {seeding ? '导入中…' : '一键导入示例物资'}
            </button>
          )}
          <button
            type="button"
            onClick={openCreate}
            className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2 text-xs font-bold text-white shadow-xs hover:bg-blue-700"
          >
            <Plus className="h-4 w-4" />
            新增物资
          </button>
        </div>
      </div>

      {/* Filters Toolbar */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3">
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative flex-1 min-w-56">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="搜索物品名称、编号、规格、位置…"
              className="w-full rounded-xl border border-slate-200 bg-slate-50/50 py-2 pl-9 pr-3 text-sm focus:border-blue-500 focus:bg-white focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap gap-1.5">
            {(
              [
                ['all', '全部'],
                ['available', '有库存'],
                ['out', '已借完'],
                ['archived', '已停用'],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => setStockFilter(k)}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                  stockFilter === k
                    ? 'bg-slate-900 text-white'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setCategoryFilter('')}
            className={`rounded-full px-3 py-1 text-xs font-semibold transition ${
              categoryFilter === ''
                ? 'bg-blue-600 text-white'
                : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
            }`}
          >
            全部分类
          </button>
          {allCategories.map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => setCategoryFilter(c)}
              className={`rounded-full px-3 py-1 text-xs font-semibold transition ${
                categoryFilter === c
                  ? 'bg-blue-600 text-white'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              {c}
            </button>
          ))}
        </div>
      </div>

      {/* Table */}
      <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
        {filtered.length === 0 ? (
          <div className="py-16 text-center">
            <Package className="mx-auto h-10 w-10 text-slate-300" />
            <p className="mt-3 text-sm font-semibold text-slate-600">没有符合条件的物资</p>
            <p className="mt-1 text-xs text-slate-400">可点击右上角「新增物资」录入资产</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-slate-500">
                <tr>
                  <th className="px-4 py-3 font-semibold">资产编号</th>
                  <th className="px-4 py-3 font-semibold">物品名称 / 规格</th>
                  <th className="px-4 py-3 font-semibold">分类</th>
                  <th className="px-4 py-3 font-semibold">库存明细（在库 / 借出 / 总数）</th>
                  <th className="px-4 py-3 font-semibold">状态</th>
                  <th className="px-4 py-3 font-semibold">存放位置</th>
                  <th className="px-4 py-3 text-right font-semibold">操作</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((it) => (
                  <tr key={it.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3 font-mono font-bold text-blue-700">{it.code}</td>
                    <td className="px-4 py-3">
                      <div className="font-bold text-slate-900 text-sm">{it.name}</div>
                      {it.spec && <div className="text-[11px] text-slate-400 mt-0.5">{it.spec}</div>}
                    </td>
                    <td className="px-4 py-3">
                      <span className="inline-flex rounded-md bg-slate-100 px-2 py-0.5 font-medium text-slate-700">
                        {it.category}
                      </span>
                    </td>
                    <td className="px-4 py-3 tabular-nums">
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-emerald-700">{it.availableQty}</span>
                        <span className="text-slate-300">/</span>
                        <span className="font-semibold text-blue-700">
                          {it.borrowedQty}
                          {it.reservedQty > 0 ? `+${it.reservedQty}待审` : ''}
                        </span>
                        <span className="text-slate-300">/</span>
                        <span className="text-slate-700">
                          {it.totalQty} {it.unitLabel}
                        </span>
                      </div>
                      {it.damagedQty > 0 && (
                        <div className="text-[11px] text-amber-600 mt-0.5">
                          维护/损毁 {it.damagedQty} {it.unitLabel}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <StockStatusBadge
                        available={it.availableQty}
                        total={it.totalQty}
                        unitLabel={it.unitLabel}
                        archived={it.status === 'archived'}
                      />
                    </td>
                    <td className="px-4 py-3 text-slate-600">
                      {it.location ? (
                        <span className="inline-flex items-center gap-1">
                          <MapPin className="h-3 w-3 text-slate-400" />
                          {it.location}
                        </span>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center justify-end gap-1">
                        <button
                          type="button"
                          onClick={() => setQrItem(it)}
                          title="查看单品二维码"
                          className="rounded-lg p-1.5 text-slate-500 hover:bg-blue-50 hover:text-blue-600"
                        >
                          <QrCode className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onViewItemRecords(it.id)}
                          title="查看该物品借还历史"
                          className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                        >
                          <History className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => openEdit(it)}
                          title="编辑物资"
                          className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                        >
                          <Edit3 className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDelete(it)}
                          title="删除物资"
                          className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Create / Edit Item Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs">
          <div className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-2xl bg-white p-6 shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">
                {form.id ? '编辑物资信息' : '新增入库物资'}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSave} className="mt-5 space-y-4">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-bold text-slate-700">
                    物品名称 <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                    placeholder="例如：志愿者红马甲"
                    className="mt-1.5 w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm focus:border-blue-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700">
                    资产编号（留空自动生成）
                  </label>
                  <input
                    type="text"
                    value={form.code}
                    onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase() })}
                    placeholder="如 AST-001"
                    className="mt-1.5 w-full rounded-xl border border-slate-200 px-3.5 py-2 font-mono text-sm uppercase focus:border-blue-500 focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700">
                  物品分类（点击快速选择，也可自由输入新分类）
                </label>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {allCategories.map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setForm({ ...form, category: c })}
                      className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
                        form.category === c
                          ? 'bg-blue-600 text-white shadow-2xs'
                          : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                      }`}
                    >
                      {c}
                    </button>
                  ))}
                </div>
                <input
                  type="text"
                  required
                  value={form.category}
                  onChange={(e) => setForm({ ...form, category: e.target.value })}
                  placeholder="点选上方分类，或直接输入自定义分类"
                  className="mt-2 w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm focus:border-blue-500 focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-bold text-slate-700">
                    总数量 <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="number"
                    min={1}
                    required
                    value={form.totalQty}
                    onChange={(e) =>
                      setForm({ ...form, totalQty: parseInt(e.target.value, 10) || 1 })
                    }
                    className="mt-1.5 w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm tabular-nums focus:border-blue-500 focus:outline-none"
                  />
                </div>
                <div>
                  <div className="flex items-center justify-between">
                    <label className="block text-xs font-bold text-slate-700">计量单位</label>
                    <div className="flex gap-1">
                      {['件', '套', '台', '支', '个', '本'].map((u) => (
                        <button
                          key={u}
                          type="button"
                          onClick={() => setForm({ ...form, unitLabel: u })}
                          className={`rounded px-1.5 py-0.5 text-[11px] font-semibold transition ${
                            form.unitLabel === u
                              ? 'bg-blue-600 text-white'
                              : 'bg-slate-100 text-slate-500 hover:bg-slate-200'
                          }`}
                        >
                          {u}
                        </button>
                      ))}
                    </div>
                  </div>
                  <input
                    type="text"
                    value={form.unitLabel}
                    onChange={(e) => setForm({ ...form, unitLabel: e.target.value })}
                    placeholder="件/台/套/支"
                    className="mt-1.5 w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm focus:border-blue-500 focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-bold text-slate-700">规格型号 / 配件说明</label>
                  <input
                    type="text"
                    value={form.spec}
                    onChange={(e) => setForm({ ...form, spec: e.target.value })}
                    placeholder="例如：含充电仓与防风毛衣"
                    className="mt-1.5 w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm focus:border-blue-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700">存放位置</label>
                  <input
                    type="text"
                    value={form.location}
                    onChange={(e) => setForm({ ...form, location: e.target.value })}
                    placeholder="例如：仓库 A 柜 1 层"
                    className="mt-1.5 w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm focus:border-blue-500 focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-bold text-slate-700">
                    维护 / 损毁不可借数
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={form.totalQty}
                    value={form.damagedQty}
                    onChange={(e) =>
                      setForm({ ...form, damagedQty: parseInt(e.target.value, 10) || 0 })
                    }
                    className="mt-1.5 w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm tabular-nums focus:border-blue-500 focus:outline-none"
                  />
                </div>
                {form.id && (
                  <div>
                    <label className="block text-xs font-bold text-slate-700">物资上架状态</label>
                    <select
                      value={form.status}
                      onChange={(e) =>
                        setForm({
                          ...form,
                          status: e.target.value === 'archived' ? 'archived' : 'active',
                        })
                      }
                      className="mt-1.5 w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm focus:border-blue-500 focus:outline-none"
                    >
                      <option value="active">在架可借（前台扫码可见）</option>
                      <option value="archived">停用归档（前台隐藏）</option>
                    </select>
                  </div>
                )}
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700">借用须知 / 备注</label>
                <textarea
                  rows={2}
                  value={form.note}
                  onChange={(e) => setForm({ ...form, note: e.target.value })}
                  placeholder="借用人扫码看到该物品时的特别提示"
                  className="mt-1.5 w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm focus:border-blue-500 focus:outline-none"
                />
              </div>

              <div className="flex justify-end gap-2.5 border-t border-slate-100 pt-4">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-600 hover:bg-slate-50"
                >
                  取消
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-xl bg-blue-600 px-5 py-2 text-sm font-bold text-white hover:bg-blue-700 disabled:opacity-60"
                >
                  {saving ? '保存中…' : form.id ? '保存修改' : '确认入库'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Single-Item QR Modal */}
      {qrItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs">
          <div className="w-full max-w-sm rounded-2xl bg-white p-6 text-center shadow-2xl">
            <div className="flex items-center justify-between">
              <span className="rounded-full bg-blue-50 px-2.5 py-0.5 font-mono text-xs font-bold text-blue-700">
                {qrItem.code}
              </span>
              <button
                type="button"
                onClick={() => setQrItem(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <h3 className="mt-3 text-lg font-bold text-slate-900">{qrItem.name}</h3>
            <p className="mt-0.5 text-xs text-slate-500">
              {qrItem.category}
              {qrItem.location ? ` · ${qrItem.location}` : ''}
            </p>

            <div className="mt-4 inline-flex rounded-2xl border border-slate-200 bg-slate-50 p-3">
              <QrCodeImage value={itemQrUrl(qrItem)} size={200} />
            </div>

            <p className="mt-3 text-xs text-slate-400">
              扫码后将自动定位并预选此物品，适合打印贴于物品箱或设备表面
            </p>

            <div className="mt-5 grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard?.writeText(itemQrUrl(qrItem));
                  toast.success('已复制单品扫码链接');
                }}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <Copy className="h-3.5 w-3.5" />
                复制链接
              </button>
              <button
                type="button"
                onClick={() =>
                  downloadQrPosterPng({
                    url: itemQrUrl(qrItem),
                    badge: `单品资产码 · ${qrItem.code}`,
                    title: qrItem.name,
                    subtitle: [qrItem.category, qrItem.location].filter(Boolean).join(' · ') || '扫码直接借用登记',
                    footer: config?.orgName || '物资管理中心',
                    filename: `物资码-${qrItem.code}-${qrItem.name}.png`,
                  })
                }
                className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-blue-600 py-2.5 text-xs font-bold text-white hover:bg-blue-700"
              >
                <Download className="h-3.5 w-3.5" />
                下载高清海报
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
