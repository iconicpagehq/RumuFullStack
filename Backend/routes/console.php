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
