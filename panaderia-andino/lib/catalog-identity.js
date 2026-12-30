'use strict';
const crypto=require('node:crypto');
const LEAFLET='https://cdn.jsdelivr.net/npm/leaflet@1.9.4/dist/';
const SLUG=/^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const validSlug=v=>typeof v==='string'&&v.length<=80&&SLUG.test(v);
const escapeHtml=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function origin(env=process.env){
 // Public production links are stable even when a legacy alias is used.
 if(env.VERCEL_ENV==='production')return 'https://mattsystem.bbroot.com';
 const host=env.VERCEL_ENV==='preview'?env.VERCEL_URL:env.VERCEL_PROJECT_PRODUCTION_URL;
 return 'https://'+(typeof host==='string'&&/^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?\.[a-z]{2,}$/i.test(host)?host:'mattsystem.vercel.app');
}
function catalogPath(slug){if(!validSlug(slug))throw TypeError('Invalid catalog slug');return '/catalogo/'+slug;}
function decodeLogo(value){
 if(typeof value!=='string'||value.length>1398150)return null;
 const m=/^data:image\/(png|jpeg|webp|gif);base64,([A-Za-z0-9+/]+={0,2})$/.exec(value);
 if(!m)return null;
 const bytes=Buffer.from(m[2],'base64'),kind=m[1];
 if(!bytes.length||bytes.length>1048576||bytes.toString('base64')!==m[2])return null;
 const valid=kind==='png'?bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])):kind==='jpeg'?bytes[0]===255&&bytes[1]===216&&bytes[2]===255:kind==='gif'?['GIF87a','GIF89a'].includes(bytes.subarray(0,6).toString('ascii')):bytes.subarray(0,4).toString('ascii')==='RIFF'&&bytes.subarray(8,12).toString('ascii')==='WEBP';
 return valid?{bytes,type:'image/'+kind}:null;
}
function renderPage(template,result,base){
 const b=result.business,link=base+catalogPath(b.slug),name=String(b.name||'Catálogo').slice(0,140),title=name+' | Catálogo online';
 const description=(typeof b.description==='string'&&b.description.trim()?b.description.trim():typeof b.headline==='string'&&b.headline.trim()?b.headline.trim():'Explorá nuestros productos, armá tu carrito y realizá tu pedido.').slice(0,180);
 const tags=[['og:type','website'],['og:locale','es_PY'],['og:site_name',name],['og:title',title],['og:description',description],['og:url',link]];
 if(b.hasCover)tags.push(['og:image',base+'/api/catalog/asset?slug='+encodeURIComponent(b.slug)+'&key=cover'],['og:image:alt','Presentación de '+name]);
 else if(b.hasLogo)tags.push(['og:image',link+'/logo'],['og:image:alt','Logo de '+name]);
 const meta=tags.map(([key,value])=>'<meta property="'+key+'" content="'+escapeHtml(value)+'">').join('\n')+'\n<link rel="canonical" href="'+escapeHtml(link)+'">\n<meta name="twitter:card" content="summary">'+(b.hasLogo?'\n<link rel="icon" href="'+escapeHtml(link+'/logo')+'">':'');
 return template.replace('<title>Catálogo del negocio</title>',()=>'<title>'+escapeHtml(title)+'</title>\n'+meta).replace('content="Consultá los productos y su disponibilidad."',()=> 'content="'+escapeHtml(description)+'"').replace('id="businessName">Cargando…',()=> 'id="businessName">'+escapeHtml(name));
}
// The catalog is served by an API response, not the static Vercel HTML policy.
// Authorize only the existing pinned map assets, never arbitrary CDN scripts.
function pageCsp(html){
 const script=html.match(/<script>([\s\S]*?)<\/script>/)?.[1]||'';
 const hash=crypto.createHash('sha256').update(script).digest('base64');
 return "default-src 'none'; script-src 'sha256-"+hash+"' "+LEAFLET+"leaflet.js; style-src 'unsafe-inline' "+LEAFLET+"leaflet.css; img-src 'self' https://tile.openstreetmap.org "+LEAFLET+"images/; connect-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'";
}
module.exports={validSlug,escapeHtml,origin,catalogPath,decodeLogo,renderPage,pageCsp};
