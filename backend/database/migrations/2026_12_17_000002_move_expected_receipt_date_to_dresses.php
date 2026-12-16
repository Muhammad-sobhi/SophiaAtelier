<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * The expected receipt date belongs to the dress: it is entered from the dress form too (no purchase yet),
 * and the dress purchase reads it from there.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('dresses', function (Blueprint $table) {
            $table->date('expected_receipt_date')->nullable()->after('awaiting_receipt');
        });

        DB::table('dress_purchases')->whereNotNull('expected_receipt_date')->orderBy('id')->each(function ($purchase) {
            DB::table('dresses')->where('id', $purchase->dress_id)->update(['expected_receipt_date' => $purchase->expected_receipt_date]);
        });

        Schema::table('dress_purchases', function (Blueprint $table) {
            $table->dropColumn('expected_receipt_date');
        });
    }

    public function down(): void
    {
        Schema::table('dress_purchases', function (Blueprint $table) {
            $table->date('expected_receipt_date')->nullable()->after('purchase_date');
        });

        DB::table('dresses')->whereNotNull('expected_receipt_date')->orderBy('id')->each(function ($dress) {
            DB::table('dress_purchases')->where('dress_id', $dress->id)->update(['expected_receipt_date' => $dress->expected_receipt_date]);
        });

        Schema::table('dresses', function (Blueprint $table) {
            $table->dropColumn('expected_receipt_date');
        });
    }
};
