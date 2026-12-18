const fs=require('fs');const s=fs.readFileSync('index.html','utf8');
for(const m of ['__upscaleBackPress','backbutton','registerCapacitorBack','APP_VERSION="6.7"','closed detail'])
  if(!s.includes(m)) throw new Error('missing '+m);
const main=fs.readFileSync('android/app/src/main/java/gr/upscale/tasks/MainActivity.java','utf8');
for(const m of ['onBackPressed','__upscaleBackPress','moveTaskToBack','evaluateJavascript'])
  if(!main.includes(m)) throw new Error('MainActivity missing '+m);
// Simulate JS handler with stubs, incl. native source
const fn=s.slice(s.indexOf('let allowHistoryExit'),s.indexOf('\nwindow.__upscaleBackPress=function'));
let exited=0,home=false,agent='none',detail=false,search=false;
const pane={classList:{contains:c=>c==='open'&&detail}};
const els={agentRoom:{style:{get display(){return agent},set display(v){agent=v}}},
 ctxMenu:{hidden:true},menu:{hidden:true},detailPane:pane,
 accountView:{classList:{contains:()=>false,remove:()=>{}}},
 addForm:{classList:{contains:()=>false,remove:()=>{}}}};
global.document={querySelector:()=>null,getElementById:id=>els[id],
 body:{classList:{contains:c=>c==='home'?home:c==='detail-open'?detail:c==='search-open'?search:false,
  add:c=>{if(c==='home')home=true}}}};
global.window={matchMedia:()=>({matches:true}),Capacitor:{Plugins:{}}}; // App plugin ABSENT like real APK
global.history={back:()=>exited++};global.localStorage={setItem:()=>{}};
global.$=id=>els[id];global.closeCtxMenu=()=>{};global.closeAccount=()=>{};
global.closeSearch=()=>{search=false};global.closeSuggestions=()=>{};
global.closeDetail=()=>{detail=false};global.view='myday';global.activeList='';global.render=()=>{};
eval(fn.replace('let allowHistoryExit=false;','global.allowHistoryExit=false;')
       .replace('let lastBackPressAt=0;','global.lastBackPressAt=0;')
       .replace('function handleBackPress','global.handleBackPress=function'));
const nativePress=()=>{lastBackPressAt=0;return handleBackPress('native')?'handled':'exit'};
// THE reported bug: detail open (not home) + native back => close detail, NOT exit
detail=true; if(nativePress()!=='handled'||detail||exited) throw new Error('detail native back exits');
// detail open while home behind it
home=true;detail=true; if(nativePress()!=='handled'||detail||exited) throw new Error('detail on home exits');
// agent room
agent='block'; if(nativePress()!=='handled'||agent!=='none'||exited) throw new Error('agent room');
// list -> home handled; home -> exit signal, JS itself does not exit
home=false; if(nativePress()!=='handled'||!home||exited) throw new Error('list to home');
if(nativePress()!=='exit'||exited) throw new Error('home should signal exit only');
// double-fire dedupe
detail=true;lastBackPressAt=Date.now(); if(handleBackPress('popstate')!==true||!detail) throw new Error('dedupe');
console.log('BACK BUTTON TESTS OK (native detail close, no exit)');
