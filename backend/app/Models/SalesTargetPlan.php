<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class SalesTargetPlan extends Model
{
    protected $fillable = ['employee_id', 'effective_from', 'tiers', 'created_by'];

    protected function casts(): array
    {
        return [
            'effective_from' => 'date:Y-m-d',
            'tiers' => 'array',
        ];
    }

    public function employee(): BelongsTo
    {
        return $this->belongsTo(Employee::class);
    }
}
