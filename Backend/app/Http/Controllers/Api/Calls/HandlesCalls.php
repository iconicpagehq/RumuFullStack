<?php

namespace App\Http\Controllers\Api\Calls;

use App\Http\Resources\CallResource;
use App\Models\CallLog;
use App\Models\CallRecordingAccessLog;
use App\Models\EnterpriseMembership;
use App\Models\Lead;
use App\Services\Calls\CallAccessService;
use App\Services\Calls\CallMetricsService;
use App\Services\Calls\CallRecordingService;
use App\Services\Calls\CallService;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\Request;
use Illuminate\Validation\ValidationException;

trait HandlesCalls
{
    abstract protected function callScope(Request $request): Builder;

    abstract protected function assertCallAccess(Request $request, CallLog $call): void;

    abstract protected function assertLeadAccess(Request $request, Lead $lead): void;

    abstract protected function callMembership(Request $request): ?EnterpriseMembership;

    abstract protected function canDeleteRecording(Request $request, CallLog $call): bool;

    public function summary(Request $request)
    {
        $payload = app(CallMetricsService::class)->payload($this->callScope($request), 5);
        $payload['recent'] = CallResource::collection($payload['recent']);

        return $this->success($payload);
    }

    public function index(Request $request)
    {
        $query = $this->callScope($request)->withLeadRelation();

        if ($statuses = $this->listFilter($request->input('status'))) {
            $query->whereIn('status', $statuses);
        }

        if ($disposition = $request->input('disposition')) {
            $query->where('disposition', $disposition);
        }

        if ($leadId = $request->input('lead_id')) {
            $query->where('lead_id', $leadId);
        }

        if ($source = $request->input('source')) {
            if (in_array($source, CallLog::SOURCES, true)) {
                $query->where('source', $source);
            }
        }

        if ($agentId = $request->input('agent_id')) {
            $query->where('initiated_by', $agentId);
        }

        if ($request->boolean('with_recording')) {
            $query->where('recording_status', CallLog::RECORDING_AVAILABLE)
                ->whereNull('recording_deleted_at');
        }

        if ($search = trim((string) $request->input('search'))) {
            $query->where(function (Builder $inner) use ($search) {
                $inner->where('lead_name', 'like', "%{$search}%")
                    ->orWhere('lead_phone', 'like', "%{$search}%");
            });
        }

        if ($from = $request->input('date_from')) {
            $query->whereDate('created_at', '>=', $from);
        }

        if ($to = $request->input('date_to')) {
            $query->whereDate('created_at', '<=', $to);
        }

        $statusCounts = $this->callScope($request)
            ->selectRaw('status, COUNT(*) as total')
            ->groupBy('status')
            ->pluck('total', 'status');

        $paginator = $query
            ->latest('started_at')
            ->latest('id')
            ->paginate(min(100, max(1, (int) $request->input('per_page', 20))));

        $resource = CallResource::collection($paginator);
        $payload = $resource->response()->getData(true);

        return response()->json([
            'success' => true,
            'data' => $payload['data'] ?? [],
            'meta' => array_merge($payload['meta'] ?? [], [
                'status_counts' => (object) $statusCounts->all(),
            ]),
            'message' => null,
        ]);
    }

    public function initiate(Request $request)
    {
        return $this->error('Calling is available in the Rumu Android app.', 410);
    }

