import { Hono } from 'hono';
import { handle } from 'hono/cloudflare-pages';
import type { BorrowRecord, DashboardData, ReturnCondition } from '../../shared/types';
import {
  buildClearSessionCookie,
  buildSessionCookie,
  createSessionToken,
  getSessionSecret,
  hashPassword,
  isRequestAuthenticated,
  verifyPassword,
} from './_lib/auth';
import { seedDemoItems } from './_lib/demo';
import {
  addDaysStr,
  daysBetween,
  logAudit,
  makeOrderNo,
  rowToRecord,
  todayStr,
  uid,
} from './_lib/helpers';
import {
  ensureSchema,
  getItemsWithStock,
  getSingleItemWithStock,
  getSiteConfig,
  nextItemCode,
  setSettingsBatch,
  type EnvBindings,
} from './_lib/schema';

const app = new Hono<{ Bindings: EnvBindings }>().basePath('/api');

// Ensure D1 binding exists & schema is initialized
app.use('*', async (c, next) => {
  if (!c.env?.DB) {
    return c.json(
      {
        error: '尚未绑定 Cloudflare D1 数据库（绑定名需为 DB），请在 Cloudflare Pages 控制台完成绑定。',
        code: 'DB_NOT_BOUND',
      },
      503
    );
  }
  try {
    await ensureSchema(c.env.DB);
  } catch (err) {
    return c.json(
      {
        error: '数据库初始化失败: ' + (err instanceof Error ? err.message : String(err)),
        code: 'DB_INIT_ERROR',
      },
      500
    );
  }
  await next();
});

// Admin auth middleware for protected endpoints
app.use('/admin/*', async (c, next) => {
  const path = c.req.path;
  if (
    path === '/api/admin/auth/status' ||
    path === '/api/admin/auth/setup' ||
    path === '/api/admin/auth/login' ||
    path === '/api/admin/auth/logout'
  ) {
    return next();
  }
  const authed = await isRequestAuthenticated(c.req.raw, c.env.DB, c.env);
  if (!authed) {
    return c.json({ error: '管理员登录已失效，请重新登录', code: 'UNAUTHORIZED' }, 401);
  }
  return next();
});

// ==================== HEALTH & PUBLIC ====================

app.get('/health', async (c) => {
  return c.json({ ok: true, today: todayStr(), timestamp: Date.now() });
});

app.get('/public/bootstrap', async (c) => {
  const [{ config }, items] = await Promise.all([
    getSiteConfig(c.env.DB, c.env),
    getItemsWithStock(c.env.DB, false),
  ]);
  return c.json({ config, items });
});

app.get('/public/item/:code', async (c) => {
  const code = c.req.param('code');
  const item = await getSingleItemWithStock(c.env.DB, code);
  if (!item || item.status !== 'active') {
    return c.json({ error: '未找到该物品或物品已停用' }, 404);
  }
  return c.json({ item });
});

interface BorrowInputItem {
  itemId: string;
  qty: number;
}

interface BorrowPayload {
  unit?: string;
  borrower?: string;
  stuClass?: string;
  phone?: string;
  purpose?: string;
  borrowDate?: string;
  dueDate?: string;
  note?: string;
  items?: BorrowInputItem[];
}

async function processBorrowRequest(
  db: D1Database,
  env: EnvBindings,
  payload: BorrowPayload,
  source: 'qr' | 'admin'
): Promise<{ status: number; body: Record<string, unknown> }> {
  const { config } = await getSiteConfig(db, env);

  const unit = String(payload.unit ?? '').trim();
  const borrower = String(payload.borrower ?? '').trim();
  const stuClass = String(payload.stuClass ?? '').trim();
  const phone = String(payload.phone ?? '').trim();
  const purpose = String(payload.purpose ?? '').trim();
  const borrowDate = String(payload.borrowDate ?? '').trim() || todayStr();
  const dueDate = String(payload.dueDate ?? '').trim();
  const note = String(payload.note ?? '').trim();
  const rawItems = Array.isArray(payload.items) ? payload.items : [];

  if (!unit) return { status: 400, body: { error: '请填写借出单位（如个人、学院、社团）' } };
  if (!borrower) return { status: 400, body: { error: '请填写借用人姓名' } };
  if (config.requireClass && !stuClass) {
    return { status: 400, body: { error: '请填写班级或部门信息' } };
  }
  if (!phone) return { status: 400, body: { error: '请填写联系电话' } };
  const phoneDigits = (phone.match(/\d/g) || []).length;
  if (phoneDigits < 6) {
    return { status: 400, body: { error: '联系电话至少需要包含 6 位数字' } };
  }
  if (!purpose) return { status: 400, body: { error: '请填写使用途径或借用事由' } };
  if (dueDate && dueDate < borrowDate) {
    return { status: 400, body: { error: '预计归还日期不能早于借出日期' } };
  }
  if (rawItems.length === 0) {
    return { status: 400, body: { error: '请至少选择一件要借用的物品' } };
  }

  // Merge duplicate itemIds cleanly
  const merged = new Map<string, number>();
  for (const entry of rawItems) {
    const id = String(entry.itemId ?? '').trim();
    const qty = parseInt(String(entry.qty ?? 0), 10);
    if (!id || !Number.isFinite(qty) || qty < 1) {
      return { status: 400, body: { error: '物品借用数量必须为正整数' } };
    }
    merged.set(id, (merged.get(id) ?? 0) + qty);
  }

  // Verify live inventory for all requested items
  const allItems = await getItemsWithStock(db, false);
  const itemMap = new Map(allItems.map((it) => [it.id, it]));

  for (const [itemId, qty] of merged.entries()) {
    const item = itemMap.get(itemId);
    if (!item) {
      return { status: 404, body: { error: '所选物品不存在或已停用，请刷新页面后重试' } };
    }
    if (qty > item.availableQty) {
      return {
        status: 409,
        body: {
          error: `「${item.name}」当前仅剩 ${item.availableQty} ${item.unitLabel}可借，无法借出 ${qty} ${item.unitLabel}`,
        },
      };
    }
  }

  const orderNo = makeOrderNo();
  const now = Date.now();
  const initialStatus = source === 'admin' ? 'borrowed' : config.requireApproval ? 'pending' : 'borrowed';

  const createdRecords: BorrowRecord[] = [];
  const stmts: D1PreparedStatement[] = [];
  const summaryParts: string[] = [];

  for (const [itemId, qty] of merged.entries()) {
    const item = itemMap.get(itemId)!;
    const recId = uid('rec');
    stmts.push(
      db
        .prepare(
          `INSERT INTO records (
            id, order_no, item_id, item_name, item_code, unit, borrower, stu_class,
            phone, purpose, qty, returned_qty, borrow_date, due_date, returned_at,
            status, return_condition, return_note, reject_reason, note, source, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, '', ?, '', '', '', ?, ?, ?, ?)`
        )
        .bind(
          recId,
          orderNo,
          item.id,
          item.name,
          item.code,
          unit,
          borrower,
          stuClass,
          phone,
          purpose,
          qty,
          borrowDate,
          dueDate,
          initialStatus,
          note,
          source,
          now,
          now
        )
    );
    summaryParts.push(`${item.name}×${qty}`);
    createdRecords.push({
      id: recId,
      orderNo,
      itemId: item.id,
      itemName: item.name,
      itemCode: item.code,
      unitLabel: item.unitLabel,
      unit,
      borrower,
      stuClass,
      phone,
      purpose,
      qty,
      returnedQty: 0,
      borrowDate,
      dueDate,
      returnedAt: '',
      status: initialStatus,
      returnCondition: '',
      returnNote: '',
      rejectReason: '',
      note,
      source,
      createdAt: now,
      updatedAt: now,
    });
  }

  const actor = source === 'admin' ? '管理员' : `扫码·${borrower}`;
  const actionSummary = `${borrower}（${unit}）${initialStatus === 'pending' ? '提交借用申请' : '借出'} ${summaryParts.join('、')} [${orderNo}]`;
  stmts.push(
    db
      .prepare(
        `INSERT INTO audit_logs (id, action, actor, target_type, target_id, summary, created_at)
         VALUES (?, ?, ?, 'record', ?, ?, ?)`
      )
      .bind(uid('log'), 'borrow_create', actor, orderNo, actionSummary, now)
  );

  await db.batch(stmts);

  return {
    status: 201,
    body: {
      orderNo,
      status: initialStatus,
      records: createdRecords,
    },
  };
}

