<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * A dress that was bought (or shared with a bride) but has not reached the shop yet: its purchase and payments
 * are recorded from day one, while the dress stays out of the website, bookings and availability until it is received.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('dresses', function (Blueprint $table) {
            $table->boolean('awaiting_receipt')->default(false)->after('status');
        });

        Schema::table('dress_purchases', function (Blueprint $table) {
            $table->date('expected_receipt_date')->nullable()->after('purchase_date');
            $table->date('received_date')->nullable()->after('expected_receipt_date');
        });
    }

    public function down(): void
    {
        Schema::table('dress_purchases', function (Blueprint $table) {
            $table->dropColumn(['expected_receipt_date', 'received_date']);
        });
        Schema::table('dresses', function (Blueprint $table) {
            $table->dropColumn('awaiting_receipt');
        });
    }
};
