import React from 'react';
import { Calendar } from 'lucide-react';
import type { DateFilterValue } from '../types';
import { useI18n } from '../i18n';

export const DateFilterBar: React.FC<{
  value: DateFilterValue;
  onChange: (next: DateFilterValue) => void;
  showAllTime?: boolean;
}> = ({ value, onChange, showAllTime = false }) => {
  const { t } = useI18n();
  const presets: { key: DateFilterValue['preset']; label: string }[] = [
    { key: 'today', label: t('today') },
    { key: 'this_week', label: t('thisWeek') },
    { key: 'this_month', label: t('thisMonth') },
    { key: 'previous_month', label: t('previousMonth') },
    { key: 'financial_year', label: t('financialYear') },
    { key: 'custom', label: t('customRange') },
  ];
  if (showAllTime) presets.push({ key: 'all_time', label: t('allTime') });

  return (
    <div className="card p-3 mb-5 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
      <div className="flex items-center gap-1.5 flex-wrap">
        <Calendar className="h-4 w-4 text-brand-orange mr-1 shrink-0" />
        {presets.map((p) => {
          const active = value.preset === p.key;
          return (
            <button
              key={p.key}
              type="button"
              onClick={() =>
                onChange({
                  preset: p.key,
                  startDate: value.startDate,
                  endDate: value.endDate,
                })
              }
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                active
                  ? 'bg-navy-900 text-white shadow-sm'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              {p.label}
            </button>
          );
        })}
      </div>

      {value.preset === 'custom' && (
        <div className="flex items-center gap-2 flex-wrap">
          <input
            type="date"
            className="input w-auto py-1.5 text-xs"
            value={value.startDate || ''}
            onChange={(e) => onChange({ ...value, startDate: e.target.value })}
          />
          <span className="text-xs text-slate-500">to</span>
          <input
            type="date"
            className="input w-auto py-1.5 text-xs"
            value={value.endDate || ''}
            onChange={(e) => onChange({ ...value, endDate: e.target.value })}
          />
        </div>
      )}
    </div>
  );
};
