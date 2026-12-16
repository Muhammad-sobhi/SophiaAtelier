<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Booking;
use App\Models\Client;
use App\Models\Expense;
use App\Models\FinanceTransaction;
use App\Models\Revenue;
use App\Services\FinanceService;
use App\Services\ManufacturingService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

class FinanceController extends Controller
{
    // Finance page tabs: backend type/category values per tab; unlisted values fall into the default tab.
    // Shop money is split by moment: what is collected when the dress is delivered (the balance and the insurance
    // held until it comes back), versus everything else (deposits of new bookings, fitting fees...).
    private const REVENUE_TABS = [
        'transfers' => ['transfer_in', 'capital_deposit'],
        'deliveries' => ['balance', 'insurance', 'security_deposit', 'insurance_refund'],
    ];
    private const REVENUE_DEFAULT_TAB = 'bookings';
    private const EXPENSE_TABS = [
        'salaries' => ['salary', 'loan'],
        'operational' => ['operational', 'purchase', 'dress_purchase'],
        'utilities' => ['cleaning', 'maintenance'],
        'transfers' => ['transfer_out', 'owner_withdrawal'],
        'manufacturing' => ManufacturingService::EXPENSE_CATEGORIES,
        'fabrics' => ['fabrics'],
    ];
    private const EXPENSE_DEFAULT_TAB = 'other';

    private const TAB_LABELS = [
        'deliveries' => 'تسليمات',
        'bookings' => 'حجوزات جديدة',
        'salaries' => 'الرواتب',
        'operational' => 'المشتريات',
        'utilities' => 'المرافق والخدمات العامة',
        'transfers' => 'مناقلات وسحب وإيداع',
        'manufacturing' => 'التصنيع والخامات والموردين',
        'fabrics' => 'خامات وأقمشة',
        'other' => 'مصروفات أخرى',
    ];

    private const PAYMENT_METHOD_LABELS = [
        'instapay' => 'إنستاباي',
        'vodafone_cash' => 'فودافون كاش',
        'bank_transfer' => 'تحويل بنكي',
        'credit_card' => 'فيزا / كارت',
        'cash' => 'نقدي (كاش)',
    ];

    // Payment method as the dashboard sees it: lowercased, spaces -> underscores, empty -> cash.
    private const NORMALIZED_METHOD_SQL = "LOWER(REPLACE(COALESCE(NULLIF(payment_method, ''), 'cash'), ' ', '_'))";

    /**
     * Combined, filtered and paginated list of revenues and expenses for the finance page.
     */
    public function transactions(Request $request): JsonResponse
    {
        $validated = $request->validate(self::FILTER_RULES + [
            'per_page' => 'nullable|integer|min:1|max:100',
        ]);

        [$revenues, $expenses] = $this->filteredQueries($validated, $validated['payment_method'] ?? null);
        $revenues->selectRaw("'revenue' as kind, id, payment_date as tx_date");
        $expenses->selectRaw("'expense' as kind, id, date as tx_date");

        $page = DB::query()
            ->fromSub($revenues->toBase()->unionAll($expenses->toBase()), 'tx')
            ->orderByDesc('tx_date')
            ->orderByDesc('id')
            ->paginate($validated['per_page'] ?? 20);

        // Hydrate only the rows of the current page.
        $rows = collect($page->items());
        $revenueModels = Revenue::with('booking:id,client_id,dress_id,dress_2_id,dress_3_id,bill_image_path', 'booking.client:id,name', 'booking.dress:id,name', 'booking.dress2:id,name', 'booking.dress3:id,name', 'visit:id,client_id', 'visit.client:id,name')
            ->whereIn('id', $rows->where('kind', 'revenue')->pluck('id'))
            ->get()->keyBy('id');
        $expenseModels = Expense::whereIn('id', $rows->where('kind', 'expense')->pluck('id'))
            ->get()->keyBy('id');

        $data = $rows->map(function ($row) use ($revenueModels, $expenseModels) {
            if ($row->kind === 'revenue') {
                $revenue = $revenueModels->get($row->id);
                if (!$revenue) return null;
                return array_merge($revenue->withoutRelations()->toArray(), [
                    'kind' => 'revenue',
                    'tab' => self::tabOf($revenue->type, self::REVENUE_TABS, self::REVENUE_DEFAULT_TAB),
                    'finance_class' => FinanceService::revenueClass($revenue->type),
                    'client_name' => $revenue->booking?->client?->name ?? $revenue->visit?->client?->name,
                    'dress_names' => $revenue->booking
                        ? collect([$revenue->booking->dress, $revenue->booking->dress2, $revenue->booking->dress3])->filter()->pluck('name')->values()
                        : [],
                    // The booking's overall shop bill (covers all of its payments)
                    'bill_image_url' => $revenue->booking?->bill_image_path ? url('storage/' . $revenue->booking->bill_image_path) : null,
                ]);
            }
            $expense = $expenseModels->get($row->id);
            return $expense ? array_merge($expense->toArray(), [
                'kind' => 'expense',
                'tab' => self::tabOf($expense->category, self::EXPENSE_TABS, self::EXPENSE_DEFAULT_TAB),
                'finance_class' => FinanceService::expenseClass($expense->category),
            ]) : null;
        })->filter()->values();

        return response()->json([
            'data' => $data,
            'current_page' => $page->currentPage(),
            'last_page' => $page->lastPage(),
            'per_page' => $page->perPage(),
            'total' => $page->total(),
        ]);
    }