app.post('/public/borrow', async (c) => {
  const payload = (await c.req.json().catch(() => ({}))) as BorrowPayload;
  const result = await processBorrowRequest(c.env.DB, c.env, payload, 'qr');
  return c.json(result.body, result.status as 201 | 400 | 404 | 409);
});

app.post('/public/lookup', async (c) => {
  const body = (await c.req.json().catch(() => ({}))) as { phone?: string; orderNo?: string };
  const phone = String(body.phone ?? '').trim();
  const orderNo = String(body.orderNo ?? '').trim().toUpperCase();

  if (!phone && !orderNo) {
    return c.json({ error: '请输入借用时的手机号或借出单号' }, 400);
  }

  let sql = `
    SELECT r.*, i.unit_label
    FROM records r
    LEFT JOIN items i ON i.id = r.item_id
    WHERE `;
  const binds: string[] = [];

  if (orderNo) {
    sql += 'UPPER(r.order_no) = ?';
    binds.push(orderNo);
  } else {
    if ((phone.match(/\d/g) || []).length < 6) {
      return c.json({ error: '请输入完整的联系电话进行查询' }, 400);
    }
    sql += 'r.phone = ?';
    binds.push(phone);
  }

  sql += ' ORDER BY r.created_at DESC LIMIT 80';

  const { results } = await c.env.DB.prepare(sql).bind(...binds).all();
  const records = results.map((r) => rowToRecord(r as Record<string, unknown>));
  return c.json({ records });
});

app.post('/public/return-request', async (c) => {
  const body = (await c.req.json().catch(() => ({}))) as {
    recordId?: string;
    phone?: string;
    orderNo?: string;
    returnQty?: number;
    condition?: ReturnCondition;
    note?: string;
  };

  const recordId = String(body.recordId ?? '').trim();
  const phone = String(body.phone ?? '').trim();
  const orderNo = String(body.orderNo ?? '').trim().toUpperCase();
  const condition = (String(body.condition ?? 'good') || 'good') as ReturnCondition;
  const note = String(body.note ?? '').trim();

  if (!recordId) return c.json({ error: '缺少借还记录 ID' }, 400);
  if (!phone && !orderNo) return c.json({ error: '需要提供手机号或单号进行身份校验' }, 400);

  const row = await c.env.DB.prepare('SELECT * FROM records WHERE id = ?').bind(recordId).first();
  if (!row) return c.json({ error: '未找到对应的借用记录' }, 404);

  const record = rowToRecord(row as Record<string, unknown>);
  const phoneOk = phone && record.phone === phone;
  const orderOk = orderNo && record.orderNo.toUpperCase() === orderNo;
  if (!phoneOk && !orderOk) {
    return c.json({ error: '身份校验不通过，请确认手机号或单号是否正确' }, 403);
  }

  if (record.status !== 'borrowed') {
    return c.json({ error: '当前记录状态无法发起归还' }, 400);
  }

  const remaining = Math.max(0, record.qty - record.returnedQty);
  if (remaining <= 0) {
    return c.json({ error: '该物品已全部归还' }, 400);
  }

  const { config } = await getSiteConfig(c.env.DB, c.env);
  const now = Date.now();

  if (config.requireReturnVerify) {
    await c.env.DB.prepare(
      `UPDATE records
       SET status = 'return_pending', return_condition = ?, return_note = ?, updated_at = ?
       WHERE id = ?`
    )
      .bind(condition, note, now, record.id)
      .run();

    await logAudit(
      c.env.DB,
      'return_request',
      `扫码·${record.borrower}`,
      'record',
      record.id,
      `${record.borrower} 发起归还「${record.itemName}」（待管理员验收）`
    );

    const updated = await c.env.DB.prepare('SELECT * FROM records WHERE id = ?').bind(record.id).first();
    return c.json({
      record: rowToRecord(updated as Record<string, unknown>),
      message: '已提交归还申请，请将物品交还管理员验收确认',
    });
  } else {
    const qtyToReturn = Math.min(remaining, Math.max(1, parseInt(String(body.returnQty ?? remaining), 10) || remaining));
    const newReturnedQty = record.returnedQty + qtyToReturn;
    const isComplete = newReturnedQty >= record.qty;
    const newStatus = isComplete ? 'returned' : 'borrowed';
    const returnedAt = todayStr();

    await c.env.DB.prepare(
      `UPDATE records
       SET returned_qty = ?, status = ?, returned_at = ?, return_condition = ?, return_note = ?, updated_at = ?
       WHERE id = ?`
    )
      .bind(newReturnedQty, newStatus, returnedAt, condition, note, now, record.id)
      .run();

    await logAudit(
      c.env.DB,
      'return_confirm',
      `扫码·${record.borrower}`,
      'record',
      record.id,
      `${record.borrower} 自助归还「${record.itemName}」×${qtyToReturn}`
    );

    const updated = await c.env.DB.prepare('SELECT * FROM records WHERE id = ?').bind(record.id).first();
    return c.json({
      record: rowToRecord(updated as Record<string, unknown>),
      message: isComplete ? '归还登记成功，库存已恢复' : `已归还 ${qtyToReturn} 件，剩余 ${record.qty - newReturnedQty} 件待还`,
    });
  }
});

