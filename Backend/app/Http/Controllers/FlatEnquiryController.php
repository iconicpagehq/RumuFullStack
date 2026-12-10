<?php

namespace App\Http\Controllers;

use App\Models\InventoryProject;
use App\Models\InventoryUnit;
use App\Models\Lead;
use App\Models\WhatsApp\WhatsAppAccount;
use App\Models\WhatsApp\WhatsAppMessage;
use App\Services\WhatsApp\WhatsAppService;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use RuntimeException;
use Throwable;

class FlatEnquiryController extends Controller
{
    public function __invoke(Request $request, WhatsAppService $wa)
    {
        $token = config('flat_enquiries.token');
        abort_unless($token && hash_equals($token, (string) $request->bearerToken()), 403);

        $events = DB::table('flat_enquiry_events');
        $event = DB::transaction(function () use ($events) {
            $row = (clone $events)->where('state', 'pending')->orderBy('id')->lockForUpdate()->first();
            if ($row) {
                (clone $events)->where('id', $row->id)->update(['state' => 'processing', 'updated_at' => now()]);
            }
            return $row;
        });
        if (!$event) {
            return response()->json(['state' => 'idle']);
        }

        $record = (clone $events)->where('id', $event->id);
        try {
            $result = $event->kind === 'welcome'
                ? $this->welcome($event->source_id, $wa)
                : $this->answer($event->source_id, $wa);
            $id = data_get($result, 'messages.0.id');
            if ($result !== null && !$id) {
                throw new RuntimeException('Missing WhatsApp message ID.');
            }
            $state = $id ? 'accepted' : 'skipped';
            $record->update(['state' => $state, 'provider_id' => $id, 'updated_at' => now()]);
            return response()->json(['event' => $event->id, 'state' => $state]);
        } catch (Throwable $error) {
            $record->update(['state' => 'review', 'updated_at' => now()]);
            report($error);
            $reason = 'send_failed';
            if ($error instanceof \Illuminate\Database\Eloquent\ModelNotFoundException) {
                $reason = 'missing_sender';
            } elseif (preg_match('/Meta WhatsApp API Error \[(\d+)\]/', $error->getMessage(), $matches)) {
                $reason = 'meta_'.$matches[1];
            }
            return response()->json(['event' => $event->id, 'state' => 'review', 'reason' => $reason], 502);
        }
    }

    private function welcome(int $id, WhatsAppService $wa): ?array
    {
        $lead = Lead::find($id);
        $enterpriseId = $lead?->flatEnquiryEnterpriseId();
        if (!$enterpriseId || !in_array('qualified', [$lead->status, $lead->enterprise_stage], true)
            || data_get($lead->custom_fields, 'whatsapp_opt_in') !== true) {
            return null;
        }
        $account = WhatsAppAccount::where('company_id', $enterpriseId)->where('is_default', true)->sole();
        $phone = preg_replace('/[\s()-]/', '', (string) $lead->phone);
        if (preg_match('/^[6-9]\d{9}$/', $phone)) {
            $phone = '91'.$phone;
        }
        $template = data_get($account->settings, 'flat_welcome.name') ?? config('flat_enquiries.template');
        $language = data_get($account->settings, 'flat_welcome.language') ?? config('flat_enquiries.language');
        if (!preg_match('/^\+?[1-9]\d{7,14}$/', $phone) || !$template) {
            throw new RuntimeException('Check lead phone or welcome template.');
        }
        return $wa->sendTemplateMessage($account, $phone, $template, $language);
    }

    private function answer(int $id, WhatsAppService $wa): ?array
    {
        $msg = WhatsAppMessage::with('conversation.account')->find($id);
        $account = $msg?->conversation?->account;
        if (!$account || !$account->is_default || !$account->company_id
            || (int) $account->company_id !== (int) $msg->company_id
            || !$msg->sent_at || $msg->sent_at->lte(now()->subDay())) {
            return null;
        }
        $text = trim((string) $msg->content);
        if (preg_match('/^(?:hi+|hello+|hey+|namaste|नमस्ते)[.!?]*$/iu', $text)
            || in_array(mb_strtolower($text), ['yes', 'haan', 'haan, dikhao', 'show flats'], true)) {
            return $wa->sendTextMessage($account, $msg->sender_id, 'Which city and flat type would you like? For example: Pune 3 BHK.');
        }
        $cities = InventoryProject::forEnterprise($account->company_id)->active()->whereNotNull('city')->distinct()->pluck('city');
        [$matches, $layout] = $this->parseCriteria($cities, $text);
        if (!$matches->count() && !$layout && !preg_match('/\b(bhk|flats?|apartments?|availability|available)\b/i', $text)) {
            return null;
        }
        if (($matches->isEmpty() && $layout && preg_match('/^\s*(?:[1-4]\+?\s*[-_ ]?bhk|studio)\s*[?.!]?$/i', $text))
            || ($matches->count() === 1 && !$layout && strcasecmp(trim($text, " ?.\t\n\r"), $matches->first()) === 0)) {
            $previous = $msg->conversation->messages()->where('direction', 'incoming')
                ->where('id', '<', $msg->id)->where('sent_at', '>=', $msg->sent_at->copy()->subDay())
                ->latest('id')->value('content');
            [$priorCities, $priorLayout] = $this->parseCriteria($cities, (string) $previous);
            if ($matches->isEmpty() && $priorCities->count() === 1) {
                $matches = $priorCities;
            }
            $layout ??= $priorLayout;
        }
        $reply = 'Please send the city and flat type together, for example “Pune 3 BHK”.';
        if ($matches->count() === 1 && in_array($layout, InventoryUnit::LAYOUTS, true)) {
            $city = $matches->first();
            $units = InventoryUnit::with('floor.tower.project')
                ->whereHas('floor.tower.project', fn ($q) => $q->forEnterprise($account->company_id)->active()->where('city', $city))
                ->where('availability_status', 'available')->where('layout', $layout)
                ->orderBy('id')->limit(5)->get();
            $label = strtoupper(str_replace('_', ' ', $layout));
            $reply = $units->isEmpty() ? "Currently no available $label flats in $city."
                : "Available $label in $city (up to 5):\n".$units->map(fn ($unit) =>
                    $unit->fullPath().($unit->base_price === null ? '' : ' | ₹'.number_format($unit->base_price))
                )->implode("\n");
        } elseif ($matches->isEmpty() && $layout && $cities->isNotEmpty()) {
            $reply = 'Which listed city should I check? Send the city and flat type together. Cities: '
                .$cities->filter()->take(12)->implode(', ');
        }
        return $wa->sendTextMessage($account, $msg->sender_id, $reply);
    }
    private function parseCriteria(\Illuminate\Support\Collection $cities, string $text): array
    {
        $matches = $cities->filter(fn ($city) => trim($city) !== ''
            && preg_match('/(?<![\pL\d])'.preg_quote(trim($city), '/').'(?![\pL\d])/iu', $text));
        $layout = null;
        if (preg_match('/(?<![\d.])([1-4]\+?)\s*[-_ ]?\s*bhk\b/i', $text, $m)) {
            $layout = $m[1].'_bhk';
        } elseif (preg_match('/\bstudio\b/i', $text)) {
            $layout = 'studio';
        }
        return [$matches, $layout];
    }
}
