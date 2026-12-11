<?php

namespace App\Http\Controllers\Api\Realtor;

use App\Http\Controllers\Api\ApiController;
use App\Http\Resources\LeadResource;
use App\Models\Campaign;
use App\Models\Lead;
use App\Services\InventoryAvailabilityService;
use App\Services\LeadInventorySyncService;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;
use Illuminate\Http\Request;

class LeadController extends ApiController
{
    public function __construct(
        private LeadInventorySyncService $leadInventory,
        private InventoryAvailabilityService $availabilityService
    ) {}

    public function index(Request $request, Campaign $campaign)
    {
        $this->authorize('viewAny', [Lead::class, $campaign]);

        $leads = $campaign->leads()
            ->with(['inventoryUnit.floor.tower.project'])
            ->recent()
            ->paginate(20);

        return $this->paginated(LeadResource::collection($leads));
    }

    public function all(Request $request)
    {
        $query = $this->globalLeadQuery($request);

        if ($status = $request->input('status')) {
            $query->where('status', $status);
        }

        if ($campaignId = $request->input('campaign_id')) {
            $query->where('campaign_id', $campaignId);
        }

        if ($priority = $request->input('priority')) {
            $query->where('priority', $priority);
        }

        $statusCounts = $this->globalLeadQuery($request)
            ->selectRaw('status, COUNT(*) as count')
            ->groupBy('status')
            ->pluck('count', 'status');

        $paginator = $query->with(['campaign', 'inventoryUnit.floor.tower.project'])
            ->latest()
            ->paginate((int) $request->input('per_page', 20));

        return response()->json([
            'success' => true,
            'data' => LeadResource::collection($paginator->items())->resolve($request),
            'meta' => [
                'current_page' => $paginator->currentPage(),
                'last_page' => $paginator->lastPage(),
                'per_page' => $paginator->perPage(),
                'total' => $paginator->total(),
                'status_counts' => (object) $statusCounts->all(),
            ],
        ]);
    }

    public function export(Request $request)
    {
        $query = $this->globalLeadQuery($request)
            ->with('campaign:id,name')
            ->when($request->filled('status'), fn ($inner) => $inner->where('status', $request->string('status')))
            ->when($request->filled('campaign_id'), fn ($inner) => $inner->where('campaign_id', $request->integer('campaign_id')))
            ->latest();

        $filename = 'my_leads_' . now()->format('Ymd_His') . '.csv';

        return response()->streamDownload(function () use ($query) {
            $out = fopen('php://output', 'w');
            fputcsv($out, ['Lead ID', 'Name', 'Phone', 'Email', 'Company', 'Campaign', 'Status', 'Priority', 'Source', 'Budget Min', 'Budget Max', 'Deal Value', 'Created At']);
            $query->cursor()->each(function (Lead $lead) use ($out) {
                fputcsv($out, array_map(fn ($value) => $this->csvSafe($value), [
                    $lead->id,
                    $lead->name,
                    $lead->phone,
                    $lead->email,
                    $lead->company,
                    $lead->campaign?->name,
                    $lead->status,
                    $lead->priority,
                    $lead->source,
                    $lead->budget_min,
                    $lead->budget_max,
                    $lead->deal_value,
                    $lead->created_at?->toDateTimeString(),
                ]));
            });
            fclose($out);
        }, $filename, ['Content-Type' => 'text/csv']);
    }

    private function globalLeadQuery(Request $request)
    {
        return Lead::query()
            ->whereNull('enterprise_id')
            ->forRealtor($request->user()->id)
            ->when($request->filled('search'), function ($query) use ($request) {
                $search = $request->string('search');
                $query->where(function ($inner) use ($search) {
                    $inner->where('name', 'like', "%{$search}%")
                        ->orWhere('email', 'like', "%{$search}%")
                        ->orWhere('phone', 'like', "%{$search}%")
                        ->orWhere('company', 'like', "%{$search}%");
                });
            });
    }

    private function csvSafe(mixed $value): string
    {
        $string = $value === null ? '' : (string) $value;

        if ($string !== '' && preg_match('/^[=+\-@\t\r]/', $string)) {
            return "'" . $string;
        }

        return $string;
    }

