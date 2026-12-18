<?php

namespace App\Http\Controllers;

use App\Models\InventoryUnit;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

class WhatsAppInventoryController extends Controller
{
    public function search(Request $request)
    {
        $this->authorizeAutomationRequest($request);

        // This test workflow must never search another tenant's data.
        abort_unless(app()->environment('local'), 403);
        $expected = preg_replace('/\D/', '', (string) env('FLAT_ENQUIRY_DEMO_PHONE'));
        $phone = preg_replace('/\D/', '', (string) $request->input('phone'));
        abort_unless($expected !== '' && hash_equals($expected, $phone), 403);
        $enterprise = DB::table('enterprises')->where('email', 'rumu-demo@example.test')->whereNull('deleted_at')->value('id');
        abort_unless($enterprise, 403);

        $input = $request->validate([
            'page' => ['nullable', 'integer', 'min:1', 'max:100'],
            'city' => ['nullable', 'string', 'max:255'],
            'layout' => ['nullable', 'string', 'in:'.implode(',', InventoryUnit::LAYOUTS)],
            'budget' => ['nullable', 'integer', 'min:0', 'max:1000000000000'],
        ]);

        $query = DB::table('inventory_units as u')
            ->join('inventory_floors as f', 'f.id', '=', 'u.inventory_floor_id')
            ->join('inventory_towers as t', 't.id', '=', 'f.inventory_tower_id')
            ->join('inventory_projects as p', 'p.id', '=', 't.inventory_project_id')
            ->where('u.availability_status', InventoryUnit::STATUS_AVAILABLE)
            ->where('p.status', 'active')
            ->where('p.enterprise_id', $enterprise)
            ->where('p.slug', 'like', 'rumu-whatsapp-demo-v1-%')
            ->whereNull('u.deleted_at')
            ->whereNull('p.deleted_at');

        $city = trim((string) ($input['city'] ?? ''));
        $aliases = ['bangalore'=>'Bengaluru','bengaluru'=>'Bengaluru','delhi'=>'Delhi NCR','noida'=>'Delhi NCR','gurgaon'=>'Delhi NCR','gurugram'=>'Delhi NCR','new delhi'=>'Delhi NCR','ncr'=>'Delhi NCR','bombay'=>'Mumbai','nashik'=>'Nashik','nasik'=>'Nashik'];
        $city = $aliases[strtolower($city)] ?? $city;
        $page = (int) ($input['page'] ?? 1);
        $layout = $input['layout'] ?? null;
        $budget = (int) ($input['budget'] ?? 0);

        if ($city !== '') {
            $query->whereRaw('LOWER(TRIM(p.city)) = LOWER(?)', [$city]);
        }
        if ($layout) {
            $query->where('u.layout', $layout);
        }
        if ($budget > 0) {
            $query->whereBetween('u.base_price', [1, $budget]);
        }

        $result = (clone $query)
            ->selectRaw('COUNT(*) AS matches, MIN(CASE WHEN u.base_price > 0 THEN u.base_price ELSE NULL END) AS lowest, MIN(p.name) AS example')
            ->first();

        $listings = (clone $query)
            ->selectRaw('u.id, p.name AS title, p.city, p.location AS locality, u.layout, u.carpet_area, u.base_price AS price, u.notes AS amenities, 1 AS available')
            ->orderBy('p.city')->orderBy('u.base_price')->orderBy('u.id')
            ->forPage($page, 5)
            ->get();

        $cities = (clone $query)
            ->whereNotNull('p.city')
            ->where('p.city', '<>', '')
            ->distinct()
            ->orderBy('p.city')
            ->limit(20)
            ->pluck('p.city');

        return response()->json([
            'demo' => true,
            'page' => $page,
            'has_more' => $page * 5 < (int) $result->matches,
            'matches' => (int) $result->matches,
            'lowest' => $result->lowest === null ? null : (int) $result->lowest,
            'example' => $result->example === null ? null : (string) $result->example,
            'cities' => $cities,
            'listings' => $listings,
        ]);
    }

    public function saveEnquiry(Request $request)
    {
        $this->authorizeAutomationRequest($request);

        $input = $request->validate([
            'phone' => ['required', 'string', 'max:255'],
            'intent' => ['required', 'string', 'max:255'],
            'city' => ['sometimes', 'nullable', 'string', 'max:255'],
            'layout' => ['sometimes', 'nullable', 'string', 'max:255'],
            'budget' => ['sometimes', 'integer', 'min:0'],
            'lang' => ['sometimes', 'nullable', 'string', 'max:255'],
        ]);

        $existing = DB::table('rumu_whatsapp_enquiries')->where('phone', $input['phone'])->first();
        $city = trim((string) ($input['city'] ?? ''));
        $layout = trim((string) ($input['layout'] ?? ''));
        $budget = (int) ($input['budget'] ?? 0);

        DB::table('rumu_whatsapp_enquiries')->updateOrInsert(
            ['phone' => $input['phone']],
            [
                'intent' => $input['intent'],
                'city' => $city !== '' ? $city : $existing?->city,
                'layout' => $layout !== '' ? $layout : $existing?->layout,
                'budget' => $budget > 0 ? $budget : ($existing?->budget ?? 0),
                'lang' => trim((string) ($input['lang'] ?? '')) ?: 'hinglish',
                'updated_at' => now(),
            ],
        );

        return response()->json(['ok' => true]);
    }

    private function authorizeAutomationRequest(Request $request): void
    {
        $token = config('flat_enquiries.token');
        abort_unless($token && hash_equals($token, (string) $request->bearerToken()), 403);
    }
}
