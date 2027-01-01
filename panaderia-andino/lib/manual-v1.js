'use strict';
const crypto=require('node:crypto');
const manifests={
 client:{name:'MATTSYSTEM-V1-Manual-Clientes.pdf',load:()=>[
  require('./manual-v1/client-01'),require('./manual-v1/client-02'),require('./manual-v1/client-03'),
  require('./manual-v1/client-04'),require('./manual-v1/client-05'),require('./manual-v1/client-06')
 ]},
 administrator:{name:'MATTSYSTEM-V1-Manual-Administrador.pdf',load:()=>[
  require('./manual-v1/administrator-01'),require('./manual-v1/administrator-02'),
  require('./manual-v1/administrator-03'),require('./manual-v1/administrator-04')
 ]}
};
function decrypt(kind,encrypted,key){
 if(!/^[a-f0-9]{64}$/i.test(key||'')||!manifests[kind]||!Buffer.isBuffer(encrypted)||encrypted.length<29)throw Error('Manual unavailable');
 const decipher=crypto.createDecipheriv('aes-256-gcm',Buffer.from(key,'hex'),encrypted.subarray(0,12));
 decipher.setAAD(Buffer.from('MATTSYSTEM/V1/manual/'+kind));
 decipher.setAuthTag(encrypted.subarray(12,28));
 const pdf=Buffer.concat([decipher.update(encrypted.subarray(28)),decipher.final()]);
 if(pdf.subarray(0,5).toString('ascii')!=='%PDF-')throw Error('Invalid PDF');
 return pdf;
}
function readManual(kind,key){
 if(!manifests[kind]||!(/^[a-f0-9]{64}$/i.test(key||'')))throw Error('Manual unavailable');
 return decrypt(kind,Buffer.concat(manifests[kind].load().map(chunk=>Buffer.from(chunk,'base64'))),key);
}
function serveManual(kind,req,res,send,key){
 let pdf;
 try{pdf=readManual(kind,key);}catch(_){return send(res,503,{error:'La guía no está disponible en este momento. Volvé a intentar.'});}
 const download=new URL(req.url,'https://localhost').searchParams.get('download')==='1';
 res.statusCode=200;
 res.setHeader('Content-Type','application/pdf');
 res.setHeader('Content-Disposition',(download?'attachment':'inline')+'; filename="'+manifests[kind].name+'"');
 res.setHeader('Content-Length',String(pdf.length));
 res.setHeader('Cache-Control','private, no-store, max-age=0');
 res.setHeader('X-Content-Type-Options','nosniff');
 res.setHeader('Cross-Origin-Resource-Policy','same-origin');
 res.setHeader('X-Frame-Options','DENY');
 res.setHeader('Content-Security-Policy',"default-src 'none'; frame-ancestors 'none'; base-uri 'none'");
 res.setHeader('X-Robots-Tag','noindex, nofollow, noarchive');
 res.end(pdf);
}
module.exports={decrypt,readManual,serveManual};
