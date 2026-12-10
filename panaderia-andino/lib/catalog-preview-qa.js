'use strict';
// Dedicated preview handler. Only the synthetic storefront is exposed.
// The database role has no grants on real tenant tables, only fixture-specific functions.
const {neon}=require('@neondatabase/serverless'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const identity=require('./catalog-identity'),orders=require('./catalog-orders'),media=require('./catalog-media');
const SLUG='mattsystem-demo-catalogo-qa',BID='c412e901-19ab-4dca-8f32-842d2da997ce';
const template=fs.readFileSync(path.join(__dirname,'../catalogo.html'),'utf8');
const json=(res,status,value)=>{res.statusCode=status;res.setHeader('Content-Type','application/json; charset=utf-8');res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('X-Robots-Tag','noindex, noarchive');return res.end(JSON.stringify(value));};
module.exports=async function fixtureOnly(req,res){
 const method=String(req.method||'GET').toUpperCase();
 if(process.env.VERCEL_ENV!=='preview'||!process.env.CATALOG_QA_DATABASE_URL)return json(res,503,{error:'Preview QA no configurado.'});
 const url=new URL(req.url,'https://localhost'),segments=Array.isArray(req.query?.path)?req.query.path.join('/'):req.query?.path;
 let route=segments?'/api/'+segments:url.pathname,slug=String(req.query?.slug||url.searchParams.get('slug')||'');
 const match=url.pathname.match(/^\/catalogo\/([a-z0-9-]+)(\/logo)?\/?$/);
 if(match){slug=match[1];route=match[2]?'/api/catalog/logo':'/api/catalog/page';}
 if(!['/api/catalog/page','/api/catalog/logo','/api/catalog/public','/api/catalog/order','/api/catalog/asset'].includes(route))return json(res,404,{error:'Ruta no disponible en este entorno de pruebas.'});
 try{
  const connection=new URL(process.env.CATALOG_QA_DATABASE_URL);
  if(connection.hostname!=='ep-mute-queen-b648zmx5.c-2.sa-east-1.aws.neon.tech'||connection.username!=='catalog_preview_runtime_20261210'||connection.pathname!=='/gestion_panaderia')return json(res,503,{error:'Conexión de pruebas no permitida.'});
  const sql=neon(process.env.CATALOG_QA_DATABASE_URL);
  if(route==='/api/catalog/order'){
   if(method!=='POST')return json(res,405,{error:'Método no permitido.'});
   const host=String(req.headers['x-forwarded-host']||req.headers.host||'').split(',')[0].trim().toLowerCase();
   if(!host||req.headers.origin!=='https://'+host||['cross-site','same-site'].includes(String(req.headers['sec-fetch-site']||'')))return json(res,403,{error:'Origen no permitido.'});
   if(!/^application\/json(?:\s*;|$)/i.test(String(req.headers['content-type']||'')))return json(res,415,{error:'Formato inválido.'});
   let input;try{input=typeof req.body==='string'?JSON.parse(req.body):req.body;if(!input||JSON.stringify(input).length>20000)throw Error();input=orders.normalizeOrder(input);}catch(_){return json(res,400,{error:'Solicitud inválida.',code:'CATALOG_INVALID'});}
   if(input.businessId!==BID)return json(res,404,{error:'Catálogo no disponible.'});
   const rows=await sql`SELECT catalog_preview_qa.submit(${JSON.stringify(input)}::jsonb) AS result`;
   const r=rows[0]?.result;if(!r)return json(res,503,{error:'QA no disponible.'});
   if(r.error)return json(res,({invalid:400,forbidden:403,rate:429,not_found:404}[r.error]||409),{error:'Pedido no aceptado.',code:'CATALOG_'+r.error.toUpperCase()});
   return json(res,r.duplicate?200:201,r);
  }
  if(!['GET','HEAD'].includes(method))return json(res,405,{error:'Método no permitido.'});
  if(slug!==SLUG)return json(res,404,{error:'Catálogo no disponible.'});
  if(route==='/api/catalog/asset'){
   const key=String(req.query?.key||url.searchParams.get('key')||'');
   if(!media.validKey(key))return json(res,404,{error:'Imagen no disponible.'});
   const rows=await sql`SELECT catalog_preview_qa.asset(${key}) AS image`;
   const image=identity.decodeLogo(rows[0]?.image);if(!image)return json(res,404,{error:'Imagen no disponible.'});
   res.statusCode=200;res.setHeader('Content-Type',image.type);res.setHeader('Content-Length',String(image.bytes.length));res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Content-Security-Policy',"default-src 'none'; sandbox");return res.end(method==='HEAD'?undefined:image.bytes);
  }
  const part=route.endsWith('/page')?'page':route.endsWith('/logo')?'logo':'data';
  const rows=await sql`SELECT catalog_preview_qa.profile(${part}) AS result`;
  const r=rows[0]?.result;if(!r)return json(res,404,{error:'Catálogo no disponible.'});
  if(part==='data')return json(res,200,r);
  res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('X-Robots-Tag','noindex, noarchive');
  if(part==='logo'){
   const image=identity.decodeLogo(r.logo);if(!image)return json(res,404,{error:'Logo no disponible.'});
   res.statusCode=200;res.setHeader('Content-Type',image.type);res.setHeader('Content-Security-Policy',"default-src 'none'; sandbox");return res.end(method==='HEAD'?undefined:image.bytes);
  }
  const html=identity.renderPage(template,r,identity.origin()).replace('<main>','<main><p class="message" role="note"><strong>Demostración de MATTSYSTEM.</strong> Productos y pedidos ficticios. No ingreses información personal ni realices pagos.</p>'),script=html.match(/<script>([\s\S]*?)<\/script>/)?.[1]||'',hash=crypto.createHash('sha256').update(script).digest('base64');
  res.statusCode=200;res.setHeader('Content-Type','text/html; charset=utf-8');res.setHeader('Referrer-Policy','no-referrer');res.setHeader('X-Frame-Options','DENY');res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'sha256-"+hash+"'; style-src 'unsafe-inline'; img-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'");return res.end(method==='HEAD'?undefined:html);
 }catch(_){return json(res,503,{error:'El catálogo de prueba no está disponible.'});}
};