app.post('/public/renew', async (c) => {
  const body = (await c.req.json().catch(() => ({}))) as {
    recordId?: string;
    phone?: string;
    orderNo?: string;
    newDueDate?: string;
    reason?: string;
  };

  const recordId = String(body.recordId ?? '').trim();
  const phone = String(body.phone ?? '').trim();
  const orderNo = String(body.orderNo ?? '').trim().toUpperCase();
  const newDueDate = String(body.newDueDate ?? '').trim();
  const reason = String(body.reason ?? '').trim();

  if (!recordId || !newDueDate) {
    return c.json({ error: '请选择新的预计归还日期' }, 400);
  }

  const row = await c.env.DB.prepare('SELECT * FROM records WHERE id = ?').bind(recordId).first();
  if (!row) return c.json({ error: '未找到记录' }, 404);
  const record = rowToRecord(row as Record<string, unknown>);

  const phoneOk = phone && record.phone === phone;
  const orderOk = orderNo && record.orderNo.toUpperCase() === orderNo;
  if (!phoneOk && !orderOk) {
    return c.json({ error: '身份校验不通过' }, 403);
  }
  if (record.status !== 'borrowed') {
    return c.json({ error: '仅借出中的物品可以申请续借' }, 400);
  }

  const today = todayStr();
  const minDate = record.dueDate && record.dueDate > today ? record.dueDate : today;
  if (newDueDate <= minDate) {
    return c.json({ error: `续借日期需晚于 ${minDate}` }, 400);
  }
  const maxDate = addDaysStr(today, 90);
  if (newDueDate > maxDate) {
    return c.json({ error: '单次续借最长不超过 90 天' }, 400);
  }

  const updatedNote = reason
    ? (record.note ? `${record.note}；` : '') + `续借至${newDueDate}(${reason})`
    : record.note;

  await c.env.DB.prepare('UPDATE records SET due_date = ?, note = ?, updated_at = ? WHERE id = ?')
    .bind(newDueDate, updatedNote, Date.now(), record.id)
    .run();

  await logAudit(
    c.env.DB,
    'renew',
    `扫码·${record.borrower}`,
    'record',
    record.id,
    `${record.borrower} 续借「${record.itemName}」，应还日变更为 ${newDueDate}`
  );

  const updated = await c.env.DB.prepare('SELECT * FROM records WHERE id = ?').bind(record.id).first();
  return c.json({ record: rowToRecord(updated as Record<string, unknown>) });
});

// ==================== ADMIN AUTH ====================

app.get('/admin/auth/status', async (c) => {
  const { config } = await getSiteConfig(c.env.DB, c.env);
  const authenticated = await isRequestAuthenticated(c.req.raw, c.env.DB, c.env);
  return c.json({
    authenticated,
    initialized: config.isInitialized,
    envPasswordMode: Boolean(c.env.ADMIN_PASSWORD?.trim()),
    config,
  });
});

app.post('/admin/auth/setup', async (c) => {
  const { config } = await getSiteConfig(c.env.DB, c.env);
  if (config.isInitialized) {
    return c.json({ error: '系统已初始化，请直接登录管理员账号' }, 400);
  }

  const body = (await c.req.json().catch(() => ({}))) as {
    password?: string;
    siteName?: string;
    orgName?: string;
    seedDemo?: boolean;
  };
  const password = String(body.password ?? '');
  if (password.length < 6) {
    return c.json({ error: '管理员密码长度不能少于 6 位' }, 400);
  }

  const hash = await hashPassword(password);
  const updates: Record<string, string> = {
    admin_password_hash: hash,
  };
  if (body.siteName?.trim()) updates.site_name = body.siteName.trim();
  if (body.orgName?.trim()) updates.org_name = body.orgName.trim();

  await setSettingsBatch(c.env.DB, updates);

  let seededCount = 0;
  if (body.seedDemo) {
    seededCount = await seedDemoItems(c.env.DB);
  }

  await logAudit(
    c.env.DB,
    'settings_update',
    '管理员',
    'system',
    'setup',
    `完成系统初始化设置${seededCount ? `，并导入 ${seededCount} 种示例物资` : ''}`
  );

  const secret = await getSessionSecret(c.env.DB, c.env);
  const token = await createSessionToken(secret);
  const isHttps = new URL(c.req.url).protocol === 'https:';
  c.header('Set-Cookie', buildSessionCookie(token, isHttps));

  return c.json({ ok: true, seededCount });
});

app.post('/admin/auth/login', async (c) => {
  const body = (await c.req.json().catch(() => ({}))) as { password?: string };
  const password = String(body.password ?? '');
  if (!password) {
    return c.json({ error: '请输入管理员密码' }, 400);
  }

  const { config, map } = await getSiteConfig(c.env.DB, c.env);
  if (!config.isInitialized) {
    return c.json({ error: '系统尚未初始化，请先设置管理员密码' }, 400);
  }

  let valid = false;
  if (c.env.ADMIN_PASSWORD?.trim()) {
    valid = password === c.env.ADMIN_PASSWORD.trim();
  } else if (map.admin_password_hash) {
    valid = await verifyPassword(password, map.admin_password_hash);
  }

  if (!valid) {
    return c.json({ error: '管理员密码错误，请重试' }, 401);
  }

  const secret = await getSessionSecret(c.env.DB, c.env);
  const token = await createSessionToken(secret);
  const isHttps = new URL(c.req.url).protocol === 'https:';
  c.header('Set-Cookie', buildSessionCookie(token, isHttps));

  return c.json({ ok: true });
});

