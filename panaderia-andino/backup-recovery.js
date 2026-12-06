'use strict';
(() => {
 const form=document.getElementById('recoverForm'),file=document.getElementById('encryptedFile'),phrase=document.getElementById('recoveryPhrase'),button=document.getElementById('recoverButton'),status=document.getElementById('recoveryStatus');
 form.addEventListener('submit',async event=>{
  event.preventDefault();if(button.disabled)return;
  button.disabled=true;status.textContent='Verificando y descifrando…';
  try{
   const selected=file.files?.[0],crypto=window.MattsystemBackupCrypto;
   if(!crypto||!selected||selected.size>crypto.MAX_ENCRYPTED_BYTES)throw new Error('Seleccioná un respaldo cifrado compatible de hasta 25 MiB más su cabecera.');
   const bytes=await crypto.decrypt(await selected.arrayBuffer(),phrase.value);
   // Verify that the recovered content is JSON without reserializing numeric IDs.
   const parsed=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
   if(!parsed||typeof parsed!=='object'||Array.isArray(parsed))throw new Error('La copia no contiene un documento de respaldo válido.');
   const blob=new Blob([bytes],{type:'application/json'}),url=URL.createObjectURL(blob),link=document.createElement('a');
   link.href=url;link.download='respaldo-mattsystem-recuperado.json';document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),3000);
   status.textContent='Archivo recuperado. No se modificó ningún dato del servidor.';
  }catch(error){status.textContent=error instanceof SyntaxError?'El contenido recuperado no es JSON válido.':(error.message||'No se pudo recuperar el archivo.');}
  finally{phrase.value='';button.disabled=false;}
 });
})();