    private const FILTER_RULES = [
        'start_date' => 'nullable|date',
        'end_date' => 'nullable|date',
        'tab' => 'nullable|string|in:all,deliveries,bookings,salaries,operational,utilities,transfers,manufacturing,fabrics,other',
        'payment_method' => 'nullable|string|max:50',
        'search' => 'nullable|string|max:100',
        // income | insurance | operating | capital | unclassified (see FinanceService): the rows behind each summary figure
        'class' => 'nullable|string|in:income,insurance,operating,capital,unclassified',
    ];

    /**
     * Revenue and expense queries narrowed by the finance page filters (date range, tab, search, payment method).
     */
    private function filteredQueries(array $filters, ?string $method): array
    {
        $tab = $filters['tab'] ?? 'all';
        $search = trim($filters['search'] ?? '');

        $revenues = Revenue::query();
        $expenses = Expense::query();

        foreach ([[$revenues, 'payment_date'], [$expenses, 'date']] as [$query, $dateColumn]) {
            if (!empty($filters['start_date'])) {
                $query->where($dateColumn, '>=', $filters['start_date']);
            }
            if (!empty($filters['end_date'])) {
                $query->where($dateColumn, '<=', $filters['end_date']);
            }
            if ($method) {
                $query->whereRaw(self::NORMALIZED_METHOD_SQL . ' = ?', [$method]);
            }
        }

        if ($tab !== 'all') {
            $this->whereTab($revenues, 'type', self::REVENUE_TABS, self::REVENUE_DEFAULT_TAB, $tab);
            $this->whereTab($expenses, 'category', self::EXPENSE_TABS, self::EXPENSE_DEFAULT_TAB, $tab);
        }

        if (!empty($filters['class'])) {
            // income / insurance rows are revenues only; the expense classes are expenses only
            if (in_array($filters['class'], ['income', 'insurance'], true)) {
                FinanceService::whereRevenueClass($revenues, $filters['class']);
                $expenses->whereRaw('1 = 0');
            } else {
                FinanceService::whereExpenseClass($expenses, $filters['class']);
                $revenues->whereRaw('1 = 0');
            }
        }

        if ($search !== '') {
            $this->whereSearch($revenues, $search, 'notes', 'payment_date', 'type', self::REVENUE_TABS, self::REVENUE_DEFAULT_TAB, true);
            $this->whereSearch($expenses, $search, 'description', 'date', 'category', self::EXPENSE_TABS, self::EXPENSE_DEFAULT_TAB, false);
        }

        return [$revenues, $expenses];
    }