app.post('/admin/auth/logout', async (c) => {
  const isHttps = new URL(c.req.url).protocol === 'https:';
  c.header('Set-Cookie', buildClearSessionCookie(isHttps));
  return c.json({ ok: true });
});

app.post('/admin/auth/password', async (c) => {
  if (c.env.ADMIN_PASSWORD?.trim()) {
    return c.json(
      { error: '当前由 Cloudflare 环境变量 ADMIN_PASSWORD 托管密码，请在控制台修改' },
      400
    );
  }

  const body = (await c.req.json().catch(() => ({}))) as {
    currentPassword?: string;
    newPassword?: string;
  };
  const currentPassword = String(body.currentPassword ?? '');
  const newPassword = String(body.newPassword ?? '');

  if (newPassword.length < 6) {
    return c.json({ error: '新密码长度不能少于 6 位' }, 400);
  }

  const { map } = await getSiteConfig(c.env.DB, c.env);
  if (map.admin_password_hash) {
    const ok = await verifyPassword(currentPassword, map.admin_password_hash);
    if (!ok) return c.json({ error: '原密码不正确' }, 400);
  }

  const nextHash = await hashPassword(newPassword);
  await setSettingsBatch(c.env.DB, { admin_password_hash: nextHash });
  await logAudit(c.env.DB, 'settings_update', '管理员', 'system', 'password', '修改了管理员登录密码');

  return c.json({ ok: true });
});

// ==================== ADMIN DASHBOARD ====================

app.get('/admin/dashboard', async (c) => {
  const today = todayStr();
  const [items, recordsRes, logsRes] = await Promise.all([
    getItemsWithStock(c.env.DB, false),
    c.env.DB.prepare(
      `SELECT r.*, i.unit_label
       FROM records r
       LEFT JOIN items i ON i.id = r.item_id
       ORDER BY r.created_at DESC`
    ).all(),
    c.env.DB.prepare('SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT 20').all(),
  ]);

  const records = recordsRes.results.map((r) => rowToRecord(r as Record<string, unknown>));

  let totalUnits = 0;
  let availableUnits = 0;
  let borrowedUnits = 0;
  const catMap = new Map<string, { total: number; available: number; borrowed: number }>();

  for (const it of items) {
    totalUnits += it.totalQty;
    availableUnits += it.availableQty;
    borrowedUnits += it.borrowedQty;
    const prev = catMap.get(it.category) ?? { total: 0, available: 0, borrowed: 0 };
    prev.total += it.totalQty;
    prev.available += it.availableQty;
    prev.borrowed += it.borrowedQty;
    catMap.set(it.category, prev);
  }

  const overdueRecords: BorrowRecord[] = [];
  const dueSoonRecords: BorrowRecord[] = [];
  const pendingRecords: BorrowRecord[] = [];
  const returnPendingRecords: BorrowRecord[] = [];
  let activeOrders = 0;

  // 14-day trend map
  const trendMap = new Map<string, { borrowed: number; returned: number }>();
  const trendDays: string[] = [];
  for (let i = 13; i >= 0; i--) {
    const d = addDaysStr(today, -i);
    trendDays.push(d);
    trendMap.set(d, { borrowed: 0, returned: 0 });
  }

  // Top borrowed items
  const topMap = new Map<string, { itemId: string; itemName: string; borrowCount: number; totalQtyBorrowed: number }>();

  for (const r of records) {
    if (r.status === 'pending') {
      pendingRecords.push(r);
    } else if (r.status === 'return_pending') {
      returnPendingRecords.push(r);
      activeOrders++;
    } else if (r.status === 'borrowed') {
      activeOrders++;
      if (r.dueDate) {
        const diff = daysBetween(today, r.dueDate);
        if (diff < 0) overdueRecords.push(r);
        else if (diff <= 3) dueSoonRecords.push(r);
      }
    }

    if (r.status !== 'rejected') {
      const tdBorrow = trendMap.get(r.borrowDate);
      if (tdBorrow) tdBorrow.borrowed += r.qty;
      if (r.returnedAt) {
        const tdRet = trendMap.get(r.returnedAt);
        if (tdRet) tdRet.returned += r.returnedQty || r.qty;
      }

      const prevTop = topMap.get(r.itemId) ?? {
        itemId: r.itemId,
        itemName: r.itemName,
        borrowCount: 0,
        totalQtyBorrowed: 0,
      };
      prevTop.borrowCount += 1;
      prevTop.totalQtyBorrowed += r.qty;
      topMap.set(r.itemId, prevTop);
    }
  }

  const data: DashboardData = {
    stats: {
      itemKinds: items.length,
      totalUnits,
      availableUnits,
      borrowedUnits,
      activeOrders,
      overdueCount: overdueRecords.length,
      dueSoonCount: dueSoonRecords.length,
      pendingApprovalCount: pendingRecords.length,
      returnPendingCount: returnPendingRecords.length,
    },
    overdueRecords: overdueRecords.slice(0, 20),
    dueSoonRecords: dueSoonRecords.slice(0, 20),
    pendingRecords: pendingRecords.slice(0, 20),
    returnPendingRecords: returnPendingRecords.slice(0, 20),
    recentRecords: records.slice(0, 10),
    trend14Days: trendDays.map((date) => ({
      date,
      label: date.slice(5),
      borrowed: trendMap.get(date)?.borrowed ?? 0,
      returned: trendMap.get(date)?.returned ?? 0,
    })),
    categoryStats: Array.from(catMap.entries())
      .map(([category, v]) => ({ category, ...v }))
      .sort((a, b) => b.total - a.total),
    topItems: Array.from(topMap.values())
      .sort((a, b) => b.totalQtyBorrowed - a.totalQtyBorrowed)
      .slice(0, 6),
    recentLogs: logsRes.results.map((l) => ({
      id: String(l.id),
      action: String(l.action),
      actor: String(l.actor),
      targetType: String(l.target_type),
      targetId: String(l.target_id),
      summary: String(l.summary),
      createdAt: Number(l.created_at),
    })),
  };

  return c.json(data);
});

// ==================== ADMIN ITEMS ====================

app.get('/admin/items', async (c) => {
  const items = await getItemsWithStock(c.env.DB, true);
  return c.json({ items });
});

app.post('/admin/items/seed-demo', async (c) => {
  const count = await seedDemoItems(c.env.DB);
  if (count > 0) {
    await logAudit(c.env.DB, 'item_create', '管理员', 'item', 'demo', `批量导入 ${count} 种示例物资`);
  }
  const items = await getItemsWithStock(c.env.DB, true);
  return c.json({ seededCount: count, items });
});