    public function store(Request $request, Campaign $campaign)
    {
        $this->authorize('create', [Lead::class, $campaign]);

        if (!$request->user()->canAddLeadToCampaign($campaign)) {
            return $this->error('You have reached the lead limit for this campaign. Please upgrade your plan.', 403);
        }

        $rules = $this->leadInventory->leadValidationRules();
        $rules['name'] = 'required|string|max:255';
        $rules['phone'] = 'required|string|max:25';
        $rules['email'] = 'nullable|email|max:255';
        $rules['source'] = 'required|string|max:100';
        $rules['assigned_to'] = 'required|exists:users,id';
        $rules['alternate_phone'] = 'nullable|string|max:25';
        $rules['whatsapp_number'] = 'nullable|string|max:25';
        $rules['lead_date'] = 'nullable|date';

        $validated = $request->validate($rules);

        $customFields = $validated['custom_fields'] ?? [];
        if (!empty($validated['alternate_phone'])) {
            $customFields['alternate_phone'] = $validated['alternate_phone'];
        }
        if (!empty($validated['whatsapp_number'])) {
            $customFields['whatsapp_number'] = $validated['whatsapp_number'];
        }
        if (!empty($validated['lead_date'])) {
            $customFields['lead_date'] = $validated['lead_date'];
        }
        $customFields['lead_source'] = $validated['source'];

        $lead = $campaign->leads()->create([
            'name' => $validated['name'],
            'email' => $validated['email'] ?? null,
            'phone' => $validated['phone'],
            'company' => $validated['company'] ?? null,
            'status' => $validated['status'] ?? 'new',
            'source' => $validated['source'],
            'assigned_to' => $validated['assigned_to'],
            'assigned_at' => now(),
            'custom_fields' => $this->leadInventory->mergeProjectNameFromUnit(
                $customFields,
                $validated['inventory_unit_id'] ?? null
            ),
            'inventory_unit_id' => $validated['inventory_unit_id'] ?? null,
        ]);

        try {
            $this->leadInventory->sync(
                $lead,
                $validated['inventory_unit_id'] ?? null,
                null,
                $request->user()
            );
        } catch (\InvalidArgumentException $e) {
            $lead->delete();

            return $this->error($e->getMessage(), 422);
        }

        if (!empty($validated['note'])) {
            $lead->addNote($validated['note'], $request->user()->id);
        }

        $lead->load(['campaign', 'inventoryUnit.floor.tower.project', 'notes.user', 'assignee']);

        return $this->success(new LeadResource($lead), 'Lead created.', 201);
    }

    public function show(Lead $lead)
    {
        $this->authorize('view', $lead);

        $lead->load([
            'notes.user',
            'campaign',
            'inventoryUnit.floor.wing',
            'inventoryUnit.floor.tower.project',
            'assignee',
        ]);

        return $this->success(new LeadResource($lead));
    }

    public function update(Request $request, Lead $lead)
    {
        $this->authorize('update', $lead);

        $rules = $this->leadInventory->leadValidationRules();
        $rules['name'] = 'required|string|max:255';
        $rules['phone'] = 'required|string|max:25';
        $rules['email'] = 'nullable|email|max:255';
        $rules['source'] = 'required|string|max:100';
        $rules['assigned_to'] = 'required|exists:users,id';
        $rules['alternate_phone'] = 'nullable|string|max:25';
        $rules['whatsapp_number'] = 'nullable|string|max:25';
        $rules['lead_date'] = 'nullable|date';

        $validated = $request->validate($rules);

        $previousUnitId = $lead->inventory_unit_id;
        $customFields = $validated['custom_fields'] ?? $lead->custom_fields ?? [];
        if ($request->has('alternate_phone')) {
            $customFields['alternate_phone'] = $validated['alternate_phone'];
        }
        if ($request->has('whatsapp_number')) {
            $customFields['whatsapp_number'] = $validated['whatsapp_number'];
        }
        if ($request->has('lead_date')) {
            $customFields['lead_date'] = $validated['lead_date'];
        }
        if (!empty($validated['source'])) {
            $customFields['lead_source'] = $validated['source'];
        }

        $lead->update([
            'name' => $validated['name'],
            'email' => $validated['email'] ?? null,
            'phone' => $validated['phone'],
            'company' => $validated['company'] ?? null,
            'status' => $validated['status'],
            'source' => $validated['source'],
            'assigned_to' => $validated['assigned_to'],
            'custom_fields' => $this->leadInventory->mergeProjectNameFromUnit(
                $customFields,
                $validated['inventory_unit_id'] ?? null
            ),
            'inventory_unit_id' => $validated['inventory_unit_id'] ?? null,
        ]);

        try {
            $this->leadInventory->sync(
                $lead->fresh(),
                $validated['inventory_unit_id'] ?? null,
                $previousUnitId,
                $request->user()
            );
        } catch (\InvalidArgumentException $e) {
            return $this->error($e->getMessage(), 422);
        }

        $lead->load(['campaign', 'inventoryUnit.floor.tower.project', 'notes.user', 'assignee']);

        return $this->success(new LeadResource($lead), 'Lead updated.');
    }