    /**
     * Save a call that already happened on the handset.
     *
     * The app places the call through the device dialer and posts the session
     * afterwards. A retried request with the same `client_call_id` returns the
     * existing call instead of creating a duplicate.
     */
    public function appCall(Request $request)
    {
        $backfillDays = max(1, (int) config('calls.limits.backfill_days', 180));
        $futureLimit = now()->addMinutes(5)->toIso8601String();

        // Normalization mapping for camelCase, aliases, and alternate keys
        $normalize = [
            'clientCallId' => 'client_call_id',
            'session_id' => 'client_call_id',
            'local_call_id' => 'client_call_id',
            'call_id' => 'client_call_id',
            'deviceUuid' => 'device_uuid',
            'leadId' => 'lead_id',
            'phoneNumber' => 'phone',
            'phone_number' => 'phone',
            'startedAt' => 'started_at',
            'endedAt' => 'ended_at',
            'duration' => 'duration_seconds',
            'durationSeconds' => 'duration_seconds',
            'consentTimestamp' => 'consent_confirmed_at',
            'consent_timestamp' => 'consent_confirmed_at',
            'consentConfirmedAt' => 'consent_confirmed_at',
            'consentConfirmed' => 'consent_confirmed',
            'matchedVia' => 'matched_via',
            'matchConfidence' => 'match_confidence',
            'matchMethod' => 'match_method',
            'callLogRowId' => 'call_log_row_id',
            'callLogTimestamp' => 'call_log_timestamp',
            'callLogDuration' => 'call_log_duration',
            'phoneAccountId' => 'phone_account_id',
            'phoneAccountComponent' => 'phone_account_component',
            'workSimResult' => 'work_sim_result',
            'recorderFileName' => 'recorder_file_name',
            'recorderMimeType' => 'recorder_mime_type',
            'recorderDuration' => 'recorder_duration',
            'recorderSourceUri' => 'recorder_source_uri',
        ];
        foreach ($normalize as $from => $to) {
            if ($request->has($from) && !$request->has($to)) {
                $request->merge([$to => $request->input($from)]);
            }
        }

        // Auto-fill device_uuid if omitted
        if (!$request->filled('device_uuid')) {
            $request->merge(['device_uuid' => 'app-device']);
        }

        // Auto-derive timestamps if duration_seconds is provided but one of the dates is missing
        $durationSeconds = (int) ($request->input('duration_seconds') ?? 0);
        if ($request->filled('started_at') && !$request->filled('ended_at')) {
            try {
                $request->merge(['ended_at' => \Carbon\Carbon::parse($request->input('started_at'))->addSeconds($durationSeconds)->toIso8601String()]);
            } catch (\Throwable) {}
        } elseif (!$request->filled('started_at') && $request->filled('ended_at')) {
            try {
                $request->merge(['started_at' => \Carbon\Carbon::parse($request->input('ended_at'))->subSeconds($durationSeconds)->toIso8601String()]);
            } catch (\Throwable) {}
        } elseif (!$request->filled('started_at') && !$request->filled('ended_at')) {
            $now = now();
            $request->merge([
                'started_at' => $now->copy()->subSeconds($durationSeconds)->toIso8601String(),
                'ended_at' => $now->toIso8601String(),
            ]);
        }

        // Support boolean consent or consent timestamp as confirmation
        if ($request->has('consent_confirmed_at') && !$request->has('consent_confirmed')) {
            $request->merge(['consent_confirmed' => '1']);
        } elseif ($request->has('consent_confirmed')) {
            $val = $request->input('consent_confirmed');
            if (is_bool($val) || $val === 1 || $val === '1' || $val === 'true') {
                $request->merge(['consent_confirmed' => '1']);
            }
        }

        if (!$request->filled('direction')) {
            $request->merge(['direction' => 'outbound']);
        }
        if (!$request->filled('status')) {
            $request->merge(['status' => CallLog::STATUS_COMPLETED]);
        }

        $validated = $request->validate([
            'client_call_id' => 'required|string|max:64',
            'device_uuid' => 'nullable|string|max:64',
            'edition' => 'nullable|string|in:realtor,enterprise',
            'lead_id' => 'nullable|integer',
            'phone' => 'nullable|string|max:32',
            'direction' => 'nullable|in:outbound,inbound',
            'started_at' => [
                'required',
                'date',
                'before_or_equal:' . $futureLimit,
                'after_or_equal:' . now()->subDays($backfillDays)->toIso8601String(),
            ],
            'ended_at' => [
                'required',
                'date',
                'after_or_equal:started_at',
                'before_or_equal:' . $futureLimit,
            ],
            'duration_seconds' => 'required|integer|min:0|max:14400',
            'status' => 'required|in:' . implode(',', [
                CallLog::STATUS_COMPLETED,
                CallLog::STATUS_NO_ANSWER,
                CallLog::STATUS_FAILED,
                CallLog::STATUS_CANCELED,
            ]),
            'disposition' => 'nullable|in:' . implode(',', CallLog::DISPOSITIONS),
            'notes' => 'nullable|string|max:2000',
            'consent_confirmed' => 'required|accepted',
            'consent_confirmed_at' => 'nullable|date',
            'matched_via' => 'nullable|string|max:32',
            'match_method' => 'nullable|string|max:32',
            'match_confidence' => 'nullable|numeric|min:0|max:1',
            'call_log_row_id' => 'nullable|string|max:64',
            'call_log_timestamp' => 'nullable|string|max:64',
            'call_log_duration' => 'nullable|integer',
            'phone_account_id' => 'nullable|string|max:128',
            'phone_account_component' => 'nullable|string|max:255',
            'work_sim_result' => 'nullable|string|max:128',
            'recorder_file_name' => 'nullable|string|max:255',
            'recorder_mime_type' => 'nullable|string|max:64',
            'recorder_duration' => 'nullable|integer',
            'recorder_source_uri' => 'nullable|string|max:500',
            'call_log_metadata' => 'nullable|array',
            'diagnostics' => 'nullable|array',
            'client_metadata' => 'nullable|array',
            'client_metadata.app_version' => 'nullable|string|max:32',
            'client_metadata.device_model' => 'nullable|string|max:128',
            'client_metadata.os_version' => 'nullable|string|max:32',
            'client_metadata.recorder_source' => 'nullable|string|max:64',
            'client_metadata.original_filename' => 'nullable|string|max:191',
            'client_metadata.match_confidence' => 'nullable|numeric|min:0|max:1',
            'client_metadata.match_method' => 'nullable|string|max:32',
        ]);

        if (empty($validated['lead_id']) && empty($validated['phone'])) {
            throw ValidationException::withMessages([
                'lead_id' => ['Either lead_id or phone is required.'],
            ]);
        }

        $lead = null;
        if (!empty($validated['lead_id'])) {
            $lead = Lead::find($validated['lead_id']);
        }

        // If lead_id not provided or not found, match by phone in current scope
        if (!$lead && !empty($validated['phone'])) {
            $cleanPhone = preg_replace('/[^0-9]/', '', (string) $validated['phone']);
            $last10 = substr($cleanPhone, -10);
            $membership = $this->callMembership($request);
            if ($membership) {
                $lead = Lead::where('enterprise_id', $membership->enterprise_id)
                    ->where(function ($q) use ($last10) {
                        $q->where('phone', 'like', "%{$last10}%")
                          ->orWhere('custom_fields', 'like', "%{$last10}%");
                    })
                    ->first();
            } else {
                $lead = Lead::whereNull('enterprise_id')
                    ->forRealtor($request->user()->id)
                    ->where(function ($q) use ($last10) {
                        $q->where('phone', 'like', "%{$last10}%")
                          ->orWhere('custom_fields', 'like', "%{$last10}%");
                    })
                    ->first();
            }
        }

        if (!$lead && !empty($validated['phone'])) {
            $rawPhone = (string) $validated['phone'];
            $cleanDigits = preg_replace('/[^0-9]/', '', $rawPhone);
            $normalizedPhone = strlen($cleanDigits) === 10 ? ('91' . $cleanDigits) : $cleanDigits;
            $callerName = (string) ($request->input('lead_name')
                ?: $request->input('name')
                ?: $request->input('contact_name')
                ?: ("Caller +" . $normalizedPhone));

            $membership = $this->callMembership($request);
            if ($membership) {
                $lead = Lead::create([
                    'enterprise_id' => $membership->enterprise_id,
                    'team_id' => $membership->team_id,
                    'assigned_to' => $membership->user_id,
                    'name' => $callerName,
                    'phone' => $normalizedPhone,
                    'status' => 'new',
                    'enterprise_stage' => 'new',
                    'priority' => 'medium',
                    'source' => 'other',
                ]);
            } else {
                $user = $request->user();
                $defaultCampaignId = $user->campaigns()->where('status', 'active')->latest()->value('id')
                    ?: $user->campaigns()->latest()->value('id');

                $lead = Lead::create([
                    'campaign_id' => $defaultCampaignId,
                    'name' => $callerName,
                    'phone' => $normalizedPhone,
                    'status' => 'new',
                    'source' => 'mobile_call',
                ]);
            }

            if (!isset($validated['matched_via'])) {
                $validated['matched_via'] = 'auto_created';
            }
        }

        if (!$lead) {
            abort(404, 'Lead not found for the provided lead_id or phone.');
        }

        $this->assertLeadAccess($request, $lead);

        // Normalize direction and match metadata
        $validated['direction'] = $validated['direction'] ?? 'outbound';
        if (isset($validated['match_confidence']) && !isset($validated['client_metadata']['match_confidence'])) {
            $validated['client_metadata']['match_confidence'] = $validated['match_confidence'];
        }
        if (isset($validated['match_method']) && !isset($validated['client_metadata']['match_method'])) {
            $validated['client_metadata']['match_method'] = $validated['match_method'];
        }
        if (isset($validated['matched_via'])) {
            $validated['client_metadata']['match_method'] = $validated['matched_via'];
        }

        $call = app(CallService::class)->registerAppCall(
            $request->user(),
            $lead,
            $this->callMembership($request),
            $validated,
            (string) ($validated['device_uuid'] ?? 'app-device')
        );

        $created = $call->wasRecentlyCreated;

        return $this->success(
            new CallResource($call),
            $created ? 'Call saved. The recording will sync separately.' : 'This call was already saved.',
            $created ? 201 : 200
        );
    }

