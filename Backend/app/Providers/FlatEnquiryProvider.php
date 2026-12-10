<?php

namespace App\Providers;

use App\Models\Lead;
use App\Models\WhatsApp\WhatsAppMessage;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\ServiceProvider;

class FlatEnquiryProvider extends ServiceProvider
{
    public function boot(): void
    {
        if (!config('flat_enquiries.token')) {
            return;
        }

        if ($this->app->environment('local') && !$this->app->routesAreCached()) {
            \Illuminate\Support\Facades\Route::middleware('api')->prefix('api')
                ->group(base_path('routes/rumu-demo-eligibility.php'));
        }

        Lead::saved(function (Lead $lead) {
            $optedInNow = $lead->wasChanged('custom_fields')
                && data_get($lead->getOriginal('custom_fields'), 'whatsapp_opt_in') !== true
                && data_get($lead->custom_fields, 'whatsapp_opt_in') === true;

            foreach (['status', 'enterprise_stage'] as $field) {
                if (($lead->wasRecentlyCreated || $lead->wasChanged($field) || $optedInNow)
                    && $lead->$field === 'qualified' && $lead->flatEnquiryEnterpriseId()
                    && data_get($lead->custom_fields, 'whatsapp_opt_in') === true) {
                    $this->record('welcome', $lead->id);
                    return;
                }
            }
        });

        WhatsAppMessage::created(function (WhatsAppMessage $message) {
            if ($message->direction === 'incoming' && in_array($message->type, ['text', 'button', 'interactive'], true) && $message->company_id) {
                $this->record('question', $message->id);
            }
        });
    }

    private function record(string $kind, int $id): void
    {
        DB::table('flat_enquiry_events')->insertOrIgnore([
            'kind' => $kind, 'source_id' => $id,
            'created_at' => now(), 'updated_at' => now(),
        ]);
    }
}
