<?php

namespace Tests\Feature;

use App\Models\Booking;
use App\Models\Client;
use App\Models\Dress;
use App\Models\Expense;
use App\Models\User;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class DressAwaitingReceiptTest extends TestCase
{
    private function payload(Dress $dress, array $overrides = []): array
    {
        return array_merge([
            'dress_id' => $dress->id,
            'type' => 'shared',
            'partner_name' => 'نور سامح',
            'dress_total_price' => 500000,
            'amount' => 250000,
            'purchase_date' => '2026-12-10',
            'awaiting_receipt' => true,
            'expected_receipt_date' => '2027-01-16',
            'payments' => [
                ['amount' => 50000, 'due_date' => '2026-12-10', 'paid' => true, 'paid_date' => '2026-12-10', 'payment_method' => 'cash'],
                ['amount' => 200000, 'due_date' => '2027-01-10', 'paid' => false],
            ],
        ], $overrides);
    }

    private function listedIds(string $query = ''): array
    {
        return collect($this->getJson('/api/dresses?per_page=all' . $query)->assertOk()->json())->pluck('id')->all();
    }

    public function test_a_dress_not_received_yet_is_recorded_and_paid_but_hidden_until_received()
    {
        $admin = User::factory()->create(['role' => 'admin']);
        Sanctum::actingAs($admin);
        $dress = Dress::factory()->create(['is_website_visible' => true]);

        $res = $this->postJson('/api/dress-purchases', $this->payload($dress))
            ->assertCreated()
            ->assertJsonPath('dress.awaiting_receipt', true)
            ->assertJsonPath('dress.expected_receipt_date', '2027-01-16');
        $purchaseId = $res->json('id');

        // The paid installment is already an expense, so the money side is recorded from day one
        $this->assertSame(1, Expense::where('category', 'dress_purchase')->count());

        // Hidden from pickers and the website; staff pages ask for it explicitly
        $this->assertNotContains($dress->id, $this->listedIds());
        $this->assertContains($dress->id, $this->listedIds('&include_unreceived=1'));
        $this->assertSame(1, collect($this->getJson('/api/dresses?per_page=all&include_unreceived=1')->json())->firstWhere('id', $dress->id)['awaiting_receipt'] ? 1 : 0);

        $this->app['auth']->forgetGuards();
        $this->getJson("/api/dresses/{$dress->id}")->assertNotFound();
        $this->assertNotContains($dress->id, $this->listedIds('&include_unreceived=1'));

        // Received from the purchase itself
        Sanctum::actingAs($admin);
        $this->postJson("/api/dress-purchases/{$purchaseId}/receive", ['received_date' => '2027-01-16'])
            ->assertOk()
            ->assertJsonPath('dress.awaiting_receipt', false)
            ->assertJsonPath('received_date', '2027-01-16');
        $this->assertContains($dress->id, $this->listedIds());
        $this->postJson("/api/dress-purchases/{$purchaseId}/receive")->assertStatus(422);
    }

    public function test_editing_a_purchase_with_the_toggle_off_marks_the_dress_received()
    {
        Sanctum::actingAs(User::factory()->create(['role' => 'admin']));
        $dress = Dress::factory()->create();
        $id = $this->postJson('/api/dress-purchases', $this->payload($dress))->assertCreated()->json('id');

        $this->putJson("/api/dress-purchases/{$id}", $this->payload($dress, ['awaiting_receipt' => false]))
            ->assertOk()->assertJsonPath('dress.awaiting_receipt', false)->assertJsonPath('dress.expected_receipt_date', null);
        $this->assertContains($dress->id, $this->listedIds());
    }

    public function test_a_dress_with_an_active_booking_cannot_be_marked_not_received()
    {
        Sanctum::actingAs(User::factory()->create(['role' => 'admin']));
        $dress = Dress::factory()->create();
        $client = Client::create(['name' => 'Bride', 'phone' => '01000000000', 'city' => 'القاهرة']);
        Booking::create(['client_id' => $client->id, 'dress_id' => $dress->id, 'booking_date' => '2099-03-05', 'event_date' => '2099-03-20', 'status' => 'confirmed', 'total_amount' => 10000]);

        $this->postJson('/api/dress-purchases', $this->payload($dress))->assertStatus(422)->assertJsonValidationErrors('awaiting_receipt');
    }

    public function test_a_dress_can_be_added_as_not_received_and_marked_received_from_the_dress_form()
    {
        Sanctum::actingAs(User::factory()->create(['role' => 'admin']));
        $base = ['name' => 'isbrida', 'category_id' => \App\Models\Category::factory()->create()->id, 'designer_id' => \App\Models\Designer::factory()->create()->id];

        // The expected date is required while the dress is awaited
        $this->postJson('/api/dresses', $base + ['awaiting_receipt' => true])->assertStatus(422)->assertJsonValidationErrors('expected_receipt_date');

        $id = $this->postJson('/api/dresses', $base + ['awaiting_receipt' => true, 'expected_receipt_date' => '2027-01-16'])
            ->assertCreated()->assertJsonPath('awaiting_receipt', true)->json('id');
        $this->assertNotContains($id, $this->listedIds());
        $this->assertContains($id, $this->listedIds('&include_unreceived=1'));

        $this->putJson("/api/dresses/{$id}", ['awaiting_receipt' => false])
            ->assertOk()->assertJsonPath('awaiting_receipt', false)->assertJsonPath('expected_receipt_date', null);
        $this->assertContains($id, $this->listedIds());
    }
}
