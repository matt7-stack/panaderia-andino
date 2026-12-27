/* Same local card artwork for online, PNG and exact-size print. No third-party uploads. */
(function(root){
'use strict';
const validToken=v=>typeof v==='string'&&/^[0-9a-f]{64}$/.test(v);
const validCode=v=>typeof v==='string'&&/^VIP-[A-F0-9]{24}$/.test(v);
const safeLogo=v=>typeof v==='string'&&v.length<=140000&&/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(v)?v:null;
const palettes={gold:['#191922','#52412b','#f6d589'],purple:['#241a3d','#503981','#e5c1ff'],teal:['#112c34','#205d57','#aaf1dc']};
function cardModel(c,businessName='Mi negocio'){
 return {businessName:String(c.business_name||c.businessName||businessName).slice(0,140),name:String(c.display_name??c.name??'').slice(0,80),programName:String(c.program_name||c.programName||'Cliente VIP').slice(0,40),reward:String(c.reward||'').slice(0,100),palette:palettes[c.palette]?c.palette:'gold',code:c.code,logo:safeLogo(c.business_logo||c.logo),balance:Math.max(0,Math.min(20,Number(c.expired?0:c.balance)||0)),target:Math.max(2,Math.min(20,Number(c.target)||5))};
}
function link(token,origin=root.location.origin){if(!validToken(token))throw Error('Enlace no disponible.');return new URL('/fidelidad.html#'+token,origin).href;}
function whatsapp(url){return 'https://wa.me/?text='+encodeURIComponent('Tu tarjeta de fidelidad: '+url);}
function drawQR(canvas,code,zxing){if(!validCode(code))throw Error('Código inválido.');const n=canvas.width,ctx=canvas.getContext('2d');const m=new zxing.QRCodeWriter().encode(code,zxing.BarcodeFormat.QR_CODE,n,n,new Map());ctx.fillStyle='#fff';ctx.fillRect(0,0,n,n);ctx.fillStyle='#151515';for(let y=0;y<n;y++)for(let x=0;x<n;x++)if(m.get(x,y))ctx.fillRect(x,y,1,1);}
function loadLogo(url){return new Promise(resolve=>{if(!safeLogo(url))return resolve(null);const image=new Image(),timer=setTimeout(()=>resolve(null),1200);image.onload=()=>{clearTimeout(timer);resolve(image.naturalWidth>0&&image.naturalHeight>0?image:null);};image.onerror=()=>{clearTimeout(timer);resolve(null);};image.src=url;});}
function fit(ctx,text,x,y,w,initial,min=18,weight=600){let size=initial;do{ctx.font=weight+' '+size+'px system-ui,sans-serif';if(ctx.measureText(text).width<=w||size<=min)break;size-=2;}while(size>min);ctx.fillText(text,x,y,w);}
async function artwork(model,zxing){
 if(!validCode(model.code))throw Error('Código inválido.');
 const canvas=document.createElement('canvas');canvas.width=1050;canvas.height=662;
 const ctx=canvas.getContext('2d'),[base,highlight,accent]=palettes[model.palette]||palettes.gold;
 const gradient=ctx.createLinearGradient(0,660,1050,0);gradient.addColorStop(0,base);gradient.addColorStop(1,highlight);ctx.fillStyle=gradient;ctx.fillRect(0,0,1050,662);
 ctx.strokeStyle=accent;ctx.lineWidth=3;ctx.strokeRect(18,18,1014,626);
 const logo=await loadLogo(model.logo);let textX=60;
 if(logo){ctx.fillStyle='#fff';ctx.fillRect(60,59,84,84);const ratio=Math.min(76/logo.naturalWidth,76/logo.naturalHeight),w=logo.naturalWidth*ratio,h=logo.naturalHeight*ratio;ctx.drawImage(logo,64+(76-w)/2,63+(76-h)/2,w,h);textX=164;}
 ctx.fillStyle='#fff';fit(ctx,model.businessName,textX,113,655-textX,44,20,700);
 ctx.fillStyle=accent;fit(ctx,model.programName,60,220,630,70,30,800);
 ctx.fillStyle='#fff';fit(ctx,model.name||'Titular sin nombre',60,300,620,40,22,600);
 ctx.fillStyle=accent;fit(ctx,'Tarjeta de fidelidad',60,384,620,34,24,600);
 ctx.fillStyle='#fff';fit(ctx,'Mostrá el código al realizar tu compra o visita.',60,443,625,28,18,500);
 const qr=document.createElement('canvas');qr.width=qr.height=270;drawQR(qr,model.code,zxing);ctx.fillStyle='#fff';ctx.fillRect(707,142,286,286);ctx.drawImage(qr,715,150);
 ctx.fillStyle=accent;fit(ctx,model.code,60,548,932,33,24,700);
 ctx.fillStyle='#e6e6e6';fit(ctx,'Consultá tus sellos y el premio vigente con el negocio.',60,602,795,24,16,500);
 ctx.textAlign='right';fit(ctx,'MATTSYSTEM',992,602,180,20,18,700);
 return canvas;
}
function download(canvas){return new Promise((resolve,reject)=>canvas.toBlob(blob=>{if(!blob){reject(Error('No se pudo generar la imagen.'));return;}const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='tarjeta-fidelidad.png';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);resolve();},'image/png'));}
function printCard(popup,canvas){
 if(!popup||popup.closed)throw Error('Permití la ventana de impresión.');
 const d=popup.document;d.title='Tarjeta de fidelidad · 85,6 × 54 mm';
 const style=d.createElement('style');style.textContent='@page{size:A4;margin:12mm}body{margin:0;font-family:system-ui}img{display:block;width:85.6mm;height:54mm;max-width:100%;print-color-adjust:exact;-webkit-print-color-adjust:exact}p{font-size:12px;color:#555}@media print{p{display:none}}';d.head.append(style);
 const img=d.createElement('img');img.alt='Tarjeta de fidelidad';img.onload=()=>{popup.focus();popup.print();};img.src=canvas.toDataURL('image/png');const note=d.createElement('p');note.textContent='Formato PVC 85,6 × 54 mm. Seleccioná escala 100 % al imprimir.';d.body.replaceChildren(img,note);
}
root.MattsystemLoyaltyDelivery=Object.freeze({validToken,validCode,safeLogo,cardModel,link,whatsapp,drawQR,artwork,download,printCard});
})(typeof globalThis==='object'?globalThis:this);
