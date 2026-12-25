import React, { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Target, Plus, Trash2, Edit2, X, Loader2, Lock, ChevronDown, AlertTriangle, Trophy } from 'lucide-react';
import { apiClient } from '@/lib/api-client';
import { toast } from '@/components/ui/Toast';
import { confirmDialog } from '@/components/ui/ConfirmDialog';
import { formatMoney } from '@/lib/payroll';
import { tierLabel } from '@/lib/sales-targets';

const currentMonth = () => new Date().toISOString().slice(0, 7);

/**
 * Sales targets: the month's ranking (visits, bookings, bonus), the bonus tiers, and per-employee switches.
 * The target counts the month's new bookings; older months (basis "pickups") counted the dresses handed over.
 * All numbers come from /sales-targets/report; the bonus of a month is added to the salary automatically.
 */
export default function SalesTargetsTab({ employees, canManage }) {
  const [month, setMonth] = useState(currentMonth());
  const [report, setReport] = useState({});
  const [plans, setPlans] = useState([]);
  const [loading, setLoading] = useState(false);
  const [expanded, setExpanded] = useState(null);
  const [editingPlan, setEditingPlan] = useState(null);
  const [enabledMap, setEnabledMap] = useState({});

  useEffect(() => {
    setEnabledMap(Object.fromEntries(employees.map((e) => [e.id, Boolean(e.sales_target_enabled)])));
  }, [employees]);

  const load = useCallback(() => {
    setLoading(true);
    Promise.all([apiClient.get(`/sales-targets/report?month=${month}`), apiClient.get('/sales-targets/plans')])
      .then(([data, planList]) => {
        setReport(data || {});
        setPlans(Array.isArray(planList) ? planList : []);
      })
      .catch((err) => toast.error(err?.message || 'تعذر تحميل التارجت'))
      .finally(() => setLoading(false));
  }, [month]);

  useEffect(() => { load(); }, [load]);

  const run = async (promise, success) => {
    try {
      await promise;
      if (success) toast.success(success);
      load();
      return true;
    } catch (err) {
      toast.error(err?.message || 'حدث خطأ');
      return false;
    }
  };

  const toggleEmployee = async (id, enabled) => {
    setEnabledMap((m) => ({ ...m, [id]: enabled }));
    try {
      await apiClient.put(`/sales-targets/employees/${id}`, { enabled });
      load();
    } catch (err) {
      setEnabledMap((m) => ({ ...m, [id]: !enabled }));
      toast.error(err?.message || 'تعذر تحديث الموظف');
    }
  };

  const { rows = [], basis, unassigned = [], uncounted = [], outdated_plan_ids: outdatedPlanIds = [], bookings_from: bookingsFrom = '' } = report;
  const countsBookings = basis !== 'pickups';
  const countsPickups = (planMonth) => planMonth < bookingsFrom; // tiers of a month before the target counted new bookings
  const uncountedTotal = uncounted.reduce((s, g) => s + g.total, 0);
  const uncountedDelivered = uncounted.reduce((s, g) => s + g.delivered, 0);
  const totalBonus = rows.reduce((s, r) => s + r.total, 0);
  const totalConversions = rows.reduce((s, r) => s + r.conversions, 0);
  const differences = rows.filter((r) => r.difference && (r.difference.amount !== 0 || r.difference.added_booking_ids.length || r.difference.removed_booking_ids.length));
  const generalPlans = plans.filter((p) => !p.employee_id);
  const employeePlans = plans.filter((p) => p.employee_id);

  return (
    <div className="space-y-4">
      {/* Month + totals */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="bg-white rounded-3xl p-4 border border-slate-100 shadow-xs">
          <label htmlFor="target-month" className="text-[10px] text-slate-400 font-bold">الشهر</label>
          <input
            id="target-month"
            type="month"
            value={month}
            onChange={(e) => e.target.value && setMonth(e.target.value)}
            className="mt-1 w-full bg-slate-50 border border-slate-200 px-3 py-1.5 rounded-xl text-xs font-bold text-slate-700" />
        </div>
        <div className="bg-white rounded-3xl p-4 border border-slate-100 shadow-xs">
          <p className="text-[10px] text-slate-400 font-bold">{countsBookings ? 'حجوزات جديدة' : 'فساتين اتسلمت (تحويلات)'}</p>
          <p className="text-xl font-extrabold text-slate-800 mt-1">{totalConversions}</p>
        </div>
        <div className="bg-white rounded-3xl p-4 border border-slate-100 shadow-xs">
          <p className="text-[10px] text-slate-400 font-bold">إجمالي مكافآت الشهر</p>
          <p className="text-xl font-extrabold text-emerald-600 mt-1">{formatMoney(totalBonus)}</p>
        </div>
      </div>

      {differences.length > 0 && (
        <div className="bg-amber-50 border border-amber-200 rounded-2xl px-4 py-3 text-[11px] font-bold text-amber-800 flex items-start gap-2">
          <AlertTriangle size={15} className="flex-shrink-0 mt-0.5" />
          <span>
            {differences.length} موظف اتغير عددهم بعد ما مكافأة الشهر اتصرفت (حجز اتلغى أو {countsBookings ? 'حجز' : 'تسليم'} اتسجل متأخر).
            {canManage ? ' افتح الموظف واختار ترحيل الفرق للمرتب القادم أو تجاهله.' : ''}
          </span>
        </div>
      )}

      {unassigned.length > 0 && (
        <div className="bg-amber-50 border border-amber-200 rounded-2xl px-4 py-3 text-[11px] font-bold text-amber-800 flex items-start gap-2">
          <AlertTriangle size={15} className="flex-shrink-0 mt-0.5" />
          <div className="space-y-1.5 min-w-0">
            <p>{unassigned.length} حجز في الشهر ده مش محسوب لحد: من غير اسم سيلز، أو الاسم مش مطابق لأي موظف. صحح اسم السيلز في الحجز عشان يتحسب.</p>
            <ul className="flex flex-wrap gap-1.5">
              {unassigned.map((b) => (
                <li key={b.booking_id} className="px-2 py-0.5 rounded-lg bg-white border border-amber-200">
                  {b.client_name} · <span dir="ltr">{b.booking_date}</span>{b.sales_name ? ` · ${b.sales_name}` : ''}
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}

      {uncountedTotal > 0 && (
        <div className="bg-amber-50 border border-amber-200 rounded-2xl px-4 py-3 text-[11px] font-bold text-amber-800 flex items-start gap-2">
          <AlertTriangle size={15} className="flex-shrink-0 mt-0.5" />
          <div className="space-y-1.5 min-w-0 flex-1">
            <p>
              {uncountedTotal} حجز قديم (قبل شهر <span dir="ltr">{bookingsFrom}</span>) تسليمه في الشهر ده ومش محسوب في تارجت أي شهر · اتسلم منهم {uncountedDelivered}.
              {canManage ? ' لو عايز تعوّض السيلز، افتح الموظف وضيف تعديل يدوي على المكافأة.' : ''}
            </p>
            {uncounted.map((g) => (
              <details key={g.employee_name || 'none'} className="bg-white border border-amber-200 rounded-xl px-3 py-2">
                <summary className="cursor-pointer">
                  {g.employee_name || 'من غير اسم سيلز معروف'} · {g.total} حجز · اتسلم {g.delivered}
                </summary>
                <ul className="mt-2 space-y-1">
                  {g.bookings.map((b) => (
                    <li key={b.booking_id} className="flex flex-wrap items-center gap-x-2 border-t border-amber-100 pt-1">
                      <span className="text-slate-800">{b.client_name}</span>
                      <span>حجز <span dir="ltr">{b.booking_date}</span></span>
                      <span>تسليم <span dir="ltr">{b.pickup_date}</span></span>
                      <span className={b.delivered ? 'text-emerald-700' : 'text-slate-500'}>{b.delivered ? '✓ اتسلم' : 'لسه ما اتسلمش'}</span>
                    </li>
                  ))}
                </ul>
              </details>
            ))}
          </div>
        </div>
      )}

      {/* Ranking */}
      <div className="bg-white rounded-3xl border border-slate-100 shadow-xs overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-100 flex items-center gap-2">
          <Trophy size={16} className="text-amber-500" />
          <h3 className="text-sm font-extrabold text-slate-800">ترتيب فريق المبيعات</h3>
          {loading && <Loader2 size={14} className="animate-spin text-slate-400" />}
        </div>
        {rows.length === 0 ? (
          <p className="text-center py-10 text-xs font-bold text-slate-400">لا توجد بيانات مبيعات في هذا الشهر</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs min-w-[760px]">
              <thead className="bg-slate-50 text-[10px] font-extrabold text-slate-500">
                <tr>
                  <th className="px-3 py-2 text-right">#</th>
                  <th className="px-3 py-2 text-right">الموظف</th>
                  <th className="px-3 py-2 text-center">زيارات</th>
                  <th className="px-3 py-2 text-center">{countsBookings ? 'حجوزات جديدة' : 'حجوزات'}</th>
                  <th className="px-3 py-2 text-center" title="الحجوزات ÷ الزيارات في نفس الشهر">نسبة التحويل</th>
                  {!countsBookings && <th className="px-3 py-2 text-center">اتسلمت</th>}
                  <th className="px-3 py-2 text-right">التقدم</th>
                  <th className="px-3 py-2 text-right">المكافأة</th>
                  <th className="px-3 py-2" />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map((r, i) => (
                  <RankingRow
                    key={r.employee_id}
                    rank={i + 1}
                    row={r}
                    month={month}
                    open={expanded === r.employee_id}
                    onToggle={() => setExpanded(expanded === r.employee_id ? null : r.employee_id)}
                    canManage={canManage}
                    run={run} />
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Tiers */}
      <div className="bg-white rounded-3xl border border-slate-100 shadow-xs p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Target size={16} className="text-indigo-600" />
            <h3 className="text-sm font-extrabold text-slate-800">شرائح التارجت</h3>
          </div>
          {canManage && (
            <button
              onClick={() => setEditingPlan({ employee_id: '', effective_from: currentMonth(), tiers: [{ min: '', amount: '', extra: '' }] })}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-[11px] font-bold cursor-pointer">
              <Plus size={14} /> شرائح جديدة
            </button>
          )}
        </div>
        <p className="text-[11px] font-bold text-slate-400">
          كل شريحة تبدأ من عدد الحجوزات الجديدة في الشهر (بتاريخ الحجز، والملغي ما بيتحسبش). الشرائح الجديدة تسري من الشهر اللي تختاره، والشهور اللي اتصرفت ما بتتغيرش.
        </p>
        {outdatedPlanIds.length > 0 && (
          <p className="bg-amber-50 border border-amber-200 rounded-xl px-3 py-2 text-[11px] font-bold text-amber-800 flex items-start gap-2">
            <AlertTriangle size={14} className="flex-shrink-0 mt-0.5" />
            <span>
              الشرائح المستخدمة في الشهر ده أرقامها اتحطت على عدد التسليمات، والتارجت دلوقتي بيعدّ الحجوزات الجديدة.
              {canManage ? ' اضغط "حدد شرائح الحجوزات" وراجع الأرقام. الشهور القديمة مش هتتغير.' : ''}
            </span>
          </p>
        )}
        {plans.length === 0 && <p className="text-xs font-bold text-slate-400 py-4 text-center">لم تُضف شرائح بعد</p>}
        {[{ title: 'لكل الفريق', list: generalPlans }, { title: 'شرائح خاصة بموظف', list: employeePlans }]
          .filter((g) => g.list.length)
          .map((g) => (
            <div key={g.title} className="space-y-2">
              <p className="text-[11px] font-extrabold text-slate-600">{g.title}</p>
              {g.list.map((p) => (
                <div key={p.id} className="border border-slate-150 rounded-2xl px-3 py-2.5 flex items-start justify-between gap-3">
                  <div className="min-w-0 space-y-1">
                    <p className="text-[11px] font-extrabold text-slate-700">
                      {p.employee_name ? `${p.employee_name} · ` : ''}من شهر {p.effective_from} · على {countsPickups(p.effective_from) ? 'التسليمات' : 'الحجوزات الجديدة'}
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {p.tiers.map((t) => (
                        <span key={t.min} className="px-2 py-0.5 rounded-lg bg-indigo-50 text-indigo-700 text-[10.5px] font-bold">
                          {tierLabel(t, p.tiers)}
                        </span>
                      ))}
                    </div>
                  </div>
                  {canManage && (
                    <div className="flex items-center gap-1 flex-shrink-0">
                      {outdatedPlanIds.includes(p.id) && (
                        <button
                          onClick={() => setEditingPlan({ employee_id: p.employee_id || '', effective_from: bookingsFrom, tiers: p.tiers })}
                          className="px-2.5 py-1 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-[10.5px] font-bold cursor-pointer whitespace-nowrap">
                          حدد شرائح الحجوزات
                        </button>
                      )}
                      <button onClick={() => setEditingPlan({ ...p, employee_id: p.employee_id || '' })} className="p-1 text-blue-500 hover:text-blue-700 cursor-pointer" title="تعديل" aria-label="تعديل"><Edit2 size={14} /></button>
                      <button
                        onClick={async () => {
                          if (await confirmDialog('حذف هذه الشرائح؟ الشهور اللي اتصرفت مش هتتأثر.', { danger: true })) {
                            run(apiClient.delete(`/sales-targets/plans/${p.id}`), 'تم الحذف');
                          }
                        }}
                        className="p-1 text-red-500 hover:text-red-700 cursor-pointer" title="حذف" aria-label="حذف"><Trash2 size={14} /></button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          ))}
      </div>

      {/* Who is on target */}
      {canManage && (
        <div className="bg-white rounded-3xl border border-slate-100 shadow-xs p-4 space-y-2">
          <h3 className="text-sm font-extrabold text-slate-800">الموظفين المشمولين بالتارجت</h3>
          <p className="text-[11px] font-bold text-slate-400">الموظف الموقوف ما بياخدش مكافأة الشرائح، لكن التعديلات اليدوية بتتحسب له.</p>
          <div className="flex flex-wrap gap-2">
            {employees.map((e) => (
              <label key={e.id} className={`flex items-center gap-2 px-3 py-1.5 rounded-xl border text-[11px] font-bold cursor-pointer ${enabledMap[e.id] ? 'bg-emerald-50 border-emerald-200 text-emerald-700' : 'bg-slate-50 border-slate-200 text-slate-500'}`}>
                <input type="checkbox" checked={Boolean(enabledMap[e.id])} onChange={(ev) => toggleEmployee(e.id, ev.target.checked)} className="accent-emerald-600" />
                {e.name}
              </label>
            ))}
          </div>
        </div>
      )}

      {editingPlan && (
        <PlanModal plan={editingPlan} employees={employees} bookingsFrom={bookingsFrom} onClose={() => setEditingPlan(null)} onSaved={() => { setEditingPlan(null); load(); }} />
      )}
    </div>
  );
}

function RankingRow({ rank, row, month, open, onToggle, canManage, run }) {
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const countsBookings = row.basis !== 'pickups';
  const diff = row.difference;
  const hasDiff = diff && (diff.amount !== 0 || diff.added_booking_ids.length || diff.removed_booking_ids.length);
  const progressTarget = row.next_tier?.min || row.tier?.min || 0;
  const pct = progressTarget ? Math.min(100, Math.round((row.conversions / progressTarget) * 100)) : 0;

  const addAdjustment = (e) => {
    e.preventDefault();
    run(apiClient.post('/sales-targets/adjustments', { employee_id: row.employee_id, month, amount: parseFloat(amount), reason }), 'تم تسجيل التعديل')
      .then((ok) => { if (ok) { setAmount(''); setReason(''); } });
  };

  return (
    <>
      <tr className="hover:bg-slate-50/60 cursor-pointer" onClick={onToggle}>
        <td className="px-3 py-2.5 font-black text-slate-400">{rank}</td>
        <td className="px-3 py-2.5">
          <div className="font-extrabold text-slate-800 flex items-center gap-1.5">
            {row.employee_name}
            {row.locked && <Lock size={11} className="text-slate-400" aria-label="اتصرفت" />}
            {hasDiff && <AlertTriangle size={12} className="text-amber-500" aria-label="فيه فرق" />}
          </div>
          <div className="text-[9.5px] font-bold text-slate-400">
            {row.enabled ? (row.has_own_plan ? 'شرائح خاصة' : 'شرائح الفريق') : 'التارجت موقوف'}
          </div>
        </td>
        <td className="px-3 py-2.5 text-center font-bold text-slate-600">{row.visits}</td>
        {countsBookings
          ? <td className="px-3 py-2.5 text-center font-black text-indigo-700">{row.conversions}</td>
          : <td className="px-3 py-2.5 text-center font-bold text-slate-600">{row.bookings}</td>}
        <td className="px-3 py-2.5 text-center font-bold text-slate-600">{row.conversion_rate === null ? '—' : `${row.conversion_rate}%`}</td>
        {!countsBookings && <td className="px-3 py-2.5 text-center font-black text-indigo-700">{row.conversions}</td>}
        <td className="px-3 py-2.5 min-w-[150px]">
          {row.tiers.length ? (
            <>
              <div className="h-1.5 bg-slate-100 rounded-full overflow-hidden">
                <div className={`h-full ${row.next_tier ? 'bg-indigo-500' : 'bg-emerald-500'}`} style={{ width: `${pct}%` }} />
              </div>
              <p className="text-[9.5px] font-bold text-slate-500 mt-1">
                {row.next_tier ? `فاضل ${row.remaining_to_next} على ${formatMoney(row.next_tier.amount + (row.next_tier.extra || 0))}` : 'وصل لأعلى شريحة'}
              </p>
            </>
          ) : <span className="text-[10px] text-slate-300 font-bold">بدون شرائح</span>}
        </td>
        <td className="px-3 py-2.5">
          <span className={`font-extrabold ${row.total < 0 ? 'text-rose-600' : 'text-emerald-600'}`}>{formatMoney(row.total)}</span>
          {row.adjustment_total !== 0 && (
            <div className="text-[9.5px] font-bold text-slate-400">شرائح {formatMoney(row.tier_bonus)} · تعديلات {formatMoney(row.adjustment_total)}</div>
          )}
        </td>
        <td className="px-3 py-2.5 text-slate-400"><ChevronDown size={14} className={`transition-transform ${open ? 'rotate-180' : ''}`} /></td>
      </tr>
      {open && (
        <tr className="bg-slate-50/70">
          <td colSpan={countsBookings ? 8 : 9} className="px-4 py-3 space-y-3">
            <p className="text-[11px] font-bold text-slate-500">
              {row.tier ? `الشريحة الحالية: ${tierLabel(row.tier, row.tiers)}` : 'لم يصل لأول شريحة بعد'}
              {row.locked ? ' · المكافأة اتصرفت مع المرتب ومقفولة' : ' · المكافأة هتتضاف تلقائياً على مرتب الشهر'}
            </p>

            {hasDiff && (
              <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 space-y-2 text-[11px] font-bold text-amber-800">
                <p>
                  بعد الصرف: {diff.added_booking_ids.length > 0 && `+${diff.added_booking_ids.length} ${countsBookings ? 'حجز' : 'تسليم'} اتسجل `}
                  {diff.removed_booking_ids.length > 0 && `-${diff.removed_booking_ids.length} حجز اتلغى `}
                  (العدد دلوقتي {diff.live_conversions}) · الفرق في المكافأة: {formatMoney(diff.amount)}
                </p>
                {canManage && (
                  <div className="flex flex-wrap gap-2">
                    {diff.amount !== 0 && (
                      <button
                        onClick={() => run(apiClient.post('/sales-targets/settle', { employee_id: row.employee_id, month, action: 'apply' }), 'تم ترحيل الفرق للمرتب القادم')}
                        className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white cursor-pointer">
                        {diff.amount < 0 ? 'اخصم من المرتب القادم' : 'ضيفه على المرتب القادم'}
                      </button>
                    )}
                    <button
                      onClick={() => run(apiClient.post('/sales-targets/settle', { employee_id: row.employee_id, month, action: 'ignore' }), 'تم تجاهل الفرق')}
                      className="px-3 py-1.5 rounded-lg bg-white border border-amber-300 hover:bg-amber-100 cursor-pointer">
                      تجاهل
                    </button>
                  </div>
                )}
              </div>
            )}

            <div className="space-y-1">
              <p className="text-[11px] font-extrabold text-slate-600">التعديلات على مكافأة الشهر</p>
              {row.adjustments.length === 0 && <p className="text-[11px] font-bold text-slate-400">لا توجد تعديلات</p>}
              {row.adjustments.map((a) => (
                <div key={a.id} className="flex items-center justify-between gap-2 text-[11px] bg-white border border-slate-150 rounded-lg px-2.5 py-1.5">
                  <span className="font-bold text-slate-600 truncate">{a.reason}</span>
                  <span className="flex items-center gap-2 flex-shrink-0">
                    <span className={`font-extrabold ${a.amount < 0 ? 'text-rose-600' : 'text-emerald-600'}`}>{formatMoney(a.amount)}</span>
                    {canManage && !row.locked && (
                      <button
                        onClick={async () => { if (await confirmDialog('حذف هذا التعديل؟')) run(apiClient.delete(`/sales-targets/adjustments/${a.id}`), 'تم الحذف'); }}
                        className="text-red-500 hover:text-red-700 cursor-pointer" title="حذف" aria-label="حذف التعديل"><Trash2 size={12} /></button>
                    )}
                  </span>
                </div>
              ))}
            </div>

            {canManage && !row.locked && (
              <form onSubmit={addAdjustment} className="flex flex-wrap gap-2 items-center">
                <input
                  type="number" step="0.01" required value={amount} onChange={(e) => setAmount(e.target.value)}
                  placeholder="المبلغ (بالسالب للخصم)" aria-label="مبلغ التعديل"
                  className="w-44 bg-white border border-slate-200 px-3 py-1.5 rounded-lg text-[11px] font-bold" />
                <input
                  type="text" required maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)}
                  placeholder="السبب" aria-label="سبب التعديل"
                  className="flex-1 min-w-[160px] bg-white border border-slate-200 px-3 py-1.5 rounded-lg text-[11px] font-bold" />
                <button type="submit" className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-bold cursor-pointer">إضافة تعديل</button>
              </form>
            )}
          </td>
        </tr>
      )}
    </>
  );
}

function PlanModal({ plan, employees, bookingsFrom, onClose, onSaved }) {
  const [employeeId, setEmployeeId] = useState(plan.employee_id ? String(plan.employee_id) : '');
  const [effectiveFrom, setEffectiveFrom] = useState(plan.effective_from);
  const [tiers, setTiers] = useState(plan.tiers.map((t) => ({ min: t.min, amount: t.amount, extra: t.extra || '' })));
  const [saving, setSaving] = useState(false);
  const minLabel = effectiveFrom < bookingsFrom ? 'من عدد تسليمات' : 'من عدد حجوزات';

  const setTier = (i, field, value) => setTiers((list) => list.map((t, idx) => (idx === i ? { ...t, [field]: value } : t)));

  const save = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      await apiClient.post('/sales-targets/plans', {
        employee_id: employeeId ? parseInt(employeeId) : null,
        effective_from: effectiveFrom,
        tiers: tiers.map((t) => ({ min: parseInt(t.min), amount: parseFloat(t.amount) || 0, extra: parseFloat(t.extra) || 0 })),
      });
      toast.success('تم حفظ الشرائح');
      onSaved();
    } catch (err) {
      toast.error(err?.message || 'تعذر حفظ الشرائح');
    } finally {
      setSaving(false);
    }
  };

  return createPortal(
    <div className="fixed inset-0 z-[99980] flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-xs text-right" dir="rtl" onClick={onClose}>
      <form onSubmit={save} onClick={(e) => e.stopPropagation()} className="bg-white rounded-3xl p-5 shadow-xl w-full max-w-lg max-h-[90vh] overflow-y-auto space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-extrabold text-slate-800">{plan.id ? 'تعديل الشرائح' : 'شرائح جديدة'}</h3>
          <button type="button" onClick={onClose} className="p-1 text-slate-400 hover:text-slate-600 cursor-pointer" aria-label="إغلاق"><X size={16} /></button>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <label className="text-[11px] font-bold text-slate-500 space-y-1">
            <span>لمين</span>
            <select value={employeeId} onChange={(e) => setEmployeeId(e.target.value)} disabled={Boolean(plan.id)}
              className="w-full bg-slate-50 border border-slate-200 px-3 py-1.5 rounded-xl text-xs font-bold text-slate-700">
              <option value="">كل الفريق</option>
              {employees.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
            </select>
          </label>
          <label className="text-[11px] font-bold text-slate-500 space-y-1">
            <span>تسري من شهر</span>
            <input type="month" required value={effectiveFrom} onChange={(e) => setEffectiveFrom(e.target.value)} disabled={Boolean(plan.id)}
              className="w-full bg-slate-50 border border-slate-200 px-3 py-1.5 rounded-xl text-xs font-bold text-slate-700" />
          </label>
        </div>

        <div className="space-y-2">
          <div className="grid grid-cols-[1fr_1fr_1fr_28px] gap-2 text-[10px] font-extrabold text-slate-500">
            <span>{minLabel}</span><span>المكافأة (ج.م)</span><span>بونص إضافي</span><span />
          </div>
          {tiers.map((t, i) => (
            <div key={i} className="grid grid-cols-[1fr_1fr_1fr_28px] gap-2">
              <input type="number" min="1" required value={t.min} onChange={(e) => setTier(i, 'min', e.target.value)} aria-label={minLabel}
                className="w-full min-w-0 bg-slate-50 border border-slate-200 px-2 py-1.5 rounded-lg text-xs font-bold" />
              <input type="number" min="0" step="0.01" required value={t.amount} onChange={(e) => setTier(i, 'amount', e.target.value)} aria-label="المكافأة"
                className="w-full min-w-0 bg-slate-50 border border-slate-200 px-2 py-1.5 rounded-lg text-xs font-bold" />
              <input type="number" min="0" step="0.01" value={t.extra} onChange={(e) => setTier(i, 'extra', e.target.value)} aria-label="بونص إضافي" placeholder="0"
                className="w-full min-w-0 bg-slate-50 border border-slate-200 px-2 py-1.5 rounded-lg text-xs font-bold" />
              <button type="button" disabled={tiers.length === 1} onClick={() => setTiers((l) => l.filter((_, idx) => idx !== i))}
                className="text-red-500 hover:text-red-700 disabled:text-slate-200 cursor-pointer" aria-label="حذف الشريحة"><Trash2 size={14} /></button>
            </div>
          ))}
          <button type="button" onClick={() => setTiers((l) => [...l, { min: '', amount: '', extra: '' }])}
            className="flex items-center gap-1 text-[11px] font-bold text-indigo-600 hover:text-indigo-800 cursor-pointer">
            <Plus size={13} /> إضافة شريحة
          </button>
        </div>
        <p className="text-[10.5px] font-bold text-slate-400">
          مثال: من 15 → 1500، من 17 → 1900، من 20 → 2000 + بونص 500. الموظف بياخد مكافأة أعلى شريحة وصلها بس.
        </p>

        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="px-4 py-2 rounded-xl bg-slate-100 text-slate-600 text-xs font-bold cursor-pointer">إلغاء</button>
          <button type="submit" disabled={saving} className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold cursor-pointer disabled:opacity-60">
            {saving ? 'جاري الحفظ...' : 'حفظ'}
          </button>
        </div>
      </form>
    </div>,
    document.body
  );
}
