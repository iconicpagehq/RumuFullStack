<?php

use Illuminate\Foundation\Inspiring;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\Schedule;
use Illuminate\Support\Facades\Log;

Artisan::command('inspire', function () {
    $this->comment(Inspiring::quote());
})->purpose('Display an inspiring quote');

// Daily maintenance and hygiene
Schedule::command('auth:clear-resets')->daily();
Schedule::command('queue:prune-batches --hours=48')->daily();

// Refresh long-lived Meta tokens for active social pages
Schedule::call(function () {
    $activePages = \App\Models\Social\SocialPage::where('is_active', true)
        ->whereIn('platform', ['facebook', 'instagram'])
        ->get();

    foreach ($activePages as $page) {
        try {
            \App\Jobs\Social\RefreshMetaToken::dispatch($page->id);
        } catch (\Throwable $e) {
            Log::warning("Scheduled token refresh failed for page #{$page->id}: {$e->getMessage()}");
        }
    }
})->weekly()->name('refresh-meta-tokens');


Artisan::command('rumu:work-enquiries {--once}', function () {
    if (!app()->environment('local') || !filled(config('flat_enquiries.token'))) {
        $this->error('Use a local environment with FLAT_ENQUIRY_TOKEN configured.');
        return 1;
    }

    $this->info('Processing pending Rumu enquiries. Stop with Ctrl+C.');
    do {
        $request = \Illuminate\Http\Request::create('/api/automation/flat-enquiries/process', 'POST');
        $request->headers->set('Authorization', 'Bearer '.config('flat_enquiries.token'));
        $result = app(\App\Http\Controllers\FlatEnquiryController::class)(
            $request, app(\App\Services\WhatsApp\WhatsAppService::class)
        )->getData(true);
        if ($result['state'] !== 'idle' || $this->option('once')) {
            $this->line(json_encode($result));
        }
        if ($this->option('once')) {
            return $result['state'] === 'review' ? 1 : 0;
        }
        if ($result['state'] === 'idle') {
            sleep(3);
        }
    } while (true);
})->purpose('Run the flat enquiry processor inside a private development workspace');