app.post('/admin/items', async (c) => {
  const body = (await c.req.json().catch(() => ({}))) as {
    code?: string;
    name?: string;
    category?: string;
    spec?: string;
    totalQty?: number;
    damagedQty?: number;
    location?: string;
    unitLabel?: string;
    note?: string;
  };

  const name = String(body.name ?? '').trim();
  const totalQty = parseInt(String(body.totalQty ?? 1), 10);
  const damagedQty = Math.max(0, parseInt(String(body.damagedQty ?? 0), 10) || 0);
  const category = String(body.category ?? '').trim() || '其他';
  const spec = String(body.spec ?? '').trim();
  const location = String(body.location ?? '').trim();
  const unitLabel = String(body.unitLabel ?? '').trim() || '件';
  const note = String(body.note ?? '').trim();
  let code = String(body.code ?? '').trim().toUpperCase();

  if (!name) return c.json({ error: '物品名称不能为空' }, 400);
  if (!Number.isFinite(totalQty) || totalQty < 1) {
    return c.json({ error: '物品总数必须为正整数' }, 400);
  }
  if (damagedQty > totalQty) {
    return c.json({ error: '维修/损毁数量不能大于物品总数' }, 400);
  }

  if (!code) {
    code = await nextItemCode(c.env.DB);
  } else {
    const dup = await c.env.DB.prepare('SELECT id FROM items WHERE UPPER(code) = UPPER(?)')
      .bind(code)
      .first();
    if (dup) {
      return c.json({ error: `资产编号「${code}」已存在，请更换` }, 409);
    }
  }

  const id = uid('itm');
  const now = Date.now();
  await c.env.DB.prepare(
    `INSERT INTO items (id, code, name, category, spec, total_qty, damaged_qty, location, unit_label, status, note, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, ?)`
  )
    .bind(id, code, name, category, spec, totalQty, damagedQty, location, unitLabel, note, now, now)
    .run();

  await logAudit(
    c.env.DB,
    'item_create',
    '管理员',
    'item',
    id,
    `新增物资「${name}」（${code}，总数 ${totalQty} ${unitLabel}）`
  );

  const item = await getSingleItemWithStock(c.env.DB, id);
  return c.json({ item }, 201);
});

app.put('/admin/items/:id', async (c) => {
  const id = c.req.param('id');
  const existing = await getSingleItemWithStock(c.env.DB, id);
  if (!existing) return c.json({ error: '未找到该物品' }, 404);

  const body = (await c.req.json().catch(() => ({}))) as {
    code?: string;
    name?: string;
    category?: string;
    spec?: string;
    totalQty?: number;
    damagedQty?: number;
    location?: string;
    unitLabel?: string;
    status?: 'active' | 'archived';
    note?: string;
  };

  const name = body.name !== undefined ? String(body.name).trim() : existing.name;
  const code = body.code !== undefined ? String(body.code).trim().toUpperCase() : existing.code;
  const category = body.category !== undefined ? String(body.category).trim() || '其他' : existing.category;
  const spec = body.spec !== undefined ? String(body.spec).trim() : existing.spec;
  const totalQty =
    body.totalQty !== undefined ? parseInt(String(body.totalQty), 10) : existing.totalQty;
  const damagedQty =
    body.damagedQty !== undefined
      ? Math.max(0, parseInt(String(body.damagedQty), 10) || 0)
      : existing.damagedQty;
  const location = body.location !== undefined ? String(body.location).trim() : existing.location;
  const unitLabel =
    body.unitLabel !== undefined ? String(body.unitLabel).trim() || '件' : existing.unitLabel;
  const status = body.status === 'archived' ? 'archived' : body.status === 'active' ? 'active' : existing.status;
  const note = body.note !== undefined ? String(body.note).trim() : existing.note;

  if (!name || !code) return c.json({ error: '名称和编号不能为空' }, 400);
  if (!Number.isFinite(totalQty) || totalQty < 1) {
    return c.json({ error: '物品总数必须为正整数' }, 400);
  }
  const activeUsed = existing.borrowedQty + existing.reservedQty;
  if (totalQty - damagedQty < activeUsed) {
    return c.json(
      {
        error: `当前已有 ${activeUsed} ${unitLabel}正在借出或待审批，可用基数（总数−损毁数）不能小于 ${activeUsed}`,
      },
      400
    );
  }

  if (code.toUpperCase() !== existing.code.toUpperCase()) {
    const dup = await c.env.DB.prepare(
      'SELECT id FROM items WHERE UPPER(code) = UPPER(?) AND id != ?'
    )
      .bind(code, id)
      .first();
    if (dup) return c.json({ error: `资产编号「${code}」已被其他物品使用` }, 409);
  }

  await c.env.DB.prepare(
    `UPDATE items
     SET code = ?, name = ?, category = ?, spec = ?, total_qty = ?, damaged_qty = ?,
         location = ?, unit_label = ?, status = ?, note = ?, updated_at = ?
     WHERE id = ?`
  )
    .bind(code, name, category, spec, totalQty, damagedQty, location, unitLabel, status, note, Date.now(), id)
    .run();

  await logAudit(
    c.env.DB,
    'item_update',
    '管理员',
    'item',
    id,
    `更新物资「${name}」（总数 ${totalQty}，损毁/维护 ${damagedQty}，状态 ${status === 'active' ? '启用' : '停用'}）`
  );

  const updated = await getSingleItemWithStock(c.env.DB, id);
  return c.json({ item: updated });
});

app.delete('/admin/items/:id', async (c) => {
  const id = c.req.param('id');
  const existing = await getSingleItemWithStock(c.env.DB, id);
  if (!existing) return c.json({ error: '未找到该物品' }, 404);

  if (existing.borrowedQty > 0 || existing.reservedQty > 0) {
    return c.json(
      { error: '该物品当前仍有借出中或待审批记录，无法删除（可先设为停用）' },
      400
    );
  }

  await c.env.DB.prepare('DELETE FROM items WHERE id = ?').bind(id).run();
  await logAudit(c.env.DB, 'item_delete', '管理员', 'item', id, `删除物资「${existing.name}」（${existing.code}）`);
  return c.json({ ok: true });
});

// ==================== ADMIN RECORDS ====================

