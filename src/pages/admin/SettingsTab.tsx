import React, { useEffect, useRef, useState } from 'react';
import {
  Database,
  Download,
  FileJson,
  History,
  KeyRound,
  Save,
  Settings2,
  Upload,
} from 'lucide-react';
import type { AuditLog, SiteConfig } from '../../../shared/types';
import { api } from '../../lib/api';
import { downloadBlob, formatDateTime, todayStr } from '../../lib/format';
import { useToast } from '../../components/Toast';

interface SettingsTabProps {
  config: SiteConfig | null;
  envPasswordMode: boolean;
  initialSubTab?: string;
  onRefresh: () => void;
}

export function SettingsTab({
  config,
  envPasswordMode,
  initialSubTab,
  onRefresh,
}: SettingsTabProps) {
  const toast = useToast();
  const [subTab, setSubTab] = useState<'general' | 'data' | 'security' | 'logs'>(
    initialSubTab === 'logs' ? 'logs' : 'general'
  );

  // Config form
  const [siteName, setSiteName] = useState(config?.siteName || '');
  const [orgName, setOrgName] = useState(config?.orgName || '');
  const [siteNotice, setSiteNotice] = useState(config?.siteNotice || '');
  const [requireApproval, setRequireApproval] = useState(Boolean(config?.requireApproval));
  const [requireReturnVerify, setRequireReturnVerify] = useState(
    config?.requireReturnVerify !== false
  );
  const [requireClass, setRequireClass] = useState(config?.requireClass !== false);
  const [defaultBorrowDays, setDefaultBorrowDays] = useState(config?.defaultBorrowDays || 7);
  const [categoriesText, setCategoriesText] = useState((config?.categories || []).join('、'));
  const [unitsText, setUnitsText] = useState((config?.units || []).join('、'));
  const [purposesText, setPurposesText] = useState((config?.purposes || []).join('、'));
  const [saving, setSaving] = useState(false);

  // Password form
  const [curPwd, setCurPwd] = useState('');
  const [newPwd, setNewPwd] = useState('');
  const [confirmPwd, setConfirmPwd] = useState('');
  const [pwdBusy, setPwdBusy] = useState(false);

  // Import state
  const fileRef = useRef<HTMLInputElement>(null);
  const [importMode, setImportMode] = useState<'merge' | 'replace'>('merge');
  const [importing, setImporting] = useState(false);

  // Logs
  const [logs, setLogs] = useState<AuditLog[]>([]);
  const [logsLoading, setLogsLoading] = useState(false);

  useEffect(() => {
    if (!config) return;
    setSiteName(config.siteName);
    setOrgName(config.orgName);
    setSiteNotice(config.siteNotice);
    setRequireApproval(config.requireApproval);
    setRequireReturnVerify(config.requireReturnVerify);
    setRequireClass(config.requireClass);
    setDefaultBorrowDays(config.defaultBorrowDays);
    setCategoriesText(config.categories.join('、'));
    setUnitsText(config.units.join('、'));
    setPurposesText(config.purposes.join('、'));
  }, [config]);

  useEffect(() => {
    if (subTab !== 'logs') return;
    setLogsLoading(true);
    api
      .get<{ logs: AuditLog[] }>('/api/admin/logs?limit=120')
      .then((res) => setLogs(res.logs))
      .catch(() => {})
      .finally(() => setLogsLoading(false));
  }, [subTab]);

  const splitList = (text: string) =>
    text
      .split(/[、,，\n]+/)
      .map((s) => s.trim())
      .filter(Boolean);

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await api.put('/api/admin/settings', {
        siteName: siteName.trim(),
        orgName: orgName.trim(),
        siteNotice: siteNotice.trim(),
        requireApproval,
        requireReturnVerify,
        requireClass,
        defaultBorrowDays,
        categories: splitList(categoriesText),
        units: splitList(unitsText),
        purposes: splitList(purposesText),
      });
      toast.success('系统规则与配置已保存到云端');
      onRefresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '保存失败');
    } finally {
      setSaving(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPwd.length < 6) {
      toast.error('新密码至少 6 位');
      return;
    }
    if (newPwd !== confirmPwd) {
      toast.error('两次输入的新密码不一致');
      return;
    }
    setPwdBusy(true);
    try {
      await api.post('/api/admin/auth/password', {
        currentPassword: curPwd,
        newPassword: newPwd,
      });
      toast.success('管理员密码已更新');
      setCurPwd('');
      setNewPwd('');
      setConfirmPwd('');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '密码修改失败');
    } finally {
      setPwdBusy(false);
    }
  };

  const handleExportJson = async () => {
    try {
      const data = await api.get<Record<string, unknown>>('/api/admin/export');
      downloadBlob(
        JSON.stringify(data, null, 2),
        `云借还全量备份-${todayStr()}.json`,
        'application/json'
      );
      toast.success('全量 JSON 备份已下载');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '导出失败');
    }
  };

  const handleFileImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    if (
      importMode === 'replace' &&
      !window.confirm('「覆盖导入」会清空云端现有全部物资与借还记录后再写入，确定继续吗？')
    ) {
      return;
    }

    setImporting(true);
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const res = await api.post<{ importedItems: number; importedRecords: number }>(
        '/api/admin/import',
        { mode: importMode, data: parsed }
      );
      toast.success(
        `导入成功：${res.importedItems} 种物资、${res.importedRecords} 条借还记录`
      );
      onRefresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '导入失败，请检查 JSON 文件格式');
    } finally {
      setImporting(false);
    }
  };

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-xl font-bold tracking-tight text-slate-900">系统设置与日志</h2>
        <p className="text-xs text-slate-500 mt-0.5">
          配置借还审批流程、表单快捷选项、数据备份迁移及审计日志
        </p>
      </div>

      {/* Sub-tabs */}
      <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-3">
        {(
          [
            ['general', '借还规则与选项', Settings2],
            ['data', '备份与旧版迁移', Database],
            ['security', '密码与安全', KeyRound],
            ['logs', '操作审计日志', History],
          ] as const
        ).map(([key, label, Icon]) => (
          <button
            key={key}
            type="button"
            onClick={() => setSubTab(key)}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold transition ${
              subTab === key
                ? 'bg-slate-900 text-white'
                : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-50'
            }`}
          >
            <Icon className="h-3.5 w-3.5" />
            {label}
          </button>
        ))}
      </div>

      {subTab === 'general' && (
        <form
          onSubmit={handleSaveSettings}
          className="max-w-3xl space-y-6 rounded-2xl border border-slate-200 bg-white p-6"
        >
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-bold text-slate-700">系统名称</label>
              <input
                type="text"
                value={siteName}
                onChange={(e) => setSiteName(e.target.value)}
                className="mt-1.5 w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700">组织 / 仓库名称</label>
              <input
                type="text"
                value={orgName}
                onChange={(e) => setOrgName(e.target.value)}
                className="mt-1.5 w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700">
              扫码页顶部公告（留空则隐藏）
            </label>
            <input
              type="text"
              value={siteNotice}
              onChange={(e) => setSiteNotice(e.target.value)}
              placeholder="例如：请按时归还所借物品，如有损坏请及时联系管理员"
              className="mt-1.5 w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm"
            />
          </div>

          {/* Workflow toggles */}
          <div className="space-y-3 border-t border-slate-100 pt-5">
            <h3 className="text-sm font-bold text-slate-900">借还流转模式</h3>

            <label className="flex cursor-pointer items-start justify-between gap-4 rounded-xl border border-slate-200 p-3.5 hover:bg-slate-50/70">
              <div>
                <div className="text-sm font-bold text-slate-800">开启借出审批模式</div>
                <div className="text-xs text-slate-500 mt-0.5">
                  关闭时（推荐）：扫码提交后直接登记借出并扣库存；开启时：提交后进入「待审批」预占库存，需管理员在后台点击通过发放。
                </div>
              </div>
              <input
                type="checkbox"
                checked={requireApproval}
                onChange={(e) => setRequireApproval(e.target.checked)}
                className="mt-1 h-4 w-4 rounded border-slate-300 text-blue-600"
              />
            </label>

            <label className="flex cursor-pointer items-start justify-between gap-4 rounded-xl border border-slate-200 p-3.5 hover:bg-slate-50/70">
              <div>
                <div className="text-sm font-bold text-slate-800">自助归还需管理员核验入库</div>
                <div className="text-xs text-slate-500 mt-0.5">
                  开启时（推荐）：借用人手机点归还后状态变为「待验收」，由管理员当面清点实物后确认入库；关闭时：手机提交归还立刻恢复库存。
                </div>
              </div>
              <input
                type="checkbox"
                checked={requireReturnVerify}
                onChange={(e) => setRequireReturnVerify(e.target.checked)}
                className="mt-1 h-4 w-4 rounded border-slate-300 text-blue-600"
              />
            </label>

            <label className="flex cursor-pointer items-start justify-between gap-4 rounded-xl border border-slate-200 p-3.5 hover:bg-slate-50/70">
              <div>
                <div className="text-sm font-bold text-slate-800">「班级 / 部门」设为必填项</div>
                <div className="text-xs text-slate-500 mt-0.5">
                  适合高校社团/学院场景；如果是通用团队可关闭改为选填。
                </div>
              </div>
              <input
                type="checkbox"
                checked={requireClass}
                onChange={(e) => setRequireClass(e.target.checked)}
                className="mt-1 h-4 w-4 rounded border-slate-300 text-blue-600"
              />
            </label>

            <div className="max-w-xs">
              <label className="block text-xs font-bold text-slate-700">默认预计借用天数</label>
              <input
                type="number"
                min={1}
                max={365}
                value={defaultBorrowDays}
                onChange={(e) => setDefaultBorrowDays(parseInt(e.target.value, 10) || 7)}
                className="mt-1.5 w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm tabular-nums"
              />
            </div>
          </div>

          {/* Preset Option Lists */}
          <div className="space-y-4 border-t border-slate-100 pt-5">
            <h3 className="text-sm font-bold text-slate-900">快捷选项配置（用顿号或逗号分隔）</h3>
            <div>
              <label className="block text-xs font-bold text-slate-700">物资分类</label>
              <input
                type="text"
                value={categoriesText}
                onChange={(e) => setCategoriesText(e.target.value)}
                className="mt-1.5 w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700">借出单位快捷选项</label>
              <input
                type="text"
                value={unitsText}
                onChange={(e) => setUnitsText(e.target.value)}
                className="mt-1.5 w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700">使用途径快捷选项</label>
              <input
                type="text"
                value={purposesText}
                onChange={(e) => setPurposesText(e.target.value)}
                className="mt-1.5 w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm"
              />
            </div>
          </div>

          <div className="flex justify-end border-t border-slate-100 pt-4">
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-bold text-white hover:bg-blue-700 disabled:opacity-60"
            >
              <Save className="h-4 w-4" />
              {saving ? '保存中…' : '保存系统设置'}
            </button>
          </div>
        </form>
      )}

      {subTab === 'data' && (
        <div className="max-w-3xl space-y-4">
          <div className="rounded-2xl border border-slate-200 bg-white p-6">
            <div className="flex items-start gap-3">
              <FileJson className="h-5 w-5 text-blue-600 mt-0.5" />
              <div className="flex-1">
                <h3 className="text-sm font-bold text-slate-900">云端全量数据导出</h3>
                <p className="mt-1 text-xs leading-relaxed text-slate-500">
                  导出 Cloudflare D1 数据库中的所有物资资产、借还历史与系统选项为 JSON 备份文件，随时可用于归档或迁移。
                </p>
                <button
                  type="button"
                  onClick={handleExportJson}
                  className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-bold text-white hover:bg-slate-800"
                >
                  <Download className="h-3.5 w-3.5" />
                  下载云端 JSON 备份
                </button>
              </div>
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-6">
            <div className="flex items-start gap-3">
              <Upload className="h-5 w-5 text-emerald-600 mt-0.5" />
              <div className="flex-1">
                <h3 className="text-sm font-bold text-slate-900">
                  导入备份 / 迁移旧版离线 HTML 数据
                </h3>
                <p className="mt-1 text-xs leading-relaxed text-slate-500">
                  完整兼容本系统导出的 JSON 备份，同时<strong>自动兼容旧版「借物登记.html」导出的 JSON 备份文件</strong>，无缝把旧台账迁移到云端！
                </p>

                <div className="mt-4 flex flex-wrap items-center gap-3">
                  <div className="inline-flex rounded-xl bg-slate-100 p-1 text-xs font-semibold">
                    <button
                      type="button"
                      onClick={() => setImportMode('merge')}
                      className={`rounded-lg px-3 py-1.5 transition ${
                        importMode === 'merge' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-500'
                      }`}
                    >
                      合并导入（保留现有）
                    </button>
                    <button
                      type="button"
                      onClick={() => setImportMode('replace')}
                      className={`rounded-lg px-3 py-1.5 transition ${
                        importMode === 'replace' ? 'bg-white text-rose-700 shadow-2xs' : 'text-slate-500'
                      }`}
                    >
                      覆盖导入（清空重建）
                    </button>
                  </div>

                  <input
                    ref={fileRef}
                    type="file"
                    accept="application/json,.json"
                    onChange={handleFileImport}
                    className="hidden"
                  />
                  <button
                    type="button"
                    disabled={importing}
                    onClick={() => fileRef.current?.click()}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-60"
                  >
                    <Upload className="h-3.5 w-3.5" />
                    {importing ? '正在导入…' : '选择 JSON 文件导入'}
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {subTab === 'security' && (
        <div className="max-w-lg rounded-2xl border border-slate-200 bg-white p-6">
          <h3 className="text-sm font-bold text-slate-900">修改管理员登录密码</h3>
          {envPasswordMode ? (
            <p className="mt-2 rounded-xl bg-amber-50 p-3.5 text-xs leading-relaxed text-amber-900">
              当前部署配置了 Cloudflare 环境变量 <code className="font-mono font-bold">ADMIN_PASSWORD</code>，登录验证由环境变量托管。如需改密，请在 Cloudflare Pages 项目「设置 → 环境变量」中修改并重新部署。
            </p>
          ) : (
            <form onSubmit={handleChangePassword} className="mt-4 space-y-4">
              <div>
                <label className="block text-xs font-bold text-slate-700">当前密码</label>
                <input
                  type="password"
                  required
                  value={curPwd}
                  onChange={(e) => setCurPwd(e.target.value)}
                  className="mt-1.5 w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700">新密码（至少 6 位）</label>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={newPwd}
                  onChange={(e) => setNewPwd(e.target.value)}
                  className="mt-1.5 w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700">确认新密码</label>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={confirmPwd}
                  onChange={(e) => setConfirmPwd(e.target.value)}
                  className="mt-1.5 w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm"
                />
              </div>
              <button
                type="submit"
                disabled={pwdBusy}
                className="rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-bold text-white hover:bg-blue-700 disabled:opacity-60"
              >
                {pwdBusy ? '更新中…' : '更新密码'}
              </button>
            </form>
          )}
        </div>
      )}

      {subTab === 'logs' && (
        <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
          <div className="border-b border-slate-100 px-5 py-3.5 text-xs text-slate-500">
            记录最近 120 条关键操作，便于追溯借出、审批、归还与库存变更
          </div>
          {logsLoading ? (
            <div className="py-12 text-center text-xs text-slate-400">加载日志中…</div>
          ) : logs.length === 0 ? (
            <div className="py-12 text-center text-xs text-slate-400">暂无操作日志</div>
          ) : (
            <div className="divide-y divide-slate-100">
              {logs.map((l) => (
                <div
                  key={l.id}
                  className="flex flex-wrap items-center justify-between gap-2 px-5 py-3 text-xs"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="shrink-0 rounded-md bg-slate-100 px-2 py-0.5 font-semibold text-slate-600">
                      {l.actor}
                    </span>
                    <span className="text-slate-800">{l.summary}</span>
                  </div>
                  <span className="shrink-0 font-mono text-[11px] text-slate-400 tabular-nums">
                    {formatDateTime(l.createdAt)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
