<?php

namespace App\Services;

use App\Models\Booking;
use App\Models\Employee;
use App\Models\SalesBonusAdjustment;
use App\Models\SalesBonusLock;
use App\Models\SalesTargetPlan;
use App\Models\Visit;
use Carbon\Carbon;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

/**
 * Monthly sales targets.
 * A conversion is a new booking made in the month (by booking date, once confirmed), credited to the booking's
 * sales name; cancelled bookings drop out. Months before BOOKING_BASIS_FROM count the bookings whose dresses were
 * picked up in the month instead. The month's count reaches a tier of the plan in effect:
 * the employee's own plan, else the general plan; each tier pays amount + extra.
 * Only employees with sales_target_enabled earn the tier bonus; manual adjustments always count.
 * The bonus of a month is added to the salary period that contains the month's last day.
 * Paying that period locks the month (SalesBonusLock); later changes show as a difference the manager
 * applies to a later month's bonus or ignores.
 */
class SalesTargetService
{
    public const CONVERTED_STATUSES = ['picked_up', 'out', 'returned'];
    public const BOOKED_STATUSES = ['confirmed', 'picked_up', 'out', 'returned'];
    /** First month whose target counts new bookings; earlier months keep the pickup rule they were paid with */
    public const BOOKING_BASIS_FROM = '2026-12';

    /** What the month's target counts: "bookings" (made in the month) or "pickups" (handed over in the month) */
    public static function basis(string $month): string
    {
        return $month >= self::BOOKING_BASIS_FROM ? 'bookings' : 'pickups';
    }

    /** Booking ids counted for the month's target per employee id */
    public function conversions(string $month): array
    {
        return self::basis($month) === 'bookings' ? $this->newBookings($month)['credited'] : $this->pickups($month);
    }

    /**
     * New bookings of the month that count for nobody: no sales name, or a name matching no employee.
     * Always empty for months that count pickups.
     */
    public function unassignedBookings(string $month): array
    {
        return self::basis($month) === 'bookings' ? $this->newBookings($month)['unassigned'] : [];
    }

    /** Confirmed bookings made in the month: ids per employee id, and those credited to nobody */
    private function newBookings(string $month): array
    {
        [$from, $to] = $this->monthRange($month);
        $bookings = Booking::whereHas('client')->with('client:id,name')
            ->whereIn('status', self::BOOKED_STATUSES)
            ->whereDate('booking_date', '>=', $from)->whereDate('booking_date', '<=', $to)
            ->orderBy('booking_date')->orderBy('id')
            ->get(['id', 'client_id', 'sales_name', 'booking_date']);

        $employeeIds = $this->employeeIdsByName();
        $resolver = new SalesNameResolver();
        $result = ['credited' => [], 'unassigned' => []];
        foreach ($bookings as $booking) {
            if ($employeeId = $employeeIds[$resolver->resolve($booking->sales_name) ?? ''] ?? null) {
                $result['credited'][$employeeId][] = $booking->id;
            } else {
                $result['unassigned'][] = [
                    'booking_id' => $booking->id,
                    'client_name' => $booking->client->name,
                    'booking_date' => $booking->booking_date->format('Y-m-d'),
                    'sales_name' => $booking->sales_name,
                ];
            }
        }

        return $result;
    }

    /**
     * Bookings no month's target counts: made before the target counted new bookings, with the pickup in this month,
     * so neither rule reaches them. Grouped per salesperson (null: no known sales name) with how many were handed over.
     */
    public function uncountedBookings(string $month): array
    {
        if (self::basis($month) !== 'bookings') {
            return [];
        }
        $resolver = new SalesNameResolver();

        return $this->bookingsByPickup($month, self::BOOKED_STATUSES)
            ->filter(fn (Booking $b) => $b->client && $b->booking_date && $b->booking_date->format('Y-m') < self::BOOKING_BASIS_FROM)
            ->sortBy('pickup_date')
            ->groupBy(fn (Booking $b) => $resolver->resolve($b->sales_name) ?? '')
            ->map(function (Collection $bookings, string $name) {
                $rows = $bookings->map(fn (Booking $b) => [
                    'booking_id' => $b->id,
                    'client_name' => $b->client->name,
                    'booking_date' => $b->booking_date->format('Y-m-d'),
                    'pickup_date' => $b->pickup_date,
                    'delivered' => in_array($b->status, self::CONVERTED_STATUSES, true),
                ])->values();

                return [
                    'employee_name' => $name ?: null,
                    'total' => $rows->count(),
                    'delivered' => $rows->where('delivered', true)->count(),
                    'bookings' => $rows->all(),
                ];
            })
            ->sortByDesc('total')->values()->all();
    }

