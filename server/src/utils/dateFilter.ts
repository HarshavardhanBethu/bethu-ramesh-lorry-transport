export interface DateRange {
  startDate: string; // YYYY-MM-DD
  endDate: string;   // YYYY-MM-DD
  preset: string;
}

function fmtDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function resolveDateRange(query: Record<string, unknown>): DateRange {
  const preset = String(query.preset || 'this_month');
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());

  switch (preset) {
    case 'today': {
      const d = fmtDate(today);
      return { startDate: d, endDate: d, preset };
    }
    case 'this_week': {
      const dayOfWeek = today.getDay(); // 0=Sun
      const diffToMonday = dayOfWeek === 0 ? 6 : dayOfWeek - 1;
      const start = new Date(today);
      start.setDate(today.getDate() - diffToMonday);
      return { startDate: fmtDate(start), endDate: fmtDate(today), preset };
    }
    case 'previous_month': {
      const start = new Date(today.getFullYear(), today.getMonth() - 1, 1);
      const end = new Date(today.getFullYear(), today.getMonth(), 0);
      return { startDate: fmtDate(start), endDate: fmtDate(end), preset };
    }
    case 'financial_year': {
      // Indian Financial Year: April 1 to March 31
      const fyStartYear = today.getMonth() >= 3 ? today.getFullYear() : today.getFullYear() - 1;
      const fyYearParam = Number(query.fyYear);
      const startYear = Number.isFinite(fyYearParam) && fyYearParam >= 2000 ? fyYearParam : fyStartYear;
      return {
        startDate: `${startYear}-04-01`,
        endDate: `${startYear + 1}-03-31`,
        preset,
      };
    }
    case 'all_time': {
      return { startDate: '2020-01-01', endDate: '2099-12-31', preset };
    }
    case 'custom': {
      const startDate = String(query.startDate || '').slice(0, 10);
      const endDate = String(query.endDate || '').slice(0, 10);
      if (/^\d{4}-\d{2}-\d{2}$/.test(startDate) && /^\d{4}-\d{2}-\d{2}$/.test(endDate)) {
        return { startDate, endDate, preset };
      }
      // fallback to this_month
      const start = new Date(today.getFullYear(), today.getMonth(), 1);
      const end = new Date(today.getFullYear(), today.getMonth() + 1, 0);
      return { startDate: fmtDate(start), endDate: fmtDate(end), preset: 'this_month' };
    }
    case 'this_month':
    default: {
      const start = new Date(today.getFullYear(), today.getMonth(), 1);
      const end = new Date(today.getFullYear(), today.getMonth() + 1, 0);
      return { startDate: fmtDate(start), endDate: fmtDate(end), preset: 'this_month' };
    }
  }
}

export function currentMonthKey(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}
