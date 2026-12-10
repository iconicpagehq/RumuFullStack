<?php
use Illuminate\Support\Facades\Route;
use Illuminate\Http\Request;
use App\Models\Lead;
use App\Models\WhatsApp\WhatsAppAccount;

Route::post('automation/flat-enquiries/eligible', function (Request $request) {
    abort_unless(app()->environment('local'), 404);
    $token = config('flat_enquiries.token');
    abort_unless($token && hash_equals($token, (string) $request->bearerToken()), 403);
    $from = (string) $request->input('from');
    $at = (int) $request->input('timestamp');
    $deny = response()->json(['eligible' => false]);
    if (!preg_match('/^91[6-9]\d{9}$/D', $from) || $at < time()-86400 || $at > time()+60) return $deny;
    if (!WhatsAppAccount::where('company_id', 1)->where('phone_number_id', '763294643524050')
        ->where('is_default', true)->where('status', 'connected')->exists()) return $deny;
    $leads = Lead::with('campaign')
        ->where(fn ($q) => $q->where('status', 'qualified')->orWhere('enterprise_stage', 'qualified'))
        ->whereIn('id', function ($q) use ($at) {
            $q->select('source_id')->from('flat_enquiry_events')
                ->where('kind', 'welcome')->where('state', 'accepted')->whereNotNull('provider_id')
                ->where('updated_at', '<=', date('Y-m-d H:i:s', $at));
        })->lazyById(100);
    foreach ($leads as $lead) {
        $digits = preg_replace('/\D/', '', (string) $lead->phone);
        if (($digits === $from || $digits === substr($from, 2))
            && data_get($lead->custom_fields, 'whatsapp_opt_in') === true
            && $lead->flatEnquiryEnterpriseId() === 1) return response()->json(['eligible' => true]);
    }
    return $deny;
})->middleware('throttle:60,1');