    /** Booking ids picked up in the month per employee id */
    private function pickups(string $month): array
    {
        $employeeIds = $this->employeeIdsByName();
        $resolver = new SalesNameResolver();
        $result = [];
        foreach ($this->bookingsByPickup($month, self::CONVERTED_STATUSES) as $booking) {
            if ($employeeId = $employeeIds[$resolver->resolve($booking->sales_name) ?? ''] ?? null) {
                $result[$employeeId][] = $booking->id;
            }
        }

        return $result;
    }

    /** Bookings in the given statuses whose pickup is in the month, each with its pickup_date */
    private function bookingsByPickup(string $month, array $statuses): Collection
    {
        [$from, $to] = $this->monthRange($month);

        // pickup_scheduled_on is set at handover; older bookings without it use the date derived from the wedding (1-2 days before)
        return Booking::with('client:id,name,city,address')
            ->whereIn('status', $statuses)
            ->where(function ($q) use ($from, $to) {
                $q->where(fn ($q) => $q->whereDate('pickup_scheduled_on', '>=', $from)->whereDate('pickup_scheduled_on', '<=', $to))
                  ->orWhere(fn ($q) => $q->whereNull('pickup_scheduled_on')
                      ->whereDate('event_date', '>=', $from)
                      ->whereDate('event_date', '<=', Carbon::parse($to)->addDays(2)->toDateString()));
            })
            ->get(['id', 'client_id', 'sales_name', 'status', 'booking_date', 'pickup_scheduled_on', 'event_date'])
            ->each(fn (Booking $b) => $b->setAttribute('pickup_date', $b->pickup_scheduled_on?->format('Y-m-d')
                ?? Booking::calculateScheduledDates($b->event_date?->format('Y-m-d'), $b->client?->city ?? $b->client?->address)['pickup_date']))
            ->filter(fn (Booking $b) => $b->pickup_date && $b->pickup_date >= $from && $b->pickup_date <= $to);
    }

    /**
     * Ids of the plans in effect in the month whose tiers were set while the target counted pickups,
     * so their numbers still need the manager's review for new bookings.
     */
    public function outdatedPlanIds(string $month): array
    {
        if (self::basis($month) !== 'bookings') {
            return [];
        }

        return SalesTargetPlan::where('effective_from', '<=', $month . '-01')
            ->orderByDesc('effective_from')->orderByDesc('id')->get()
            ->unique(fn (SalesTargetPlan $p) => $p->employee_id ?? 0)
            ->filter(fn (SalesTargetPlan $p) => self::basis($p->effective_from->format('Y-m')) === 'pickups')
            ->pluck('id')->values()->all();
    }

    /** Tiers in effect for the employee in the month: their own plan, else the general plan */
    public function planFor(int $employeeId, string $month): ?SalesTargetPlan
    {
        $start = $month . '-01';
        $latest = fn ($q) => $q->where('effective_from', '<=', $start)->orderByDesc('effective_from')->orderByDesc('id')->first();

        return $latest(SalesTargetPlan::where('employee_id', $employeeId)) ?? $latest(SalesTargetPlan::whereNull('employee_id'));
    }

    /** Highest tier reached by the count, or null */
    public static function tierFor(array $tiers, int $count): ?array
    {
        $reached = array_filter(self::sortTiers($tiers), fn ($t) => $count >= (int) $t['min']);

        return $reached ? end($reached) : null;
    }

    /** First tier above the count, or null */
    public static function nextTier(array $tiers, int $count): ?array
    {
        foreach (self::sortTiers($tiers) as $tier) {
            if ((int) $tier['min'] > $count) {
                return $tier;
            }
        }

        return null;
    }

    public static function tierAmount(?array $tier): float
    {
        return $tier ? round((float) $tier['amount'] + (float) ($tier['extra'] ?? 0), 2) : 0.0;
    }

