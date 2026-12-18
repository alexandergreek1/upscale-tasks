const fs=require("fs");
const html=fs.readFileSync("index.html","utf8");
const hooks=fs.readFileSync("backend/pb_hooks/upscale.js","utf8");
const routes=fs.readFileSync("backend/pb_hooks/sync.pb.js","utf8");
const mig=fs.readFileSync("backend/pb_migrations/1797552614_pairing.js","utf8");
for(const m of ['APP_VERSION="7.0"',"pairRedeem","pairCreate","redeemPairing","#pair=","PB_DEFAULT_URL","Σύνδεση με κωδικό","Κωδικός για κινητό"])
  if(!html.includes(m)) throw new Error("missing client "+m);
for(const m of ["handlePairingCreate","handlePairingRedeem","code_hash","DEVICE_SCOPES","only a connected device"])
  if(!hooks.includes(m)) throw new Error("missing backend "+m);
if(!routes.includes("/api/upscale/pairing/redeem")) throw new Error("missing route");
if(!mig.includes("ut_pairing_codes")) throw new Error("missing migration");
if(/pairing[\s\S]{0,200}token\s*=\s*"/.test(html)) throw new Error("hardcoded token?");
console.log("PAIRING TESTS OK");
