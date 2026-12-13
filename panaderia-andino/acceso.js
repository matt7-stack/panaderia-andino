'use strict';
(()=>{
 const $=id=>document.getElementById(id);
 const form=$('accessForm'),fields=$('accessFields'),email=$('accessEmail'),password=$('accessPassword'),submit=$('accessSubmit'),message=$('accessMessage'),check=$('accessCheck'),proceed=$('accessContinue');
 let busy=false,expected=null,verified=false;
 function setMessage(text,state='info'){message.textContent=text;message.dataset.state=state;message.hidden=false;}
 function setBusy(value){busy=value;fields.disabled=value;check.disabled=value;proceed.disabled=value;submit.textContent=value?'Verificando…':'Ingresar al sistema';}
 function validUser(user){return Boolean(user&&typeof user.id==='string'&&user.id&&user.active===true);}
 function canEnter(user){return validUser(user)&&(user.isPlatformAdmin===true||user.license?.valid===true);}
 const normalize=value=>String(value||'').trim().toLowerCase();
 function sameUser(user){return validUser(user)&&expected&&normalize(user.email)===expected.email&&(!expected.id||user.id===expected.id);}
 async function request(path,options,timeout){
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),timeout);
  try{
   const response=await fetch(path,{credentials:'same-origin',cache:'no-store',redirect:'error',...options,signal:controller.signal});
   let data;try{data=await response.json();}catch(_){return {status:response.status,ok:false,data:{},invalid:true};}
   return {status:response.status,ok:response.ok,data};
  }finally{clearTimeout(timer);}
 }
 function openPanel(){if(!verified)return;const url=new URL('/app.bundle.html',location.origin);url.searchParams.set('ms-access',String(Date.now()));location.replace(url.href);}
 function errorMessage(result){
  if(result.invalid)return 'El servidor devolvió una respuesta no válida (HTTP '+result.status+'). Abrí el diagnóstico de conexión.';
  if(result.status===401)return 'Correo o contraseña incorrectos.';
  if(result.status===429)return 'Se alcanzó el límite de intentos. Respetá el tiempo de espera antes de volver a ingresar.';
  const detail=typeof result.data?.error==='string'?result.data.error.trim().slice(0,400):'No se pudo completar el acceso.';
  return detail+' (HTTP '+result.status+')';
 }
 async function verifySession(){
  check.hidden=false;setMessage('Comprobando que el navegador conserve la sesión…');
  try{
   const result=await request('/api/auth/me',{method:'GET'},15000);
   if(result.ok&&result.data?.authenticated===true&&sameUser(result.data.user)){
    if(!canEnter(result.data.user)){setMessage('La cuenta fue reconocida, pero la licencia o el acceso no están habilitados.','error');check.hidden=true;return;}
    verified=true;check.hidden=true;proceed.hidden=false;password.value='';setMessage('Sesión verificada. Abriendo el panel…','success');openPanel();return;
   }
   if(result.status===401){setMessage('El servidor no confirmó una sesión. Revisá que el navegador permita cookies y volvé a ingresar.','error');return;}
   if(result.ok&&result.data?.authenticated===true){setMessage('El navegador devolvió una sesión diferente. No se abrió el panel.','error');return;}
   setMessage('No se pudo verificar la sesión. '+errorMessage(result),'error');
  }catch(error){setMessage(error?.name==='AbortError'?'La verificación de sesión tardó demasiado. Podés comprobarla sin reenviar tu contraseña.':'No se pudo conectar durante la verificación de sesión. Abrí el diagnóstico de conexión.','error');}
 }
 form.addEventListener('submit',async event=>{
  event.preventDefault();if(busy||!form.reportValidity())return;
  expected={email:normalize(email.value),id:null};verified=false;check.hidden=true;proceed.hidden=true;
  const body=JSON.stringify({email:expected.email,password:password.value});
  setBusy(true);setMessage('Enviando credenciales al servidor…');
  try{
   const result=await request('/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body},30000);
   if(!result.ok){setMessage(errorMessage(result),'error');return;}
   if(!sameUser(result.data?.user)){setMessage('El servidor no devolvió una identidad verificable. No se abrió el panel.','error');return;}
   expected.id=result.data.user.id;
   if(!canEnter(result.data.user)){setMessage('La cuenta fue reconocida, pero la licencia o el acceso no están habilitados.','error');return;}
   password.value='';await verifySession();
  }catch(error){
   check.hidden=false;
   setMessage(error?.name==='AbortError'?'El envío tardó demasiado. Comprobá la sesión antes de volver a ingresar.':'La conexión se interrumpió al enviar el acceso. Comprobá la sesión o abrí el diagnóstico.','error');
  }finally{setBusy(false);}
 });
 check.addEventListener('click',async()=>{if(busy||!expected)return;setBusy(true);try{await verifySession();}finally{setBusy(false);}});
 proceed.addEventListener('click',openPanel);
 window.addEventListener('pagehide',()=>{password.value='';});
 fields.disabled=false;message.hidden=true;
})();