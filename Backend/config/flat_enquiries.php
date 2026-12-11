<?php

return [
    // JSON object keyed by "realtor_user_id:campaign_id", values are sender enterprise IDs.
    'realtor_routes' => json_decode((string) env('FLAT_ENQUIRY_REALTOR_ROUTES', '{}'), true) ?: [],
    'token' => env('FLAT_ENQUIRY_TOKEN'),
    'template' => env('FLAT_ENQUIRY_TEMPLATE'),
    'language' => env('FLAT_ENQUIRY_LANGUAGE', 'en_US'),
];
