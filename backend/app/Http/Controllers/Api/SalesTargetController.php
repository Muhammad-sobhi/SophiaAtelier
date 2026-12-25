<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Employee;
use App\Models\SalesBonusAdjustment;
use App\Models\SalesTargetPlan;
use App\Services\ActivityLogger;
use App\Services\SalesTargetService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\ValidationException;

class SalesTargetController extends Controller
{
    private const MONTH_RULE = ['required', 'string', 'regex:/^\d{4}-(0[1-9]|1[0-2])$/'];

    public function __construct(private SalesTargetService $targets)
    {
    }

    /**
     * Sales ranking and bonus of each employee for a month.
     * GET /api/sales-targets/report?month=2026-11
     */
    public function report(Request $request): JsonResponse
    {
        $month = $request->validate(['month' => ['nullable', ...array_slice(self::MONTH_RULE, 1)]])['month'] ?? now()->format('Y-m');

        return response()->json([
            'month' => $month,
            'basis' => SalesTargetService::basis($month),
            'rows' => $this->targets->report($month),
            'unassigned' => $this->targets->unassignedBookings($month),
            'uncounted' => $this->targets->uncountedBookings($month),
            'outdated_plan_ids' => $this->targets->outdatedPlanIds($month),
            'bookings_from' => SalesTargetService::BOOKING_BASIS_FROM,
        ]);
    }

    /**
     * All tier plans (general and per employee), newest first.
     * GET /api/sales-targets/plans
     */
    public function plans(): JsonResponse
    {
        $plans = SalesTargetPlan::with('employee:id,name')
            ->orderByRaw('employee_id is not null')
            ->orderBy('employee_id')
            ->orderByDesc('effective_from')
            ->get()
            ->map(fn (SalesTargetPlan $p) => [
                'id' => $p->id,
                'employee_id' => $p->employee_id,
                'employee_name' => $p->employee?->name,
                'effective_from' => $p->effective_from->format('Y-m'),
                'tiers' => $p->tiers,
            ]);

        return response()->json($plans);
    }

    /**
     * Save the tiers effective from a month (replaces a plan of the same employee and month).
     * POST /api/sales-targets/plans
     */
    public function savePlan(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'employee_id' => 'nullable|integer|exists:employees,id',
            'effective_from' => self::MONTH_RULE,
            'tiers' => 'required|array|min:1|max:20',
            'tiers.*.min' => 'required|integer|min:1|max:10000|distinct',
            'tiers.*.amount' => 'required|numeric|min:0|max:10000000',
            'tiers.*.extra' => 'nullable|numeric|min:0|max:10000000',
        ], [
            'tiers.*.min.distinct' => 'لا يمكن تكرار نفس العدد في أكثر من شريحة',
        ]);

        $tiers = collect($validated['tiers'])
            ->map(fn ($t) => ['min' => (int) $t['min'], 'amount' => round((float) $t['amount'], 2), 'extra' => round((float) ($t['extra'] ?? 0), 2)])
            ->sortBy('min')->values()->all();

        $plan = SalesTargetPlan::updateOrCreate(
            ['employee_id' => $validated['employee_id'] ?? null, 'effective_from' => $validated['effective_from'] . '-01'],
            ['tiers' => $tiers, 'created_by' => $request->user()?->id]
        );

        ActivityLogger::log('حفظ شرائح التارجت', 'SalesTargetPlan', $plan->id, [
            'employee_id' => $plan->employee_id,
            'effective_from' => $validated['effective_from'],
            'tiers' => $tiers,
        ]);

        return response()->json(['id' => $plan->id], 201);
    }

    /**
     * DELETE /api/sales-targets/plans/{plan}
     */
    public function destroyPlan(SalesTargetPlan $plan): JsonResponse
    {
        $plan->delete();
        ActivityLogger::log('حذف شرائح التارجت', 'SalesTargetPlan', $plan->id, [
            'employee_id' => $plan->employee_id,
            'effective_from' => $plan->effective_from->format('Y-m'),
        ]);

        return response()->json(['message' => 'تم الحذف']);
    }

    /**
     * Turn the target on or off for an employee.
     * PUT /api/sales-targets/employees/{employee}
     */
    public function setEnabled(Request $request, Employee $employee): JsonResponse
    {
        $enabled = $request->validate(['enabled' => 'required|boolean'])['enabled'];
        $employee->update(['sales_target_enabled' => $enabled]);
        ActivityLogger::log($enabled ? 'تفعيل تارجت موظف' : 'إيقاف تارجت موظف', 'Employee', $employee->id);

        return response()->json(['employee_id' => $employee->id, 'enabled' => (bool) $employee->sales_target_enabled]);
    }

    /**
     * Manual bonus change for an unpaid month (negative to deduct).
     * POST /api/sales-targets/adjustments
     */
    public function storeAdjustment(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'employee_id' => 'required|integer|exists:employees,id',
            'month' => self::MONTH_RULE,
            'amount' => 'required|numeric|not_in:0|min:-10000000|max:10000000',
            'reason' => 'required|string|max:500',
        ]);
        $this->ensureOpen((int) $validated['employee_id'], $validated['month']);

        $adjustment = SalesBonusAdjustment::create($validated + ['type' => 'manual', 'created_by' => $request->user()?->id]);
        ActivityLogger::log('تعديل مكافأة تارجت', 'Employee', $adjustment->employee_id, [
            'month' => $adjustment->month,
            'amount' => (float) $adjustment->amount,
            'reason' => $adjustment->reason,
        ]);

        return response()->json($this->targets->monthBonus(Employee::findOrFail($adjustment->employee_id), $adjustment->month), 201);
    }

    /**
     * DELETE /api/sales-targets/adjustments/{adjustment}
     */
    public function destroyAdjustment(SalesBonusAdjustment $adjustment): JsonResponse
    {
        $this->ensureOpen($adjustment->employee_id, $adjustment->month);
        $adjustment->delete();
        ActivityLogger::log('حذف تعديل مكافأة تارجت', 'Employee', $adjustment->employee_id, [
            'month' => $adjustment->month,
            'amount' => (float) $adjustment->amount,
        ]);

        return response()->json($this->targets->monthBonus(Employee::findOrFail($adjustment->employee_id), $adjustment->month));
    }

    /**
     * Apply a paid month's difference to a later month, or ignore it.
     * POST /api/sales-targets/settle
     */
    public function settle(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'employee_id' => 'required|integer|exists:employees,id',
            'month' => self::MONTH_RULE,
            'action' => 'required|in:apply,ignore',
            'target_month' => ['nullable', ...array_slice(self::MONTH_RULE, 1)],
        ]);

        return response()->json($this->targets->settle(
            Employee::findOrFail($validated['employee_id']),
            $validated['month'],
            $validated['action'],
            $validated['target_month'] ?? null,
            $request->user()?->id
        ));
    }

    /**
     * The signed-in employee's progress this month (null without an active target).
     * GET /api/sales-targets/my-progress
     */
    public function myProgress(Request $request): JsonResponse
    {
        $employee = Employee::where('email', $request->user()->email)->first();

        return response()->json(['progress' => $employee ? $this->targets->progressFor($employee) : null]);
    }

    private function ensureOpen(int $employeeId, string $month): void
    {
        if ($this->targets->isLocked($employeeId, $month)) {
            throw ValidationException::withMessages(['month' => 'مكافأة شهر ' . $month . ' صُرفت مع الراتب، اختر شهراً آخر']);
        }
    }
}
