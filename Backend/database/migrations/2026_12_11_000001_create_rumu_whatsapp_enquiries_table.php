<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        if (Schema::hasTable('rumu_whatsapp_enquiries')) {
            return;
        }

        Schema::create('rumu_whatsapp_enquiries', function (Blueprint $table) {
            $table->string('phone')->primary();
            $table->string('intent');
            $table->string('city')->nullable();
            $table->string('layout')->nullable();
            $table->bigInteger('budget')->default(0);
            $table->string('lang')->default('hinglish');
            $table->dateTime('updated_at');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('rumu_whatsapp_enquiries');
    }
};
