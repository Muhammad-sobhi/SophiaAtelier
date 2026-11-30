<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * Monthly sales targets: a sales employee earns a bonus by the number of bookings they made that were picked up in the month.
     * - plans: bonus tiers effective from a month, for everyone (employee_id null) or one employee
     * - adjustments: manual bonus changes, and corrections of a paid month applied to a later month
     * - locks: the month's bonus as it was when the salary was paid, so later changes never rewrite a paid month
     */
    public function up(): void
    {
        Schema::table('employees', function (Blueprint $table) {
            $table->boolean('sales_target_enabled')->default(false)->after('attendance_deductions');
        });

        Schema::create('sales_target_plans', function (Blueprint $table) {
            $table->id();
            $table->foreignId('employee_id')->nullable()->constrained()->cascadeOnDelete();
            $table->date('effective_from'); // first day of a month
            $table->json('tiers'); // [{min, amount, extra}], ascending by min
            $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();

            $table->index(['employee_id', 'effective_from']);
        });

        Schema::create('sales_bonus_adjustments', function (Blueprint $table) {
            $table->id();
            $table->foreignId('employee_id')->constrained()->cascadeOnDelete();
            $table->char('month', 7); // bonus month it is added to (Y-m)
            $table->decimal('amount', 12, 2); // negative = deduction
            $table->string('reason', 500);
            $table->string('type', 20)->default('manual'); // manual | correction
            $table->char('source_month', 7)->nullable(); // correction: the paid month it corrects
            $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();

            $table->index(['employee_id', 'month']);
        });

        Schema::create('sales_bonus_locks', function (Blueprint $table) {
            $table->id();
            $table->foreignId('employee_id')->constrained()->cascadeOnDelete();
            $table->char('month', 7);
            $table->string('period_key', 32); // salary period whose payment locked it
            $table->unsignedInteger('conversions');
            $table->json('booking_ids');
            $table->json('tiers')->nullable(); // the plan's tiers at lock time, so later plan edits do not change this month
            $table->json('tier')->nullable();
            $table->decimal('amount', 12, 2); // tier bonus (amount + extra)
            // Live state last accepted by the manager (applied or ignored); differences are measured from it
            $table->json('settled_booking_ids');
            $table->decimal('settled_amount', 12, 2);
            $table->timestamps();

            $table->unique(['employee_id', 'month']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('sales_bonus_locks');
        Schema::dropIfExists('sales_bonus_adjustments');
        Schema::dropIfExists('sales_target_plans');
        Schema::table('employees', function (Blueprint $table) {
            $table->dropColumn('sales_target_enabled');
        });
    }
};