    /**
     * Per payment method totals of the transactions matching the date range, tab and search.
     * The payment method filter is ignored so every method keeps its own card.
     */
    public function paymentBreakdown(Request $request): JsonResponse
    {
        $validated = $request->validate(self::FILTER_RULES);
        [$revenues, $expenses] = $this->filteredQueries($validated, null);

        $byMethod = fn ($query) => $query->selectRaw(self::NORMALIZED_METHOD_SQL . ' as method, SUM(amount) as total, COUNT(*) as count')
            ->groupBy('method')->get()->keyBy('method');
        $revenueByMethod = $byMethod($revenues);
        $expenseByMethod = $byMethod($expenses);

        $paymentBreakdown = [];
        $paymentTotal = ['income' => 0.0, 'outcome' => 0.0, 'count' => 0];
        foreach ($revenueByMethod->keys()->merge($expenseByMethod->keys())->unique() as $method) {
            $paymentBreakdown[$method] = [
                'income' => round((float) ($revenueByMethod[$method]->total ?? 0), 2),
                'outcome' => round((float) ($expenseByMethod[$method]->total ?? 0), 2),
                'count' => (int) ($revenueByMethod[$method]->count ?? 0) + (int) ($expenseByMethod[$method]->count ?? 0),
            ];
            foreach (['income', 'outcome', 'count'] as $field) {
                $paymentTotal[$field] += $paymentBreakdown[$method][$field];
            }
        }
        $paymentTotal['income'] = round($paymentTotal['income'], 2);
        $paymentTotal['outcome'] = round($paymentTotal['outcome'], 2);

        // payment_total sums every method (including any not listed as a card) so the "total" card always matches the log
        return response()->json(['payment_breakdown' => $paymentBreakdown, 'payment_total' => $paymentTotal]);
    }

    private static function tabOf(?string $value, array $map, string $defaultTab): string
    {
        foreach ($map as $tab => $values) {
            if (in_array($value, $values, true)) {
                return $tab;
            }
        }
        return $defaultTab;
    }

    private function whereTab($query, string $column, array $map, string $defaultTab, string $tab): void
    {
        if (isset($map[$tab])) {
            $query->whereIn($column, $map[$tab]);
        } elseif ($tab === $defaultTab) {
            $query->where(fn ($q) => $q->whereNull($column)->orWhereNotIn($column, array_merge(...array_values($map))));
        } else {
            $query->whereRaw('1 = 0');
        }
    }

    private function whereSearch($query, string $search, string $textColumn, string $dateColumn, string $typeColumn, array $tabMap, string $defaultTab, bool $withClient): void
    {
        $like = '%' . addcslashes($search, '%_\\') . '%';
        $needle = mb_strtolower($search);
        $labelMatches = fn (array $labels) => array_keys(array_filter($labels, fn ($label) => str_contains(mb_strtolower($label), $needle)));

        $query->where(function ($q) use ($search, $like, $textColumn, $dateColumn, $typeColumn, $tabMap, $defaultTab, $withClient, $labelMatches) {
            $q->where($textColumn, 'like', $like);

            if ($withClient) {
                // Find matching clients once, then use the booking_id / client_id indexes (instead of a per-row EXISTS).
                $q->orWhereIn('booking_id', Booking::select('id')->whereIn(
                    'client_id',
                    Client::select('id')->where('name', 'like', $like)
                ));
            }

            foreach ($labelMatches(self::TAB_LABELS) as $tab) {
                $q->orWhere(fn ($t) => $this->whereTab($t, $typeColumn, $tabMap, $defaultTab, $tab));
            }

            if ($methods = $labelMatches(self::PAYMENT_METHOD_LABELS)) {
                $q->orWhereIn(DB::raw(self::NORMALIZED_METHOD_SQL), $methods);
            }

            $amount = str_replace([',', '+', ' '], '', $search);
            if (preg_match('/^-?\d+(\.\d+)?$/', $amount)) {
                $q->orWhereRaw('CAST(ABS(amount) AS CHAR) LIKE ?', ['%' . ltrim($amount, '-') . '%']);
            }

            // Dates are displayed as DD-MM-YYYY on the dashboard.
            if (preg_match('/^[\d\-]+$/', $search)) {
                $q->orWhereRaw("DATE_FORMAT({$dateColumn}, '%d-%m-%Y') LIKE ?", [$like]);
            }
        });
    }

    public function ledger(Request $request)
    {
        $query = FinanceTransaction::query();

        if ($type = $request->input('type')) {
            $query->where('type', $type);
        }

        if ($startDate = $request->input('start_date')) {
            $query->where('transaction_date', '>=', $startDate);
        }

        if ($endDate = $request->input('end_date')) {
            $query->where('transaction_date', '<=', $endDate);
        }

        return response()->json($query->orderByDesc('transaction_date')->paginate($request->input('per_page', 30)));
    }

