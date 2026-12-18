// Pairing codes: short-lived, one-time, hashed at rest. No token in APK/Git/chat.
migrate((app) => {
  try { if (app.findCollectionByNameOrId("ut_pairing_codes")) return; } catch (_) {}
  const T=(n,o)=>Object.assign({name:n,type:"text"},o||{});
  const N=(n,o)=>Object.assign({name:n,type:"number"},o||{});
  const c=new Collection({type:"base",name:"ut_pairing_codes",listRule:null,viewRule:null,createRule:null,updateRule:null,deleteRule:null,
    fields:[T("code_hash",{required:true}),T("created_by",{required:true}),T("expires_at",{required:true}),
      T("used_at"),T("used_by"),N("attempts"),T("created_at",{required:true})],
    indexes:["CREATE UNIQUE INDEX idx_ut_pairing_code_hash ON ut_pairing_codes (code_hash)",
      "CREATE INDEX idx_ut_pairing_created_by ON ut_pairing_codes (created_by, used_at)"]});
  app.save(c);
}, (app) => {
  const c=app.findCollectionByNameOrId("ut_pairing_codes"); if(c) app.delete(c);
});
