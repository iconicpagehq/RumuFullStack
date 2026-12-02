<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration {
    public function up(): void
    {
        Schema::create('flat_enquiry_events', function (Blueprint $table) {
            $table->id();
            $table->string('kind');
            $table->unsignedBigInteger('source_id');
            $table->string('state')->default('pending')->index();
            $table->string('provider_id')->nullable();
            $table->timestamps();
            $table->unique(['kind', 'source_id']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('flat_enquiry_events');
    }
};