    public function transfer(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'from_method' => 'required|string|max:100',
            'to_method' => 'required|string|max:100|different:from_method',
            'amount' => 'required|numeric|min:0.01',
            'date' => 'required|date',
            'notes' => 'nullable|string|max:1000',
            'receipt' => 'nullable',
            'receipt_image' => 'nullable',
        ]);

        $receiptPath = self::saveReceipt($request, 'receipt') ?? self::saveReceipt($request, 'receipt_image');

        $methodLabels = [
            'instapay' => 'إنستاباي',
            'vodafone_cash' => 'فودافون كاش',
            'cash' => 'كاش (نقدي)',
            'credit_card' => 'فيزا / كارت',
            'bank_transfer' => 'تحويل بنكي',
        ];

        $fromLabel = $methodLabels[$validated['from_method']] ?? $validated['from_method'];
        $toLabel = $methodLabels[$validated['to_method']] ?? $validated['to_method'];
        $notes = !empty($validated['notes']) ? " ({$validated['notes']})" : '';

        return DB::transaction(function () use ($validated, $receiptPath, $fromLabel, $toLabel, $notes) {
            $outDesc = "مناقلة مالية: تحويل إلى {$toLabel}{$notes}";
            $inDesc = "مناقلة مالية: وارد من {$fromLabel}{$notes}";

            $expense = Expense::create([
                'category' => 'transfer_out',
                'amount' => $validated['amount'],
                'payment_method' => $validated['from_method'],
                'description' => $outDesc,
                'date' => $validated['date'],
                'receipt_path' => $receiptPath,
            ]);

            $revenue = Revenue::create([
                'type' => 'transfer_in',
                'amount' => $validated['amount'],
                'payment_method' => $validated['to_method'],
                'notes' => $inDesc,
                'payment_date' => $validated['date'],
                'receipt_path' => $receiptPath,
            ]);

            \App\Services\ActivityLogger::log('مناقلة مالية بين الخزائن', 'Finance', null, [
                'amount' => $validated['amount'],
                'from' => $validated['from_method'],
                'to' => $validated['to_method'],
            ]);

            return response()->json([
                'message' => 'تم التحويل بين الخزائن بنجاح',
                'expense' => $expense,
                'revenue' => $revenue,
            ], 201);
        });
    }

    public function deposit(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'payment_method' => 'required|string|max:100',
            'amount' => 'required|numeric|min:0.01',
            'date' => 'required|date',
            'notes' => 'nullable|string|max:1000',
            'receipt' => 'nullable',
            'receipt_image' => 'nullable',
        ]);

        $receiptPath = self::saveReceipt($request, 'receipt') ?? self::saveReceipt($request, 'receipt_image');
        $desc = "إيداع رصيد / تغذية خزينة" . (!empty($validated['notes']) ? ": {$validated['notes']}" : '');

        $revenue = Revenue::create([
            'type' => 'capital_deposit',
            'amount' => $validated['amount'],
            'payment_method' => $validated['payment_method'],
            'notes' => $desc,
            'payment_date' => $validated['date'],
            'receipt_path' => $receiptPath,
        ]);

        \App\Services\ActivityLogger::log('إيداع رصيد بالخزينة', 'Finance', $revenue->id, [
            'amount' => $validated['amount'],
            'payment_method' => $validated['payment_method'],
        ]);

        return response()->json([
            'message' => 'تم تسجيل الإيداع بنجاح',
            'revenue' => $revenue,
        ], 201);
    }

    public function withdraw(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'payment_method' => 'required|string|max:100',
            'amount' => 'required|numeric|min:0.01',
            'date' => 'required|date',
            'notes' => 'nullable|string|max:1000',
            'receipt' => 'nullable',
            'receipt_image' => 'nullable',
        ]);

        $receiptPath = self::saveReceipt($request, 'receipt') ?? self::saveReceipt($request, 'receipt_image');
        $desc = "مسحوبات / سحب رصيد" . (!empty($validated['notes']) ? ": {$validated['notes']}" : '');

        $expense = Expense::create([
            'category' => 'owner_withdrawal',
            'amount' => $validated['amount'],
            'payment_method' => $validated['payment_method'],
            'description' => $desc,
            'date' => $validated['date'],
            'receipt_path' => $receiptPath,
        ]);

        \App\Services\ActivityLogger::log('سحب رصيد / مصروفات إدارية', 'Finance', $expense->id, [
            'amount' => $validated['amount'],
            'payment_method' => $validated['payment_method'],
        ]);

        return response()->json([
            'message' => 'تم تسجيل السحب بنجاح',
            'expense' => $expense,
        ], 201);
    }

    public function summary(Request $request, FinanceService $finance): JsonResponse
    {
        $validated = $request->validate([
            'start_date' => 'nullable|date',
            'end_date' => 'nullable|date',
        ]);

        return response()->json($finance->summary($validated['start_date'] ?? null, $validated['end_date'] ?? null));
    }
}
