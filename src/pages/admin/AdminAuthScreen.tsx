import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, KeyRound, Lock, QrCode, ShieldCheck, Sparkles } from 'lucide-react';
import { api } from '../../lib/api';
import { useToast } from '../../components/Toast';

interface AdminAuthScreenProps {
  initialized: boolean;
  envPasswordMode: boolean;
  siteName: string;
  orgName: string;
  onSuccess: () => void;
}

export function AdminAuthScreen({
  initialized,
  envPasswordMode,
  siteName: initialSiteName,
  orgName: initialOrgName,
  onSuccess,
}: AdminAuthScreenProps) {
  const toast = useToast();
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [siteName, setSiteName] = useState(initialSiteName || '云借还 · 物资借还登记系统');
  const [orgName, setOrgName] = useState(initialOrgName || '物资管理中心');
  const [seedDemo, setSeedDemo] = useState(true);
  const [busy, setBusy] = useState(false);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!password) return;
    setBusy(true);
    try {
      await api.post('/api/admin/auth/login', { password });
      toast.success('登录成功，欢迎回来');
      onSuccess();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '登录失败');
    } finally {
      setBusy(false);
    }
  };

  const handleSetup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (password.length < 6) {
      toast.error('管理员密码至少需要 6 位字符');
      return;
    }
    if (password !== confirmPassword) {
      toast.error('两次输入的密码不一致');
      return;
    }
    setBusy(true);
    try {
      await api.post('/api/admin/auth/setup', {
        password,
        siteName: siteName.trim(),
        orgName: orgName.trim(),
        seedDemo,
      });
      toast.success('系统初始化完成，已自动登录');
      onSuccess();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '初始化失败');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-slate-50 px-4 py-10">
      <div className="w-full max-w-md">
        <div className="mb-6 flex items-center justify-between">
          <Link
            to="/"
            className="inline-flex items-center gap-1.5 text-sm font-semibold text-slate-500 hover:text-slate-900"
          >
            <ArrowLeft className="h-4 w-4" />
            返回扫码借还前台
          </Link>
          <span className="inline-flex items-center gap-1 rounded-full bg-blue-50 px-2.5 py-1 text-xs font-semibold text-blue-700">
            <QrCode className="h-3.5 w-3.5" />
            Cloudflare 云端版
          </span>
        </div>

        <div className="rounded-3xl border border-slate-200 bg-white p-7 shadow-sm">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-blue-600 text-white shadow-sm shadow-blue-600/25">
            {initialized ? <Lock className="h-6 w-6" /> : <ShieldCheck className="h-6 w-6" />}
          </div>

          {initialized ? (
            <>
              <h1 className="mt-4 text-xl font-bold text-slate-900">管理员登录</h1>
              <p className="mt-1 text-sm text-slate-500">
                登录后可管理物资库存、审核借还记录、生成海报二维码与导出台账。
              </p>

              <form onSubmit={handleLogin} className="mt-6 space-y-4">
                <div>
                  <label className="block text-xs font-bold text-slate-700">管理员密码</label>
                  <div className="relative mt-1.5">
                    <KeyRound className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    <input
                      type="password"
                      required
                      autoFocus
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="请输入管理员密码"
                      className="w-full rounded-xl border border-slate-200 bg-slate-50/50 py-2.5 pl-10 pr-4 text-sm focus:border-blue-500 focus:bg-white focus:outline-none focus:ring-3 focus:ring-blue-500/15"
                    />
                  </div>
                  {envPasswordMode && (
                    <p className="mt-1.5 text-xs text-slate-400">
                      当前使用 Cloudflare 环境变量 <code className="font-mono">ADMIN_PASSWORD</code> 验证
                    </p>
                  )}
                </div>

                <button
                  type="submit"
                  disabled={busy}
                  className="w-full rounded-xl bg-blue-600 py-3 text-sm font-bold text-white shadow-sm shadow-blue-600/25 transition hover:bg-blue-700 disabled:opacity-60"
                >
                  {busy ? '验证登录中…' : '进入管理工作台'}
                </button>
              </form>
            </>
          ) : (
            <>
              <h1 className="mt-4 text-xl font-bold text-slate-900">首次启用 · 初始化工作台</h1>
              <p className="mt-1 text-sm text-slate-500">
                检测到这是全新云端数据库，请设置管理员密码与基本站点信息即可立刻开始使用。
              </p>

              <form onSubmit={handleSetup} className="mt-6 space-y-4">
                <div>
                  <label className="block text-xs font-bold text-slate-700">系统标题</label>
                  <input
                    type="text"
                    required
                    value={siteName}
                    onChange={(e) => setSiteName(e.target.value)}
                    placeholder="例如：应急学院物资借还系统"
                    className="mt-1.5 w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3.5 py-2.5 text-sm focus:border-blue-500 focus:bg-white focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700">组织 / 仓库名称</label>
                  <input
                    type="text"
                    required
                    value={orgName}
                    onChange={(e) => setOrgName(e.target.value)}
                    placeholder="例如：讲解队物资管理组"
                    className="mt-1.5 w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3.5 py-2.5 text-sm focus:border-blue-500 focus:bg-white focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700">
                    设置管理员密码（至少 6 位）
                  </label>
                  <input
                    type="password"
                    required
                    minLength={6}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="请设置高强度管理密码"
                    className="mt-1.5 w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3.5 py-2.5 text-sm focus:border-blue-500 focus:bg-white focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700">确认管理员密码</label>
                  <input
                    type="password"
                    required
                    minLength={6}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="请再次输入密码"
                    className="mt-1.5 w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3.5 py-2.5 text-sm focus:border-blue-500 focus:bg-white focus:outline-none"
                  />
                </div>

                <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-blue-100 bg-blue-50/60 p-3 text-xs text-blue-900">
                  <input
                    type="checkbox"
                    checked={seedDemo}
                    onChange={(e) => setSeedDemo(e.target.checked)}
                    className="mt-0.5 h-4 w-4 rounded border-blue-300 text-blue-600 focus:ring-blue-500"
                  />
                  <span>
                    <strong className="inline-flex items-center gap-1 font-bold">
                      <Sparkles className="h-3.5 w-3.5 text-blue-600" />
                      预置 6 种常见示例物资
                    </strong>
                    <span className="block text-blue-700/80 mt-0.5">
                      包含志愿者红马甲、扩音器、无线领夹麦、三脚架等，方便立即体验扫码流程（可随时删除）
                    </span>
                  </span>
                </label>

                <button
                  type="submit"
                  disabled={busy}
                  className="w-full rounded-xl bg-blue-600 py-3 text-sm font-bold text-white shadow-sm shadow-blue-600/25 transition hover:bg-blue-700 disabled:opacity-60"
                >
                  {busy ? '正在初始化云端系统…' : '完成初始化并进入后台'}
                </button>
              </form>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
