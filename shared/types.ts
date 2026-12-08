export type RecordStatus =
  | 'pending'
  | 'borrowed'
  | 'return_pending'
  | 'returned'
  | 'rejected';

export type ReturnCondition = '' | 'good' | 'minor_wear' | 'damaged' | 'lost';

export interface SiteConfig {
  siteName: string;
  orgName: string;
  siteNotice: string;
  requireApproval: boolean;
  requireReturnVerify: boolean;
  defaultBorrowDays: number;
  requireClass: boolean;
  categories: string[];
  units: string[];
  purposes: string[];
  isInitialized: boolean;
}

export interface Item {
  id: string;
  code: string;
  name: string;
  category: string;
  spec: string;
  totalQty: number;
  damagedQty: number;
  borrowedQty: number;
  reservedQty: number;
  availableQty: number;
  location: string;
  unitLabel: string;
  status: 'active' | 'archived';
  note: string;
  createdAt: number;
  updatedAt: number;
}

export interface BorrowRecord {
  id: string;
  orderNo: string;
  itemId: string;
  itemName: string;
  itemCode: string;
  unitLabel?: string;
  unit: string;
  borrower: string;
  stuClass: string;
  phone: string;
  purpose: string;
  qty: number;
  returnedQty: number;
  borrowDate: string;
  dueDate: string;
  returnedAt: string;
  status: RecordStatus;
  returnCondition: ReturnCondition;
  returnNote: string;
  rejectReason: string;
  note: string;
  source: 'qr' | 'admin' | 'import';
  createdAt: number;
  updatedAt: number;
}

export interface AuditLog {
  id: string;
  action: string;
  actor: string;
  targetType: string;
  targetId: string;
  summary: string;
  createdAt: number;
}

export interface DashboardData {
  stats: {
    itemKinds: number;
    totalUnits: number;
    availableUnits: number;
    borrowedUnits: number;
    activeOrders: number;
    overdueCount: number;
    dueSoonCount: number;
    pendingApprovalCount: number;
    returnPendingCount: number;
  };
  overdueRecords: BorrowRecord[];
  dueSoonRecords: BorrowRecord[];
  pendingRecords: BorrowRecord[];
  returnPendingRecords: BorrowRecord[];
  recentRecords: BorrowRecord[];
  trend14Days: Array<{
    date: string;
    label: string;
    borrowed: number;
    returned: number;
  }>;
  categoryStats: Array<{
    category: string;
    total: number;
    available: number;
    borrowed: number;
  }>;
  topItems: Array<{
    itemId: string;
    itemName: string;
    borrowCount: number;
    totalQtyBorrowed: number;
  }>;
  recentLogs: AuditLog[];
}

export interface PublicBootstrap {
  config: SiteConfig;
  items: Item[];
}
