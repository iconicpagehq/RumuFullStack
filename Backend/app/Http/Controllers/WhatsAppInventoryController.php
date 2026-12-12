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

        $input = $request->validate([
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
            ->whereNull('u.deleted_at')
            ->whereNull('p.deleted_at');

        $city = trim((string) ($input['city'] ?? ''));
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
            ->selectRaw('p.name AS title, p.city AS city, u.layout AS layout, COUNT(*) AS available, MIN(CASE WHEN u.base_price > 0 THEN u.base_price ELSE NULL END) AS price')
            ->groupBy('p.id', 'p.name', 'p.city', 'u.layout')
            ->orderBy('p.city')
            ->orderBy('p.name')
            ->orderBy('u.layout')
            ->limit(8)
            ->get();

        $cities = (clone $query)
            ->whereNotNull('p.city')
            ->where('p.city', '<>', '')
            ->distinct()
            ->orderBy('p.city')
            ->limit(20)
            ->pluck('p.city');

        return response()->json([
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
