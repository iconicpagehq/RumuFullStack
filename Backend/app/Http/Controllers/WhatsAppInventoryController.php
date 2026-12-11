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
            'city' => ['required', 'string', 'max:255'],
            'layout' => ['required', 'string', 'in:'.implode(',', InventoryUnit::LAYOUTS)],
            'budget' => ['required', 'integer', 'min:0'],
        ]);

        $query = DB::table('inventory_units as u')
            ->join('inventory_floors as f', 'f.id', '=', 'u.inventory_floor_id')
            ->join('inventory_towers as t', 't.id', '=', 'f.inventory_tower_id')
            ->join('inventory_projects as p', 'p.id', '=', 't.inventory_project_id')
            ->where('u.availability_status', InventoryUnit::STATUS_AVAILABLE)
            ->where('u.layout', $input['layout'])
            ->where('p.status', 'active')
            ->whereNull('u.deleted_at')
            ->whereNull('p.deleted_at')
            ->whereRaw('LOWER(p.city) = LOWER(?)', [$input['city']]);

        if ($input['budget'] > 0) {
            $query->whereBetween('u.base_price', [1, $input['budget']]);
        }

        $result = $query->selectRaw('COUNT(*) AS matches, MIN(u.base_price) AS lowest, MIN(p.name) AS example')
            ->first();

        return response()->json([
            'matches' => (int) $result->matches,
            'lowest' => $result->lowest === null ? null : (int) $result->lowest,
            'example' => $result->example === null ? null : (string) $result->example,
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
