// UpScale Tasks 6.0 — PocketBase 0.43.1 routes.
// Isolated handler scope: each handler requires the module itself;
// top-level helpers are NOT visible inside handlers.
routerAdd("POST", "/api/upscale/sync", (e) => {
  return require(__hooks + "/upscale.js").handleSync(e);
});
routerAdd("GET", "/api/upscale/changes", (e) => {
  return require(__hooks + "/upscale.js").handleChanges(e);
});
routerAdd("GET", "/api/upscale/snapshot", (e) => {
  return require(__hooks + "/upscale.js").handleSnapshot(e);
});
routerAdd("GET", "/api/upscale/tasks", (e) => {
  return require(__hooks + "/upscale.js").handleTasks(e);
});
routerAdd("GET", "/api/upscale/lists", (e) => {
  return require(__hooks + "/upscale.js").handleLists(e);
});
routerAdd("POST", "/api/upscale/agent/op", (e) => {
  return require(__hooks + "/upscale.js").handleAgentOp(e);
});
routerAdd("GET", "/api/upscale/events", (e) => {
  return require(__hooks + "/upscale.js").handleEvents(e);
});
routerAdd("GET", "/api/upscale/messages", (e) => {
  return require(__hooks + "/upscale.js").handleMessagesGet(e);
});
routerAdd("POST", "/api/upscale/messages", (e) => {
  return require(__hooks + "/upscale.js").handleMessagesPost(e);
});
routerAdd("POST", "/api/upscale/messages/{uuid}/claim", (e) => {
  return require(__hooks + "/upscale.js").handleMessageClaim(e);
});
routerAdd("POST", "/api/upscale/messages/{uuid}/processed", (e) => {
  return require(__hooks + "/upscale.js").handleMessageProcessed(e);
});
routerAdd("POST", "/api/upscale/pairing/create", (e) => {
  return require(__hooks + "/upscale.js").handlePairingCreate(e);
});
routerAdd("POST", "/api/upscale/pairing/redeem", (e) => {
  return require(__hooks + "/upscale.js").handlePairingRedeem(e);
});
