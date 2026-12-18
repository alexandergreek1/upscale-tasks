const fs=require('fs');const s=fs.readFileSync('index.html','utf8');
const must=['Υπενθύμιση "+x.title','reminderBody(x)','group:"upscale-reminders"','actionTypeId:"task-reminder"','registerActionTypes','title:"Ολοκλήρωση"','title:"Αναβολή 1 ώρα"','Τι θέλετε να επιτύχετε σήμερα;','morningTime:"08:00"','scheduleTestNotification','Date.now()+60000','checkNotificationReliability','setExactAlarm','setBattery','APP_VERSION="6.5"','bigNotifications:false','upscale-notif-safe-57','notifSetupDone','notifLastSignature','slice(0,50)','3000','Μεγάλες ειδοποιήσεις','setBigNotif','importance:5,visibility:1,vibration:true','largeBody','bigNotificationFields(x.title','notifChannelId()','summaryText'];
for(const m of must) if(!s.includes(m)) throw new Error('missing '+m);
if(s.includes('reminders-big')) throw new Error('big channel remains');
if(s.includes('largeIcon:"splash"')) throw new Error('crash largeIcon splash remains');
if(s.includes('title:x.sos?"SOS')) throw new Error('old title remains');
console.log('NOTIFICATION TESTS OK');