    /**
     * The employee's bonus for one month: the tier bonus (locked when the month's salary was paid) plus adjustments.
     */
    public function monthBonus(Employee $employee, string $month, ?array $conversions = null): array
    {
        $ids = ($conversions ?? $this->conversions($month))[$employee->id] ?? [];
        $lock = SalesBonusLock::where('employee_id', $employee->id)->where('month', $month)->first();
        $adjustments = SalesBonusAdjustment::where('employee_id', $employee->id)->where('month', $month)->orderBy('id')->get();

        if ($lock) {
            $tiers = $lock->tiers ?? [];
            $tier = $lock->tier;
            $conversions = (int) $lock->conversions;
            $tierBonus = round((float) $lock->amount, 2);
            // Difference since the manager last accepted the month, at the tiers the month was paid with
            $liveAmount = self::tierAmount(self::tierFor($tiers, count($ids)));
            $settled = $lock->settled_booking_ids ?? [];
            $difference = [
                'amount' => round($liveAmount - (float) $lock->settled_amount, 2),
                'added_booking_ids' => array_values(array_diff($ids, $settled)),
                'removed_booking_ids' => array_values(array_diff($settled, $ids)),
                'live_conversions' => count($ids),
            ];
        } else {
            $tiers = $this->planFor($employee->id, $month)?->tiers ?? [];
            $conversions = count($ids);
            $tier = self::tierFor($tiers, $conversions);
            $tierBonus = $employee->sales_target_enabled ? self::tierAmount($tier) : 0.0;
            $difference = null;
        }

        $adjustmentTotal = round((float) $adjustments->sum('amount'), 2);
        $next = self::nextTier($tiers, $conversions);

        return [
            'month' => $month,
            'basis' => self::basis($month),
            'enabled' => (bool) $employee->sales_target_enabled,
            'locked' => (bool) $lock,
            'conversions' => $conversions,
            'booking_ids' => $lock ? ($lock->booking_ids ?? []) : $ids,
            'tiers' => array_values(self::sortTiers($tiers)),
            'tier' => $tier,
            'next_tier' => $next,
            'remaining_to_next' => $next ? (int) $next['min'] - $conversions : null,
            'tier_bonus' => $tierBonus,
            'adjustments' => $adjustments->map(fn (SalesBonusAdjustment $a) => [
                'id' => $a->id,
                'amount' => (float) $a->amount,
                'reason' => $a->reason,
                'type' => $a->type,
                'source_month' => $a->source_month,
                'created_at' => $a->created_at?->format('Y-m-d'),
            ])->values()->all(),
            'adjustment_total' => $adjustmentTotal,
            'total' => round($tierBonus + $adjustmentTotal, 2),
            'difference' => $difference,
        ];
    }

    /** Months whose bonus is paid with the given salary period: those whose last day falls inside it */
    public function monthsForPeriod(Carbon $start, Carbon $end): array
    {
        $months = [];
        for ($m = $start->copy()->startOfMonth(); $m->lte($end); $m->addMonth()) {
            $last = $m->copy()->endOfMonth()->startOfDay();
            if ($last->gte($start) && $last->lte($end)) {
                $months[] = $m->format('Y-m');
            }
        }

        return $months;
    }

    /** Bonus rows of the months paid with this period; empty when the employee has nothing for them */
    public function periodBonuses(Employee $employee, Carbon $start, Carbon $end): array
    {
        $rows = [];
        foreach ($this->monthsForPeriod($start, $end) as $month) {
            $bonus = $this->monthBonus($employee, $month);
            if ($bonus['enabled'] || $bonus['locked'] || $bonus['adjustments']) {
                $rows[] = $bonus;
            }
        }

        return $rows;
    }