    /**
     * Attach the local handset recording to an app call.
     */
    public function uploadAppRecording(Request $request, CallLog $call)
    {
        $this->assertCallAccess($request, $call);

        $file = $request->file('recording') ?: $request->file('audio') ?: $request->file('file');
        if (!$file) {
            throw ValidationException::withMessages([
                'recording' => ['An audio file is required in recording, audio, or file parameter.'],
            ]);
        }

        $validated = $request->validate([
            'matched_via' => 'nullable|string|max:32',
            'match_method' => 'nullable|string|max:32',
            'original_filename' => 'nullable|string|max:191',
            'sha256' => 'nullable|string|size:64',
        ]);

        if (!empty($validated['match_method']) && empty($validated['matched_via'])) {
            $validated['matched_via'] = $validated['match_method'];
        }

        $result = app(CallService::class)->attachAppRecording(
            $request->user(),
            $call,
            $file,
            $validated
        );

        return response()->json([
            'success' => true,
            'data' => new CallResource($result['call']),
            'duplicate_recording' => $result['duplicate'],
            'message' => $result['duplicate']
                ? 'This recording was already uploaded.'
                : 'Recording uploaded.',
        ]);
    }

    public function show(Request $request, CallLog $call)
    {
        $this->assertCallAccess($request, $call);

        return $this->success(new CallResource(
            $call->load(['lead:id,name,phone,campaign_id', 'initiator:id,name,avatar', 'team:id,name'])
        ));
    }

