// UpScale Tasks 6.0 sync engine — pure logic, shared by pb_hooks and tests.
// Server decides order (server_seq). Client clocks never decide.
'use strict';
const crypto = require('crypto');
const TASK_FIELDS = ['title','list_id','category','due','reminder_at','reminder_version','timezone','sos','done','done_at','notes','steps','repeat','my_day_date','archived','deleted','sort_order'];
const LIST_FIELDS = ['name','color','icon','sort_order','deleted'];
const TEXT_FIELDS = ['title','notes','category','list_id','due','reminder_at','repeat','name','color','icon'];
function uuidv5(ns, name){const h=crypto.createHash('sha1').update(ns+name).digest();const b=Buffer.from(h.subarray(0,16));b[6]=(b[6]&0x0f)|0x50;b[8]=(b[8]&0x3f)|0x80;const x=b.toString('hex');return `${x.slice(0,8)}-${x.slice(8,12)}-${x.slice(12,16)}-${x.slice(16,20)}-${x.slice(20)}`;}
const NS='upscale-tasks-6';
const occurrenceId=(taskId,date)=>uuidv5(NS,taskId+'|'+date);
const emailTaskId=msgId=>uuidv5(NS,'email|'+msgId);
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
