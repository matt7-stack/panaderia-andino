/* MATTSYSTEM — one-shot camera reader, scoped to the current authorized sale/test.
 * ZXing 0.21.3 is bundled locally; no frames, codes or audio are sent to a service. */
(function(root,factory){
  const api=factory(root);
  if(typeof module==='object'&&module.exports)module.exports=api;
  else root.MattsystemBarcodeCamera=api;
})(typeof globalThis==='object'?globalThis:this,function(root){
  'use strict';
  const vendor='/zxing-0.21.3.min.js',integrity='sha384-BzBxP10ZE72aitqj5UMmUsbKFliP/DZqA8Wq+BNNhlIJDGoEd1tpkMYXOg9+n6sB';
  let pendingLibrary=null,session=null;
  function decoder(zxing,formats){
    if(!zxing?.MultiFormatReader||!zxing.RGBLuminanceSource)throw Error('Lector no disponible.');
    const reader=new zxing.MultiFormatReader(),hints=new Map();
    hints.set(zxing.DecodeHintType.POSSIBLE_FORMATS,(Array.isArray(formats)&&formats.length?formats:['EAN_13','EAN_8','UPC_A','UPC_E','CODE_128','CODE_39','CODE_93','ITF','CODABAR']).map(key=>zxing.BarcodeFormat[key]).filter(v=>v!==undefined));
    hints.set(zxing.DecodeHintType.TRY_HARDER,true);
    reader.setHints(hints);
    return (rgba,width,height)=>{
      if(!Number.isInteger(width)||!Number.isInteger(height)||width<1||height<1||width*height>1920*1080||rgba?.length!==width*height*4)throw Error('Imagen no válida.');
      const gray=new Uint8ClampedArray(width*height);
      for(let i=0,p=0;i<gray.length;i++,p+=4)gray[i]=(rgba[p]+2*rgba[p+1]+rgba[p+2])>>2;
      try{
        const result=reader.decodeWithState(new zxing.BinaryBitmap(new zxing.HybridBinarizer(new zxing.RGBLuminanceSource(gray,width,height)))),code=result.getText();
        return typeof code==='string'&&code.length>0&&code.length<=60&&!/[\x00-\x1f\x7f]/.test(code)?{code,format:zxing.BarcodeFormat[result.getBarcodeFormat()]}:null;
      }catch(error){if(error instanceof zxing.NotFoundException||error instanceof zxing.ChecksumException||error instanceof zxing.FormatException)return null;throw error;}
      finally{reader.reset();}
    };
  }
  // Match the central guide to the video source pixels (object-fit: cover).
  // Leave some spare space around the guide for the barcode's quiet zones.
  function scanRegion(vw,vh,displayWidth,displayHeight){
    const fit=Math.max(displayWidth/vw,displayHeight/vh);
    if(!Number.isFinite(fit)||fit<=0)return {x:0,y:0,width:vw,height:vh};
    const visibleWidth=displayWidth/fit,visibleHeight=displayHeight/fit;
    const width=Math.min(vw,Math.ceil(visibleWidth*.98)),height=Math.min(vh,Math.ceil(visibleHeight*.58));
    return {x:Math.max(0,Math.floor((vw-width)/2)),y:Math.max(0,Math.floor((vh-height)/2)),width,height};
  }
  function loadLibrary(){
    if(root.ZXing?.MultiFormatReader)return Promise.resolve(root.ZXing);
    if(pendingLibrary)return pendingLibrary;
    const doc=root.document;
    pendingLibrary=new Promise((resolve,reject)=>{
      const script=doc.createElement('script');script.src=vendor;script.integrity=integrity;script.crossOrigin='anonymous';
      let timer;
      const fail=()=>{clearTimeout(timer);script.remove();reject(Error('No se pudo cargar el lector. Ingresá el código manualmente.'));};
      script.onload=()=>{clearTimeout(timer);if(root.ZXing?.MultiFormatReader)resolve(root.ZXing);else fail();};
      script.onerror=fail;timer=setTimeout(fail,15000);doc.head.append(script);
    }).catch(error=>{pendingLibrary=null;throw error;});
    return pendingLibrary;
  }
  function stopTracks(stream){try{for(const track of stream?.getTracks?.()||[])track.stop();}catch(_){}}
  function current(s){try{return session===s&&s.options.isCurrent()===true&&root.document.visibilityState!=='hidden';}catch(_){return false;}}
  function close(s=session){
    if(!s||session!==s)return;
    session=null;clearTimeout(s.timer);clearInterval(s.guard);stopTracks(s.stream);s.stream=null;
    if(s.video){s.video.pause();s.video.srcObject=null;}
    if(s.dialog.open)s.dialog.close();s.dialog.remove();
  }
  function errorText(error){
    if(['NotAllowedError','PermissionDeniedError','SecurityError'].includes(error?.name))return 'Permiso de cámara denegado. Habilitalo en el navegador o ingresá el código manualmente.';
    if(['NotFoundError','DevicesNotFoundError','OverconstrainedError'].includes(error?.name))return 'No se encontró una cámara disponible. Usá el código manual o un lector externo.';
    if(['NotReadableError','TrackStartError','AbortError'].includes(error?.name))return 'No se pudo iniciar la cámara. Cerrá otras aplicaciones que la estén usando y reintentá.';
    return 'No se pudo leer con la cámara. Reintentá o ingresá el código manualmente.';
  }
  function fail(s,error){
    if(!current(s)){close(s);return;}
    close(s);s.options.onError(errorText(error));
  }
  function makeDialog(doc){
    const dialog=doc.createElement('dialog');dialog.className='ms-barcode-camera';
    dialog.setAttribute('aria-label','Escanear código de barras');
    const header=doc.createElement('header'),title=doc.createElement('h2'),cancel=doc.createElement('button');
    title.textContent='Escanear código';cancel.type='button';cancel.className='btn btn-outline-bakery';cancel.textContent='Cerrar';cancel.setAttribute('aria-label','Cerrar cámara');header.append(title,cancel);
    const view=doc.createElement('div');view.className='ms-camera-preview';
    const video=doc.createElement('video');video.autoplay=true;video.muted=true;video.playsInline=true;video.setAttribute('playsinline','');video.setAttribute('aria-label','Vista de cámara');
    const line=doc.createElement('div');line.className='ms-camera-guide';line.setAttribute('aria-hidden','true');view.append(video,line);
    const status=doc.createElement('p');status.setAttribute('role','status');status.setAttribute('aria-live','polite');status.textContent='Abriendo cámara…';
    dialog.append(header,view,status);return {dialog,cancel,video,status};
  }
  function open(options){
    if(!options||typeof options.isCurrent!=='function'||typeof options.onCode!=='function'||typeof options.onError!=='function'||options.isCurrent()!==true)return false;
    close();const doc=root.document;
    if(!root.isSecureContext||!root.navigator?.mediaDevices?.getUserMedia||!doc?.createElement('dialog').showModal){
      options.onError('La cámara no está disponible en este navegador. Abrí MATTSYSTEM por HTTPS o usá el código manual.');return false;
    }
    const ui=makeDialog(doc),s={...ui,options,stream:null,timer:null,guard:null};
    session=s;doc.body.append(s.dialog);
    try{s.dialog.showModal();}catch(error){fail(s,error);return false;}
    s.cancel.addEventListener('click',()=>close(s));s.dialog.addEventListener('cancel',event=>{event.preventDefault();close(s);});
    s.dialog.addEventListener('close',()=>close(s));
    s.guard=setInterval(()=>{if(!current(s))close(s);},200);
    let camera;
    // Initiate permission on the actual user gesture, without microphone access.
    try{camera=root.navigator.mediaDevices.getUserMedia({audio:false,video:{facingMode:{ideal:'environment'},width:{ideal:1920},height:{ideal:1080}}});}
    catch(error){fail(s,error);return false;}
    Promise.resolve(camera).then(async stream=>{
      if(!current(s)){stopTracks(stream);close(s);return;}
      s.stream=stream;
      // On phones that expose focus controls, prefer continuous autofocus.
      for(const track of stream.getVideoTracks?.()||[]){
        try{if(track.getCapabilities?.().focusMode?.includes('continuous'))Promise.resolve(track.applyConstraints({advanced:[{focusMode:'continuous'}]})).catch(()=>{});}catch(_){}
      }
      for(const track of stream.getVideoTracks?.()||[])track.addEventListener?.('ended',()=>{if(current(s))fail(s,{name:'NotReadableError'});},{once:true});
      try{
        s.video.srcObject=stream;await s.video.play();if(!current(s)){close(s);return;}
        const zxing=await loadLibrary();if(!current(s)){close(s);return;}
        const read=decoder(zxing,options.formats),canvas=doc.createElement('canvas'),context=canvas.getContext('2d',{willReadFrequently:true});
        if(!context)throw Error('Canvas no disponible');
        s.status.textContent='Centrá el código de barras dentro de la guía.';
        let attempts=0;const started=Date.now();
        const decodeFrame=region=>{
          // Avoid shrinking a small retail code along with the entire portrait frame.
          const scale=Math.min(1,1600/Math.max(region.width,region.height)),w=Math.max(1,Math.round(region.width*scale)),h=Math.max(1,Math.round(region.height*scale));
          if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h;}
          context.drawImage(s.video,region.x,region.y,region.width,region.height,0,0,w,h);
          return read(context.getImageData(0,0,w,h).data,w,h);
        };
        const scan=()=>{
          if(!current(s)){close(s);return;}
          try{
            const vw=s.video.videoWidth,vh=s.video.videoHeight;
            if(vw&&vh&&s.video.readyState>=2){
              const display=s.video.getBoundingClientRect();
              const region=scanRegion(vw,vh,display.width,display.height);
              // Periodically read the full image as a fallback if a code is
              // near the edge of the guide or outside the preview crop.
              const result=decodeFrame(++attempts%4===0?{x:0,y:0,width:vw,height:vh}:region);
              if(result!==null&&current(s)){close(s);options.onCode(result.code,result.format);return;}
              if(Date.now()-started>8000)s.status.textContent='Acercá el código hasta ocupar la guía, mantenelo recto y evitá reflejos. Si no lee, ingresá el número manualmente.';
            }
            s.timer=setTimeout(scan,220);
          }catch(error){fail(s,error);}
        };
        scan();
      }catch(error){fail(s,error);}
    },error=>fail(s,error));
    return true;
  }
  if(root.document){
    for(const event of ['panaderia:authenticated','panaderia:logout','panaderia:pagenavigate','panaderia:branch-changed','mattsystem:client-branch-ready','pagehide'])root.addEventListener(event,()=>close());
    root.document.addEventListener('visibilitychange',()=>{if(root.document.visibilityState==='hidden')close();});
  }
  return Object.freeze({open,close,decoder,scanRegion,loadLibrary});
});
