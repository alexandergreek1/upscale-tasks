// PocketBase JS migration — schema 6.0. API rules closed: only pb_hooks sync endpoint writes.
migrate((app) => {
  const mk = (name, fields) => {
    const c = new Collection({ type: "base", name, listRule: null, viewRule: null, createRule: null, updateRule: null, deleteRule: null, fields });
    app.save(c); return c;
  };
  const T=(name,opts)=>({name,type:"text",...opts});
  const N=(name)=>({name,type:"number"});
  const B=(name)=>({name,type:"bool"});
  const J=(name)=>({name,type:"json"});
  mk("ut_lists",[T("uuid",{required:true}),T("name"),T("color"),T("icon"),N("sort_order"),B("deleted"),N("rev"),N("server_seq"),T("created_by"),T("updated_by")]);
  mk("ut_tasks",[T("uuid",{required:true}),T("title",{required:true}),T("list_id"),T("category"),T("due"),T("reminder_at"),N("reminder_version"),T("timezone"),B("sos"),B("done"),T("done_at"),T("notes"),J("steps"),J("repeat"),T("my_day_date"),B("archived"),B("deleted"),N("sort_order"),N("rev"),N("server_seq"),T("created_by"),T("updated_by")]);
  mk("ut_ops",[T("op_id",{required:true}),T("actor_id"),T("entity_id"),T("result"),J("result_json"),N("server_seq")]);
  mk("ut_change_log",[N("server_seq"),T("entity"),T("entity_id"),T("op_id"),T("actor_id"),J("changed_fields"),N("rev_after"),B("deleted_after")]);
  mk("ut_actors",[T("actor_id",{required:true}),T("name"),T("kind"),J("scopes"),T("token_hash"),T("revoked_at"),N("max_deletes_per_day"),T("last_seen_at")]);
  mk("ut_audit",[N("server_seq"),T("actor_id"),T("action"),T("entity_id"),J("before_json"),J("after_json"),J("conflict_json"),T("op_id")]);
  mk("ut_sync_state",[N("sync_epoch"),N("next_server_seq"),N("schema_version")]);
}, (app) => {
  for (const n of ["ut_tasks","ut_lists","ut_ops","ut_change_log","ut_actors","ut_audit","ut_sync_state"]) {
    const c = app.findCollectionByNameOrId(n); if (c) app.delete(c);
  }
});