    /** Called when a salary period is paid: freezes the bonus of its months */
    public function lockPeriod(Employee $employee, Carbon $start, Carbon $end, string $periodKey): void
    {
        if (!$employee->sales_target_enabled) {
            return;
        }
        foreach ($this->monthsForPeriod($start, $end) as $month) {
            if (SalesBonusLock::where('employee_id', $employee->id)->where('month', $month)->exists()) {
                continue;
            }
            $ids = $this->conversions($month)[$employee->id] ?? [];
            $tiers = array_values(self::sortTiers($this->planFor($employee->id, $month)?->tiers ?? []));
            $tier = self::tierFor($tiers, count($ids));
            $amount = self::tierAmount($tier);
            SalesBonusLock::create([
                'employee_id' => $employee->id,
                'month' => $month,
                'period_key' => $periodKey,
                'conversions' => count($ids),
                'booking_ids' => $ids,
                'tiers' => $tiers,
                'tier' => $tier,
                'amount' => $amount,
                'settled_booking_ids' => $ids,
                'settled_amount' => $amount,
            ]);
        }
    }

    /** Called when the last payment of a period is undone: the months go back to live, with their unpaid corrections */
    public function unlockPeriod(Employee $employee, string $periodKey): void
    {
        $locks = SalesBonusLock::where('employee_id', $employee->id)->where('period_key', $periodKey)->get();
        foreach ($locks as $lock) {
            $lockedMonths = SalesBonusLock::where('employee_id', $employee->id)->pluck('month');
            SalesBonusAdjustment::where('employee_id', $employee->id)
                ->where('type', 'correction')
                ->where('source_month', $lock->month)
                ->whereNotIn('month', $lockedMonths)
                ->delete();
            $lock->delete();
        }
    }

    public function isLocked(int $employeeId, string $month): bool
    {
        return SalesBonusLock::where('employee_id', $employeeId)->where('month', $month)->exists();
    }

    /**
     * Accept the difference of a paid month: "apply" adds it (positive or negative) to a later month's bonus, "ignore" drops it.
     */
    public function settle(Employee $employee, string $month, string $action, ?string $targetMonth, ?int $userId): array
    {
        return DB::transaction(function () use ($employee, $month, $action, $targetMonth, $userId) {
            $lock = SalesBonusLock::where('employee_id', $employee->id)->where('month', $month)->lockForUpdate()->first();
            if (!$lock) {
                throw ValidationException::withMessages(['month' => 'مكافأة هذا الشهر لم تُصرف بعد']);
            }
            $bonus = $this->monthBonus($employee, $month);
            $diff = $bonus['difference'];
            if (!$diff || ($diff['amount'] == 0 && !$diff['added_booking_ids'] && !$diff['removed_booking_ids'])) {
                throw ValidationException::withMessages(['month' => 'لا يوجد فرق في هذا الشهر']);
            }

            if ($action === 'apply' && $diff['amount'] != 0) {
                $targetMonth ??= $this->nextOpenMonth($employee->id, $month);
                if ($targetMonth <= $month) {
                    throw ValidationException::withMessages(['target_month' => 'اختر شهراً بعد ' . $month]);
                }
                if ($this->isLocked($employee->id, $targetMonth)) {
                    throw ValidationException::withMessages(['target_month' => 'مكافأة شهر ' . $targetMonth . ' صُرفت بالفعل، اختر شهراً آخر']);
                }
                $parts = [];
                if ($diff['added_booking_ids']) $parts[] = '+' . count($diff['added_booking_ids']) . (self::basis($month) === 'bookings' ? ' حجز' : ' تسليم');
                if ($diff['removed_booking_ids']) $parts[] = '-' . count($diff['removed_booking_ids']) . ' إلغاء';
                SalesBonusAdjustment::create([
                    'employee_id' => $employee->id,
                    'month' => $targetMonth,
                    'amount' => $diff['amount'],
                    'reason' => 'فرق تارجت شهر ' . $month . ($parts ? ' (' . implode('، ', $parts) . ')' : ''),
                    'type' => 'correction',
                    'source_month' => $month,
                    'created_by' => $userId,
                ]);
            }

            $ids = $this->conversions($month)[$employee->id] ?? [];
            $lock->update([
                'settled_booking_ids' => $ids,
                'settled_amount' => self::tierAmount(self::tierFor($lock->tiers ?? [], count($ids))),
            ]);

            ActivityLogger::log($action === 'apply' ? 'ترحيل فرق تارجت' : 'تجاهل فرق تارجت', 'Employee', $employee->id, [
                'month' => $month,
                'amount' => $diff['amount'],
                'target_month' => $action === 'apply' ? $targetMonth : null,
            ]);

            return $this->monthBonus($employee, $month);
        });
    }