    public function updateDisposition(Request $request, CallLog $call)
    {
        $this->assertCallAccess($request, $call);

        $validated = $request->validate([
            'disposition' => 'required|in:' . implode(',', CallLog::DISPOSITIONS),
            'notes' => 'nullable|string|max:2000',
        ]);

        $call = app(CallService::class)->updateDisposition(
            $call,
            $validated['disposition'],
            $validated['notes'] ?? null
        );

        // The lead is always accessible when the call is visible in the current scope.
        $call->load(['lead:id,name,phone,campaign_id', 'initiator:id,name,avatar', 'team:id,name']);

        return $this->success(new CallResource($call), 'Call outcome saved.');
    }

    public function recording(Request $request, CallLog $call)
    {
        $this->assertCallAccess($request, $call);

        if ($call->recording_status === CallLog::RECORDING_EXPIRED || $call->recording_deleted_at) {
            return $this->error('This recording has expired or was deleted.', 410);
        }

        if (!$call->hasRecordedAudio()) {
            return $this->error(
                $call->recording_status === CallLog::RECORDING_PENDING
                    ? 'The recording is still being prepared. Try again in a minute.'
                    : 'No recording is available for this call.',
                409
            );
        }

        $path = app(CallRecordingService::class)->absolutePath($call);

        if (!$path) {
            return $this->error('The recording file is missing.', 410);
        }

        CallRecordingAccessLog::create([
            'call_log_id' => $call->id,
            'user_id' => $request->user()?->id,
            'action' => $request->boolean('download') ? 'download' : 'stream',
            'ip_address' => $request->ip(),
            'user_agent' => substr((string) $request->userAgent(), 0, 255),
        ]);

        $extension = pathinfo($path, PATHINFO_EXTENSION) ?: 'mp3';
        $filename = 'call-' . $call->uuid . '.' . $extension;

        return response()->file($path, [
            'Content-Type' => $call->recording_mime ?: 'audio/mpeg',
            'Content-Disposition' => ($request->boolean('download') ? 'attachment' : 'inline')
                . '; filename="' . $filename . '"',
            'Cache-Control' => 'private, no-store',
            'X-Content-Type-Options' => 'nosniff',
        ]);
    }

