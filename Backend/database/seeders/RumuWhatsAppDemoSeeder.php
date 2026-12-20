<?php

namespace Database\Seeders;

use Illuminate\Database\Seeder;
use Illuminate\Support\Facades\DB;
use App\Models\Enterprise;

class RumuWhatsAppDemoSeeder extends Seeder
{
    public function run(): void
    {
        $connection = DB::connection();
        $host = $connection->getConfig('host');
        if (!app()->environment('local') ||
            ($connection->getDriverName() !== 'sqlite' && !in_array($host, ['localhost', '127.0.0.1', '::1'], true)) ||
            getenv('RUMU_CONFIRM_FICTIONAL_DEMO') !== 'YES') {
            throw new \RuntimeException('Only run on an explicitly confirmed local demo database.');
        }
        $email = getenv('RUMU_DEMO_OWNER_EMAIL');
        $owner = DB::table('users')->where('email', $email ?: '')->sole();
        $cities = [
            'Pune' => [25, 23, ['Wakad','Hinjawadi','Kharadi','Baner','Hadapsar']],
            'Mumbai' => [25, 55, ['Andheri','Borivali','Powai','Chembur','Mulund']],
            'Nagpur' => [20, 18, ['Manish Nagar','Mihan','Dharampeth','Besa','Wardha Road']],
            'Bengaluru' => [15, 32, ['Whitefield','Electronic City','Hebbal','Yelahanka','Sarjapur']],
            'Hyderabad' => [15, 26, ['Kondapur','Gachibowli','Kukatpally','Miyapur','Uppal']],
            'Delhi NCR' => [10, 32, ['Noida','Greater Noida','Gurugram','Dwarka','Ghaziabad']],
            'Thane' => [10, 38, ['Ghodbunder Road','Majiwada','Kasarvadavali','Kolshet','Wagle Estate']],
            'Nashik' => [10, 17, ['Indira Nagar','Gangapur Road','Pathardi','Panchavati','Nashik Road']],
            'Ahmedabad' => [10, 22, ['Bopal','Gota','Chandkheda','Shela','Vastral']],
            'Chennai' => [10, 25, ['OMR','Velachery','Porur','Tambaram','Perumbakkam']],
        ];
        $layouts = ['studio','1_bhk','2_bhk','3_bhk','4_bhk','4+_bhk'];
        $areas = [340,525,780,1080,1550,2100];
        $extras = [0,10,24,43,83,135];
        $amenities = ['Lift, security, parking','Gym, garden, parking','Pool, clubhouse, security','Play area, lift, solar backup','Garden, gym, clubhouse'];
        $names = ['Cedar','Maple','Orchid','Willow','Jade','Lotus','Aster','Iris','Birch','Amber'];
        DB::transaction(function () use ($owner, $cities, $layouts, $areas, $extras, $amenities, $names) {
            $enterprise = Enterprise::firstOrCreate(['email'=>'rumu-demo@example.test'], [
                'name'=>'Iconipages Demo','business_type'=>'real_estate','company_size'=>'10-50','status'=>'active'
            ]);
            $put = static function ($table, $key, $values) {
                $row = DB::table($table)->where($key)->first();
                if ($row) return $row->id; // Never overwrite existing records, including changed or soft-deleted demo rows.
                return DB::table($table)->insertGetId($key + $values + ['created_at'=>now(),'updated_at'=>now()]);
            };
            foreach ($cities as $city => [$count, $base, $localities]) {
                for ($i=0; $i<$count; $i++) {
                    $layout = $i % count($layouts);
                    $num = $i + 1;
                    $slug = 'rumu-whatsapp-demo-v1-'.\Illuminate\Support\Str::slug($city).'-'.$num;
                    $locality = $localities[$i % count($localities)];
                    $name = '[DEMO] Rumu '.$names[$i % count($names)].' '.$city.' '.$num;
                    $pid = $put('inventory_projects', ['user_id'=>$owner->id,'slug'=>$slug], [
                        'enterprise_id'=>$enterprise->id,'name'=>$name,'city'=>$city,'location'=>$locality,
                        'description'=>'Fictional demo only. Amenities: '.$amenities[$i % count($amenities)],'status'=>'active'
                    ]);
                    $project = DB::table('inventory_projects')->where('id',$pid)->first();
                    if ((int)$project->enterprise_id !== (int)$enterprise->id || $project->deleted_at !== null) {
                        throw new \RuntimeException('Existing demo slug belongs to a different tenant or was deleted: '.$slug);
                    }
                    $tid = $put('inventory_towers',['inventory_project_id'=>$pid,'name'=>'Demo Tower A'],['sort_order'=>0]);
                    $fid = $put('inventory_floors',['inventory_tower_id'=>$tid,'inventory_wing_id'=>null,'floor_number'=>1+($i%12)],[]);
                    $area = $areas[$layout]+($i%5)*30;
                    $status = match($i%10) { 7=>'hold',8=>'booked',9=>'sold',default=>'available' };
                    $put('inventory_units',['inventory_floor_id'=>$fid,'unit_number'=>'D-'.str_pad((string)$num,3,'0',STR_PAD_LEFT)],[
                        'layout'=>$layouts[$layout],'carpet_area'=>$area,'built_up_area'=>round($area*1.22),
                        'base_price'=>($base+$extras[$layout]+($i%4)*3)*100000,
                        'facing'=>['North','East','South','West'][$i%4],
                        'availability_status'=>$status,'notes'=>'Fictional demo only. '.$amenities[$i%count($amenities)]
                    ]);
                }
            }
            $counts = DB::table('inventory_projects as p')->join('inventory_towers as t','t.inventory_project_id','=','p.id')
                ->join('inventory_floors as f','f.inventory_tower_id','=','t.id')->join('inventory_units as u','u.inventory_floor_id','=','f.id')
                ->where('p.user_id',$owner->id)->where('p.enterprise_id',$enterprise->id)
                ->where('p.slug','like','rumu-whatsapp-demo-v1-%')->whereNull('p.deleted_at')->whereNull('u.deleted_at')
                ->selectRaw('p.city, COUNT(*) as total, SUM(CASE WHEN u.availability_status = ? THEN 1 ELSE 0 END) as available',['available'])
                ->groupBy('p.city')->orderBy('p.city')->get();
            $this->command->table(['City','Total','Available'],$counts->map(fn($r)=>[(string)$r->city,$r->total,$r->available])->all());
            $this->command->info('Total demo units: '.$counts->sum('total'));
        });
    }
}