app.get('/admin/records', async (c) => {
  const status = c.req.query('status') || '';
  const q = (c.req.query('q') || '').trim().toLowerCase();
  const itemId = c.req.query('itemId') || '';
  const today = todayStr();

  let sql = `
    SELECT r.*, i.unit_label
    FROM records r
    LEFT JOIN items i ON i.id = r.item_id
    WHERE 1=1
  `;
  const binds: (string | number)[] = [];

  if (itemId) {
    sql += ' AND r.item_id = ?';
    binds.push(itemId);
  }
  if (status === 'overdue') {
    sql += ` AND r.status IN ('borrowed', 'return_pending') AND r.due_date != '' AND r.due_date < ?`;
    binds.push(today);
  } else if (status && status !== 'all') {
    sql += ' AND r.status = ?';
    binds.push(status);
  }

  sql += ' ORDER BY r.created_at DESC';

  const { results } = await c.env.DB.prepare(sql).bind(...binds).all();
  let records = results.map((r) => rowToRecord(r as Record<string, unknown>));

  if (q) {
    records = records.filter((r) =>
      [r.orderNo, r.itemName, r.itemCode, r.borrower, r.unit, r.stuClass, r.phone, r.purpose, r.note]
        .some((v) => String(v || '').toLowerCase().includes(q))
    );
  }

  return c.json({ records, total: records.length });
});

app.post('/admin/records', async (c) => {
  const payload = (await c.req.json().catch(() => ({}))) as BorrowPayload;
  const result = await processBorrowRequest(c.env.DB, c.env, payload, 'admin');
  return c.json(result.body, result.status as 201 | 400 | 404 | 409);
});

app.post('/admin/records/:id/approve', async (c) => {
  const id = c.req.param('id');
  const row = await c.env.DB.prepare('SELECT * FROM records WHERE id = ?').bind(id).first();
  if (!row) return c.json({ error: '未找到记录' }, 404);
  const record = rowToRecord(row as Record<string, unknown>);
  if (record.status !== 'pending') {
    return c.json({ error: '该记录不是待审批状态' }, 400);
  }

  await c.env.DB.prepare(`UPDATE records SET status = 'borrowed', updated_at = ? WHERE id = ?`)
    .bind(Date.now(), id)
    .run();

  await logAudit(
    c.env.DB,
    'borrow_approve',
    '管理员',
    'record',
    id,
    `审批通过 ${record.borrower} 借用「${record.itemName}」×${record.qty} [${record.orderNo}]`
  );

  const updated = await c.env.DB.prepare('SELECT * FROM records WHERE id = ?').bind(id).first();
  return c.json({ record: rowToRecord(updated as Record<string, unknown>) });
});

app.post('/admin/records/:id/reject', async (c) => {
  const id = c.req.param('id');
  const body = (await c.req.json().catch(() => ({}))) as { reason?: string };
  const reason = String(body.reason ?? '').trim();

  const row = await c.env.DB.prepare('SELECT * FROM records WHERE id = ?').bind(id).first();
  if (!row) return c.json({ error: '未找到记录' }, 404);
  const record = rowToRecord(row as Record<string, unknown>);
  if (record.status !== 'pending') {
    return c.json({ error: '该记录不是待审批状态' }, 400);
  }

  await c.env.DB.prepare(
    `UPDATE records SET status = 'rejected', reject_reason = ?, updated_at = ? WHERE id = ?`
  )
    .bind(reason, Date.now(), id)
    .run();

  await logAudit(
    c.env.DB,
    'borrow_reject',
    '管理员',
    'record',
    id,
    `驳回 ${record.borrower} 借用「${record.itemName}」${reason ? `（原因：${reason}）` : ''}`
  );

  const updated = await c.env.DB.prepare('SELECT * FROM records WHERE id = ?').bind(id).first();
  return c.json({ record: rowToRecord(updated as Record<string, unknown>) });
});

app.post('/admin/records/:id/return', async (c) => {
  const id = c.req.param('id');
  const body = (await c.req.json().catch(() => ({}))) as {
    returnQty?: number;
    condition?: ReturnCondition;
    returnNote?: string;
    addToDamaged?: boolean;
  };

  const row = await c.env.DB.prepare('SELECT * FROM records WHERE id = ?').bind(id).first();
  if (!row) return c.json({ error: '未找到记录' }, 404);
  const record = rowToRecord(row as Record<string, unknown>);

  if (record.status !== 'borrowed' && record.status !== 'return_pending') {
    return c.json({ error: '该记录当前不可执行归还操作' }, 400);
  }

  const remaining = Math.max(0, record.qty - record.returnedQty);
  if (remaining <= 0) {
    return c.json({ error: '该记录已全部归还' }, 400);
  }

  const reqQty = body.returnQty !== undefined ? parseInt(String(body.returnQty), 10) : remaining;
  if (!Number.isFinite(reqQty) || reqQty < 1 || reqQty > remaining) {
    return c.json({ error: `归还数量需在 1 ~ ${remaining} 之间` }, 400);
  }

  const condition = (body.condition ?? record.returnCondition ?? 'good') as ReturnCondition;
  const returnNote =
    body.returnNote !== undefined ? String(body.returnNote).trim() : record.returnNote;
  const newReturnedQty = record.returnedQty + reqQty;
  const isComplete = newReturnedQty >= record.qty;
  const newStatus = isComplete ? 'returned' : 'borrowed';
  const returnedAt = todayStr();
  const now = Date.now();

  const stmts: D1PreparedStatement[] = [
    c.env.DB.prepare(
      `UPDATE records
       SET returned_qty = ?, status = ?, returned_at = ?, return_condition = ?, return_note = ?, updated_at = ?
       WHERE id = ?`
    ).bind(newReturnedQty, newStatus, returnedAt, condition, returnNote, now, id),
  ];

  // Optionally mark returned damaged/lost items as damaged in inventory
  if (body.addToDamaged && (condition === 'damaged' || condition === 'lost')) {
    stmts.push(
      c.env.DB.prepare(
        `UPDATE items
         SET damaged_qty = MIN(total_qty, damaged_qty + ?), updated_at = ?
         WHERE id = ?`
      ).bind(reqQty, now, record.itemId)
    );
  }

  const condLabel =
    condition === 'damaged'
      ? '损坏'
      : condition === 'lost'
        ? '遗失'
        : condition === 'minor_wear'
          ? '轻微磨损'
          : '完好';

  stmts.push(
    c.env.DB.prepare(
      `INSERT INTO audit_logs (id, action, actor, target_type, target_id, summary, created_at)
       VALUES (?, 'return_confirm', '管理员', 'record', ?, ?, ?)`
    ).bind(
      uid('log'),
      id,
      `确认 ${record.borrower} 归还「${record.itemName}」×${reqQty}（${isComplete ? '已还清' : `剩余${record.qty - newReturnedQty}`}，验收：${condLabel}）`,
      now
    )
  );

  await c.env.DB.batch(stmts);

  const updated = await c.env.DB.prepare('SELECT * FROM records WHERE id = ?').bind(id).first();
  return c.json({ record: rowToRecord(updated as Record<string, unknown>) });
});