    public function deleteRecording(Request $request, CallLog $call)
    {
        abort_unless($this->canDeleteRecording($request, $call), 403);

        if (!$call->hasRecordedAudio()) {
            return $this->error('No recording is available to delete.', 422);
        }

        app(CallRecordingService::class)->delete($call);

        CallRecordingAccessLog::create([
            'call_log_id' => $call->id,
            'user_id' => $request->user()?->id,
            'action' => 'delete',
            'ip_address' => $request->ip(),
            'user_agent' => substr((string) $request->userAgent(), 0, 255),
        ]);

        return $this->success(null, 'Recording deleted.');
    }

    public function importRecording(Request $request)
    {
        $validated = $request->validate([
            'lead_id' => 'required|integer',
            'recording' => 'required|file|max:51200',
            'recorded_at' => 'required|date|before_or_equal:now',
            'duration_seconds' => 'required|integer|min:1|max:14400',
            'direction' => 'nullable|in:outbound,inbound',
            'disposition' => 'nullable|in:' . implode(',', CallLog::DISPOSITIONS),
            'notes' => 'nullable|string|max:2000',
        ]);

        $lead = Lead::find($validated['lead_id']);

        if (!$lead) {
            abort(404);
        }

        $this->assertLeadAccess($request, $lead);

        $call = app(CallService::class)->importRecording(
            $request->user(),
            $lead,
            $this->callMembership($request),
            $request->file('recording'),
            $validated
        );

        return $this->success(new CallResource($call), 'Recording imported.', 201);
    }

    public function profile(Request $request)
    {
        return $this->success(app(CallService::class)->profile($request->user()));
    }

    public function updateProfile(Request $request)
    {
        $validated = $request->validate([
            'agent_number' => 'required|string|max:20',
            'auto_record' => 'nullable|boolean',
            'consent_notice' => 'nullable|boolean',
        ]);

        $profile = app(CallService::class)->updateProfile($request->user(), $validated);

        return $this->success($profile, 'Call settings saved.');
    }

    private function listFilter(mixed $value): array
    {
        if (!$value) {
            return [];
        }

        $values = is_array($value) ? $value : explode(',', (string) $value);
        $values = array_values(array_intersect(array_map('trim', $values), CallLog::STATUSES));

        if (!$values) {
            throw ValidationException::withMessages([
                'status' => ['Select a valid call status.'],
            ]);
        }

        return $values;
    }
}
