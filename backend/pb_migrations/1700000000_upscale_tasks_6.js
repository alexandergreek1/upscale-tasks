// PocketBase 0.43.1 JS migration - UpScale Tasks 6.0. API rules closed: pb_hooks only.
migrate((app) => {
  const T=(n,o)=>Object.assign({name:n,type:"text"},o||{});
  const N=(n,o)=>Object.assign({name:n,type:"number"},o||{});
  const B=(n)=>({name:n,type:"bool"});
  const J=(n)=>({name:n,type:"json"});
  const ux=(i,t,c)=>"CREATE UNIQUE INDEX "+i+" ON "+t+" ("+c+")";
  const ix=(i,t,c)=>"CREATE INDEX "+i+" ON "+t+" ("+c+")";
  const mk=(name,fields,indexes)=>{
    const c=new Collection({type:"base",name:name,listRule:null,viewRule:null,createRule:null,updateRule:null,deleteRule:null,fields:fields,indexes:indexes||[]});
    app.save(c); return c;
  };
  mk("ut_lists",[T("uuid",{required:true}),T("name"),T("color"),T("icon"),N("sort_order"),B("deleted"),N("rev"),N("server_seq"),J("field_revs"),T("created_by"),T("updated_by"),T("created_at"),T("updated_at")],
    [ux("idx_ut_lists_uuid","ut_lists","uuid"),ux("idx_ut_lists_seq","ut_lists","server_seq")]);
  mk("ut_tasks",[T("uuid",{required:true}),T("title",{required:true}),T("list_id"),T("category"),T("due"),T("reminder_at"),N("reminder_version"),T("timezone"),B("sos"),B("done"),T("done_at"),T("notes"),J("steps"),J("repeat"),T("my_day_date"),B("archived"),B("deleted"),N("sort_order"),N("rev"),N("server_seq"),J("field_revs"),T("created_by"),T("updated_by"),T("created_at"),T("updated_at")],
    [ux("idx_ut_tasks_uuid","ut_tasks","uuid"),ux("idx_ut_tasks_seq","ut_tasks","server_seq"),ix("idx_ut_tasks_list","ut_tasks","list_id")]);
  mk("ut_ops",[T("op_id",{required:true}),T("actor_id"),T("entity"),T("entity_id"),T("kind"),T("result"),J("result_json"),N("server_seq"),T("created_at")],
    [ux("idx_ut_ops_op_id","ut_ops","op_id")]);
  mk("ut_change_log",[N("server_seq",{required:true}),T("entity"),T("entity_id"),T("op_id"),T("actor_id"),J("changed_fields"),J("snapshot"),N("rev_after"),B("deleted_after"),T("created_at")],
    [ux("idx_ut_change_log_seq","ut_change_log","server_seq"),ix("idx_ut_change_log_entity","ut_change_log","entity_id")]);
  mk("ut_actors",[T("actor_id",{required:true}),T("name"),T("kind"),J("scopes"),T("token_hash"),T("revoked_at"),N("max_deletes_per_day"),T("last_seen_at")],
    [ux("idx_ut_actors_actor_id","ut_actors","actor_id"),ux("idx_ut_actors_token_hash","ut_actors","token_hash")]);
  mk("ut_audit",[N("server_seq"),T("actor_id"),T("action"),T("entity"),T("entity_id"),J("before_json"),J("after_json"),J("conflict_json"),T("op_id"),T("created_at")],
    [ix("idx_ut_audit_seq","ut_audit","server_seq"),ix("idx_ut_audit_actor","ut_audit","actor_id")]);
  mk("ut_sync_state",[N("sync_epoch"),N("next_server_seq"),N("schema_version")],[]);
}, (app) => {
  const names=["ut_tasks","ut_lists","ut_ops","ut_change_log","ut_actors","ut_audit","ut_sync_state"];
  for(let i=0;i<names.length;i++){const c=app.findCollectionByNameOrId(names[i]); if(c) app.delete(c);}
});
