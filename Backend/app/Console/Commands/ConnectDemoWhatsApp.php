<?php

namespace App\Console\Commands;

use App\Models\Enterprise;
use App\Models\WhatsApp\WhatsAppAccount;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use RuntimeException;

class ConnectDemoWhatsApp extends Command
{
    protected $signature = 'rumu:connect-meta {phoneId} {wabaId}';
    protected $description = 'Verify a Meta sender and demo template before linking a local enterprise';

    public function handle(): int
    {
        if (!app()->environment('local') || !ctype_digit($this->argument('phoneId')) || !ctype_digit($this->argument('wabaId'))) {
            $this->error('Use this command in the local demo with numeric Meta IDs.');
            return self::FAILURE;
        }
        $companies = Enterprise::orderBy('id')->get(['id', 'name']);
        if ($companies->isEmpty()) {
            $this->error('Create the demo enterprise in Rumu before connecting its sender.');
            return self::FAILURE;
        }
        $this->table(['Enterprise ID', 'Name'], $companies->map(fn ($c) => [$c->id, $c->name])->all());
        $company = $companies->firstWhere('id', $this->ask('Enterprise ID that owns the demo lead and inventory'));
        if (!$company) {
            $this->error('Choose an enterprise from the list.');
            return self::FAILURE;
        }

        $version = trim((string) $this->ask('Graph API version shown in Meta API Setup (example: v25.0)'));
        if (!preg_match('/^v\d+\.\d+$/', $version)) {
            $this->error('Expected a version such as v25.0.');
            return self::FAILURE;
        }
        $token = trim((string) $this->secret('Meta access token (hidden)'));
        if ($token === '') {
            return self::FAILURE;
        }
        $phoneId = $this->argument('phoneId');
        $wabaId = $this->argument('wabaId');
        $client = Http::withToken($token)->acceptJson()->withoutRedirecting()->timeout(15);
        $url = "https://graph.facebook.com/$version/$wabaId";
        $phones = $client->get("$url/phone_numbers", ['fields' => 'id,display_phone_number,verified_name', 'limit' => 100]);
        $template = config('flat_enquiries.template') ?: 'hello_world';
        $language = config('flat_enquiries.language') ?: 'en_US';
        if (!$phones->successful()) {
            $this->error('Meta number lookup failed. HTTP '.$phones->status().' / Meta code '.$phones->json('error.code'));
            return self::FAILURE;
        }
        $phone = collect($phones->json('data'))->firstWhere('id', $phoneId);
        if (empty($phone['display_phone_number'])) {
            $this->error('Number not found among the first 100 phone numbers returned for this WABA.');
            return self::FAILURE;
        }
        $options = [];
        $rows = [];
        $query = ['fields' => 'name,language,status,components,category', 'limit' => 100];
        do {
            $page = $client->get("$url/message_templates", $query);
            if (!$page->successful()) {
                $this->error('Meta template lookup failed. HTTP '.$page->status().' / Meta code '.$page->json('error.code'));
                return self::FAILURE;
            }
            foreach ($page->json('data', []) as $item) {
                $supported = $this->supportsComponents($item['components'] ?? []);
                $rows[] = [$item['name'], $item['language'], $item['status'], $supported ? 'Static' : 'Needs parameters or special components'];
                if ($item['status'] === 'APPROVED' && $supported) {
                    $options[$item['name'].' ('.$item['language'].')'] = [$item['name'], $item['language']];
                }
            }
            $after = $page->json('paging.cursors.after');
            $more = $page->json('paging.next') && $after && $after !== ($query['after'] ?? null);
            $query['after'] = $after;
        } while ($more);
        $this->table(['Template', 'Language', 'Status', 'Demo support'], $rows);
        if (!$options) {
            $this->error('No compatible approved template. Create a plain text welcome template without placeholders in WhatsApp Manager, then rerun after approval.');
            return self::FAILURE;
        }
        $labels = array_keys($options);
        $default = array_search("$template ($language)", $labels, true);
        $choice = $this->choice('Choose a welcome template suitable for the property enquiry', $labels, $default === false ? 0 : $default);
        [$template, $language] = $options[$choice];

        DB::transaction(function () use ($company, $phoneId, $wabaId, $version, $phone, $token, $template, $language) {
            Enterprise::whereKey($company->id)->lockForUpdate()->firstOrFail();
            $accounts = WhatsAppAccount::where('phone_number_id', $phoneId)->get();
            if ($accounts->count() > 1 || ($accounts->first() && (int) $accounts->first()->company_id !== (int) $company->id)
                || WhatsAppAccount::where('company_id', $company->id)->where('is_default', true)->where('phone_number_id', '!=', $phoneId)->exists()) {
                throw new RuntimeException('Conflicting sender or enterprise default. Check account assignments before continuing.');
            }
            $account = $accounts->first() ?? new WhatsAppAccount();
            $account->fill([
                'company_id' => $company->id, 'phone_number_id' => $phoneId, 'waba_id' => $wabaId,
                'display_phone_number' => $phone['display_phone_number'], 'verified_name' => $phone['verified_name'] ?? null,
                'settings' => array_merge($account->settings ?? [], ['flat_welcome' => ['name' => $template, 'language' => $language]]),
                'access_token' => $token, 'api_version' => $version, 'is_default' => true, 'status' => 'connected',
            ])->save();
        });
        $this->info("Sender connected. Approved template: $template ($language). No message sent.");
        return self::SUCCESS;
    }

    private function supportsComponents(array $components): bool
    {
        if (!$components || str_contains(json_encode($components), '{{')) {
            return false;
        }
        foreach ($components as $component) {
            $type = $component['type'] ?? '';
            if ($type === 'HEADER' && ($component['format'] ?? '') === 'TEXT') {
                continue;
            }
            if ($type === 'BUTTONS' && collect($component['buttons'] ?? [])->every(
                fn ($button) => in_array($button['type'] ?? '', ['QUICK_REPLY', 'URL', 'PHONE_NUMBER'], true)
            )) {
                continue;
            }
            if (!in_array($type, ['BODY', 'FOOTER'], true)) {
                return false;
            }
        }
        return true;
    }
}
