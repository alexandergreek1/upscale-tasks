// Two-client delta simulation (6.7): PC creates tasks, mobile downloads
// ALL changes only (drain >500), no-change = zero records, heal of
// confirmed-but-missing tasks, complete ack clears outbox.
const fs=require("fs"),assert=require("assert");
const html=fs.readFileSync(__dirname+"/../index.html","utf8");
for(const m of ['APP_VERSION="6.7"',"server_cursor","baseOpId+\":complete\"","got<500","Heal:"])
  assert(html.includes(m),"missing "+m);

// Extract real client sync functions and run them with stubs.
const seg=html.slice(html.indexOf("function isPocketBaseSync"),html.indexOf("\nasync function autoSync"));
let tasks=[],outboxIds=new Set(),outboxOps=new Map();
const store={};
global.localStorage={getItem:k=>store[k]??null,setItem:(k,v)=>store[k]=String(v),removeItem:k=>delete store[k]};
global.normalizeAll=()=>{};global.ensureListsFromTasks=()=>{};global.render=()=>{};
global.persistLocalDb=async()=>{};global.selectDeltaChanges=(all,ids)=>all.filter(x=>ids.has(x.id));
global.newOpId=()=>"op-"+Math.random().toString(36).slice(2,10);
global.pbStartSse=()=>{};
// expose globals used inside eval'd code
global.tasks=tasks;global.outboxIds=outboxIds;global.outboxOps=outboxOps;
Object.defineProperty(global,"tasks",{get:()=>tasks,set:v=>tasks=v});

// Fake server: change log with seq, pull limit 500 like backend.
let seq=0;const log=[],serverTasks=new Map();
function serverCreate(id,title,due){
  seq++;const snap={id,title,list_id:"list-ergasies",category:"",due:due||null,reminder_at:null,
    timezone:"Europe/Athens",sos:false,notes:"",steps:[],repeat:null,my_day_date:due||null,
    archived:false,sort_order:0,done:false,deleted:false,rev:1};
  serverTasks.set(id,snap);
  log.push({server_seq:seq,entity:"task",entity_id:id,changed_fields:{},snapshot:snap,rev_after:1,deleted_after:false});
}
let fetchCalls=0,lastReqBytes=0;
global.fetch=async(url,opts)=>{
  fetchCalls++;lastReqBytes=(opts.body||"").length;
  const body=JSON.parse(opts.body);
  const acked=(body.ops||[]).map(o=>({opId:o.opId,result:"applied"}));
  for(const o of body.ops||[]){
    seq++;
    if(o.kind==="complete")log.push({server_seq:seq,entity:"task",entity_id:o.entityId,
      changed_fields:{done:true},snapshot:null,rev_after:2,deleted_after:false});
    else log.push({server_seq:seq,entity:o.entity,entity_id:o.entityId,
      changed_fields:o.fields||{},snapshot:o.kind==="create"?Object.assign({id:o.entityId,done:false,deleted:false,rev:1},o.fields):null,
      rev_after:o.kind==="create"?1:2,deleted_after:o.kind==="delete"});
  }
  const changes=log.filter(c=>c.server_seq>(body.cursor||0)).slice(0,500);
  const cursor=changes.length?changes[changes.length-1].server_seq:(body.cursor||0);
  return {ok:true,status:200,json:async()=>({epoch:1,acked,rejected:[],changes,cursor,server_cursor:seq})};
};

eval(seg+";global.__pbSync=pbSync;global.__pbSaveConfirmed=pbSaveConfirmed;");

(async()=>{
  // Mobile confirmed state: empty DB at cursor 0, one list known.
  __pbSaveConfirmed({epoch:1,cursor:0,lists:{"list-ergasies":{rev:1,name:"Εργασίες",deleted:false}},tasks:{}});
  // PC creates 1200 tasks (αλαλαλα among them) -> mobile must drain all.
  for(let i=0;i<1200;i++)serverCreate("pc-"+i,i===1199?"αλαλαλα":"δουλειά "+i,"2026-12-18");
  await __pbSync("https://tasks.upscalegroup.eu","k");
  assert.strictEqual(tasks.length,1200,"mobile downloaded all 1200, got "+tasks.length);
  assert(tasks.some(t=>t.title==="αλαλαλα"&&t.due==="2026-12-18"),"αλαλαλα visible on mobile");
  // No change: one request, zero changes applied, tiny payload.
  const before=fetchCalls;await __pbSync("https://tasks.upscalegroup.eu","k");
  assert.strictEqual(fetchCalls-before,1,"no-change = one request");
  assert(lastReqBytes<200,"no-change payload tiny: "+lastReqBytes);
  // Heal: confirmed task missing from UI reappears.
  tasks=tasks.filter(t=>t.title!=="αλαλαλα");
  await __pbSync("https://tasks.upscalegroup.eu","k");
  assert(tasks.some(t=>t.title==="αλαλαλα"),"heal restored αλαλαλα");
  // Complete ack clears outbox (stable opId).
  const t=tasks.find(x=>x.title==="αλαλαλα");t.done=true;
  outboxIds.add(t.id);outboxOps.set(t.id,"op-fixed-1");
  await __pbSync("https://tasks.upscalegroup.eu","k");
  assert(!outboxIds.has(t.id),"complete ack cleared outbox");
  console.log("TWO-CLIENT DELTA TESTS OK (1200 drain, no-change zero, heal, complete ack)");
})().catch(e=>{console.error(e);process.exit(1)});