app.post('/admin/records/:id/renew', async (c) => {
  const id = c.req.param('id');
  const body = (await c.req.json().catch(() => ({}))) as { dueDate?: string; note?: string };
  const dueDate = String(body.dueDate ?? '').trim();
  if (!dueDate) return c.json({ error: '请选择新的应还日期' }, 400);

  const row = await c.env.DB.prepare('SELECT * FROM records WHERE id = ?').bind(id).first();
  if (!row) return c.json({ error: '未找到记录' }, 404);
  const record = rowToRecord(row as Record<string, unknown>);

  const note = body.note !== undefined ? String(body.note).trim() : record.note;
  await c.env.DB.prepare('UPDATE records SET due_date = ?, note = ?, updated_at = ? WHERE id = ?')
    .bind(dueDate, note, Date.now(), id)
    .run();

  await logAudit(
    c.env.DB,
    'renew',
    '管理员',
    'record',
    id,
    `将 ${record.borrower}「${record.itemName}」的应还日期调整为 ${dueDate}`
  );

  const updated = await c.env.DB.prepare('SELECT * FROM records WHERE id = ?').bind(id).first();
  return c.json({ record: rowToRecord(updated as Record<string, unknown>) });
});

app.delete('/admin/records/:id', async (c) => {
  const id = c.req.param('id');
  const row = await c.env.DB.prepare('SELECT * FROM records WHERE id = ?').bind(id).first();
  if (!row) return c.json({ error: '未找到记录' }, 404);
  const record = rowToRecord(row as Record<string, unknown>);

  await c.env.DB.prepare('DELETE FROM records WHERE id = ?').bind(id).run();
  await logAudit(
    c.env.DB,
    'record_delete',
    '管理员',
    'record',
    id,
    `删除借还记录：${record.borrower}「${record.itemName}」×${record.qty} [${record.orderNo}]`
  );
  return c.json({ ok: true });
});

// ==================== LOGS, SETTINGS, IMPORT / EXPORT ====================

app.get('/admin/logs', async (c) => {
  const limit = Math.min(200, Math.max(10, parseInt(c.req.query('limit') || '100', 10) || 100));
  const { results } = await c.env.DB.prepare(
    'SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT ?'
  )
    .bind(limit)
    .all();

  const logs = results.map((l) => ({
    id: String(l.id),
    action: String(l.action),
    actor: String(l.actor),
    targetType: String(l.target_type),
    targetId: String(l.target_id),
    summary: String(l.summary),
    createdAt: Number(l.created_at),
  }));
  return c.json({ logs });
});

app.get('/admin/settings', async (c) => {
  const { config } = await getSiteConfig(c.env.DB, c.env);
  return c.json({ config });
});

app.put('/admin/settings', async (c) => {
  const body = (await c.req.json().catch(() => ({}))) as {
    siteName?: string;
    orgName?: string;
    siteNotice?: string;
    requireApproval?: boolean;
    requireReturnVerify?: boolean;
    defaultBorrowDays?: number;
    requireClass?: boolean;
    categories?: string[];
    units?: string[];
    purposes?: string[];
  };

  const updates: Record<string, string> = {};
  if (body.siteName !== undefined) updates.site_name = String(body.siteName).trim() || '云借还 · 物资借还登记系统';
  if (body.orgName !== undefined) updates.org_name = String(body.orgName).trim() || '物资管理中心';
  if (body.siteNotice !== undefined) updates.site_notice = String(body.siteNotice).trim();
  if (body.requireApproval !== undefined) updates.require_approval = body.requireApproval ? '1' : '0';
  if (body.requireReturnVerify !== undefined)
    updates.require_return_verify = body.requireReturnVerify ? '1' : '0';
  if (body.requireClass !== undefined) updates.require_class = body.requireClass ? '1' : '0';
  if (body.defaultBorrowDays !== undefined) {
    const days = Math.min(365, Math.max(1, parseInt(String(body.defaultBorrowDays), 10) || 7));
    updates.default_borrow_days = String(days);
  }
  if (Array.isArray(body.categories)) {
    updates.categories = JSON.stringify(body.categories.map((s) => String(s).trim()).filter(Boolean));
  }
  if (Array.isArray(body.units)) {
    updates.units = JSON.stringify(body.units.map((s) => String(s).trim()).filter(Boolean));
  }
  if (Array.isArray(body.purposes)) {
    updates.purposes = JSON.stringify(body.purposes.map((s) => String(s).trim()).filter(Boolean));
  }

  await setSettingsBatch(c.env.DB, updates);
  await logAudit(c.env.DB, 'settings_update', '管理员', 'system', 'config', '更新了系统配置与借还规则');

  const { config } = await getSiteConfig(c.env.DB, c.env);
  return c.json({ config });
});

app.get('/admin/export', async (c) => {
  const [{ config }, items, recordsRes] = await Promise.all([
    getSiteConfig(c.env.DB, c.env),
    getItemsWithStock(c.env.DB, true),
    c.env.DB.prepare('SELECT * FROM records ORDER BY created_at DESC').all(),
  ]);
  const records = recordsRes.results.map((r) => rowToRecord(r as Record<string, unknown>));

  return c.json({
    format: 'borrow-cloud-v2',
    exportedAt: new Date().toISOString(),
    config: {
      siteName: config.siteName,
      orgName: config.orgName,
      categories: config.categories,
      units: config.units,
      purposes: config.purposes,
    },
    items,
    records,
  });
});

