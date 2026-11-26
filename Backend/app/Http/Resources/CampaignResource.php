<?php

namespace App\Http\Resources;

use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

class CampaignResource extends JsonResource
{
    public function toArray(Request $request): array
    {
        return [
            'id' => $this->id,
            'name' => $this->name,
            'description' => $this->description,
            'status' => $this->status,
            'project_details' => $this->project_details,
            'leads_count' => isset($this->leads_count)
                ? $this->leads_count
                : ($this->relationLoaded('leads') ? $this->leads->count() : null),
            'created_at' => $this->created_at?->toIso8601String(),
            'updated_at' => $this->updated_at?->toIso8601String(),
            'leads' => LeadResource::collection($this->whenLoaded('leads')),
        ];
    }
}
