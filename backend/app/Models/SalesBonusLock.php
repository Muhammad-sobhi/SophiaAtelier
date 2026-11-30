<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class SalesBonusLock extends Model
{
    protected $fillable = [
        'employee_id', 'month', 'period_key', 'conversions', 'booking_ids', 'tiers', 'tier', 'amount',
        'settled_booking_ids', 'settled_amount',
    ];

    protected function casts(): array
    {
        return [
            'booking_ids' => 'array',
            'tiers' => 'array',
            'tier' => 'array',
            'settled_booking_ids' => 'array',
            'amount' => 'decimal:2',
            'settled_amount' => 'decimal:2',
        ];
    }
}
