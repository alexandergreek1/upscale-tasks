// Client 6.0 sync adapter — PocketBase/Hetzner delta + SSE.
// Actor token in X-UpScale-Token (PocketBase reserves Authorization for its JWT).
export async function sync6({base,token,epoch,cursor,ops,applyChanges,clearAcked}){
  const headers={'X-UpScale-Token':token};
  const pull=await fetch(`${base}/api/upscale/changes?epoch=${epoch}&since=${cursor}`,{headers});
  if(pull.ok){const d=await pull.json();await applyChanges(d.changes);cursor=d.cursor;}
  if(!ops.length)return{cursor};
  const res=await fetch(`${base}/api/upscale/sync`,{method:'POST',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify({epoch,cursor,ops})});
  const data=await res.json();
  if(data.error==='epoch_mismatch')return{epochMismatch:true,epoch:data.epoch};
  await applyChanges(data.changes||[]);
  await clearAcked((data.acked||[]).map(a=>a.opId));
  return{cursor:data.cursor,rejected:data.rejected||[],acked:data.acked||[]};
}
export function connectEvents({base,token,cursor,onChanges}){
  const es=new EventSource(`${base}/api/upscale/events?since=${cursor}&token=${encodeURIComponent(token)}`);
  es.addEventListener('changes',e=>onChanges(JSON.parse(e.data)));
  return es; // caller closes/reconnects; catch-up via changes?since= after reconnect
}
export function isMyDay(task,today){return task.my_day_date===today||task.due===today;}