    public function assignableEmployees(Request $request)
    {
        $user = $request->user();
        if ($user->enterprise_id) {
            $members = \App\Models\User::where('enterprise_id', $user->enterprise_id)
                ->select('id', 'name', 'email', 'role')
                ->orderBy('name')
                ->get();
            return $this->success($members);
        }

        $users = \App\Models\User::select('id', 'name', 'email', 'role')
            ->orderBy('name')
            ->get();

        return $this->success($users);
    }

    public function updateStatus(Request $request, Lead $lead)
    {
        $this->authorize('updateStatus', $lead);

        $validated = $request->validate([
            'status' => 'required|in:new,contacted,qualified,proposal,negotiation,won,lost,converted,follow_up',
        ]);

        $inputStatus = $validated['status'];
        $status = $inputStatus;
        if ($inputStatus === 'converted') {
            $status = 'won';
        } elseif ($inputStatus === 'follow_up') {
            $status = 'contacted';
        }

        $lead->update([
            'status' => $status,
            'enterprise_stage' => $inputStatus,
            'won_at' => $status === 'won' ? ($lead->won_at ?? now()) : null,
        ]);

        if ($inputStatus === 'qualified') {
            try {
                Http::timeout(5)
                    ->withHeaders(['iconicpages' => config('services.n8n.webhook_secret')])
                    ->post(config('services.n8n.qualified_webhook_url'), [
                        'lead_id' => $lead->id,
                        'name' => $lead->name,
                        'phone' => preg_replace('/\D+/', '', (string) $lead->phone),
                    ])
                    ->throw();
            } catch (\Throwable $exception) {
                Log::warning('Failed to send qualified lead webhook.', [
                    'lead_id' => $lead->id,
                    'exception' => $exception->getMessage(),
                ]);
            }
        }

        $this->availabilityService->syncFromLeadStatus($lead->fresh(), $request->user());
        
        $noteText = $inputStatus === 'converted'
            ? 'Lead converted to customer'
            : ('Status updated to ' . ucfirst($inputStatus === 'follow_up' ? 'Follow up' : $inputStatus));
        $lead->addNote($noteText, $request->user()->id);

        $lead->load(['campaign', 'inventoryUnit.floor.tower.project', 'notes.user']);

        return $this->success(new LeadResource($lead), 'Status updated.');
    }

    public function addNote(Request $request, Lead $lead)
    {
        $this->authorize('addNote', $lead);

        $validated = $request->validate([
            'note' => 'required|string',
        ]);

        $note = $lead->addNote($validated['note'], $request->user()->id);
        $note->load('user');

        return $this->success([
            'note' => [
                'id' => $note->id,
                'note' => $note->note,
                'created_at' => $note->created_at?->toIso8601String(),
            ],
        ], 'Note added.', 201);
    }

    public function destroy(Lead $lead)
    {
        $this->authorize('delete', $lead);

        $lead->delete();

        return $this->success(null, 'Lead deleted.');
    }

    public function resendMetaCapi(Lead $lead)
    {
        $this->authorize('update', $lead);

        if (empty($lead->meta_lead_id)) {
            return $this->error('This lead has no Meta lead ID.', 422);
        }

        event(new \App\Events\LeadStatusUpdated($lead));

        return $this->success(null, 'Meta event resent successfully.');
    }
}
