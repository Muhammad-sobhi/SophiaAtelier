<?php

namespace Tests\Feature;

use App\Models\Booking;
use App\Models\Client;
use App\Models\Employee;
use App\Models\EmployeeSalaryPayment;
use App\Models\User;
use Carbon\Carbon;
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

    /** A booking made on the given day, for a wedding months later unless a pickup day is given */
    private function booking(string $bookedOn, string $status = 'confirmed', ?string $sales = 'ساره', ?string $pickup = null): Booking
    {
        $pickup ??= Carbon::parse($bookedOn)->addMonths(3)->toDateString();

        return Booking::factory()->create([
            'client_id' => Client::factory()->create()->id,
            'sales_name' => $sales,
            'status' => $status,
            'booking_date' => $bookedOn,
            'event_date' => $pickup,
            'pickup_scheduled_on' => $pickup,
        ]);
    }

    private function saraConversions(string $month): int
    {
        return collect($this->getJson("/api/sales-targets/report?month={$month}")->assertOk()->json('rows'))
            ->firstWhere('employee_id', $this->sara->id)['conversions'];
    }

    private function marchRow(): array
    {
        return collect($this->getJson('/api/sales-targets/report?month=2031-03')->assertOk()->json('rows'))
            ->firstWhere('employee_id', $this->sara->id);
    }

    public function test_new_bookings_of_the_month_reach_a_tier_and_are_added_to_the_salary()
    {
        $this->booking('2031-03-01');
        $this->booking('2031-03-15', 'picked_up', 'سارة', '2031-03-20'); // made and handed over in the month: counted once
        $this->booking('2031-03-31');
        $this->booking('2031-03-20', 'cancelled');
        $this->booking('2031-03-21', 'pending'); // not confirmed yet
        $this->booking('2031-02-28', 'picked_up', 'ساره', '2031-03-10'); // made earlier, only handed over in the month
        $this->booking('2031-04-01');

        $row = $this->marchRow();
        $this->assertSame('bookings', $row['basis']);
        $this->assertSame(3, $row['conversions']);
        $this->assertSame(3, $row['bookings']);
        $this->assertSame(3, $row['tier']['min']);
        $this->assertEquals(2400, $row['tier_bonus']);
        $this->assertNull($row['next_tier']);

        $payroll = collect($this->getJson('/api/payroll/summary?year=2031&month=3')->assertOk()->json())
            ->firstWhere('employee_id', $this->sara->id);
        $this->assertEquals(2400, $payroll['sales_bonus']);
        $this->assertEquals(3000 + 2400, $payroll['net_salary']);
    }

    public function test_months_before_december_2026_still_count_pickups()
    {
        $this->booking('2026-10-05', 'picked_up', 'ساره', '2026-11-20');
        $this->booking('2026-11-05', 'picked_up', 'ساره', '2026-12-10'); // November booking handed over in December
        $this->booking('2026-11-30');
        $this->booking('2026-12-01');
        $this->booking('2026-12-31', 'returned', 'ساره', '2027-01-05');
        $this->booking('2027-01-01');

        $this->assertSame('pickups', $this->getJson('/api/sales-targets/report?month=2026-11')->json('basis'));
        $this->assertSame(1, $this->saraConversions('2026-11'));
        $this->assertSame('bookings', $this->getJson('/api/sales-targets/report?month=2026-12')->json('basis'));
        $this->assertSame(2, $this->saraConversions('2026-12'));
        $this->assertSame(1, $this->saraConversions('2027-01'));
    }

    public function test_bookings_without_a_known_sales_name_are_listed_as_unassigned()
    {
        $this->booking('2031-03-02');
        $noName = $this->booking('2031-03-03', 'confirmed', null);
        $unknown = $this->booking('2031-03-04', 'confirmed', 'اسم مش موجود');
        $this->booking('2031-03-05', 'cancelled', null);
        $this->booking('2031-04-05', 'confirmed', null);

        $report = $this->getJson('/api/sales-targets/report?month=2031-03')->assertOk()->json();
        $this->assertSame([$noName->id, $unknown->id], array_column($report['unassigned'], 'booking_id'));
        $this->assertSame($noName->client->name, $report['unassigned'][0]['client_name']);
        $this->assertSame(1, $this->marchRow()['conversions']);
    }

    public function test_bookings_made_before_the_change_and_picked_up_after_it_are_listed_as_uncounted()
    {
        $delivered = $this->booking('2026-10-05', 'picked_up', 'ساره', '2026-12-10');
        $expected = $this->booking('2026-11-30', 'confirmed', 'سارة', '2026-12-31');
        $noName = $this->booking('2026-11-01', 'returned', null, '2026-12-05');
        $january = $this->booking('2026-11-02', 'confirmed', 'سارة', '2027-01-03');
        $this->booking('2026-11-03', 'cancelled', 'سارة', '2026-12-11');
        $this->booking('2026-11-04', 'picked_up', 'سارة', '2026-11-30'); // counted in November as a pickup
        $this->booking('2026-12-01', 'picked_up', 'سارة', '2026-12-20'); // counted in December as a new booking

        $uncounted = fn (string $month) => $this->getJson("/api/sales-targets/report?month={$month}")->assertOk()->json('uncounted');
        [$sara, $unknown] = $uncounted('2026-12');
        $this->assertSame('سارة', $sara['employee_name']);
        $this->assertSame([2, 1], [$sara['total'], $sara['delivered']]);
        $this->assertSame([$delivered->id, $expected->id], array_column($sara['bookings'], 'booking_id'));
        $this->assertSame([true, false], array_column($sara['bookings'], 'delivered'));
        $this->assertSame('2026-12-10', $sara['bookings'][0]['pickup_date']);
        $this->assertNull($unknown['employee_name']);
        $this->assertSame([$noName->id], array_column($unknown['bookings'], 'booking_id'));

        $this->assertSame([$january->id], array_column($uncounted('2027-01')[0]['bookings'], 'booking_id'));
        $this->assertSame([], $uncounted('2026-11'));
        // Every active booking is counted once or listed once
        $this->assertSame(1, $this->saraConversions('2026-11'));
        $this->assertSame(1, $this->saraConversions('2026-12'));
    }

    public function test_tiers_set_for_pickups_are_flagged_until_a_plan_for_new_bookings_is_saved()
    {
        $november = $this->postJson('/api/sales-targets/plans', [
            'effective_from' => '2026-11', 'tiers' => [['min' => 1, 'amount' => 100]],
        ])->assertCreated()->json('id');
        $outdated = fn (string $month) => $this->getJson("/api/sales-targets/report?month={$month}")->assertOk()->json('outdated_plan_ids');

        $this->assertSame([], $outdated('2026-11'));
        $this->assertSame([$november], $outdated('2026-12'));

        $this->booking('2026-11-01', 'picked_up', 'سارة', '2026-11-20');
        $this->booking('2026-12-02');
        $this->postJson('/api/sales-targets/plans', [
            'effective_from' => '2026-12', 'tiers' => [['min' => 1, 'amount' => 700]],
        ])->assertCreated();
        $this->assertSame([], $outdated('2026-12'));

        // The new tiers leave November as it was
        $bonus = fn (string $month) => collect($this->getJson("/api/sales-targets/report?month={$month}")->json('rows'))
            ->firstWhere('employee_id', $this->sara->id)['tier_bonus'];
        $this->assertEquals(100, $bonus('2026-11'));
        $this->assertEquals(700, $bonus('2026-12'));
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
        $this->assertStringContainsString('-1 إلغاء', $april['adjustments'][0]['reason']);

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
