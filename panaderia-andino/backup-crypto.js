(function(root){
  'use strict';
  // Portable, authenticated encryption. No server requests, no persisted passwords.
  const MAGIC = new Uint8Array([77,65,84,84,66,75,48,49]); // MATTBK01
  const SALT_BYTES=16, IV_BYTES=12, TAG_BYTES=16, HEADER_BYTES=36;
  const MAX_BYTES=25*1024*1024, ITERATIONS=600000;
  function provider(){
    const c=root.crypto;
    if(!c?.subtle||typeof c.getRandomValues!=='function')throw new Error('Este navegador no permite cifrado seguro. Usá un navegador actualizado.');
    return c;
  }
  function bytes(value){
    if(value instanceof Uint8Array)return value;
    if(value instanceof ArrayBuffer)return new Uint8Array(value);
    throw new TypeError('Archivo inválido.');
  }
  function password(value){
    if(typeof value!=='string'||value.length<16||value.length>256)throw new Error('Usá una frase de contraseña de 16 a 256 caracteres.');
    return new TextEncoder().encode(value);
  }
  async function derive(c,phrase,salt){
    const encoded=password(phrase);
    try{
      const material=await c.subtle.importKey('raw',encoded,'PBKDF2',false,['deriveKey']);
      return await c.subtle.deriveKey({name:'PBKDF2',hash:'SHA-256',salt,iterations:ITERATIONS},material,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);
    }finally{encoded.fill(0);}
  }
  async function encrypt(value,phrase){
    const data=bytes(value);
    if(!data.length||data.length>MAX_BYTES)throw new Error('El archivo debe tener entre 1 byte y 25 MiB.');
    const c=provider(),header=new Uint8Array(HEADER_BYTES);
    header.set(MAGIC);c.getRandomValues(header.subarray(8,8+SALT_BYTES));c.getRandomValues(header.subarray(24,24+IV_BYTES));
    const key=await derive(c,phrase,header.subarray(8,24));
    const result=new Uint8Array(await c.subtle.encrypt({name:'AES-GCM',iv:header.subarray(24,36),additionalData:header,tagLength:128},key,data));
    const out=new Uint8Array(header.length+result.length);out.set(header);out.set(result,header.length);
    return out;
  }
  async function decrypt(value,phrase){
    const data=bytes(value);
    if(data.length<=HEADER_BYTES+TAG_BYTES||data.length>MAX_BYTES+HEADER_BYTES+TAG_BYTES||!MAGIC.every((b,i)=>data[i]===b))throw new Error('El archivo no es un respaldo cifrado MATTSYSTEM compatible.');
    const c=provider(),header=data.slice(0,HEADER_BYTES),key=await derive(c,phrase,header.subarray(8,24));
    try{
      return new Uint8Array(await c.subtle.decrypt({name:'AES-GCM',iv:header.subarray(24,36),additionalData:header,tagLength:128},key,data.subarray(HEADER_BYTES)));
    }catch(_){throw new Error('Contraseña incorrecta o archivo alterado. No se recuperó ningún dato.');}
  }
  const api=Object.freeze({encrypt,decrypt,MAX_BYTES,MAX_ENCRYPTED_BYTES:MAX_BYTES+HEADER_BYTES+TAG_BYTES});
  if(typeof module==='object'&&module.exports)module.exports=api;
  else root.MattsystemBackupCrypto=api;
})(globalThis);
