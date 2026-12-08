import { uid } from './helpers';

export const DEMO_ITEMS = [
  {
    code: 'AST-001',
    name: '志愿者红马甲',
    category: '服装道具',
    spec: '均码 · 反光条透气网布',
    totalQty: 30,
    location: '仓库 A 柜 1 层',
    unitLabel: '件',
    note: '活动结束后请折叠整齐归还',
  },
  {
    code: 'AST-002',
    name: '便携式无线扩音器',
    category: '电子设备',
    spec: '含头戴麦 + 充电线',
    totalQty: 8,
    location: '器材柜 B-02',
    unitLabel: '套',
    note: '归还前请确认配件齐全并关闭电源',
  },
  {
    code: 'AST-003',
    name: '双人无线领夹麦克风',
    category: '电子设备',
    spec: '一拖二 · Type-C / Lightning 转接头',
    totalQty: 5,
    location: '器材柜 B-01',
    unitLabel: '套',
    note: '含充电仓与防风毛衣',
  },
  {
    code: 'AST-004',
    name: '铝合金便携三脚架',
    category: '活动器材',
    spec: '高度 160cm · 配手机/相机云台',
    totalQty: 6,
    location: '仓库 C 区',
    unitLabel: '套',
    note: '含收纳袋',
  },
  {
    code: 'AST-005',
    name: '激光翻页演示笔',
    category: '办公用品',
    spec: 'USB 接收器内置于笔尾',
    totalQty: 10,
    location: '服务台抽屉 2 号',
    unitLabel: '支',
    note: '归还时请确认接收器已插回笔尾',
  },
  {
    code: 'AST-006',
    name: '活动引导手持牌',
    category: '服装道具',
    spec: '亚克力可换卡槽',
    totalQty: 12,
    location: '仓库 A 柜 3 层',
    unitLabel: '个',
    note: '轻拿轻放避免摔裂',
  },
];

export async function seedDemoItems(db: D1Database): Promise<number> {
  const now = Date.now();
  const existing = await db.prepare('SELECT code FROM items').all();
  const existingCodes = new Set(existing.results.map((r) => String(r.code).toUpperCase()));

  const stmts: D1PreparedStatement[] = [];
  for (const item of DEMO_ITEMS) {
    if (existingCodes.has(item.code.toUpperCase())) continue;
    stmts.push(
      db
        .prepare(
          `INSERT INTO items (id, code, name, category, spec, total_qty, damaged_qty, location, unit_label, status, note, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, 'active', ?, ?, ?)`
        )
        .bind(
          uid('itm'),
          item.code,
          item.name,
          item.category,
          item.spec,
          item.totalQty,
          item.location,
          item.unitLabel,
          item.note,
          now,
          now
        )
    );
  }
  if (stmts.length > 0) {
    await db.batch(stmts);
  }
  return stmts.length;
}
