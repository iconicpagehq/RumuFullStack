<?php

namespace App\Http\Controllers\Api\Mobile;

use App\Http\Controllers\Api\ApiController;
use App\Http\Controllers\Api\Calls\HandlesCalls;
use App\Models\CallLog;
use App\Models\EnterpriseMembership;
use App\Models\Lead;
use App\Services\Calls\CallAccessService;
use App\Services\Enterprise\EnterpriseHierarchyService;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\Request;

class MobileCallController extends ApiController
{
    use HandlesCalls;

    protected function callScope(Request $request): Builder
    {
        $user = $request->user();
        if ($user->role === 'enterprise') {
            $membership = $this->callMembership($request);
            return app(CallAccessService::class)->enterpriseQuery($membership);
        }

        return app(CallAccessService::class)->realtorQuery($user->id);
    }

    protected function assertCallAccess(Request $request, CallLog $call): void
    {
        $user = $request->user();
        if ($user->role === 'enterprise') {
            $membership = $this->callMembership($request);
            abort_unless(
                app(CallAccessService::class)->visibleToEnterprise($call, $membership),
                404
            );
            return;
        }

        abort_unless(
            app(CallAccessService::class)->visibleToRealtor($call, $user->id),
            404
        );
    }

    protected function assertLeadAccess(Request $request, Lead $lead): void
    {
        $user = $request->user();
        if ($user->role === 'enterprise') {
            $membership = $this->callMembership($request);
            abort_unless(
                app(EnterpriseHierarchyService::class)->leadVisible($lead, $membership),
                404
            );
            return;
        }

        $ownsLead = $lead->enterprise_id === null
            && Lead::whereNull('enterprise_id')
                ->forRealtor($user->id)
                ->whereKey($lead->id)
                ->exists();

        abort_unless($ownsLead, 404);
    }

    protected function callMembership(Request $request): ?EnterpriseMembership
    {
        $user = $request->user();
        if ($user->role === 'enterprise') {
            return $user->activeEnterpriseMembership();
        }
        return null;
    }

    protected function canDeleteRecording(Request $request, CallLog $call): bool
    {
        $user = $request->user();
        if ($user->role === 'enterprise') {
            return app(CallAccessService::class)->canDeleteRecordingEnterprise($call, $this->callMembership($request));
        }

        return app(CallAccessService::class)->canDeleteRecordingRealtor($call, $user->id);
    }
}
