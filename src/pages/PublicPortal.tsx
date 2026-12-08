import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowRight,
  CalendarClock,
  Check,
  CheckCircle2,
  ClipboardList,
  Clock,
  Copy,
  MapPin,
  Minus,
  Package,
  Plus,
  QrCode,
  RotateCcw,
  Search,
  Shield,
  ShoppingBag,
  Sparkles,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import type {
  BorrowRecord,
  Item,
  PublicBootstrap,
  ReturnCondition,
  SiteConfig,
} from '../../shared/types';
import { api, ApiError } from '../lib/api';
import { addDays, getDueHint, isRecordOverdue, todayStr } from '../lib/format';
import { useToast } from '../components/Toast';
import { RecordStatusBadge, StockStatusBadge } from '../components/StatusBadge';
import { QrCodeImage } from '../components/QrCodeCanvas';

const PROFILE_STORAGE_KEY = 'bc_borrower_profile_v1';

interface SavedProfile {
  unit: string;
  borrower: string;
  stuClass: string;
  phone: string;
}

function loadProfile(): SavedProfile {
  try {
    const raw = localStorage.getItem(PROFILE_STORAGE_KEY);
    if (raw) {
      const o = JSON.parse(raw) as Partial<SavedProfile>;
      return {
        unit: String(o.unit || ''),
        borrower: String(o.borrower || ''),
        stuClass: String(o.stuClass || ''),
        phone: String(o.phone || ''),
      };
    }
  } catch {
    // ignore storage errors
  }
  return { unit: '', borrower: '', stuClass: '', phone: '' };
}

function saveProfile(p: SavedProfile) {
  try {
    localStorage.setItem(PROFILE_STORAGE_KEY, JSON.stringify(p));
  } catch {
    // ignore
  }
}

interface ReceiptData {
  orderNo: string;
  status: 'pending' | 'borrowed';
  records: BorrowRecord[];
}

