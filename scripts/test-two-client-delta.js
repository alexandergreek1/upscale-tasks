// Two-client delta simulation (6.8): PC creates tasks, mobile downloads
// ALL changes only (drain >500), no-change = zero records, heal of
// confirmed-but-missing tasks, complete ack clears outbox.
const fs=require("fs"),assert=require("assert");
const html=fs.readFileSync(__dirname+"/../index.html","utf8");
for(const m of ['APP_VERSION="7.0"',"server_cursor","baseOpId+\":complete\"","got<500","Heal:",
  "isLegacySheetSync","script\\.google\\.com","Παλιά σύνδεση Sheet","rescueIds","delta incomplete",
  "max(env(safe-area-inset-top),24px)"])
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
global.mergeTasks=(local,remote)=>{const seen=new Set(local.map(t=>t.id));
  return local.concat(remote.filter(t=>!seen.has(t.id)))};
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
  fetchCalls++;
  if(String(url).includes("/snapshot")){
    return {ok:true,status:200,json:async()=>({epoch:1,cursor:seq,
      lists:[{id:"list-ergasies",rev:1,name:"Εργασίες",deleted:false},
             {id:"list-ygeia",rev:1,name:"Υγεία",deleted:false}],
      tasks:[...serverTasks.values()]})};
  }
  lastReqBytes=(opts.body||"").length;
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

eval(seg+";global.__pbSync=pbSync;global.__pbSaveConfirmed=pbSaveConfirmed;global.__isLegacy=isLegacySheetSync;");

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
  // Agent-created task (seq4108 appointment) reaches mobile via delta.
  serverCreate("agent-appt","ΡΑΝΤΕΒΟΥ ΟΦΘΑΛΜΙΑΤΡΟΣ 18/12 19:30 Καλαϊτζίδου","2026-12-18");
  await __pbSync("https://tasks.upscalegroup.eu","k");
  assert(tasks.some(t=>t.id==="agent-appt"&&t.due==="2026-12-18"),"agent appointment on mobile");
  // Legacy Sheet connection is detected (root cause: mobile synced old base).
  assert(__isLegacy("https://script.google.com/macros/s/XXX/exec"),"legacy sheet detected");
  assert(!__isLegacy("https://tasks.upscalegroup.eu"),"pb not legacy");
  // First PB connect rescue: local-only mobile tasks (Μεμουλι/Ηξξξξ written
  // while on old Sheet) survive snapshot and upload; newer local done kept.
  for(const k of Object.keys(store))delete store[k];
  const doneLocal=tasks.find(t=>t.id==="agent-appt");
  tasks=[
    {id:"local-memouli",title:"Μεμουλι 1700-1800",due:"2026-12-18",list:"Εργασίες",category:"Άλλο",
     sos:false,done:false,notes:"",steps:[],repeat:"",reminder:"",myDayDate:"2026-12-18",myDay:true,
     archived:false,deleted:false,order:4,updatedAt:Date.now()},
    Object.assign({},doneLocal,{done:true,updatedAt:Date.now()+1000}),
  ];
  outboxIds.clear();outboxOps.clear();
  const opsBefore=seq;
  await __pbSync("https://tasks.upscalegroup.eu","k");
  assert(tasks.some(t=>t.id==="local-memouli"),"rescued local-only task kept");
  assert(tasks.some(t=>t.id==="agent-appt"&&t.done),"newer local completion kept");
  assert(tasks.length>1000,"snapshot tasks present after rescue, got "+tasks.length);
  assert(seq>opsBefore,"rescue uploaded ops to server");
  assert(!outboxIds.has("local-memouli"),"rescue ack cleared outbox");
  console.log("TWO-CLIENT DELTA TESTS OK (1200 drain, no-change zero, heal, complete ack, agent task, legacy guard, snapshot rescue)");
})().catch(e=>{console.error(e);process.exit(1)});
