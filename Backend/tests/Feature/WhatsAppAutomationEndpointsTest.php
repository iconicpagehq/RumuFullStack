<?php

namespace Tests\Feature\WhatsApp;

use App\Models\InventoryProject;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class WhatsAppAutomationEndpointsTest extends TestCase
{
    use RefreshDatabase;

    public function test_automation_routes_require_the_configured_bearer_token(): void
    {
        config(['flat_enquiries.token' => 'automation-secret']);

        $this->postJson('/api/automation/inventory/search', [
            'city' => 'Pune', 'layout' => '2_bhk', 'budget' => 100,
        ])->assertForbidden();

        $this->withToken('wrong-token')->postJson('/api/automation/whatsapp-enquiries/save', [
            'phone' => '919876543210', 'intent' => 'buy',
        ])->assertForbidden();
    }

    public function test_inventory_search_filters_and_returns_the_requested_aggregates(): void
    {
        config(['flat_enquiries.token' => 'automation-secret']);

        $user = User::factory()->create();
        $createProject = fn (string $name, string $city, string $status = 'active') => InventoryProject::create([
            'user_id' => $user->id,
            'name' => $name,
            'city' => $city,
            'status' => $status,
        ]);
        $createUnit = function (InventoryProject $project, string $unitNumber, string $layout, int $price, string $status = 'available') {
            $floor = $project->towers()->create(['name' => 'Tower '.$unitNumber])
                ->floors()->create(['floor_number' => 1]);
            $floor->units()->create([
                'unit_number' => $unitNumber,
                'layout' => $layout,
                'base_price' => $price,
                'availability_status' => $status,
            ]);
        };

        $zuluProject = $createProject('Zulu Homes', 'Pune');
        $createUnit($zuluProject, '101', '2_bhk', 400);
        $createUnit($zuluProject, '102', '2_bhk', 200);
        $createUnit($zuluProject, '103', '2_bhk', 0);
        $createUnit($zuluProject, '104', '2_bhk', 150, 'booked');
        $createUnit($createProject('Alpha Homes', 'PUNE'), '201', '2_bhk', 250);
        $createUnit($createProject('Other Layout', 'Pune'), '301', '1_bhk', 100);
        $createUnit($createProject('Other City', 'Mumbai'), '401', '2_bhk', 100);
        $createUnit($createProject('Inactive Homes', 'Pune', 'inactive'), '501', '2_bhk', 100);

        $this->withToken('automation-secret')
            ->postJson('/api/automation/inventory/search', [
                'city' => 'pune', 'layout' => '2_bhk', 'budget' => 300,
            ])
            ->assertOk()
            ->assertExactJson(['matches' => 2, 'lowest' => 200, 'example' => 'Alpha Homes']);

        $this->withToken('automation-secret')
            ->postJson('/api/automation/inventory/search', [
                'city' => 'pune', 'layout' => '2_bhk', 'budget' => 0,
            ])
            ->assertOk()
            ->assertExactJson(['matches' => 4, 'lowest' => 0, 'example' => 'Alpha Homes']);
    }

    public function test_saving_an_enquiry_preserves_existing_criteria_when_new_values_are_empty(): void
    {
        config(['flat_enquiries.token' => 'automation-secret']);

        $this->withToken('automation-secret')->postJson('/api/automation/whatsapp-enquiries/save', [
            'phone' => '919876543210',
            'intent' => 'buy',
            'city' => 'Pune',
            'layout' => '2_bhk',
            'budget' => 5000000,
            'lang' => 'en',
        ])->assertOk()->assertExactJson(['ok' => true]);

        $this->withToken('automation-secret')->postJson('/api/automation/whatsapp-enquiries/save', [
            'phone' => '919876543210',
            'intent' => 'rent',
            'city' => '',
            'layout' => '',
            'budget' => 0,
        ])->assertOk()->assertExactJson(['ok' => true]);

        $this->assertDatabaseCount('rumu_whatsapp_enquiries', 1);
        $this->assertDatabaseHas('rumu_whatsapp_enquiries', [
            'phone' => '919876543210',
            'intent' => 'rent',
            'city' => 'Pune',
            'layout' => '2_bhk',
            'budget' => 5000000,
            'lang' => 'hinglish',
        ]);
    }
}
