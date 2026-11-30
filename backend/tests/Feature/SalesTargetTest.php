<?php

namespace Tests\Feature;

use App\Models\Booking;
use App\Models\Client;
use App\Models\Employee;
use App\Models\EmployeeSalaryPayment;
use App\Models\User;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class SalesTargetTest extends TestCase
{
    private Employee $sara;

    protected function setUp(): void
    {
        parent::setUp();
        $this->travelTo('2031-04-10 12:00:00');
        Sanctum::actingAs(User::create(['name' => 'Boss', 'email' => 'zz-st-boss@test.local', 'password' => 'secret123', 'role' => 'admin']));
        $this->sara = Employee::create([
            'name' => 'سارة', 'daily_rate' => 100, 'pay_cycle' => 'monthly', 'attendance_deductions' => false,
            'sales_target_enabled' => true,
        ]);
        $this->postJson('/api/sales-targets/plans', [
            'effective_from' => '2031-03',
            'tiers' => [['min' => 3, 'amount' => 1900, 'extra' => 500], ['min' => 2, 'amount' => 1500]],
        ])->assertCreated();
    }

    private function booking(string $pickup, string $status = 'picked_up', string $sales = 'ساره'): Booking
    {
        return Booking::factory()->create([
            'client_id' => Client::factory()->create()->id,
            'sales_name' => $sales,
            'status' => $status,
            'booking_date' => '2031-01-05',
            'event_date' => $pickup,
            'pickup_scheduled_on' => $pickup,
        ]);
    }

    private function marchRow(): array
    {
        return collect($this->getJson('/api/sales-targets/report?month=2031-03')->assertOk()->json('rows'))
            ->firstWhere('employee_id', $this->sara->id);
    }

    public function test_pickups_in_the_month_reach_a_tier_and_are_added_to_the_salary()
    {
        $this->booking('2031-03-02');
        $this->booking('2031-03-15', 'returned');
        $this->booking('2031-03-31');
        $this->booking('2031-03-20', 'cancelled');
        $this->booking('2031-03-21', 'confirmed'); // not picked up yet
        $this->booking('2031-04-01');

        $row = $this->marchRow();
        $this->assertSame(3, $row['conversions']);
        $this->assertSame(3, $row['tier']['min']);
        $this->assertEquals(2400, $row['tier_bonus']);
        $this->assertNull($row['next_tier']);

        $payroll = collect($this->getJson('/api/payroll/summary?year=2031&month=3')->assertOk()->json())
            ->firstWhere('employee_id', $this->sara->id);
        $this->assertEquals(2400, $payroll['sales_bonus']);
        $this->assertEquals(3000 + 2400, $payroll['net_salary']);
    }

    public function test_disabled_employee_and_employee_plan()
    {
        $this->booking('2031-03-02');
        $this->booking('2031-03-03');

        $this->putJson("/api/sales-targets/employees/{$this->sara->id}", ['enabled' => false])->assertOk();
        $this->assertEquals(0, $this->marchRow()['tier_bonus']);

        $this->putJson("/api/sales-targets/employees/{$this->sara->id}", ['enabled' => true])->assertOk();
        $this->postJson('/api/sales-targets/plans', [
            'employee_id' => $this->sara->id,
            'effective_from' => '2031-03',
            'tiers' => [['min' => 1, 'amount' => 700]],
        ])->assertCreated();
        $row = $this->marchRow();
        $this->assertTrue($row['has_own_plan']);
        $this->assertEquals(700, $row['tier_bonus']);
    }

    public function test_paid_month_is_locked_and_a_cancellation_can_be_deducted_from_a_later_month()
    {
        $this->booking('2031-03-02');
        $this->booking('2031-03-03');
        $cancelled = $this->booking('2031-03-04');

        $this->postJson('/api/payroll/payments', [
            'employee_id' => $this->sara->id, 'period_start' => '2031-03-01', 'amount' => 5400,
            'payment_method' => 'cash', 'payment_date' => '2031-04-01',
        ])->assertCreated();

        $cancelled->update(['status' => 'cancelled']);
        $row = $this->marchRow();
        $this->assertTrue($row['locked']);
        $this->assertEquals(2400, $row['tier_bonus']);
        $this->assertEquals(-900, $row['difference']['amount']);
        $this->assertSame([$cancelled->id], $row['difference']['removed_booking_ids']);

        // A paid month cannot be adjusted
        $this->postJson('/api/sales-targets/adjustments', [
            'employee_id' => $this->sara->id, 'month' => '2031-03', 'amount' => 100, 'reason' => 'x',
        ])->assertStatus(422);

        $this->postJson('/api/sales-targets/settle', [
            'employee_id' => $this->sara->id, 'month' => '2031-03', 'action' => 'apply',
        ])->assertOk();
        $this->assertEquals(0, $this->marchRow()['difference']['amount']);

        $april = collect($this->getJson('/api/sales-targets/report?month=2031-04')->json('rows'))->firstWhere('employee_id', $this->sara->id);
        $this->assertEquals(-900, $april['total']);
        $this->assertSame('2031-03', $april['adjustments'][0]['source_month']);

        // Undoing the March salary unlocks March and drops the unpaid correction
        $this->deleteJson('/api/payroll/payments/' . EmployeeSalaryPayment::first()->id)->assertOk();
        $this->assertFalse($this->marchRow()['locked']);
        $this->assertEquals(1500, $this->marchRow()['tier_bonus']);
        $april = collect($this->getJson('/api/sales-targets/report?month=2031-04')->json('rows'))->firstWhere('employee_id', $this->sara->id);
        $this->assertEquals(0, $april['total']);
    }

    public function test_ignoring_a_difference_and_manual_adjustments()
    {
        $this->booking('2031-03-02');
        $this->postJson('/api/payroll/payments', [
            'employee_id' => $this->sara->id, 'period_start' => '2031-03-01', 'amount' => 3000,
            'payment_method' => 'cash', 'payment_date' => '2031-04-01',
        ])->assertCreated();
        $this->booking('2031-03-30'); // recorded late: now 2 conversions

        $this->assertEquals(1500, $this->marchRow()['difference']['amount']);
        $this->postJson('/api/sales-targets/settle', [
            'employee_id' => $this->sara->id, 'month' => '2031-03', 'action' => 'ignore',
        ])->assertOk();
        $this->assertEquals(0, $this->marchRow()['difference']['amount']);
        $this->assertEquals(0, $this->marchRow()['tier_bonus']);

        $res = $this->postJson('/api/sales-targets/adjustments', [
            'employee_id' => $this->sara->id, 'month' => '2031-04', 'amount' => 250, 'reason' => 'مجهود إضافي',
        ])->assertCreated();
        $this->assertEquals(250, $res->json('total'));
    }

    public function test_tiers_validation_and_permissions()
    {
        $this->postJson('/api/sales-targets/plans', [
            'effective_from' => '2031-13', 'tiers' => [['min' => 2, 'amount' => 1], ['min' => 2, 'amount' => 3]],
        ])->assertStatus(422)->assertJsonValidationErrors(['effective_from', 'tiers.0.min']);

        $staff = Employee::create(['name' => 'Staff', 'email' => 'zz-st-staff@test.local', 'password' => 'staff123', 'permissions' => ['/dashboard/attendance']]);
        Sanctum::actingAs(User::where('email', $staff->email)->first());
        $this->getJson('/api/sales-targets/report?month=2031-03')->assertOk();
        $this->postJson('/api/sales-targets/plans', ['effective_from' => '2031-03', 'tiers' => [['min' => 1, 'amount' => 1]]])->assertForbidden();
        $this->getJson('/api/sales-targets/my-progress')->assertOk()->assertJsonPath('progress', null);
    }

    public function test_my_progress_shows_the_next_tier()
    {
        $this->sara->update(['email' => 'zz-st-sara@test.local', 'password' => 'sara1234']);
        $this->booking('2031-04-02');
        Sanctum::actingAs(User::where('email', 'zz-st-sara@test.local')->first());

        $progress = $this->getJson('/api/sales-targets/my-progress')->assertOk()->json('progress');
        $this->assertSame(1, $progress['conversions']);
        $this->assertSame(1, $progress['remaining_to_next']);
        $this->assertEquals(1500, $progress['next_tier']['amount']);
    }
}
