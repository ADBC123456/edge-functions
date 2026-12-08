import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ClipboardList,
  ExternalLink,
  LayoutDashboard,
  LogOut,
  Menu,
  Package,
  QrCode,
  Settings,
  X,
} from 'lucide-react';
import type { BorrowRecord, DashboardData, Item, SiteConfig } from '../../../shared/types';
import { api, ApiError } from '../../lib/api';
import { useToast } from '../../components/Toast';
import { AdminAuthScreen } from './AdminAuthScreen';
import { DashboardTab } from './DashboardTab';
import { ItemsTab } from './ItemsTab';
import { RecordsTab } from './RecordsTab';
import { QrHubTab } from './QrHubTab';
import { SettingsTab } from './SettingsTab';

type AdminTabId = 'dashboard' | 'items' | 'records' | 'qr' | 'settings';

interface AuthStatus {
  authenticated: boolean;
  initialized: boolean;
  envPasswordMode: boolean;
  config: SiteConfig;
}

export default function AdminConsole() {
  const toast = useToast();
  const [authLoading, setAuthLoading] = useState(true);
  const [dbError, setDbError] = useState<string | null>(null);
  const [auth, setAuth] = useState<AuthStatus | null>(null);

  const [tab, setTab] = useState<AdminTabId>('dashboard');
  const [recordStatusFilter, setRecordStatusFilter] = useState('all');
  const [recordItemFilter, setRecordItemFilter] = useState('');
  const [settingsSubTab, setSettingsSubTab] = useState<string | undefined>(undefined);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [dataLoading, setDataLoading] = useState(false);
  const [dashboard, setDashboard] = useState<DashboardData | null>(null);
  const [items, setItems] = useState<Item[]>([]);
  const [records, setRecords] = useState<BorrowRecord[]>([]);
  const [config, setConfig] = useState<SiteConfig | null>(null);

  const checkAuth = useCallback(async () => {
    setAuthLoading(true);
    setDbError(null);
    try {
      const res = await api.get<AuthStatus>('/api/admin/auth/status');
      setAuth(res);
      setConfig(res.config);
      document.title = `管理后台 · ${res.config.siteName}`;
    } catch (err) {
      if (err instanceof ApiError && err.code === 'DB_NOT_BOUND') {
        setDbError(err.message);
      } else {
        toast.error(err instanceof Error ? err.message : '无法连接服务端');
      }
    } finally {
      setAuthLoading(false);
    }
  }, [toast]);

  const loadAllAdminData = useCallback(async () => {
    setDataLoading(true);
    try {
      const [dashRes, itemsRes, recsRes, cfgRes] = await Promise.all([
        api.get<DashboardData>('/api/admin/dashboard'),
        api.get<{ items: Item[] }>('/api/admin/items'),
        api.get<{ records: BorrowRecord[] }>('/api/admin/records'),
        api.get<{ config: SiteConfig }>('/api/admin/settings'),
      ]);
      setDashboard(dashRes);
      setItems(itemsRes.items);
      setRecords(recsRes.records);
      setConfig(cfgRes.config);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setAuth((prev) => (prev ? { ...prev, authenticated: false } : prev));
      } else {
        toast.error(err instanceof Error ? err.message : '数据加载失败');
      }
    } finally {
      setDataLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    checkAuth();
  }, [checkAuth]);

  useEffect(() => {
    if (auth?.authenticated) {
      loadAllAdminData();
    }
  }, [auth?.authenticated, loadAllAdminData]);

  const handleLogout = async () => {
    await api.post('/api/admin/auth/logout').catch(() => {});
    setAuth((prev) => (prev ? { ...prev, authenticated: false } : prev));
    toast.info('已安全退出登录');
  };

  const handleQuickApprove = async (r: BorrowRecord) => {
    try {
      await api.post(`/api/admin/records/${r.id}/approve`);
      toast.success(`已通过 ${r.borrower} 的借用申请`);
      loadAllAdminData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '操作失败');
    }
  };

  const handleQuickReject = async (r: BorrowRecord) => {
    const reason = window.prompt(`驳回 ${r.borrower} 的借用申请，请输入驳回原因（可选）：`, '');
    if (reason === null) return;
    try {
      await api.post(`/api/admin/records/${r.id}/reject`, { reason });
      toast.warning('已驳回该申请');
      loadAllAdminData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '操作失败');
    }
  };

  const handleQuickReturn = async (r: BorrowRecord) => {
    const remaining = Math.max(1, r.qty - r.returnedQty);
    if (!window.confirm(`确认 ${r.borrower} 已归还「${r.itemName}」×${remaining} 并验收完好入库？`))
      return;
    try {
      await api.post(`/api/admin/records/${r.id}/return`, {
        returnQty: remaining,
        condition: r.returnCondition || 'good',
      });
      toast.success('已确认归还入库，库存已恢复');
      loadAllAdminData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '操作失败');
    }
  };

  if (authLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 text-sm text-slate-500">
        正在连接云端管理台…
      </div>
    );
  }

  if (dbError) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 p-4">
        <div className="max-w-lg rounded-2xl border border-amber-200 bg-white p-6 shadow-sm">
          <h1 className="text-lg font-bold text-amber-900">需要绑定 Cloudflare D1 数据库</h1>
          <p className="mt-2 text-sm text-slate-600 leading-relaxed">{dbError}</p>
          <ol className="mt-4 list-decimal space-y-1.5 pl-5 text-xs text-slate-600 leading-relaxed">
            <li>登录 Cloudflare 控制台，在「Storage &amp; Databases → D1」中创建一个数据库。</li>
            <li>打开对应的 Cloudflare Pages 项目 →「设置 → 绑定（Bindings）」。</li>
            <li>添加 D1 数据库绑定，变量名称设为 <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono font-bold">DB</code>。</li>
            <li>重新触发一次部署，刷新此页面即可自动建表并初始化管理员密码。</li>
          </ol>
        </div>
      </div>
    );
  }

  if (!auth?.authenticated) {
    return (
      <AdminAuthScreen
        initialized={Boolean(auth?.initialized)}
        envPasswordMode={Boolean(auth?.envPasswordMode)}
        siteName={auth?.config.siteName || '云借还 · 物资借还登记系统'}
        orgName={auth?.config.orgName || '物资管理中心'}
        onSuccess={() => {
          checkAuth();
        }}
      />
    );
  }

  const pendingBadge =
    (dashboard?.stats.pendingApprovalCount || 0) +
    (dashboard?.stats.returnPendingCount || 0) +
    (dashboard?.stats.overdueCount || 0);

  const navItems: Array<{
    id: AdminTabId;
    label: string;
    icon: typeof LayoutDashboard;
    badge?: number;
  }> = [
    { id: 'dashboard', label: '运营总览', icon: LayoutDashboard },
    { id: 'items', label: '物资管理', icon: Package, badge: items.length || undefined },
    { id: 'records', label: '借还台账', icon: ClipboardList, badge: pendingBadge || undefined },
    { id: 'qr', label: '二维码中心', icon: QrCode },
    { id: 'settings', label: '系统设置', icon: Settings },
  ];

  const switchTab = (next: AdminTabId) => {
    setTab(next);
    setMobileMenuOpen(false);
  };

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col lg:flex-row">
      {/* Desktop Sidebar */}
      <aside className="no-print hidden lg:flex lg:w-64 lg:flex-col lg:fixed lg:inset-y-0 border-r border-slate-200 bg-white">
        <div className="flex items-center gap-2.5 border-b border-slate-100 px-5 py-4">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-blue-600 text-white shadow-sm shadow-blue-600/25">
            <QrCode className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <div className="truncate text-sm font-bold text-slate-900">
              {config?.orgName || '物资管理中心'}
            </div>
            <div className="truncate text-[11px] text-slate-400">Cloudflare 云端台账</div>
          </div>
        </div>

        <nav className="flex-1 space-y-1 p-3">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => switchTab(item.id)}
                className={`flex w-full items-center justify-between rounded-xl px-3.5 py-2.5 text-sm font-semibold transition ${
                  active
                    ? 'bg-blue-50 text-blue-700'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <Icon className={`h-4 w-4 ${active ? 'text-blue-600' : 'text-slate-400'}`} />
                  {item.label}
                </span>
                {item.badge !== undefined && item.badge > 0 && (
                  <span
                    className={`rounded-full px-2 py-0.5 text-[11px] font-bold tabular-nums ${
                      item.id === 'records' && pendingBadge > 0
                        ? 'bg-rose-100 text-rose-700'
                        : 'bg-slate-100 text-slate-500'
                    }`}
                  >
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="border-t border-slate-100 p-3 space-y-1.5">
          <Link
            to="/borrow"
            target="_blank"
            className="flex w-full items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100"
          >
            <span>打开扫码前台页</span>
            <ExternalLink className="h-3.5 w-3.5 text-slate-400" />
          </Link>
          <button
            type="button"
            onClick={handleLogout}
            className="flex w-full items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-semibold text-slate-500 hover:bg-rose-50 hover:text-rose-600"
          >
            <LogOut className="h-3.5 w-3.5" />
            退出管理员登录
          </button>
        </div>
      </aside>

      {/* Mobile Top Bar */}
      <header className="no-print sticky top-0 z-30 flex items-center justify-between border-b border-slate-200 bg-white px-4 py-3 lg:hidden">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={() => setMobileMenuOpen(true)}
            className="rounded-lg p-1.5 text-slate-600 hover:bg-slate-100"
            aria-label="打开菜单"
          >
            <Menu className="h-5 w-5" />
          </button>
          <span className="truncate text-sm font-bold text-slate-900">
            {config?.orgName || '物资管理后台'}
          </span>
        </div>
        <Link
          to="/borrow"
          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-semibold text-slate-600"
        >
          前台扫码页
          <ExternalLink className="h-3 w-3" />
        </Link>
      </header>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="no-print fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-slate-900/40 backdrop-blur-xs"
            onClick={() => setMobileMenuOpen(false)}
          />
          <div className="relative flex w-64 max-w-[80vw] flex-col bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-100 px-4 py-4">
              <span className="font-bold text-slate-900 text-sm">管理导航</span>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="rounded-lg p-1 text-slate-400"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <nav className="flex-1 space-y-1 p-3">
              {navItems.map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => switchTab(item.id)}
                    className={`flex w-full items-center justify-between rounded-xl px-3.5 py-2.5 text-sm font-semibold ${
                      tab === item.id ? 'bg-blue-50 text-blue-700' : 'text-slate-600'
                    }`}
                  >
                    <span className="flex items-center gap-2.5">
                      <Icon className="h-4 w-4" />
                      {item.label}
                    </span>
                  </button>
                );
              })}
            </nav>
            <div className="border-t border-slate-100 p-3">
              <button
                type="button"
                onClick={handleLogout}
                className="flex w-full items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-semibold text-rose-600"
              >
                <LogOut className="h-4 w-4" />
                退出登录
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main Content Area */}
      <main className="flex-1 lg:pl-64">
        <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
          {tab === 'dashboard' && (
            <DashboardTab
              data={dashboard}
              orgName={config?.orgName || '物资管理中心'}
              loading={dataLoading}
              onRefresh={loadAllAdminData}
              onNavigateTab={(targetTab, filter) => {
                if (targetTab === 'records') {
                  setRecordItemFilter('');
                  setRecordStatusFilter(filter || 'all');
                  setTab('records');
                } else if (targetTab === 'settings') {
                  setSettingsSubTab(filter);
                  setTab('settings');
                } else {
                  setTab(targetTab as AdminTabId);
                }
              }}
              onQuickApprove={handleQuickApprove}
              onQuickReject={handleQuickReject}
              onQuickReturn={handleQuickReturn}
            />
          )}

          {tab === 'items' && (
            <ItemsTab
              items={items}
              config={config}
              onRefresh={loadAllAdminData}
              onViewItemRecords={(itemId) => {
                setRecordItemFilter(itemId);
                setRecordStatusFilter('all');
                setTab('records');
              }}
            />
          )}

          {tab === 'records' && (
            <RecordsTab
              records={records}
              items={items}
              config={config}
              statusFilter={recordStatusFilter}
              itemFilter={recordItemFilter}
              onStatusFilterChange={setRecordStatusFilter}
              onClearItemFilter={() => setRecordItemFilter('')}
              onRefresh={loadAllAdminData}
            />
          )}

          {tab === 'qr' && <QrHubTab items={items} config={config} />}

          {tab === 'settings' && (
            <SettingsTab
              config={config}
              envPasswordMode={Boolean(auth?.envPasswordMode)}
              initialSubTab={settingsSubTab}
              onRefresh={loadAllAdminData}
            />
          )}
        </div>
      </main>
    </div>
  );
}
