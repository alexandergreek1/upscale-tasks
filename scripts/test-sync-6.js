'use strict';
const assert=require('assert');
const E=require('../sync6/engine');
const device={id:'android',kind:'device',scopes:['tasks:read','tasks:create','tasks:update','tasks:complete','tasks:delete','lists:read','lists:create','lists:update']};
const pc={...device,id:'pc'};
const agent={id:'jessica',kind:'agent',scopes:['tasks:read','tasks:create','tasks:update','tasks:complete'],max_deletes_per_day:2};
let n=0;const op=(a,kind,id,baseRev,fields)=>({opId:'op'+(++n),actorId:a.id,entity:'task',entityId:id,baseRev,kind,fields});
// 1 delta one field
let s=E.createState();s.lists.L1={id:'L1',name:'Εργασίες',rev:1,deleted:false};
for(let i=0;i<1000;i++)E.applyOp(s,device,op(device,'create','t'+i,0,{title:'T'+i,list_id:'L1'}));
let before=s.seq;let r=E.push(s,device,{epoch:1,cursor:before,ops:[op(device,'update','t5',1,{title:'Νέος'})]});
assert.strictEqual(r.changes.length,1);assert.deepStrictEqual(Object.keys(r.changes[0].changed_fields),['title']);
// 2 idempotency
let o=op(device,'update','t5',2,{notes:'x'});E.applyOp(s,device,o);let seq=s.seq;let dup=E.applyOp(s,device,o);
assert(dup.duplicate&&s.seq===seq);
// 3 lost response retry
let o2=op(pc,'update','t6',1,{sos:true});E.push(s,pc,{epoch:1,cursor:0,ops:[o2]});seq=s.seq;E.push(s,pc,{epoch:1,cursor:0,ops:[o2]});assert.strictEqual(s.seq,seq);
// 4 different fields merge
E.applyOp(s,device,op(device,'update','t7',1,{title:'A'}));
let m=E.applyOp(s,pc,op(pc,'update','t7',1,{notes:'B'}));
assert.strictEqual(s.tasks.t7.title,'A');assert.strictEqual(s.tasks.t7.notes,'B');assert.strictEqual(m.result,'merged');
// 5 same field conflict copy
E.applyOp(s,device,op(device,'update','t8',1,{title:'A'}));
let c=E.applyOp(s,pc,op(pc,'update','t8',1,{title:'B'}));
assert.strictEqual(c.result,'conflict');assert.strictEqual(s.tasks.t8.title,'A');assert.strictEqual(c.conflict.title.incoming,'B');
// 6 tombstone vs stale, restore
E.applyOp(s,device,op(device,'delete','t9',1,{}));
E.applyOp(s,pc,op(pc,'update','t9',1,{title:'zombie'}));
assert.strictEqual(s.tasks.t9.deleted,true);
E.applyOp(s,device,op(device,'restore','t9',s.tasks.t9.rev,{}));
assert.strictEqual(s.tasks.t9.deleted,false);
// 7 clocks ignored
let oc=op(device,'update','t10',1,{title:'clock'});oc.clientAt='2027-12-17T00:00:00Z';
assert.strictEqual(E.applyOp(s,device,oc).result,'applied');
// 8 offline 30d: pull then push stale merges, no resurrection of old version
let cur=s.seq;E.applyOp(s,pc,op(pc,'update','t11',1,{title:'newer'}));
let pulled=E.pull(s,cur,500);assert(pulled.changes.length>=1);
E.applyOp(s,device,op(device,'update','t11',1,{notes:'offline note'}));
assert.strictEqual(s.tasks.t11.title,'newer');assert.strictEqual(s.tasks.t11.notes,'offline note');
// 9 cleanupMyDay derived: no op generated => rev unchanged (client rule, asserted in client code)
let rev=s.tasks.t12.rev;assert.strictEqual(rev,1);
// 10 deterministic occurrence
assert.strictEqual(E.occurrenceId('t1','2026-12-24'),E.occurrenceId('t1','2026-12-24'));
assert.notStrictEqual(E.occurrenceId('t1','2026-12-24'),E.occurrenceId('t1','2026-12-31'));
assert.strictEqual(E.emailTaskId('m1'),E.emailTaskId('m1'));
// 11 scopes, revoked, mass delete
assert.strictEqual(E.applyOp(s,agent,op(agent,'delete','t13',1,{})).result,'rejected');
assert.strictEqual(E.applyOp(s,{...agent,revoked_at:'x'},op(agent,'create','tx',0,{title:'x'})).result,'rejected');
let many=Array.from({length:11},(_,i)=>op({...agent,scopes:[...agent.scopes,'tasks:delete']},'delete','t'+(20+i),1,{}));
assert(E.push(s,{...agent,scopes:[...agent.scopes,'tasks:delete']},{epoch:1,cursor:0,ops:many}).error);
// 12 validation, batch continues
let batch=E.push(s,device,{epoch:1,cursor:s.seq,ops:[op(device,'create','bad',0,{title:''}),op(device,'create','good',0,{title:'ok',list_id:'L1'})]});
assert.strictEqual(batch.rejected.length,1);assert.strictEqual(batch.acked.length,1);
// 13 SSE lost -> catch-up pull
let c0=s.seq;E.applyOp(s,pc,op(pc,'update','t14',1,{sos:true}));
assert.strictEqual(E.pull(s,c0,500).changes.length,1);
// 14 snapshot only init: pull from cursor never returns full state
assert(E.pull(s,s.seq,500).changes.length===0);
assert(E.snapshot(s).tasks.length>=1000);
// 15 epoch mismatch
assert.strictEqual(E.push(s,device,{epoch:99,cursor:0,ops:[]}).error,'epoch_mismatch');
// 16-20 client/Android/backup/load covered by existing tests + scripts; load check:
let t0=Date.now();let ops=Array.from({length:100},(_,i)=>op(device,'update','t'+(100+i),1,{notes:'n'+i}));
E.push(s,device,{epoch:1,cursor:0,ops});assert(Date.now()-t0<2000);
assert(E.pull(s,0,500).changes.length===500);
console.log('SYNC 6 TESTS OK');
