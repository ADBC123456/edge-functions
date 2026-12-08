import { useMemo, useState } from 'react';
import {
  CheckSquare,
  Copy,
  Download,
  ExternalLink,
  Globe,
  Printer,
  QrCode,
  Square,
} from 'lucide-react';
import type { Item, SiteConfig } from '../../../shared/types';
import { useToast } from '../../components/Toast';
import { QrCodeImage, downloadQrPosterPng } from '../../components/QrCodeCanvas';

interface QrHubTabProps {
  items: Item[];
  config: SiteConfig | null;
}

export function QrHubTab({ items, config }: QrHubTabProps) {
  const toast = useToast();
  const [baseUrl, setBaseUrl] = useState(
    typeof window !== 'undefined' ? window.location.origin : ''
  );

  const activeItems = useMemo(() => items.filter((it) => it.status === 'active'), [items]);
  const [selectedIds, setSelectedIds] = useState<string[]>(() =>
    activeItems.map((it) => it.id)
  );

  // Sync selectedIds when items first arrive if none selected yet
  const effectiveSelected = useMemo(() => {
    const validIds = new Set(activeItems.map((i) => i.id));
    const filtered = selectedIds.filter((id) => validIds.has(id));
    return filtered;
  }, [selectedIds, activeItems]);

  const cleanBase = baseUrl.replace(/\/+$/, '');
  const borrowUrl = `${cleanBase}/borrow`;
  const returnUrl = `${cleanBase}/return`;
  const isLocalhost = /localhost|127\.0\.0\.1/i.test(cleanBase);

  const toggleItem = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const selectAll = () => setSelectedIds(activeItems.map((i) => i.id));
  const clearAll = () => setSelectedIds([]);

  const copyUrl = (url: string, label: string) => {
    navigator.clipboard?.writeText(url).then(
      () => toast.success(`已复制${label}`),
      () => toast.error('复制失败')
    );
  };

  const selectedItems = activeItems.filter((it) => effectiveSelected.includes(it.id));

  return (
    <div className="space-y-6">
      {/* Header (hidden when printing sticker sheet) */}
      <div className="no-print space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-xl font-bold tracking-tight text-slate-900">二维码与物料中心</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              一键生成扫码借物海报、归还查询码与单品资产标签，下载高清图或直接 A4 排版打印
            </p>
          </div>
        </div>

        {/* Base URL config strip */}
        <div className="rounded-2xl border border-slate-200 bg-white p-4">
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-2 text-xs font-bold text-slate-700">
              <Globe className="h-4 w-4 text-blue-600" />
              <span>二维码指向域名：</span>
            </div>
            <input
              type="url"
              value={baseUrl}
              onChange={(e) => setBaseUrl(e.target.value)}
              placeholder="https://your-site.pages.dev"
              className="flex-1 min-w-60 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 font-mono text-xs text-slate-800 focus:border-blue-500 focus:bg-white focus:outline-none"
            />
            {isLocalhost && (
              <span className="text-xs text-amber-600 font-medium">
                当前为本机预览地址；部署到 Cloudflare Pages 后将自动切换为公网 HTTPS 域名
              </span>
            )}
          </div>
        </div>

        {/* Two Main Entrance Posters */}
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          {/* General Borrow QR Poster */}
          <div className="flex flex-col sm:flex-row items-center gap-5 rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs">
            <div className="shrink-0 rounded-2xl border border-blue-100 bg-blue-50/50 p-3">
              <QrCodeImage value={borrowUrl} size={172} />
            </div>
            <div className="flex-1 min-w-0 text-center sm:text-left">
              <span className="inline-flex items-center gap-1 rounded-full bg-blue-50 px-2.5 py-0.5 text-xs font-bold text-blue-700">
                <QrCode className="h-3 w-3" />
                仓库入口总码
              </span>
              <h3 className="mt-2 text-lg font-bold text-slate-900">扫码自助借物登记</h3>
              <p className="mt-1 text-xs leading-relaxed text-slate-500">
                建议打印张贴在仓库门口、服务台或发至活动群。同学微信扫码即可自助选物品、填表单，彻底告别管理员手工录入。
              </p>
              <div className="mt-2 truncate font-mono text-[11px] text-slate-400">{borrowUrl}</div>

              <div className="mt-4 flex flex-wrap justify-center sm:justify-start gap-2">
                <button
                  type="button"
                  onClick={() =>
                    downloadQrPosterPng({
                      url: borrowUrl,
                      badge: '扫码自助借用',
                      title: '物资借出登记码',
                      subtitle: config?.siteName || '云借还 · 物资借还登记系统',
                      footer: config?.orgName || '物资管理中心',
                      accentColor: '#2563EB',
                      filename: '海报-扫码借物登记.png',
                    })
                  }
                  className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-blue-700"
                >
                  <Download className="h-3.5 w-3.5" />
                  下载高清海报 PNG
                </button>
                <button
                  type="button"
                  onClick={() => copyUrl(borrowUrl, '借物登记链接')}
                  className="inline-flex items-center gap-1 rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <Copy className="h-3.5 w-3.5" />
                  复制链接
                </button>
                <a
                  href="/borrow"
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  预览
                </a>
              </div>
            </div>
          </div>

          {/* Self Return / Lookup QR Poster */}
          <div className="flex flex-col sm:flex-row items-center gap-5 rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs">
            <div className="shrink-0 rounded-2xl border border-emerald-100 bg-emerald-50/50 p-3">
              <QrCodeImage value={returnUrl} size={172} />
            </div>
            <div className="flex-1 min-w-0 text-center sm:text-left">
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-bold text-emerald-700">
                <QrCode className="h-3 w-3" />
                归还与续借码
              </span>
              <h3 className="mt-2 text-lg font-bold text-slate-900">扫码自助归还 / 进度查询</h3>
              <p className="mt-1 text-xs leading-relaxed text-slate-500">
                张贴在归还台或置物架旁。借用人扫码输入手机号或单号，即可一键提交归还、申请续借或查看审批进度。
              </p>
              <div className="mt-2 truncate font-mono text-[11px] text-slate-400">{returnUrl}</div>

              <div className="mt-4 flex flex-wrap justify-center sm:justify-start gap-2">
                <button
                  type="button"
                  onClick={() =>
                    downloadQrPosterPng({
                      url: returnUrl,
                      badge: '自助归还 · 续借查询',
                      title: '物资归还登记码',
                      subtitle: config?.siteName || '云借还 · 物资借还登记系统',
                      footer: config?.orgName || '物资管理中心',
                      accentColor: '#059669',
                      filename: '海报-扫码自助归还.png',
                    })
                  }
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-emerald-700"
                >
                  <Download className="h-3.5 w-3.5" />
                  下载高清海报 PNG
                </button>
                <button
                  type="button"
                  onClick={() => copyUrl(returnUrl, '归还查询链接')}
                  className="inline-flex items-center gap-1 rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <Copy className="h-3.5 w-3.5" />
                  复制链接
                </button>
                <a
                  href="/return"
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  预览
                </a>
              </div>
            </div>
          </div>
        </div>

        {/* Single-Item Asset Label Controls */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
          <div>
            <h3 className="text-base font-bold text-slate-900">
              单品资产二维码标签（已选 {effectiveSelected.length} / {activeItems.length}）
            </h3>
            <p className="text-xs text-slate-500">
              每个物品生成专属资产码，贴在柜门或收纳箱上，扫码即锁定该物品直接借用
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={selectAll}
              className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              全选
            </button>
            <button
              type="button"
              onClick={clearAll}
              className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              取消全选
            </button>
            <button
              type="button"
              disabled={selectedItems.length === 0}
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-bold text-white hover:bg-slate-800 disabled:opacity-40"
            >
              <Printer className="h-3.5 w-3.5" />
              批量打印选中标签 (A4)
            </button>
          </div>
        </div>
      </div>

      {/* Screen Sticker Picker Grid (hidden in print) */}
      <div className="no-print">
        {activeItems.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-white py-12 text-center text-xs text-slate-400">
            请先在「物资管理」中添加物品后再生成单品资产标签
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {activeItems.map((it) => {
              const checked = effectiveSelected.includes(it.id);
              const url = `${cleanBase}/item/${encodeURIComponent(it.code)}`;
              return (
                <div
                  key={it.id}
                  className={`rounded-2xl border bg-white p-4 transition ${
                    checked ? 'border-blue-500 ring-2 ring-blue-500/15' : 'border-slate-200 opacity-70'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => toggleItem(it.id)}
                      className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-700"
                    >
                      {checked ? (
                        <CheckSquare className="h-4 w-4 text-blue-600" />
                      ) : (
                        <Square className="h-4 w-4 text-slate-400" />
                      )}
                      <span className="font-mono text-blue-700">{it.code}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        downloadQrPosterPng({
                          url,
                          badge: `资产码 · ${it.code}`,
                          title: it.name,
                          subtitle: [it.category, it.location].filter(Boolean).join(' · ') || '扫码直接借用登记',
                          footer: config?.orgName || '物资管理中心',
                          filename: `资产标签-${it.code}-${it.name}.png`,
                        })
                      }
                      className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-blue-600"
                      title="下载高清 PNG"
                    >
                      <Download className="h-4 w-4" />
                    </button>
                  </div>

                  <div className="mt-3 flex flex-col items-center text-center">
                    <div className="rounded-xl border border-slate-100 bg-slate-50 p-2">
                      <QrCodeImage value={url} size={136} />
                    </div>
                    <h4 className="mt-2.5 text-sm font-bold text-slate-900 line-clamp-1">
                      {it.name}
                    </h4>
                    <p className="mt-0.5 text-[11px] text-slate-500 line-clamp-1">
                      {it.location || it.category}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Dedicated A4 Print-Only Sticker Sheet */}
      <div className="hidden print-only">
        <div className="mb-4 flex items-center justify-between border-b border-slate-300 pb-2 text-xs text-slate-600">
          <strong>{config?.orgName || '物资管理中心'} · 资产二维码贴纸</strong>
          <span>共 {selectedItems.length} 张 · 沿虚线裁剪张贴</span>
        </div>
        <div className="grid grid-cols-3 gap-4">
          {selectedItems.map((it) => {
            const url = `${cleanBase}/item/${encodeURIComponent(it.code)}`;
            return (
              <div
                key={it.id}
                className="print-break-inside-avoid flex flex-col items-center rounded-xl border border-dashed border-slate-400 p-3 text-center"
              >
                <div className="text-[10px] font-semibold text-slate-500">
                  {config?.orgName || '物资管理中心'}
                </div>
                <div className="mt-1 font-mono text-xs font-bold text-slate-900">{it.code}</div>
                <div className="my-2">
                  <QrCodeImage value={url} size={120} />
                </div>
                <div className="text-sm font-bold text-slate-900">{it.name}</div>
                <div className="mt-0.5 text-[10px] text-slate-500">
                  {it.location || it.category} · 微信扫码借还
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
