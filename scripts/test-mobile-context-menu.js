const fs=require('fs');
const s=fs.readFileSync(__dirname+'/../index.html','utf8');
const must=[
 'APP_VERSION="6.8"',
 // mobile: contextmenu swallowed, no popup
 'if(window.matchMedia("(max-width:820px)").matches)return;',
 // desktop right-click menu kept
 'openCtxMenu(row.dataset.taskId,e.clientX,e.clientY);',
 // mobile long press 350ms + move = drag reorder
 'startDrag(card,event,9999,350);',
 // simple tap opens task detail
 'selectedTaskId=el.dataset.taskId;openEdit(selectedTaskId);',
];
for(const m of must) if(!s.includes(m)) throw new Error('missing '+m);
// no long-press timer opening the menu on mobile (old 900ms IIFE)
if(/setTimeout\(\(\)=>\{[^}]*openCtxMenu/.test(s)) throw new Error('long-press menu timer still present');
if((s.match(/openCtxMenu\(/g)||[]).length!==2) throw new Error('openCtxMenu should exist once as definition + once desktop call');
console.log('MOBILE CONTEXT MENU TESTS OK (no menu mobile, desktop kept, tap opens, long-press drags)');
