// Client 6.0 sync adapter — reuses existing UI/IndexedDB/outbox.
// Pull before push on open; SSE is signal only; cursor=server_seq.
export async function sync6({base,token,epoch,cursor,ops,applyChanges,clearAcked}){
  const pull=await fetch(`${base}/api/upscale/changes?epoch=${epoch}&since=${cursor}`,{headers:{Authorization:'Bearer '+token}});
  if(pull.ok){const d=await pull.json();await applyChanges(d.changes);cursor=d.cursor;}
  if(!ops.length)return{cursor};
  const res=await fetch(`${base}/api/upscale/sync`,{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({epoch,cursor,ops})});
  const data=await res.json();
  if(data.error==='epoch_mismatch')return{epochMismatch:true,epoch:data.epoch};
  await applyChanges(data.changes||[]);
  await clearAcked((data.acked||[]).map(a=>a.opId));
  return{cursor:data.cursor,rejected:data.rejected||[],acked:data.acked||[]};
}
// cleanupMyDay is derived/local only: never bump rev/updatedAt (B4 fix).
export function isMyDay(task,today){return task.my_day_date===today||task.due===today;}
