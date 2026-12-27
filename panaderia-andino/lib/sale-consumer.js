'use strict';
// Preserve ordinary notes and keep the optional name on the transaction, not in the customer directory.
// The reserved prefix is only decoded when the complete payload validates.
const PREFIX='MATTSYSTEM_CONSUMER_V1:';
function normalizeName(value){
  if(value===undefined||value===null||value==='')return '';
  if(typeof value!=='string'||value.trim().length>120||/[\x00-\x1f\x7f-\x9f]/.test(value))throw Error('Ingresá un nombre válido (hasta 120 caracteres).');
  return value.trim();
}
function pack(name,notes){
  const clean=normalizeName(name),comment=String(notes||'').slice(0,1000);
  return clean||comment.startsWith(PREFIX)?PREFIX+JSON.stringify({name:clean,notes:comment}):comment||null;
}
function unpack(value){
  const raw=typeof value==='string'?value:'';
  if(raw.startsWith(PREFIX)){
    try{
      const body=JSON.parse(raw.slice(PREFIX.length));
      if(body&&Object.keys(body).length===2&&typeof body.notes==='string'&&body.notes.length<=1000&&normalizeName(body.name)===body.name)return {name:body.name,notes:body.notes||null};
    }catch(_){}
  }
  return {name:'',notes:raw||null};
}
function decorate(row){
  const data=unpack(row.notes);
  return {...row,notes:data.notes,consumer_name:row.customer_id?'':data.name,customer_name:String(row.customer_name||'').trim()||(!row.customer_id?data.name:'')};
}
module.exports={normalizeName,pack,unpack,decorate};
