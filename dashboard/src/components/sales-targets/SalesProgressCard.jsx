import React, { useEffect, useState } from 'react';
import { Target } from 'lucide-react';
import { apiClient } from '@/lib/api-client';
import { formatMoney } from '@/lib/payroll';

/** The signed-in sales employee's target this month; renders nothing without an active target */
export default function SalesProgressCard() {
  const [progress, setProgress] = useState(null);

  useEffect(() => {
    let alive = true;
    apiClient.get('/sales-targets/my-progress')
      .then((res) => { if (alive) setProgress(res.progress || null); })
      .catch(() => {});
    return () => { alive = false; };
  }, []);

  if (!progress) return null;

  const { conversions, tier, next_tier: next, remaining_to_next: remaining, total } = progress;
  const goal = next?.min || tier?.min || 1;
  const pct = Math.min(100, Math.round((conversions / goal) * 100));
  const nextAmount = next ? next.amount + (next.extra || 0) : 0;

  return (
    <div className="bg-white rounded-2xl sm:rounded-3xl border border-indigo-100 shadow-xs p-4 flex flex-col sm:flex-row sm:items-center gap-3" dir="rtl">
      <div className="flex items-center gap-3 flex-1 min-w-0">
        <div className="w-10 h-10 rounded-2xl bg-indigo-50 text-indigo-600 flex items-center justify-center flex-shrink-0">
          <Target size={18} />
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-black text-slate-800">
            {next
              ? `وصلت ${conversions} من ${next.min} حجز جديد · فاضل ${remaining} على مكافأة ${formatMoney(nextAmount)}`
              : `وصلت ${conversions} حجز جديد · أعلى شريحة 🎉`}
          </p>
          <div className="h-2 bg-slate-100 rounded-full overflow-hidden mt-2" role="progressbar" aria-valuenow={conversions} aria-valuemax={goal} aria-label="تقدم التارجت">
            <div className={`h-full ${next ? 'bg-indigo-500' : 'bg-emerald-500'}`} style={{ width: `${pct}%` }} />
          </div>
        </div>
      </div>
      <div className="text-left sm:text-right flex-shrink-0">
        <p className="text-[10px] font-bold text-slate-400">مكافأتك الشهر ده</p>
        <p className="text-base font-black text-emerald-600">{formatMoney(total)}</p>
      </div>
    </div>
  );
}
