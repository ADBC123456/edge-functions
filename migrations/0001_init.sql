-- 云借还 · 物资借还登记系统 D1 数据库初始化脚本

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS items (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT '其他',
  spec TEXT NOT NULL DEFAULT '',
  total_qty INTEGER NOT NULL DEFAULT 1,
  damaged_qty INTEGER NOT NULL DEFAULT 0,
  location TEXT NOT NULL DEFAULT '',
  unit_label TEXT NOT NULL DEFAULT '件',
  status TEXT NOT NULL DEFAULT 'active',
  note TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_items_status ON items(status);
CREATE INDEX IF NOT EXISTS idx_items_category ON items(category);

CREATE TABLE IF NOT EXISTS records (
  id TEXT PRIMARY KEY,
  order_no TEXT NOT NULL,
  item_id TEXT NOT NULL,
  item_name TEXT NOT NULL,
  item_code TEXT NOT NULL DEFAULT '',
  unit TEXT NOT NULL DEFAULT '',
  borrower TEXT NOT NULL,
  stu_class TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL,
  purpose TEXT NOT NULL DEFAULT '',
  qty INTEGER NOT NULL,
  returned_qty INTEGER NOT NULL DEFAULT 0,
  borrow_date TEXT NOT NULL,
  due_date TEXT NOT NULL DEFAULT '',
  returned_at TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'borrowed',
  return_condition TEXT NOT NULL DEFAULT '',
  return_note TEXT NOT NULL DEFAULT '',
  reject_reason TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  source TEXT NOT NULL DEFAULT 'qr',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_records_order_no ON records(order_no);
CREATE INDEX IF NOT EXISTS idx_records_item_id ON records(item_id);
CREATE INDEX IF NOT EXISTS idx_records_phone ON records(phone);
CREATE INDEX IF NOT EXISTS idx_records_status ON records(status);
CREATE INDEX IF NOT EXISTS idx_records_created_at ON records(created_at DESC);

CREATE TABLE IF NOT EXISTS audit_logs (
  id TEXT PRIMARY KEY,
  action TEXT NOT NULL,
  actor TEXT NOT NULL,
  target_type TEXT NOT NULL,
  target_id TEXT NOT NULL DEFAULT '',
  summary TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_created_at ON audit_logs(created_at DESC);