    /** First month after $after whose bonus is not paid yet, starting no earlier than the current month */
    public function nextOpenMonth(int $employeeId, string $after): string
    {
        $month = Carbon::parse($after . '-01')->addMonth();
        $current = Carbon::today()->startOfMonth();
        if ($month->lt($current)) {
            $month = $current;
        }
        while ($this->isLocked($employeeId, $month->format('Y-m'))) {
            $month->addMonth();
        }

        return $month->format('Y-m');
    }

    /**
     * Sales ranking of the month: visits, bookings made, conversions (what the target counts) and bonus per employee.
     */
    public function report(string $month): array
    {
        [$from, $to] = $this->monthRange($month);
        $resolver = new SalesNameResolver();
        $ids = $this->employeeIdsByName();
        $countBy = function (Collection $names) use ($resolver, $ids) {
            $counts = [];
            foreach ($names as $name) {
                if ($id = $ids[$resolver->resolve($name)] ?? null) {
                    $counts[$id] = ($counts[$id] ?? 0) + 1;
                }
            }
            return $counts;
        };

        $visits = $countBy(Visit::whereNotNull('sales_name')
            ->whereDate('visit_date', '>=', $from)->whereDate('visit_date', '<=', $to)
            ->pluck('sales_name'));
        $conversions = $this->conversions($month);
        $bookings = self::basis($month) === 'bookings' ? array_map('count', $conversions) : $countBy(Booking::whereNotNull('sales_name')
            ->where('status', '!=', 'cancelled')
            ->where(fn ($q) => $q->where(fn ($q) => $q->whereDate('booking_date', '>=', $from)->whereDate('booking_date', '<=', $to))
                ->orWhere(fn ($q) => $q->whereNull('booking_date')->whereDate('created_at', '>=', $from)->whereDate('created_at', '<=', $to)))
            ->pluck('sales_name'));
        $withBonusData = SalesBonusAdjustment::where('month', $month)->pluck('employee_id')
            ->merge(SalesBonusLock::where('month', $month)->pluck('employee_id'));

        $rows = [];
        foreach (Employee::orderBy('name')->get() as $employee) {
            $id = $employee->id;
            if (!$employee->sales_target_enabled && !isset($visits[$id]) && !isset($bookings[$id])
                && !isset($conversions[$id]) && !$withBonusData->contains($id)) {
                continue;
            }
            $bonus = $this->monthBonus($employee, $month, $conversions);
            $visitCount = $visits[$id] ?? 0;
            $bookingCount = $bookings[$id] ?? 0;
            $rows[] = [
                'employee_id' => $id,
                'employee_name' => $employee->name,
                'visits' => $visitCount,
                'bookings' => $bookingCount,
                'conversion_rate' => $visitCount > 0 ? round($bookingCount / $visitCount * 100, 1) : null,
                'has_own_plan' => SalesTargetPlan::where('employee_id', $id)->where('effective_from', '<=', $month . '-01')->exists(),
            ] + $bonus;
        }

        usort($rows, fn ($a, $b) => [$b['conversions'], $b['bookings']] <=> [$a['conversions'], $a['bookings']]);

        return $rows;
    }

    /** Current month progress of the employee linked to a user, or null when they have no active target */
    public function progressFor(Employee $employee): ?array
    {
        if (!$employee->sales_target_enabled) {
            return null;
        }
        $bonus = $this->monthBonus($employee, Carbon::today()->format('Y-m'));

        return $bonus['tiers'] ? ['employee_name' => $employee->name] + $bonus : null;
    }

    /** @return array{0: string, 1: string} */
    public function monthRange(string $month): array
    {
        $start = Carbon::parse($month . '-01');

        return [$start->format('Y-m-d'), $start->copy()->endOfMonth()->format('Y-m-d')];
    }

    private static function sortTiers(array $tiers): array
    {
        usort($tiers, fn ($a, $b) => (int) $a['min'] <=> (int) $b['min']);

        return $tiers;
    }

    /** Employee name => id (the lowest id wins on duplicate names, like SalesNameResolver) */
    private function employeeIdsByName(): array
    {
        $map = [];
        foreach (Employee::orderBy('id')->get(['id', 'name']) as $employee) {
            $map[$employee->name] ??= $employee->id;
        }

        return $map;
    }
}
