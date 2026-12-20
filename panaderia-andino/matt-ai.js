(()=>{'use strict';
function init(){
 const trigger=document.getElementById('mattAiButton'),adminTrigger=document.getElementById('mattAiAdminOpen');
 const isAdmin=()=>window.PanaderiaAuth?.user?.isPlatformAdmin===true||window.PanaderiaAuth?.user?.is_platform_admin===true;
 const sync=()=>{if(trigger)trigger.hidden=!isAdmin();};
 function open(event){if(!isAdmin()){event?.preventDefault();return;}if(window.MattsystemAdminAiChat?.open?.()===true)return;if(adminTrigger&&event?.currentTarget===trigger)adminTrigger.click();}
 trigger?.addEventListener('click',open);adminTrigger?.addEventListener('click',event=>{if(!isAdmin())event.preventDefault();});
 window.addEventListener('panaderia:authenticated',sync);window.addEventListener('panaderia:logout',()=>{if(trigger)trigger.hidden=true;});sync();
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init,{once:true});else init();
})();