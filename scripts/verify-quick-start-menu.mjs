// ทดสอบ migration ใน PostgreSQL WASM แบบแยกขาดจากฐานจริง
// Run: PGLITE_MODULE=/absolute/path/to/@electric-sql/pglite/dist/index.js node scripts/verify-quick-start-menu.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import { pathToFileURL } from "node:url";
const { PGlite } = await import(process.env.PGLITE_MODULE ? pathToFileURL(process.env.PGLITE_MODULE).href : "@electric-sql/pglite");
const db = new PGlite();
const root = new URL("../", import.meta.url);
const read = (path) => fs.readFileSync(new URL(path, root), "utf8");
const sql = (statement, params = []) => db.query(statement, params);
const run = (statement) => db.exec(statement);
const one = async (statement, params) => (await sql(statement, params)).rows[0];
const org = "aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa";
const otherOrg = "bbbbbbbb-bbbb-4bbb-bbbb-bbbbbbbbbbbb";
const store = "11111111-1111-4111-8111-111111111111";
const otherStore = "22222222-2222-4222-8222-222222222222";
const user = "33333333-3333-4333-8333-333333333333";
const stranger = "44444444-4444-4444-8444-444444444444";
const cashier = "55555555-5555-4555-8555-555555555555";
const call = async (items, { actor=user, target=store, organization=org, template="cafe", version=1 }={}) =>
  (await one("select public.import_quick_start_menu($1,$2,$3,$4,$5,$6::jsonb) as result",[organization,target,actor,template,version,JSON.stringify(items)])).result;