app.post('/admin/import', async (c) => {
  const body = (await c.req.json().catch(() => ({}))) as {
    mode?: 'merge' | 'replace';
    data?: {
      items?: Array<Record<string, unknown>>;
      records?: Array<Record<string, unknown>>;
    };
  };

  const mode = body.mode === 'replace' ? 'replace' : 'merge';
  const raw = body.data;
  if (!raw || !Array.isArray(raw.items) || !Array.isArray(raw.records)) {
    return c.json({ error: '备份文件格式不正确，需包含 items 与 records 数组' }, 400);
  }

  const now = Date.now();
  const stmts: D1PreparedStatement[] = [];

  if (mode === 'replace') {
    stmts.push(c.env.DB.prepare('DELETE FROM records'));
    stmts.push(c.env.DB.prepare('DELETE FROM items'));
  }

  // Track existing codes to prevent UNIQUE(code) collisions during merge
  const existingRows =
    mode === 'merge'
      ? (await c.env.DB.prepare('SELECT id, code FROM items').all()).results
      : [];
  const usedCodes = new Set<string>(
    existingRows.map((r) => String(r.code ?? '').toUpperCase())
  );
  const existingCodeById = new Map<string, string>(
    existingRows.map((r) => [String(r.id), String(r.code ?? '')])
  );

  // Track item name/code map for records
  const itemLookup = new Map<string, { name: string; code: string }>();
  let seq = 1;

  for (const it of raw.items) {
    const id = String(it.id ?? uid('itm'));
    const name = String(it.name ?? '').trim();
    if (!name) continue;
    let code = String(it.code ?? existingCodeById.get(id) ?? '').trim().toUpperCase();
    if (!code || (usedCodes.has(code) && existingCodeById.get(id)?.toUpperCase() !== code)) {
      do {
        code = `IMP-${String(seq++).padStart(3, '0')}`;
      } while (usedCodes.has(code));
    }
    usedCodes.add(code);
    // Compatible with both new format (category, totalQty, location) & legacy HTML format (cat, total, loc)
    const category = String(it.category ?? it.cat ?? '其他').trim() || '其他';
    const spec = String(it.spec ?? '').trim();
    const totalQty = Math.max(1, parseInt(String(it.totalQty ?? it.total ?? 1), 10) || 1);
    const damagedQty = Math.max(0, parseInt(String(it.damagedQty ?? 0), 10) || 0);
    const location = String(it.location ?? it.loc ?? '').trim();
    const unitLabel = String(it.unitLabel ?? '件').trim() || '件';
    const status = it.status === 'archived' ? 'archived' : 'active';
    const note = String(it.note ?? '').trim();
    const createdAt = Number(it.createdAt ?? now);

    itemLookup.set(id, { name, code });

    stmts.push(
      c.env.DB.prepare(
        `INSERT INTO items (id, code, name, category, spec, total_qty, damaged_qty, location, unit_label, status, note, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           name = excluded.name,
           category = excluded.category,
           spec = excluded.spec,
           total_qty = excluded.total_qty,
           damaged_qty = excluded.damaged_qty,
           location = excluded.location,
           unit_label = excluded.unit_label,
           status = excluded.status,
           note = excluded.note,
           updated_at = excluded.updated_at`
      ).bind(id, code, name, category, spec, totalQty, damagedQty, location, unitLabel, status, note, createdAt, now)
    );
  }

  let importedRecords = 0;
  for (const r of raw.records) {
    const id = String(r.id ?? uid('rec'));
    const itemId = String(r.itemId ?? '');
    const meta = itemLookup.get(itemId);
    const itemName = String(r.itemName ?? meta?.name ?? '导入物资');
    const itemCode = String(r.itemCode ?? meta?.code ?? '');
    const orderNo = String(r.orderNo ?? `IMP-${id.slice(-6).toUpperCase()}`);
    const unit = String(r.unit ?? '');
    const borrower = String(r.borrower ?? '').trim();
    if (!borrower) continue;
    const stuClass = String(r.stuClass ?? '');
    const phone = String(r.phone ?? '');
    const purpose = String(r.purpose ?? '');
    const qty = Math.max(1, parseInt(String(r.qty ?? 1), 10) || 1);
    const borrowDate = String(r.borrowDate ?? r.date ?? todayStr());
    const dueDate = String(r.dueDate ?? r.due ?? '');
    // Legacy HTML uses `returned` (string date when returned, empty when out)
    const legacyReturned = String(r.returned ?? '');
    const returnedAt = String(r.returnedAt ?? legacyReturned);
    const status = String(r.status ?? (returnedAt ? 'returned' : 'borrowed'));
    const returnedQty =
      r.returnedQty !== undefined
        ? Number(r.returnedQty)
        : status === 'returned'
          ? qty
          : 0;
    const returnCondition = String(r.returnCondition ?? (status === 'returned' ? 'good' : ''));
    const returnNote = String(r.returnNote ?? '');
    const rejectReason = String(r.rejectReason ?? '');
    const note = String(r.note ?? '');
    const source = String(r.source ?? 'import');
    const createdAt = Number(r.createdAt ?? r.at ?? now);

    importedRecords++;
    stmts.push(
      c.env.DB.prepare(
        `INSERT INTO records (
          id, order_no, item_id, item_name, item_code, unit, borrower, stu_class,
          phone, purpose, qty, returned_qty, borrow_date, due_date, returned_at,
          status, return_condition, return_note, reject_reason, note, source, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          returned_qty = excluded.returned_qty,
          returned_at = excluded.returned_at,
          status = excluded.status,
          note = excluded.note,
          updated_at = excluded.updated_at`
      ).bind(
        id,
        orderNo,
        itemId,
        itemName,
        itemCode,
        unit,
        borrower,
        stuClass,
        phone,
        purpose,
        qty,
        returnedQty,
        borrowDate,
        dueDate,
        returnedAt,
        status,
        returnCondition,
        returnNote,
        rejectReason,
        note,
        source,
        createdAt,
        now
      )
    );
  }

  stmts.push(
    c.env.DB.prepare(
      `INSERT INTO audit_logs (id, action, actor, target_type, target_id, summary, created_at)
       VALUES (?, 'import_data', '管理员', 'system', 'import', ?, ?)`
    ).bind(
      uid('log'),
      `以「${mode === 'replace' ? '覆盖' : '合并'}」模式导入 ${itemLookup.size} 种物资与 ${importedRecords} 条记录`,
      now
    )
  );

  // Batch in chunks of 50 to stay well within D1 limits
  for (let i = 0; i < stmts.length; i += 50) {
    await c.env.DB.batch(stmts.slice(i, i + 50));
  }

  return c.json({ ok: true, importedItems: itemLookup.size, importedRecords });
});

export const onRequest = handle(app);
