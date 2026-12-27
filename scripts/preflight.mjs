import tls from "node:tls";
import pg from "pg";
import {mkdirSync,writeFileSync,readFileSync} from "node:fs";
if (process.env.VERCEL_ENV !== "preview" || process.env.VERCEL_GIT_COMMIT_REF !== "ops/neon-readiness") throw Error("Wrong environment");
const names = [...readFileSync('prisma/neon/baseline.sql','utf8').matchAll(/CREATE TABLE "([a-z_]+)"/g)].map(m=>m[1]);
const report = x=>console.log("PREFLIGHT "+JSON.stringify(x));
async function inspect(key){
  let client,connected=false;
  try {
    const address = new URL(process.env[key]);
    const provider = /\.supabase\.(com|co)$/.test(address.hostname)?"supabase":/\.neon\.tech$/.test(address.hostname)?"neon":"unknown";
    const base=new URL(process.env.NEXT_PUBLIC_SUPABASE_URL);
    const ref=base.hostname.split(".")[0];
    const sameProject=/^[a-z0-9]{20}$/.test(ref)&&base.hostname===ref+".supabase.co"&&(address.hostname==="db."+base.hostname||address.username.endsWith("."+ref));
    report({key,provider,sameProject,pooler:address.hostname.endsWith("pooler.supabase.com")});
    if(sameProject&&key==="DIRECT_URL"){
      try{
        const r=await fetch("https://"+base.hostname+"/auth/v1/health",{redirect:"error",signal:AbortSignal.timeout(7000)});
        report({authStatus:r.status});
      }catch(e){report({authStatus:e.cause?.code==="ENOTFOUND"?"missing host":"unreachable"})}
    }
    if(provider==="unknown")return;
    for (const opt of ["sslmode","sslcert","sslkey","sslrootcert"]) address.searchParams.delete(opt);
    client = new pg.Client({connectionString:address.toString(),ssl:{rejectUnauthorized:true,ca:[...tls.rootCertificates, readFileSync("scripts/prod-ca-2021.crt","utf8")]},connectionTimeoutMillis:10000,query_timeout:20000});
    await client.connect();connected=true;
    await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    const {rows:[state]}=await client.query("SELECT current_setting('server_version_num') AS version, current_setting('transaction_read_only') as readonly, to_regclass('public._prisma_migrations') is not null as ledger, to_regclass('public.assistant_tasks') is not null as upgraded");
    report(state);
    const tables=(await client.query("SELECT tablename AS name,pg_total_relation_size(format('public.%I',tablename)::regclass) as bytes FROM pg_tables WHERE schemaname='public'")).rows;
    const known=names.filter(name=>tables.some(t=>t.name===name));
    report({found:known.length,absent:names.filter(n=>!known.includes(n)),other:tables.length-known.length-Number(state.ledger),megabytes:Math.ceil(tables.reduce((s,t)=>s+Number(t.bytes),0)/1048576)});
    if(known.length<25 || !known.includes("users"))return;
    const counts=(await client.query(known.map(name=>"SELECT '"+name+"' as k,count(*)::bigint as n from public."+name).join(" UNION ALL "))).rows;
    report({total:counts.reduce((s,r)=>s+Number(r.n),0),populated:counts.filter(r=>Number(r.n)>0).length});
    if(state.ledger)report((await client.query("select count(*) as migrations from public._prisma_migrations where finished_at is not null")).rows[0]);
    report((await client.query("select count(*) as custom_triggers from pg_trigger t join pg_class c on c.oid=t.tgrelid join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and not t.tgisinternal")).rows[0]);
    report((await client.query("select count(*) as serials from pg_sequences where schemaname='public'")).rows[0]);
    report((await client.query("select count(*) as file_count from storage.objects")).rows[0]);
    await client.query("ROLLBACK");
  } catch(e){
    const code=String(e.code||"");
    const words = new Set("tenant user or not found database paused inactive expired no such role does exist failed to connect unable upstream pool connection pooler circuit breaker open authentication invalid password server max connections closed timeout exceeded project shutting down too many clients unsupported request requires reset signature unknown host temporary failure missing disabled blocked access denied is the error internal address invalid proxy service unavailable unavailable scheduled maintenance session mode limit size resource reached fatal timed out for bad configuration result get default stopping checkout start db connection_failure dbconnection connectionerror cannot establish something went wrong with listen ssl encryption ip banned system challenge cached scram sasl channel binding format wrong region cluster starting up id pool_size poolsize poolfull client maxclientsinsessionmode clients reached in currently allow list network restrictions".split(" "));
    const reason = e.message.toLowerCase().split(/[^a-z_]+/).filter(w=>words.has(w)).slice(0,18).join(" ");
    report({key,connected,reason,code:/^[A-Z0-9_]{3,50}$/.test(code)?code:"UNAVAILABLE",category:/timeout/i.test(e.message)?"timeout":/tenant or user not found/i.test(e.message)?"unknown tenant":/certificate/i.test(e.message)?"tls":"connection or query"});
  }finally{await client?.end().catch(()=>{});}
}
for(const k of ["DIRECT_URL","DATABASE_URL"])await inspect(k);
mkdirSync("report-free",{recursive:true});
writeFileSync("report-free/index.html","Private maintenance build");