const fixture = { key: "latte-acceptance", category: "กาแฟทดสอบ", name: "ลาเต้ทดสอบ", price: 65,
  variants:[{name:"ใหญ่",adjustment:10}],groups:[
  {name:"หวาน",type:"single",min:1,max:1,required:true,options:[{name:"ไม่หวาน",adjustment:0,default:false}]},
  {name:"ท็อปปิ้ง",type:"single",min:0,max:1,required:false,options:[{name:"วิป",adjustment:5,default:false}]}
]};
let passed = 0;
function check(condition, message) { assert.ok(condition,message); console.log("PASS",message); passed++; }
try {
  await run(`create role anon; create role authenticated; create role service_role;
    create table public.organizations(id uuid primary key, suspended_at timestamptz);
    create table public.stores(id uuid primary key, organization_id uuid references public.organizations, timezone text default 'Asia/Bangkok', is_active boolean default true, setup_profile jsonb);
    create table public.memberships(id uuid default gen_random_uuid(), user_id uuid, organization_id uuid, store_id uuid, role text, joined_at timestamptz default now());
    create table public.membership_permission_overrides(membership_id uuid, permission_key text, granted boolean);
    create table public.employee_profiles(store_id uuid,organization_id uuid,user_id uuid,employment_end_date date);`);
  // ใช้ schema ของ catalog จาก migration แรกและคอลัมน์ที่เพิ่มใน migration หลังจากนั้น
  const initial = read("supabase/migrations/20260518000001_initial_schema.sql");
  await run(initial.slice(initial.indexOf("create table audit_logs ("),initial.indexOf("-- TABLES (physical restaurant/store tables)")).replaceAll("uuid_generate_v4()", "gen_random_uuid()"));
  await run(`alter table products add column available_for_delivery boolean not null default false,
    add column online_enabled boolean not null default true, add column out_of_stock boolean not null default false;
    alter table product_variants add column store_id uuid not null references stores(id);
    alter table product_variants add column reserved_quantity integer not null default 0;`);
  const auth = read("supabase/migrations/20260901000002_unified_pos_rpc.sql");
  await run(auth.slice(auth.indexOf("create or replace function public.user_has_permission_in_store("),auth.indexOf("-- auth_user_has_permission เดิม")));
  const floor = read("supabase/migrations/20261228001653_floor_plan_v1.sql");
  await run(floor.slice(floor.indexOf("create or replace function public.floor_plan_user_can_access("),floor.indexOf("-- RLS ตรวจ auth.uid()")));
  await run(read("supabase/migrations/20261228130341_quick_start_menu_templates.sql"));
  await sql("insert into organizations(id) values($1),($2)",[org,otherOrg]);
  await sql("insert into stores(id,organization_id,setup_profile) values($1,$2,$3::jsonb),($4,$5,$3::jsonb)",[store,org,'{"businessMode":"restaurant"}',otherStore,otherOrg]);
  await sql("insert into memberships(user_id,organization_id,store_id,role) values($1,$2,$3,'owner'),($4,$5,$6,'owner'),($7,$2,$3,'cashier')",[user,org,store,stranger,otherOrg,otherStore,cashier]);

  const perms = await one("select has_function_privilege('anon','public.import_quick_start_menu(uuid,uuid,uuid,text,integer,jsonb)','execute') anon,has_function_privilege('authenticated','public.import_quick_start_menu(uuid,uuid,uuid,text,integer,jsonb)','execute') auth,has_function_privilege('service_role','public.import_quick_start_menu(uuid,uuid,uuid,text,integer,jsonb)','execute') service,has_table_privilege('authenticated','public.quick_start_menu_imports','select') ledger");
  check(!perms.anon&&!perms.auth&&perms.service&&!perms.ledger,"RPC จำกัด service_role และ ledger ไม่เปิดให้อ่าน");
  await assert.rejects(call([fixture],{actor:stranger}),/quick_start_forbidden/); passed++;
  await assert.rejects(call([fixture],{actor:cashier}),/quick_start_forbidden/); passed++;
  await assert.rejects(call([fixture],{target:otherStore,organization:otherOrg}),/quick_start_forbidden/); passed++;
  await assert.rejects(call([fixture],{template:"retail"}),/quick_start_store_mode/); passed++;
  await run("set role service_role");
  const result=await call([fixture]);
  await run("reset role");
  check(result.added===1&&result.skipped===0,"เพิ่มรายการแรกพร้อมตัวเลือก");
  const product=await one("select * from products where store_id=$1",[store]);
  const variant=await one("select * from product_variants where product_id=$1",[product.id]);
  const group=await one("select count(*)::int n from modifier_groups where product_id=$1 and is_required",[product.id]);
  const total=await one("select p.base_price+v.price_adjustment+(select sum(o.price_adjustment) from modifier_options o join modifier_groups g on g.id=o.modifier_group_id where g.product_id=p.id) total from products p join product_variants v on v.product_id=p.id where p.id=$1",[product.id]);
  check(Number(total.total)===80&&group.n===1,"ฐาน 65 + ไซซ์ 10 + ตัวเลือก 5 = 80");
  check(product.available_for_pos&&!product.available_for_qr&&!product.available_for_delivery&&!product.online_enabled&&!product.out_of_stock&&!variant.track_stock&&variant.stock_quantity===null&&variant.store_id===store,"POS เท่านั้น ไม่คัดลอกสต็อกหรือช่องทางขาย");
  check((await call([{...fixture,price:99}])).skipped===1,"นำเข้าซ้ำไม่เปลี่ยนราคา");
  check(Number((await one("select base_price from products where id=$1",[product.id])).base_price)===65,"ราคาแก้ไขยังคงเดิม");
  const existing=await call([{...fixture,key:"different-template-item",price:99}]);
  check(existing.skipped===1&&existing.added===0,"ชื่อซ้ำในหมวดเดิมไม่ทับรายการที่มี");
  await sql("update products set name='ชื่อใหม่' where id=$1",[product.id]);
  check((await call([fixture])).skipped===1,"เปลี่ยนชื่อหลังนำเข้าไม่สร้างซ้ำ");
  await assert.rejects(call([{...fixture,key:"rollback-one",name:"ใหม่หนึ่ง"},{...fixture,key:"rollback-two",name:"ใหม่สอง",groups:[{...fixture.groups[0],max:99}]}]),/quick_start_invalid_group/); passed++;
  check((await one("select count(*)::int n from products where store_id=$1",[store])).n===1,"รายการล้มเหลวกลางชุด rollback ทั้งหมด");
  await sql("update organizations set suspended_at=now() where id=$1",[org]);
  await assert.rejects(call([fixture]),/quick_start_forbidden/); passed++;
  await sql("update organizations set suspended_at=null where id=$1",[org]);
  const templates=JSON.parse(read("src/modules/onboarding/menu-templates.json"));
  for(const t of templates){
    await sql("update stores set setup_profile=$2::jsonb where id=$1",[store,JSON.stringify({businessMode:t.mode})]);
    const payload=t.items.map((item,index)=>({...item,key:`test-${index}`}));
    const r=await call(payload,{template:t.id});
    check(r.added+r.skipped===t.items.length,`นำเข้าชุด ${t.id} ทั้งหมดโดยใช้ schema จริง`);
  }
  check((await one("select count(*)::int n from products where store_id=$1",[otherStore])).n===0,"ไม่มีการสร้างรายการในร้านอื่น");
  console.log(`SQL checks: ${passed} passed`);
} finally { await db.close(); }