export default function PublicPortal() {
  const toast = useToast();
  const location = useLocation();
  const navigate = useNavigate();
  const { code: routeItemCode } = useParams<{ code?: string }>();
  const [searchParams] = useSearchParams();

  const activeTab: 'borrow' | 'return' = location.pathname.startsWith('/return')
    ? 'return'
    : 'borrow';

  const [loading, setLoading] = useState(true);
  const [dbError, setDbError] = useState<string | null>(null);
  const [config, setConfig] = useState<SiteConfig | null>(null);
  const [items, setItems] = useState<Item[]>([]);

  // Borrow state
  const [step, setStep] = useState<'select' | 'form' | 'receipt'>('select');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('');
  const [cart, setCart] = useState<Record<string, number>>({});
  const [scannedItem, setScannedItem] = useState<Item | null>(null);

  // Form fields
  const saved = useMemo(() => loadProfile(), []);
  const [unit, setUnit] = useState(saved.unit);
  const [borrower, setBorrower] = useState(saved.borrower);
  const [stuClass, setStuClass] = useState(saved.stuClass);
  const [phone, setPhone] = useState(saved.phone);
  const [purpose, setPurpose] = useState('');
  const [borrowDate, setBorrowDate] = useState(todayStr());
  const [dueDate, setDueDate] = useState(addDays(todayStr(), 7));
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [receipt, setReceipt] = useState<ReceiptData | null>(null);

  // Return / Lookup state
  const [lookupMode, setLookupMode] = useState<'phone' | 'orderNo'>('phone');
  const [lookupInput, setLookupInput] = useState(saved.phone);
  const [lookupLoading, setLookupLoading] = useState(false);
  const [lookupSearched, setLookupSearched] = useState(false);
  const [lookupRecords, setLookupRecords] = useState<BorrowRecord[]>([]);

  // Return & Renew Modals
  const [returningRecord, setReturningRecord] = useState<BorrowRecord | null>(null);
  const [returnCondition, setReturnCondition] = useState<ReturnCondition>('good');
  const [returnQty, setReturnQty] = useState(1);
  const [returnNote, setReturnNote] = useState('');
  const [actionBusy, setActionBusy] = useState(false);

  const [renewRecord, setRenewRecord] = useState<BorrowRecord | null>(null);
  const [renewDate, setRenewDate] = useState('');
  const [renewReason, setRenewReason] = useState('');

  const fetchBootstrap = useCallback(async () => {
    setLoading(true);
    setDbError(null);
    try {
      const data = await api.get<PublicBootstrap>('/api/public/bootstrap');
      setConfig(data.config);
      setItems(data.items);
      document.title = data.config.siteName || '云借还 · 物资借还登记系统';
      setDueDate(addDays(todayStr(), data.config.defaultBorrowDays || 7));
    } catch (err) {
      if (err instanceof ApiError && err.code === 'DB_NOT_BOUND') {
        setDbError(err.message);
      } else {
        toast.error(err instanceof Error ? err.message : '加载物资数据失败');
      }
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    fetchBootstrap();
  }, [fetchBootstrap]);

  // Handle scanned single-item QR code: /item/:code or /borrow?item=CODE
  const targetCode = routeItemCode || searchParams.get('item') || '';
  useEffect(() => {
    if (!targetCode || items.length === 0) return;
    const match = items.find(
      (it) =>
        it.code.toUpperCase() === targetCode.trim().toUpperCase() ||
        it.id === targetCode.trim()
    );
    if (match) {
      setScannedItem(match);
      if (match.availableQty > 0) {
        setCart((prev) => (prev[match.id] ? prev : { ...prev, [match.id]: 1 }));
      }
    }
  }, [targetCode, items]);

  // Auto-lookup when navigated to /return?order=... or /return?phone=...
  const performLookup = useCallback(
    async (mode: 'phone' | 'orderNo', value: string) => {
      const trimmed = value.trim();
      if (!trimmed) {
        toast.warning(mode === 'phone' ? '请输入手机号' : '请输入借出单号');
        return;
      }
      setLookupLoading(true);
      setLookupSearched(true);
      try {
        const res = await api.post<{ records: BorrowRecord[] }>(
          '/api/public/lookup',
          mode === 'phone' ? { phone: trimmed } : { orderNo: trimmed }
        );
        setLookupRecords(res.records);
      } catch (err) {
        toast.error(err instanceof Error ? err.message : '查询失败');
      } finally {
        setLookupLoading(false);
      }
    },
    [toast]
  );

  useEffect(() => {
    if (activeTab !== 'return') return;
    const orderParam = searchParams.get('order');
    const phoneParam = searchParams.get('phone');
    if (orderParam) {
      setLookupMode('orderNo');
      setLookupInput(orderParam);
      performLookup('orderNo', orderParam);
    } else if (phoneParam) {
      setLookupMode('phone');
      setLookupInput(phoneParam);
      performLookup('phone', phoneParam);
    }
  }, [activeTab, searchParams, performLookup]);

  const categories = useMemo(() => {
    const set = new Set<string>();
    items.forEach((it) => set.add(it.category || '其他'));
    return Array.from(set);
  }, [items]);

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return items.filter((it) => {
      if (selectedCategory && it.category !== selectedCategory) return false;
      if (!q) return true;
      return [it.name, it.code, it.category, it.spec, it.location].some((v) =>
        String(v || '').toLowerCase().includes(q)
      );
    });
  }, [items, searchQuery, selectedCategory]);

  const cartEntries = useMemo(() => {
    const itemMap = new Map(items.map((it) => [it.id, it]));
    return Object.entries(cart)
      .filter(([, qty]) => qty > 0)
      .map(([itemId, qty]) => ({ item: itemMap.get(itemId), qty }))
      .filter((e): e is { item: Item; qty: number } => Boolean(e.item));
  }, [cart, items]);

  const totalSelectedKinds = cartEntries.length;
  const totalSelectedQty = cartEntries.reduce((sum, e) => sum + e.qty, 0);

  const updateCartQty = (item: Item, nextQty: number) => {
    const clamped = Math.max(0, Math.min(item.availableQty, nextQty));
    setCart((prev) => {
      const next = { ...prev };
      if (clamped <= 0) delete next[item.id];
      else next[item.id] = clamped;
      return next;
    });
  };

  const handleSubmitBorrow = async (e: React.FormEvent) => {
    e.preventDefault();
    if (cartEntries.length === 0) {
      toast.warning('请先选择需要借用的物品');
      setStep('select');
      return;
    }
    setSubmitting(true);
    try {
      const res = await api.post<ReceiptData>('/api/public/borrow', {
        unit: unit.trim(),
        borrower: borrower.trim(),
        stuClass: stuClass.trim(),
        phone: phone.trim(),
        purpose: purpose.trim(),
        borrowDate,
        dueDate,
        note: note.trim(),
        items: cartEntries.map((e) => ({ itemId: e.item.id, qty: e.qty })),
      });
      saveProfile({
        unit: unit.trim(),
        borrower: borrower.trim(),
        stuClass: stuClass.trim(),
        phone: phone.trim(),
      });
      setReceipt(res);
      setCart({});
      setStep('receipt');
      toast.success(
        res.status === 'pending' ? '借用申请已提交，等待管理员审核' : '借用登记成功！'
      );
      // Refresh inventory in background
      fetchBootstrap();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '提交失败，请检查表单内容');
    } finally {
      setSubmitting(false);
    }
  };

  const openReturnModal = (rec: BorrowRecord) => {
    setReturningRecord(rec);
    setReturnCondition('good');
    setReturnQty(Math.max(1, rec.qty - rec.returnedQty));
    setReturnNote('');
  };

  const handleConfirmSelfReturn = async () => {
    if (!returningRecord) return;
    setActionBusy(true);
    try {
      const res = await api.post<{ record: BorrowRecord; message: string }>(
        '/api/public/return-request',
        {
          recordId: returningRecord.id,
          phone: lookupMode === 'phone' ? lookupInput.trim() : returningRecord.phone,
          orderNo: lookupMode === 'orderNo' ? lookupInput.trim() : returningRecord.orderNo,
          returnQty,
          condition: returnCondition,
          note: returnNote.trim(),
        }
      );
      toast.success(res.message);
      setLookupRecords((prev) =>
        prev.map((r) => (r.id === res.record.id ? { ...r, ...res.record } : r))
      );
      setReturningRecord(null);
      fetchBootstrap();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '归还提交失败');
    } finally {
      setActionBusy(false);
    }
  };

  const openRenewModal = (rec: BorrowRecord) => {
    setRenewRecord(rec);
    const base = rec.dueDate && rec.dueDate > todayStr() ? rec.dueDate : todayStr();
    setRenewDate(addDays(base, 7));
    setRenewReason('');
  };

  const handleConfirmRenew = async () => {
    if (!renewRecord || !renewDate) return;
    setActionBusy(true);
    try {
      const res = await api.post<{ record: BorrowRecord }>('/api/public/renew', {
        recordId: renewRecord.id,
        phone: lookupMode === 'phone' ? lookupInput.trim() : renewRecord.phone,
        orderNo: lookupMode === 'orderNo' ? lookupInput.trim() : renewRecord.orderNo,
        newDueDate: renewDate,
        reason: renewReason.trim(),
      });
      toast.success(`续借成功，应还日已更新为 ${res.record.dueDate}`);
      setLookupRecords((prev) =>
        prev.map((r) => (r.id === res.record.id ? { ...r, ...res.record } : r))
      );
      setRenewRecord(null);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '续借失败');
    } finally {
      setActionBusy(false);
    }
  };

  const copyText = (text: string, label: string) => {
    navigator.clipboard?.writeText(text).then(
      () => toast.success(`已复制${label}`),
      () => toast.error('复制失败，请手动长按复制')
    );
  };

  const activeRecords = lookupRecords.filter(
    (r) => r.status === 'borrowed' || r.status === 'pending' || r.status === 'return_pending'
  );
  const historyRecords = lookupRecords.filter(
    (r) => r.status === 'returned' || r.status === 'rejected'
  );

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 pb-28 sm:pb-16">
      {/* Top Header */}
      <header className="sticky top-0 z-30 border-b border-slate-200/80 bg-white/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-blue-600 text-white shadow-sm shadow-blue-600/25">
              <QrCode className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h1 className="truncate text-base font-bold tracking-tight text-slate-900 sm:text-lg">
                {config?.siteName || '云借还 · 物资借还登记'}
              </h1>
              <p className="truncate text-xs text-slate-500">
                {config?.orgName || '扫码自助借还 · 云端实时同步'}
              </p>
            </div>
          </div>

          <Link
            to="/admin"
            className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 shadow-2xs transition hover:border-slate-300 hover:bg-slate-50"
          >
            <Shield className="h-3.5 w-3.5 text-blue-600" />
            <span>管理后台</span>
          </Link>
        </div>

        {/* Mode Segmented Bar */}
        <div className="mx-auto max-w-5xl px-4 pb-3 sm:px-6">
          <div className="grid grid-cols-2 rounded-xl bg-slate-100 p-1">
            <button
              type="button"
              onClick={() => {
                navigate('/borrow');
                if (step === 'receipt') setStep('select');
              }}
              className={`flex items-center justify-center gap-2 rounded-lg py-2 text-sm font-semibold transition ${
                activeTab === 'borrow'
                  ? 'bg-white text-blue-600 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <ShoppingBag className="h-4 w-4" />
              <span>扫码借物登记</span>
            </button>
            <button
              type="button"
              onClick={() => navigate('/return')}
              className={`flex items-center justify-center gap-2 rounded-lg py-2 text-sm font-semibold transition ${
                activeTab === 'return'
                  ? 'bg-white text-blue-600 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <RotateCcw className="h-4 w-4" />
              <span>自助归还 / 查询</span>
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-4 pt-4 sm:px-6 sm:pt-6">
        {/* DB binding error banner */}
        {dbError && (
          <div className="rounded-2xl border border-amber-200 bg-amber-50 p-5 text-amber-900">
            <h2 className="text-base font-bold">尚未完成 Cloudflare D1 数据库绑定</h2>
            <p className="mt-1.5 text-sm leading-relaxed text-amber-800">{dbError}</p>
            <p className="mt-3 text-xs text-amber-700">
              请在 Cloudflare Pages 项目「设置 → 函数 / 绑定 → 添加 D1 数据库绑定」，变量名称填写{' '}
              <code className="rounded bg-amber-100 px-1.5 py-0.5 font-mono font-bold">DB</code>{' '}
              后重新部署即可自动初始化表结构。
            </p>
          </div>
        )}

        {/* Site notice */}
        {!dbError && config?.siteNotice && activeTab === 'borrow' && step !== 'receipt' && (
          <div className="mb-4 flex items-start gap-2.5 rounded-xl border border-blue-100 bg-blue-50/70 px-3.5 py-2.5 text-xs leading-relaxed text-blue-900 sm:text-sm">
            <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-blue-600" />
            <span>{config.siteNotice}</span>
          </div>
        )}

        {/* ==================== TAB 1: BORROW ==================== */}
        {!dbError && activeTab === 'borrow' && (
          <>
            {loading ? (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {[1, 2, 3, 4, 5, 6].map((i) => (
                  <div
                    key={i}
                    className="h-36 animate-pulse rounded-2xl border border-slate-200 bg-white p-4"
                  />
                ))}
              </div>
            ) : items.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-14 text-center">
                <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-100 text-slate-400">
                  <Package className="h-6 w-6" />
                </div>
                <h2 className="mt-4 text-base font-bold text-slate-800">暂无可借用物资</h2>
                <p className="mt-1.5 text-sm text-slate-500">
                  管理员尚未添加物品，请登录管理后台上架物资或一键导入示例清单。
                </p>
                <Link
                  to="/admin"
                  className="mt-5 inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-blue-700"
                >
                  前往管理后台初始化
                  <ArrowRight className="h-4 w-4" />
                </Link>
              </div>
            ) : step === 'select' ? (
              <div className="space-y-4">
                {/* Scanned single-item highlight card */}
                {scannedItem && (
                  <div className="rounded-2xl border-2 border-blue-500 bg-white p-4 shadow-sm shadow-blue-500/10">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <span className="inline-flex items-center gap-1 rounded-full bg-blue-50 px-2.5 py-0.5 text-xs font-semibold text-blue-700">
                          <QrCode className="h-3 w-3" />
                          扫码定位物资 · {scannedItem.code}
                        </span>
                        <h2 className="mt-2 text-lg font-bold text-slate-900">
                          {scannedItem.name}
                        </h2>
                        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
                          {scannedItem.spec && <span>{scannedItem.spec}</span>}
                          {scannedItem.location && (
                            <span className="inline-flex items-center gap-1">
                              <MapPin className="h-3 w-3" />
                              {scannedItem.location}
                            </span>
                          )}
                        </div>
                      </div>
                      <StockStatusBadge
                        available={scannedItem.availableQty}
                        total={scannedItem.totalQty}
                        unitLabel={scannedItem.unitLabel}
                      />
                    </div>

                    {scannedItem.note && (
                      <p className="mt-2.5 rounded-lg bg-slate-50 px-3 py-1.5 text-xs text-slate-600">
                        备注提示：{scannedItem.note}
                      </p>
                    )}

                    <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3">
                      {scannedItem.availableQty > 0 ? (
                        <>
                          <div className="flex items-center gap-2">
                            <span className="text-xs font-medium text-slate-600">借用数量</span>
                            <div className="inline-flex items-center rounded-lg border border-slate-200 bg-slate-50">
                              <button
                                type="button"
                                onClick={() =>
                                  updateCartQty(scannedItem, (cart[scannedItem.id] || 0) - 1)
                                }
                                className="flex h-8 w-8 items-center justify-center text-slate-600 hover:text-slate-900"
                              >
                                <Minus className="h-3.5 w-3.5" />
                              </button>
                              <span className="w-9 text-center text-sm font-bold tabular-nums">
                                {cart[scannedItem.id] || 0}
                              </span>
                              <button
                                type="button"
                                onClick={() =>
                                  updateCartQty(scannedItem, (cart[scannedItem.id] || 0) + 1)
                                }
                                className="flex h-8 w-8 items-center justify-center text-slate-600 hover:text-slate-900"
                              >
                                <Plus className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              if (!cart[scannedItem.id]) updateCartQty(scannedItem, 1);
                              setStep('form');
                            }}
                            className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2 text-sm font-semibold text-white shadow-xs hover:bg-blue-700"
                          >
                            立即填写借用表单
                            <ArrowRight className="h-4 w-4" />
                          </button>
                        </>
                      ) : (
                        <span className="text-xs font-semibold text-rose-600">
                          该物资当前已全部借出，暂时无法借用
                        </span>
                      )}
                    </div>
                  </div>
                )}

                {/* Search & Category filters */}
                <div className="space-y-2.5">
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    <input
                      type="search"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="搜索物品名称、编号、存放位置…"
                      className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pl-10 pr-4 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none focus:ring-3 focus:ring-blue-500/15"
                    />
                  </div>

                  <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
                    <button
                      type="button"
                      onClick={() => setSelectedCategory('')}
                      className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${
                        selectedCategory === ''
                          ? 'bg-slate-900 text-white'
                          : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      全部 ({items.length})
                    </button>
                    {categories.map((cat) => (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => setSelectedCategory(cat)}
                        className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${
                          selectedCategory === cat
                            ? 'bg-slate-900 text-white'
                            : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-100'
                        }`}
                      >
                        {cat}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Item Grid */}
                {filteredItems.length === 0 ? (
                  <div className="rounded-2xl border border-slate-200 bg-white py-12 text-center text-sm text-slate-500">
                    没有找到匹配的物品
                  </div>
                ) : (
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    {filteredItems.map((it) => {
                      const inCart = cart[it.id] || 0;
                      const outOfStock = it.availableQty <= 0;
                      return (
                        <div
                          key={it.id}
                          className={`group flex flex-col justify-between rounded-2xl border bg-white p-4 transition ${
                            inCart > 0
                              ? 'border-blue-500 ring-2 ring-blue-500/15'
                              : outOfStock
                                ? 'border-slate-200/80 opacity-65'
                                : 'border-slate-200 hover:border-slate-300 hover:shadow-xs'
                          }`}
                        >
                          <div>
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5">
                                  <span className="font-mono text-[11px] font-semibold text-slate-400">
                                    {it.code}
                                  </span>
                                  <span className="inline-flex items-center gap-0.5 rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-medium text-slate-600">
                                    <Tag className="h-2.5 w-2.5" />
                                    {it.category}
                                  </span>
                                </div>
                                <h3 className="mt-1.5 truncate text-base font-bold text-slate-900">
                                  {it.name}
                                </h3>
                              </div>
                              <StockStatusBadge
                                available={it.availableQty}
                                total={it.totalQty}
                                unitLabel={it.unitLabel}
                              />
                            </div>

                            {it.spec && (
                              <p className="mt-1.5 line-clamp-1 text-xs text-slate-500">
                                {it.spec}
                              </p>
                            )}
                            <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-400">
                              {it.location && (
                                <span className="inline-flex items-center gap-1">
                                  <MapPin className="h-3 w-3" />
                                  {it.location}
                                </span>
                              )}
                              <span className="tabular-nums">
                                总数 {it.totalQty} {it.unitLabel}
                              </span>
                            </div>
                          </div>

                          <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3">
                            <span className="text-xs text-slate-400">
                              {outOfStock ? '暂不可借' : inCart > 0 ? `已加入清单` : '点击选借'}
                            </span>

                            {outOfStock ? (
                              <span className="rounded-lg bg-slate-100 px-3 py-1.5 text-xs font-semibold text-slate-400">
                                已借完
                              </span>
                            ) : inCart === 0 ? (
                              <button
                                type="button"
                                onClick={() => updateCartQty(it, 1)}
                                className="inline-flex items-center gap-1 rounded-lg bg-blue-50 px-3 py-1.5 text-xs font-bold text-blue-700 transition hover:bg-blue-600 hover:text-white"
                              >
                                <Plus className="h-3.5 w-3.5" />
                                加入借用
                              </button>
                            ) : (
                              <div className="inline-flex items-center rounded-lg border border-blue-200 bg-blue-50/70">
                                <button
                                  type="button"
                                  onClick={() => updateCartQty(it, inCart - 1)}
                                  className="flex h-8 w-8 items-center justify-center text-blue-700 hover:bg-blue-100 rounded-l-lg"
                                  aria-label="减少数量"
                                >
                                  <Minus className="h-3.5 w-3.5" />
                                </button>
                                <span className="w-8 text-center text-sm font-bold text-blue-900 tabular-nums">
                                  {inCart}
                                </span>
                                <button
                                  type="button"
                                  disabled={inCart >= it.availableQty}
                                  onClick={() => updateCartQty(it, inCart + 1)}
                                  className="flex h-8 w-8 items-center justify-center text-blue-700 hover:bg-blue-100 rounded-r-lg disabled:opacity-35"
                                  aria-label="增加数量"
                                >
                                  <Plus className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Sticky Bottom Cart Bar */}
                {totalSelectedKinds > 0 && (
                  <div className="fixed bottom-4 left-4 right-4 z-30 mx-auto max-w-2xl">
                    <div className="flex items-center justify-between gap-3 rounded-2xl border border-slate-800 bg-slate-900/95 px-4 py-3 text-white shadow-2xl backdrop-blur-md">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="relative flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-blue-600">
                          <ShoppingBag className="h-5 w-5" />
                          <span className="absolute -right-1.5 -top-1.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-emerald-400 px-1 text-[11px] font-bold text-slate-950 tabular-nums">
                            {totalSelectedQty}
                          </span>
                        </div>
                        <div className="min-w-0">
                          <div className="text-sm font-bold">
                            已选 {totalSelectedKinds} 种 · 共 {totalSelectedQty} 件
                          </div>
                          <button
                            type="button"
                            onClick={() => setCart({})}
                            className="text-xs text-slate-400 hover:text-white"
                          >
                            清空已选
                          </button>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setStep('form');
                          window.scrollTo({ top: 0, behavior: 'smooth' });
                        }}
                        className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-blue-500 px-4 py-2.5 text-sm font-bold text-white shadow-sm transition hover:bg-blue-400"
                      >
                        下一步填写
                        <ArrowRight className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ) : step === 'form' ? (
              /* STEP 2: BORROWER FORM */
              <div className="mx-auto max-w-2xl space-y-4">
                <button
                  type="button"
                  onClick={() => setStep('select')}
                  className="inline-flex items-center gap-1.5 text-sm font-semibold text-slate-600 hover:text-slate-900"
                >
                  <ArrowLeft className="h-4 w-4" />
                  返回修改物品清单
                </button>

                {/* Selected Items Summary */}
                <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs">
                  <div className="flex items-center justify-between">
                    <h2 className="text-sm font-bold text-slate-900">
                      本次借用清单（{totalSelectedKinds} 种 · 共 {totalSelectedQty} 件）
                    </h2>
                    <button
                      type="button"
                      onClick={() => setStep('select')}
                      className="text-xs font-semibold text-blue-600 hover:text-blue-700"
                    >
                      + 继续加选
                    </button>
                  </div>

                  <div className="mt-3 divide-y divide-slate-100">
                    {cartEntries.map(({ item, qty }) => (
                      <div key={item.id} className="flex items-center justify-between gap-3 py-2.5">
                        <div className="min-w-0">
                          <div className="truncate text-sm font-semibold text-slate-900">
                            {item.name}
                          </div>
                          <div className="text-xs text-slate-400">
                            {item.code} · 可借 {item.availableQty} {item.unitLabel}
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <div className="inline-flex items-center rounded-lg border border-slate-200 bg-slate-50">
                            <button
                              type="button"
                              onClick={() => updateCartQty(item, qty - 1)}
                              className="flex h-7 w-7 items-center justify-center text-slate-600"
                            >
                              <Minus className="h-3 w-3" />
                            </button>
                            <span className="w-7 text-center text-xs font-bold tabular-nums">
                              {qty}
                            </span>
                            <button
                              type="button"
                              disabled={qty >= item.availableQty}
                              onClick={() => updateCartQty(item, qty + 1)}
                              className="flex h-7 w-7 items-center justify-center text-slate-600 disabled:opacity-35"
                            >
                              <Plus className="h-3 w-3" />
                            </button>
                          </div>
                          <button
                            type="button"
                            onClick={() => updateCartQty(item, 0)}
                            className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                            aria-label="移除"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Borrower Details Form */}
                <form
                  onSubmit={handleSubmitBorrow}
                  className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs space-y-5"
                >
                  <div className="flex items-center justify-between">
                    <div>
                      <h2 className="text-base font-bold text-slate-900">填写借用人信息</h2>
                      <p className="text-xs text-slate-500 mt-0.5">
                        提交后将自动保存本机常用信息，下次扫码一键填充
                      </p>
                    </div>
                    {(borrower || phone) && (
                      <button
                        type="button"
                        onClick={() => {
                          setUnit('');
                          setBorrower('');
                          setStuClass('');
                          setPhone('');
                        }}
                        className="text-xs font-medium text-slate-400 hover:text-slate-700"
                      >
                        清空重填
                      </button>
                    )}
                  </div>

                  {/* 借出单位 */}
                  <div>
                    <label className="block text-xs font-bold text-slate-700">
                      借出单位 <span className="text-rose-500">*</span>
                    </label>
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {(config?.units || ['个人', '学院', '社团']).map((u) => (
                        <button
                          key={u}
                          type="button"
                          onClick={() => setUnit(u)}
                          className={`rounded-lg px-3 py-1 text-xs font-semibold transition ${
                            unit === u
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
                      value={unit}
                      onChange={(e) => setUnit(e.target.value)}
                      placeholder="点选上方或自由输入（如：信息学院、青协）"
                      className="mt-2 w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3.5 py-2.5 text-sm focus:border-blue-500 focus:bg-white focus:outline-none focus:ring-3 focus:ring-blue-500/15"
                    />
                  </div>

                  {/* 姓名 + 班级 */}
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <div>
                      <label className="block text-xs font-bold text-slate-700">
                        借用人姓名 <span className="text-rose-500">*</span>
                      </label>
                      <input
                        type="text"
                        required
                        value={borrower}
                        onChange={(e) => setBorrower(e.target.value)}
                        placeholder="请输入真实姓名"
                        className="mt-1.5 w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3.5 py-2.5 text-sm focus:border-blue-500 focus:bg-white focus:outline-none focus:ring-3 focus:ring-blue-500/15"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-700">
                        班级 / 部门{' '}
                        {config?.requireClass !== false && <span className="text-rose-500">*</span>}
                      </label>
                      <input
                        type="text"
                        required={config?.requireClass !== false}
                        value={stuClass}
                        onChange={(e) => setStuClass(e.target.value)}
                        placeholder="例如：22 级应急 1 班"
                        className="mt-1.5 w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3.5 py-2.5 text-sm focus:border-blue-500 focus:bg-white focus:outline-none focus:ring-3 focus:ring-blue-500/15"
                      />
                    </div>
                  </div>

                  {/* 联系电话 */}
                  <div>
                    <label className="block text-xs font-bold text-slate-700">
                      联系电话 <span className="text-rose-500">*</span>
                    </label>
                    <input
                      type="tel"
                      inputMode="tel"
                      required
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="用于归还查询与到期提醒（请输入手机号）"
                      className="mt-1.5 w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3.5 py-2.5 text-sm focus:border-blue-500 focus:bg-white focus:outline-none focus:ring-3 focus:ring-blue-500/15"
                    />
                  </div>

                  {/* 使用途径 */}
                  <div>
                    <label className="block text-xs font-bold text-slate-700">
                      借出使用途径 / 事由 <span className="text-rose-500">*</span>
                    </label>
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {(config?.purposes || ['迎新讲解', '日常讲解', '参观接待', '团日活动', '社团活动', '培训演练']).map(
                        (p) => (
                          <button
                            key={p}
                            type="button"
                            onClick={() => setPurpose(p)}
                            className={`rounded-lg px-3 py-1 text-xs font-semibold transition ${
                              purpose === p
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
                      value={purpose}
                      onChange={(e) => setPurpose(e.target.value)}
                      placeholder="点选上方或自由输入具体活动用途"
                      className="mt-2 w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3.5 py-2.5 text-sm focus:border-blue-500 focus:bg-white focus:outline-none focus:ring-3 focus:ring-blue-500/15"
                    />
                  </div>

                  {/* 借出日期 & 预计归还 */}
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <div>
                      <label className="block text-xs font-bold text-slate-700">
                        借出日期 <span className="text-rose-500">*</span>
                      </label>
                      <input
                        type="date"
                        required
                        value={borrowDate}
                        onChange={(e) => setBorrowDate(e.target.value)}
                        className="mt-1.5 w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3.5 py-2.5 text-sm focus:border-blue-500 focus:bg-white focus:outline-none"
                      />
                    </div>
                    <div>
                      <div className="flex items-center justify-between">
                        <label className="block text-xs font-bold text-slate-700">
                          预计归还日期
                        </label>
                        <div className="flex gap-1">
                          {[
                            { label: '当天', days: 0 },
                            { label: '3天', days: 3 },
                            { label: '7天', days: 7 },
                            { label: '14天', days: 14 },
                          ].map((opt) => (
                            <button
                              key={opt.label}
                              type="button"
                              onClick={() => setDueDate(addDays(borrowDate, opt.days))}
                              className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-semibold text-slate-600 hover:bg-blue-100 hover:text-blue-700"
                            >
                              {opt.label}
                            </button>
                          ))}
                        </div>
                      </div>
                      <input
                        type="date"
                        min={borrowDate}
                        value={dueDate}
                        onChange={(e) => setDueDate(e.target.value)}
                        className="mt-1.5 w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3.5 py-2.5 text-sm focus:border-blue-500 focus:bg-white focus:outline-none"
                      />
                    </div>
                  </div>

                  {/* 备注 */}
                  <div>
                    <label className="block text-xs font-bold text-slate-700">备注（可选）</label>
                    <textarea
                      rows={2}
                      value={note}
                      onChange={(e) => setNote(e.target.value)}
                      placeholder="如有特殊说明、活动场地或补充联系人可填写在此"
                      className="mt-1.5 w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3.5 py-2.5 text-sm focus:border-blue-500 focus:bg-white focus:outline-none focus:ring-3 focus:ring-blue-500/15"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={submitting}
                    className="flex w-full items-center justify-center gap-2 rounded-xl bg-blue-600 py-3.5 text-sm font-bold text-white shadow-sm shadow-blue-600/25 transition hover:bg-blue-700 disabled:opacity-60"
                  >
                    {submitting
                      ? '正在提交云端登记…'
                      : config?.requireApproval
                        ? '提交借用申请（需管理员审核）'
                        : '确认提交借出登记'}
                  </button>
                </form>
              </div>
            ) : (
              /* STEP 3: RECEIPT */
              receipt && (
                <div className="mx-auto max-w-lg">
                  <div className="overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-sm">
                    <div
                      className={`px-6 py-7 text-center text-white ${
                        receipt.status === 'pending'
                          ? 'bg-gradient-to-br from-amber-500 to-orange-600'
                          : 'bg-gradient-to-br from-emerald-500 to-teal-600'
                      }`}
                    >
                      <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-white/20 backdrop-blur-sm">
                        {receipt.status === 'pending' ? (
                          <Clock className="h-8 w-8" />
                        ) : (
                          <CheckCircle2 className="h-8 w-8" />
                        )}
                      </div>
                      <h2 className="mt-3 text-xl font-bold">
                        {receipt.status === 'pending' ? '借用申请已提交' : '借出登记已完成'}
                      </h2>
                      <p className="mt-1 text-xs text-white/90">
                        {receipt.status === 'pending'
                          ? '请向管理员出示下方凭单号，审核通过后即可领用物品'
                          : '数据已同步至云端台账，归还时可凭手机号或单号自助办理'}
                      </p>
                    </div>

                    <div className="p-6 space-y-5">
                      {/* Order Number & QR */}
                      <div className="flex flex-col items-center rounded-2xl border border-slate-100 bg-slate-50 p-4 text-center">
                        <span className="text-xs font-medium text-slate-500">电子借出凭单号</span>
                        <div className="mt-1 flex items-center gap-2">
                          <span className="font-mono text-lg font-extrabold tracking-wider text-slate-900">
                            {receipt.orderNo}
                          </span>
                          <button
                            type="button"
                            onClick={() => copyText(receipt.orderNo, '借出单号')}
                            className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-500 hover:text-blue-600"
                            title="复制单号"
                          >
                            <Copy className="h-3.5 w-3.5" />
                          </button>
                        </div>

                        <div className="mt-3 rounded-xl bg-white p-2 shadow-2xs ring-1 ring-slate-200/80">
                          <QrCodeImage
                            value={`${window.location.origin}/return?order=${encodeURIComponent(receipt.orderNo)}`}
                            size={140}
                          />
                        </div>
                        <span className="mt-2 text-[11px] text-slate-400">
                          可截图保存此凭单码，归还时扫码快速定位记录
                        </span>
                      </div>

                      {/* Items List */}
                      <div>
                        <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">
                          借用物资明细
                        </h3>
                        <div className="mt-2 divide-y divide-slate-100 rounded-xl border border-slate-100 px-3.5">
                          {receipt.records.map((r) => (
                            <div
                              key={r.id}
                              className="flex items-center justify-between py-2.5 text-sm"
                            >
                              <span className="font-semibold text-slate-800">{r.itemName}</span>
                              <span className="font-bold text-blue-600 tabular-nums">
                                × {r.qty} {r.unitLabel || '件'}
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>

                      {/* Meta */}
                      {receipt.records[0] && (
                        <div className="grid grid-cols-2 gap-2 rounded-xl bg-slate-50 p-3.5 text-xs">
                          <div>
                            <span className="text-slate-400">借用人</span>
                            <div className="mt-0.5 font-semibold text-slate-800">
                              {receipt.records[0].borrower}（{receipt.records[0].unit}）
                            </div>
                          </div>
                          <div>
                            <span className="text-slate-400">联系电话</span>
                            <div className="mt-0.5 font-semibold text-slate-800 tabular-nums">
                              {receipt.records[0].phone}
                            </div>
                          </div>
                          <div>
                            <span className="text-slate-400">借出日期</span>
                            <div className="mt-0.5 font-semibold text-slate-800 tabular-nums">
                              {receipt.records[0].borrowDate}
                            </div>
                          </div>
                          <div>
                            <span className="text-slate-400">预计归还</span>
                            <div className="mt-0.5 font-semibold text-slate-800 tabular-nums">
                              {receipt.records[0].dueDate || '未指定'}
                            </div>
                          </div>
                        </div>
                      )}

                      <div className="grid grid-cols-2 gap-3 pt-1">
                        <button
                          type="button"
                          onClick={() => {
                            const ord = receipt.orderNo;
                            setReceipt(null);
                            setStep('select');
                            navigate(`/return?order=${encodeURIComponent(ord)}`);
                          }}
                          className="rounded-xl border border-slate-200 bg-white py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                        >
                          查看本单状态
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setReceipt(null);
                            setScannedItem(null);
                            setStep('select');
                            navigate('/borrow');
                          }}
                          className="rounded-xl bg-blue-600 py-2.5 text-sm font-semibold text-white hover:bg-blue-700"
                        >
                          继续借用物品
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              )
            )}
          </>
        )}

        {/* ==================== TAB 2: RETURN & LOOKUP ==================== */}
        {!dbError && activeTab === 'return' && (
          <div className="mx-auto max-w-2xl space-y-5">
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs">
              <h2 className="text-base font-bold text-slate-900">自助归还与借用进度查询</h2>
              <p className="mt-1 text-xs text-slate-500">
                输入借用时填写的手机号或电子凭单号，即可一键办理归还、申请续借或查看历史记录。
              </p>

              <div className="mt-4 flex gap-2">
                <button
                  type="button"
                  onClick={() => setLookupMode('phone')}
                  className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                    lookupMode === 'phone'
                      ? 'bg-slate-900 text-white'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  按手机号查
                </button>
                <button
                  type="button"
                  onClick={() => setLookupMode('orderNo')}
                  className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                    lookupMode === 'orderNo'
                      ? 'bg-slate-900 text-white'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  按借出单号查
                </button>
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  performLookup(lookupMode, lookupInput);
                }}
                className="mt-3 flex gap-2"
              >
                <input
                  type={lookupMode === 'phone' ? 'tel' : 'text'}
                  value={lookupInput}
                  onChange={(e) => setLookupInput(e.target.value)}
                  placeholder={
                    lookupMode === 'phone'
                      ? '请输入借用时的手机号码'
                      : '请输入单号，如 BR20261208-A1B2'
                  }
                  className="flex-1 rounded-xl border border-slate-200 bg-slate-50/50 px-3.5 py-2.5 text-sm focus:border-blue-500 focus:bg-white focus:outline-none focus:ring-3 focus:ring-blue-500/15"
                />
                <button
                  type="submit"
                  disabled={lookupLoading}
                  className="shrink-0 rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-bold text-white shadow-xs hover:bg-blue-700 disabled:opacity-60"
                >
                  {lookupLoading ? '查询中…' : '查询'}
                </button>
              </form>

              {saved.phone && lookupMode === 'phone' && lookupInput !== saved.phone && (
                <button
                  type="button"
                  onClick={() => {
                    setLookupInput(saved.phone);
                    performLookup('phone', saved.phone);
                  }}
                  className="mt-2.5 text-xs font-semibold text-blue-600 hover:underline"
                >
                  快速查询本机上次使用的号码：{saved.phone}
                </button>
              )}
            </div>

            {/* Lookup Results */}
            {lookupSearched && !lookupLoading && lookupRecords.length === 0 && (
              <div className="rounded-2xl border border-dashed border-slate-300 bg-white py-12 text-center">
                <ClipboardList className="mx-auto h-10 w-10 text-slate-300" />
                <p className="mt-3 text-sm font-semibold text-slate-700">未找到相关借还记录</p>
                <p className="mt-1 text-xs text-slate-400">
                  请核对输入的手机号或借出单号是否与登记时一致
                </p>
              </div>
            )}

            {activeRecords.length > 0 && (
              <div className="space-y-3">
                <h3 className="flex items-center justify-between px-1 text-xs font-bold uppercase tracking-wider text-slate-500">
                  <span>当前进行中 / 待归还（{activeRecords.length}）</span>
                </h3>
                {activeRecords.map((rec) => {
                  const remaining = Math.max(0, rec.qty - rec.returnedQty);
                  const overdue = isRecordOverdue(rec);
                  return (
                    <div
                      key={rec.id}
                      className={`rounded-2xl border bg-white p-4 shadow-2xs ${
                        overdue ? 'border-rose-200 ring-1 ring-rose-500/15' : 'border-slate-200'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono text-xs font-semibold text-slate-400">
                              {rec.orderNo}
                            </span>
                            <RecordStatusBadge record={rec} />
                          </div>
                          <h4 className="mt-1.5 text-base font-bold text-slate-900">
                            {rec.itemName}
                            <span className="ml-2 text-sm font-semibold text-blue-600 tabular-nums">
                              × {remaining} {rec.unitLabel || '件'}
                            </span>
                          </h4>
                          <p className="mt-1 text-xs text-slate-500">
                            借用人：{rec.borrower} · {rec.unit} · {rec.purpose}
                          </p>
                        </div>
                        <span
                          className={`shrink-0 rounded-lg px-2 py-1 text-xs font-semibold tabular-nums ${
                            overdue
                              ? 'bg-rose-50 text-rose-700'
                              : 'bg-slate-100 text-slate-600'
                          }`}
                        >
                          {getDueHint(rec)}
                        </span>
                      </div>

                      <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-500 tabular-nums">
                        <span>借出日：{rec.borrowDate}</span>
                        <span>应还日：{rec.dueDate || '未设定'}</span>
                        {rec.returnedQty > 0 && (
                          <span className="text-emerald-600 font-medium">
                            已还 {rec.returnedQty} / 共 {rec.qty}
                          </span>
                        )}
                      </div>

                      {rec.status === 'pending' && (
                        <div className="mt-3 rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-800">
                          正在等待管理员审批发放，请向管理员出示单号 {rec.orderNo}。
                        </div>
                      )}

                      {rec.status === 'return_pending' && (
                        <div className="mt-3 rounded-xl bg-indigo-50 px-3 py-2 text-xs text-indigo-800">
                          您已发起归还申请，请将实物交还给管理员完成入库验收。
                        </div>
                      )}

                      {rec.status === 'borrowed' && (
                        <div className="mt-4 flex items-center gap-2.5 border-t border-slate-100 pt-3">
                          <button
                            type="button"
                            onClick={() => openReturnModal(rec)}
                            className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 py-2 text-xs font-bold text-white shadow-xs hover:bg-emerald-700"
                          >
                            <Check className="h-3.5 w-3.5" />
                            {config?.requireReturnVerify ? '申请归还' : '一键归还'}
                          </button>
                          <button
                            type="button"
                            onClick={() => openRenewModal(rec)}
                            className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                          >
                            <CalendarClock className="h-3.5 w-3.5" />
                            申请续借
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            {historyRecords.length > 0 && (
              <div className="space-y-2.5">
                <h3 className="px-1 text-xs font-bold uppercase tracking-wider text-slate-400">
                  历史记录（{historyRecords.length}）
                </h3>
                {historyRecords.map((rec) => (
                  <div
                    key={rec.id}
                    className="rounded-2xl border border-slate-200/80 bg-white/80 p-4"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-xs text-slate-400">{rec.orderNo}</span>
                          <RecordStatusBadge record={rec} />
                        </div>
                        <div className="mt-1 text-sm font-bold text-slate-800">
                          {rec.itemName} × {rec.qty}
                        </div>
                        <div className="mt-1 text-xs text-slate-400 tabular-nums">
                          借出 {rec.borrowDate}
                          {rec.returnedAt ? ` · 归还 ${rec.returnedAt}` : ''}
                        </div>
                        {rec.rejectReason && (
                          <div className="mt-1.5 text-xs text-rose-600">
                            驳回原因：{rec.rejectReason}
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </main>

      {/* Self-Return Modal */}
      {returningRecord && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/50 p-0 backdrop-blur-xs sm:items-center sm:p-4">
          <div className="w-full max-w-md rounded-t-3xl bg-white p-5 shadow-2xl sm:rounded-2xl">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">
                {config?.requireReturnVerify ? '提交归还申请' : '确认自助归还'}
              </h3>
              <button
                type="button"
                onClick={() => setReturningRecord(null)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-3 rounded-xl bg-slate-50 p-3 text-xs text-slate-600">
              <div className="font-bold text-slate-900">{returningRecord.itemName}</div>
              <div className="mt-0.5">
                待还数量：{Math.max(0, returningRecord.qty - returningRecord.returnedQty)}{' '}
                {returningRecord.unitLabel || '件'} · 单号 {returningRecord.orderNo}
              </div>
            </div>

            <div className="mt-4 space-y-4">
              {!config?.requireReturnVerify &&
                returningRecord.qty - returningRecord.returnedQty > 1 && (
                  <div>
                    <label className="block text-xs font-bold text-slate-700">本次归还数量</label>
                    <input
                      type="number"
                      min={1}
                      max={returningRecord.qty - returningRecord.returnedQty}
                      value={returnQty}
                      onChange={(e) => setReturnQty(parseInt(e.target.value, 10) || 1)}
                      className="mt-1.5 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm tabular-nums"
                    />
                  </div>
                )}

              <div>
                <label className="block text-xs font-bold text-slate-700">物品完好情况</label>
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
                      onClick={() => setReturnCondition(val)}
                      className={`rounded-xl border px-3 py-2 text-xs font-semibold transition ${
                        returnCondition === val
                          ? 'border-blue-600 bg-blue-50 text-blue-700'
                          : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700">归还备注（可选）</label>
                <input
                  type="text"
                  value={returnNote}
                  onChange={(e) => setReturnNote(e.target.value)}
                  placeholder="例如：已放回仓库 A 柜，配件齐全"
                  className="mt-1.5 w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm"
                />
              </div>

              <p className="text-[11px] leading-relaxed text-slate-400">
                {config?.requireReturnVerify
                  ? '提交后状态将变更为「待验收」，管理员确认收到实物后即完成入库。'
                  : '当前已开启自助即时归还，确认后库存将立即恢复。'}
              </p>

              <div className="flex gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => setReturningRecord(null)}
                  className="flex-1 rounded-xl border border-slate-200 py-2.5 text-sm font-semibold text-slate-600"
                >
                  取消
                </button>
                <button
                  type="button"
                  disabled={actionBusy}
                  onClick={handleConfirmSelfReturn}
                  className="flex-1 rounded-xl bg-emerald-600 py-2.5 text-sm font-bold text-white hover:bg-emerald-700 disabled:opacity-60"
                >
                  {actionBusy ? '提交中…' : '确认提交'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Renew Modal */}
      {renewRecord && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/50 p-0 backdrop-blur-xs sm:items-center sm:p-4">
          <div className="w-full max-w-md rounded-t-3xl bg-white p-5 shadow-2xl sm:rounded-2xl">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">申请延长归还时间</h3>
              <button
                type="button"
                onClick={() => setRenewRecord(null)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-3 rounded-xl bg-slate-50 p-3 text-xs text-slate-600">
              <div className="font-bold text-slate-900">{renewRecord.itemName}</div>
              <div className="mt-0.5 tabular-nums">
                当前应还日期：{renewRecord.dueDate || '未设置'}
              </div>
            </div>

            <div className="mt-4 space-y-4">
              <div>
                <div className="flex items-center justify-between">
                  <label className="block text-xs font-bold text-slate-700">新的预计归还日期</label>
                  <div className="flex gap-1">
                    {[3, 7, 14].map((d) => {
                      const base =
                        renewRecord.dueDate && renewRecord.dueDate > todayStr()
                          ? renewRecord.dueDate
                          : todayStr();
                      return (
                        <button
                          key={d}
                          type="button"
                          onClick={() => setRenewDate(addDays(base, d))}
                          className="rounded bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600 hover:bg-blue-100 hover:text-blue-700"
                        >
                          +{d}天
                        </button>
                      );
                    })}
                  </div>
                </div>
                <input
                  type="date"
                  value={renewDate}
                  onChange={(e) => setRenewDate(e.target.value)}
                  className="mt-1.5 w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700">续借说明（可选）</label>
                <input
                  type="text"
                  value={renewReason}
                  onChange={(e) => setRenewReason(e.target.value)}
                  placeholder="例如：活动延期至下周"
                  className="mt-1.5 w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm"
                />
              </div>

              <div className="flex gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => setRenewRecord(null)}
                  className="flex-1 rounded-xl border border-slate-200 py-2.5 text-sm font-semibold text-slate-600"
                >
                  取消
                </button>
                <button
                  type="button"
                  disabled={actionBusy}
                  onClick={handleConfirmRenew}
                  className="flex-1 rounded-xl bg-blue-600 py-2.5 text-sm font-bold text-white hover:bg-blue-700 disabled:opacity-60"
                >
                  {actionBusy ? '提交中…' : '确认续借'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
