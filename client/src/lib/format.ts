export function formatINR(value: number | string | null | undefined): string {
  const num = Number(value || 0);
  if (!Number.isFinite(num)) return '₹0';
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: num % 1 === 0 ? 0 : 2,
  }).format(num);
}

export function formatNumber(value: number | string | null | undefined, digits = 0): string {
  const num = Number(value || 0);
  if (!Number.isFinite(num)) return '0';
  return new Intl.NumberFormat('en-IN', {
    maximumFractionDigits: digits,
    minimumFractionDigits: digits,
  }).format(num);
}

export function formatDate(value: string | null | undefined): string {
  if (!value) return '-';
  const str = String(value).slice(0, 10);
  const parts = str.split('-');
  if (parts.length !== 3) return str;
  return `${parts[2]}-${parts[1]}-${parts[0]}`;
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function todayISO(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function currentMonthISO(): string {
  return todayISO().slice(0, 7);
}

export const TRIP_STATUS_COLORS: Record<string, string> = {
  planned: 'bg-slate-100 text-slate-700 border-slate-200',
  loading: 'bg-amber-50 text-amber-700 border-amber-200',
  loaded: 'bg-blue-50 text-blue-700 border-blue-200',
  in_transit: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  delivered: 'bg-cyan-50 text-cyan-700 border-cyan-200',
  payment_pending: 'bg-orange-50 text-orange-700 border-orange-200',
  completed: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  cancelled: 'bg-red-50 text-red-700 border-red-200',
};

export const RECEIPT_CATEGORIES = [
  'diesel_bill',
  'fastag_receipt',
  'toll_receipt',
  'loading_receipt',
  'unloading_receipt',
  'customer_payment_receipt',
  'repair_bill',
  'other_expenses',
] as const;

export const EXPENSE_CATEGORIES = [
  { key: 'diesel', label: 'Diesel', op: true },
  { key: 'fastag', label: 'FASTag', op: true },
  { key: 'driver_salary', label: 'Driver Salary', op: true },
  { key: 'trip_allowance', label: 'Trip Allowance', op: true },
  { key: 'vehicle_maintenance', label: 'Vehicle Maintenance', op: true },
  { key: 'engine_repairs', label: 'Engine Repairs', op: true },
  { key: 'tyre_replacement', label: 'Tyre Replacement', op: true },
  { key: 'insurance', label: 'Insurance', op: true },
  { key: 'road_tax', label: 'Road Tax', op: true },
  { key: 'permit', label: 'Permit', op: true },
  { key: 'fitness_certificate', label: 'Fitness Certificate', op: true },
  { key: 'puc', label: 'PUC', op: true },
  { key: 'emi', label: 'EMI Interest', op: true },
  { key: 'parking', label: 'Parking', op: true },
  { key: 'food_allowance', label: 'Food Allowance', op: true },
  { key: 'traffic_challans', label: 'Traffic Challans', op: true },
  { key: 'other_expenses', label: 'Other Expenses', op: true },
  { key: 'emi_principal', label: 'EMI Principal (Non-Op.)', op: false },
  { key: 'depreciation', label: 'Depreciation (Non-Op.)', op: false },
  { key: 'accounting_adjustment', label: 'Accounting Adjustment', op: false },
];

export function buildDateQuery(filter: { preset: string; startDate?: string; endDate?: string }): string {
  const params = new URLSearchParams({ preset: filter.preset });
  if (filter.preset === 'custom') {
    if (filter.startDate) params.set('startDate', filter.startDate);
    if (filter.endDate) params.set('endDate', filter.endDate);
  }
  return params.toString();
}
