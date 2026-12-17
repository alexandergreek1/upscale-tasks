// Agent Room: one record per message. Applies on fresh and existing DBs.
migrate((app) => {
  try { if (app.findCollectionByNameOrId("ut_messages")) return; } catch (_) {}
  const T=(n,o)=>Object.assign({name:n,type:"text"},o||{});
  const N=(n,o)=>Object.assign({name:n,type:"number"},o||{});
  const c=new Collection({type:"base",name:"ut_messages",listRule:null,viewRule:null,createRule:null,updateRule:null,deleteRule:null,
    fields:[T("uuid",{required:true}),T("op_id",{required:true}),T("thread_id",{required:true}),
      T("sender",{required:true}),T("recipient",{required:true}),T("body_md",{required:true}),
      T("reply_to_uuid"),N("seq",{required:true}),T("created_at",{required:true}),
      T("claimed_by"),T("claimed_at"),T("processed_at"),T("reply_uuid")],
    indexes:["CREATE UNIQUE INDEX idx_ut_messages_uuid ON ut_messages (uuid)",
      "CREATE UNIQUE INDEX idx_ut_messages_op_id ON ut_messages (op_id)",
      "CREATE UNIQUE INDEX idx_ut_messages_seq ON ut_messages (seq)",
      "CREATE INDEX idx_ut_messages_thread ON ut_messages (thread_id, seq)",
      "CREATE INDEX idx_ut_messages_recipient ON ut_messages (recipient, seq)"]});
  app.save(c);
}, (app) => {
  const c=app.findCollectionByNameOrId("ut_messages"); if(c) app.delete(c);
});
