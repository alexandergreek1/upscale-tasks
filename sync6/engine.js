// UpScale Tasks 6.0 sync engine — pure logic for tests/client. Server: backend/pb_hooks/upscale.js (PocketBase JSVM).
// Server decides order (server_seq). Client clocks never decide.
'use strict';
const TASK_FIELDS = ['title','list_id','category','due','reminder_at','reminder_version','timezone','sos','done','done_at','notes','steps','repeat','my_day_date','archived','deleted','sort_order'];
const LIST_FIELDS = ['name','color','icon','sort_order','deleted'];
const TEXT_FIELDS = ['title','notes','category','list_id','due','reminder_at','repeat','name','color','icon'];
// Pure-JS SHA-256 (no Node crypto/Buffer) — same digest as PocketBase $security.sha256.
function sha256hex(ascii){
  const K=[0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2];
  let H=[0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19];
  const bytes=[];const utf=unescape(encodeURIComponent(ascii));
  for(let i=0;i<utf.length;i++)bytes.push(utf.charCodeAt(i));
  const bitLen=bytes.length*8;bytes.push(0x80);
  while(bytes.length%64!==56)bytes.push(0);
  for(let i=7;i>=0;i--)bytes.push(Math.floor(bitLen/Math.pow(2,i*8))%256);
  const rr=(x,n)=>(x>>>n)|(x<<(32-n));
  for(let b=0;b<bytes.length;b+=64){
    const w=new Array(64);
    for(let i=0;i<16;i++)w[i]=(bytes[b+i*4]<<24)|(bytes[b+i*4+1]<<16)|(bytes[b+i*4+2]<<8)|bytes[b+i*4+3];
    for(let i=16;i<64;i++){const s0=rr(w[i-15],7)^rr(w[i-15],18)^(w[i-15]>>>3);const s1=rr(w[i-2],17)^rr(w[i-2],19)^(w[i-2]>>>10);w[i]=(w[i-16]+s0+w[i-7]+s1)|0}
    let[a,bb,c,d,e,f,g,h]=H;
    for(let i=0;i<64;i++){const S1=rr(e,6)^rr(e,11)^rr(e,25);const ch=(e&f)^(~e&g);const t1=(h+S1+ch+K[i]+w[i])|0;const S0=rr(a,2)^rr(a,13)^rr(a,22);const mj=(a&bb)^(a&c)^(bb&c);const t2=(S0+mj)|0;h=g;g=f;f=e;e=(d+t1)|0;d=c;c=bb;bb=a;a=(t1+t2)|0}
    H=[(H[0]+a)|0,(H[1]+bb)|0,(H[2]+c)|0,(H[3]+d)|0,(H[4]+e)|0,(H[5]+f)|0,(H[6]+g)|0,(H[7]+h)|0];
  }
  return H.map(x=>(x>>>0).toString(16).padStart(8,'0')).join('');
}
function detId(ns,name){const h=sha256hex(ns+'|'+name);return `${h.slice(0,8)}-${h.slice(8,12)}-5${h.slice(13,16)}-a${h.slice(17,20)}-${h.slice(20,32)}`;}
const occurrenceId=(taskId,date)=>detId('upscale-occurrence',taskId+'|'+date);
const emailTaskId=msgId=>detId('upscale-email',msgId);
function validate(entity,fields,state){
  const allowed=entity==='task'?TASK_FIELDS:LIST_FIELDS;
  for(const k of Object.keys(fields)){if(!allowed.includes(k))return 'unknown field '+k;}
  if(fields.title!==undefined&&(!String(fields.title).trim()||String(fields.title).length>500))return 'invalid title';
  if(fields.notes!==undefined&&String(fields.notes).length>20000)return 'notes too long';
  if(fields.due&&!/^\d{4}-\d{2}-\d{2}$/.test(fields.due))return 'invalid due';
  if(fields.list_id&&state){const l=state.lists[fields.list_id];if(!l||l.deleted)return 'list not found';}
  if(fields.steps!==undefined){if(!Array.isArray(fields.steps))return 'invalid steps';const ids=new Set();for(const s of fields.steps){if(!s.id||ids.has(s.id))return 'invalid step id';ids.add(s.id);}}
  return null;
}
function hasScope(actor,scope){return actor&&actor.scopes&&actor.scopes.includes(scope);}
function scopeFor(op){if(op.kind==='create')return op.entity==='task'?'tasks:create':'lists:create';if(op.kind==='delete')return 'tasks:delete';if(op.kind==='complete')return 'tasks:complete';return op.entity==='task'?'tasks:update':'lists:update';}
function mergeSteps(a,b){const m=new Map();for(const s of a||[])m.set(s.id,s);for(const s of b||[])if(!m.has(s.id))m.set(s.id,s);return [...m.values()];}
function createState(){return{epoch:1,seq:0,tasks:{},lists:{},ops:{},log:[],audit:[],actors:{}};}
// apply one op, returns result object. Mutates state (caller wraps in transaction).
function applyOp(state,actor,op,now){
  now=now||new Date().toISOString();
  if(state.ops[op.opId])return{...state.ops[op.opId],duplicate:true};
  const reject=reason=>{const r={opId:op.opId,result:'rejected',reason};state.ops[op.opId]=r;return r;};
  if(!actor||actor.revoked_at)return reject('revoked or unknown actor');
  if(!hasScope(actor,scopeFor(op)))return reject('missing scope '+scopeFor(op));
  const coll=op.entity==='task'?state.tasks:state.lists;
  const cur=coll[op.entityId];
  const fields={...(op.fields||{})};
  if(op.kind==='complete'){fields.done=true;fields.done_at=now;}
  if(op.kind==='delete')fields.deleted=true;
  if(op.kind==='restore')fields.deleted=false;
  const verr=validate(op.entity,fields,state);if(verr)return reject(verr);
  if(op.kind==='create'){
    if(cur)return reject('already exists');
    if(op.baseRev!==0)return reject('baseRev must be 0 for create');
  }else{
    if(!cur)return reject('not found');
    if(op.baseRev>cur.rev)return reject('baseRev ahead of server');
  }
  // delete limits for agents
  if(op.kind==='delete'&&actor.kind==='agent'){
    const today=now.slice(0,10);
    const count=state.audit.filter(a=>a.actor_id===actor.id&&a.action==='delete'&&a.at.slice(0,10)===today).length;
    if(count>=(actor.max_deletes_per_day||20))return reject('delete limit reached, needs Alexandros confirmation');
  }
  const before=cur?JSON.parse(JSON.stringify(cur)):null;
  let conflict=null, merged=false;
  let next;
  if(!cur){
    next={id:op.entityId,rev:0,deleted:false,done:false,archived:false,sos:false,steps:[],sort_order:0,timezone:'Europe/Athens',reminder_version:1,...fields};
  }else{
    next={...cur};
    const stale=op.baseRev<cur.rev;
    if(stale){
      merged=true;
      // fields changed on server since baseRev
      const serverChanged=new Set();
      for(const e of state.log)if(e.entity_id===op.entityId&&e.rev_after>op.baseRev)Object.keys(e.changed_fields).forEach(f=>serverChanged.add(f));
      for(const [k,v] of Object.entries(fields)){
        if(serverChanged.has(k)&&JSON.stringify(cur[k])!==JSON.stringify(v)){
          if(k==='steps'){next.steps=mergeSteps(cur.steps,v);continue;}
          if(k==='done'&&cur.done===true&&v===false){continue;} // completion wins over stale reopen
          if(k==='deleted'&&cur.deleted===true&&v!==true){continue;} // tombstone wins
          if(k==='my_day_date'){next.my_day_date=(v&&(!cur.my_day_date||v>cur.my_day_date))?v:cur.my_day_date;continue;}
          // text/date: first to server wins, incoming kept as conflict copy
          conflict=conflict||{};conflict[k]={kept:cur[k],incoming:v};
          continue;
        }
        next[k]=v;
      }
      if(cur.deleted&&op.kind!=='restore'&&fields.deleted!==true){
        // stale edit of tombstone: do not resurrect
        next.deleted=true;
      }
    }else{
      Object.assign(next,fields);
    }
  }
  if(fields.reminder_at!==undefined&&before&&fields.reminder_at!==before.reminder_at)next.reminder_version=(next.reminder_version||1)+1;
  const allowed=op.entity==='task'?TASK_FIELDS:LIST_FIELDS;const subset={};for(const k of allowed)if(next[k]!==undefined)subset[k]=next[k];
  const verr2=validate(op.entity,subset,state);if(verr2)return reject(verr2);
  state.seq+=1;next.rev=(cur?cur.rev:0)+1;next.server_seq=state.seq;
  next.updated_at=now;next.updated_by=actor.id;
  if(!cur){next.created_at=now;next.created_by=actor.id;}
  coll[op.entityId]=next;
  const changed={};for(const k of Object.keys(fields))changed[k]=next[k];
  state.log.push({server_seq:state.seq,entity:op.entity,entity_id:op.entityId,op_id:op.opId,actor_id:actor.id,changed_fields:changed,rev_after:next.rev,deleted_after:!!next.deleted,at:now});
  state.audit.push({server_seq:state.seq,actor_id:actor.id,action:op.kind,entity_id:op.entityId,before,after:JSON.parse(JSON.stringify(next)),op_id:op.opId,at:now,conflict});
  const r={opId:op.opId,result:conflict?'conflict':(merged?'merged':'applied'),rev:next.rev,serverSeq:state.seq,conflict};
  state.ops[op.opId]=r;return r;
}
function push(state,actor,body,now){
  if(body.epoch!==undefined&&body.epoch!==state.epoch)return{error:'epoch_mismatch',epoch:state.epoch};
  const ops=body.ops||[];
  const maxBatch=actor&&actor.kind==='agent'?50:100;
  if(ops.length>maxBatch)return{error:'batch too large'};
  const deletes=ops.filter(o=>o.kind==='delete').length;
  if(actor&&actor.kind==='agent'&&deletes>10)return{error:'too many deletes in batch, needs confirmation'};
  const acked=[],rejected=[];
  for(const op of ops){const r=applyOp(state,actor,op,now);(r.result==='rejected'?rejected:acked).push(r);}
  const changes=pull(state,body.cursor||0,500);
  return{epoch:state.epoch,acked,rejected,changes:changes.changes,cursor:changes.cursor};
}
function pull(state,since,limit){
  const changes=state.log.filter(e=>e.server_seq>since).slice(0,limit||500);
  return{changes,cursor:changes.length?changes[changes.length-1].server_seq:since,epoch:state.epoch};
}
function snapshot(state){
  return{epoch:state.epoch,cursor:state.seq,tasks:Object.values(state.tasks),lists:Object.values(state.lists)};
}
module.exports={createState,applyOp,push,pull,snapshot,validate,occurrenceId,emailTaskId,TASK_FIELDS,LIST_FIELDS};
