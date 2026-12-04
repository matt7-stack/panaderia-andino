'use strict';
const categories=['monthly','annual','permanent','services','development','maintenance','confidentiality','custom'];
const fields={providerName:200,providerDoc:100,providerAddress:300,providerContact:300,clientName:200,clientDoc:100,clientAddress:300,clientContact:300,place:150,date:10,reference:200,scope:8000,payments:4000,duration:2000,clauses:24000};
const uuid=value=>typeof value==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
function isoDate(value){
 if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value)||value<'1900-01-01'||value>'9999-12-31')return false;
 const d=new Date(value+'T00:00:00Z');return Number.isFinite(d.getTime())&&d.toISOString().slice(0,10)===value;
}
function validate(input){
 if(!input||typeof input!=='object'||Array.isArray(input)||!uuid(input.id)||!categories.includes(input.category)||typeof input.title!=='string'||!input.title.trim()||input.title.trim().length>180)return {error:'Indicá el tipo y título del contrato.'};
 const raw=input.document;
 if(!raw||typeof raw!=='object'||Array.isArray(raw))return {error:'Completá los datos del contrato.'};
 const document={};
 for(const [key,max] of Object.entries(fields)){
  const val=raw[key]??'';
  if(typeof val!=='string'||val.length>max||val.includes('\u0000'))return {error:'Revisá la longitud y el formato de los campos.'};
  document[key]=val.trim();
 }
 if(!document.clientName||!document.providerName||!document.scope||!isoDate(document.date))return {error:'Completá proveedor, cliente, fecha y objeto del contrato.'};
 if(input.title.includes('\u0000'))return {error:'Título no válido.'};
 if(Buffer.byteLength(JSON.stringify(document),'utf8')>90000)return {error:'El documento es demasiado extenso.'};
 return {id:input.id,category:input.category,title:input.title.trim(),document};
}
function readyToSign(document){
 return !!document&&['providerName','providerDoc','providerAddress','clientName','clientDoc','clientAddress','place','scope','payments','duration','clauses'].every(k=>typeof document[k]==='string'&&document[k].trim().length>0)&&isoDate(document.date);
}
const validRevision=value=>Number.isInteger(value)&&value>0&&value<2147483647;
module.exports={categories,validate,readyToSign,uuid,isoDate,validRevision};
