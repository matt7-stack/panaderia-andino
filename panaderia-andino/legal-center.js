'use strict';
(()=>{
 const endpoint='/api/legal/requests';
 const labels={approve:'Aprobada para gestión',deny:'Rechazada',paid:'Reintegro registrado',cancel:'Licencia cancelada',completed:'Gestión manual finalizada'};
 const el=(tag,text)=>{const n=document.createElement(tag);if(text!=null)n.textContent=text;return n;};
 const button=(label,fn)=>{const b=el('button',label);b.type='button';b.onclick=fn;return b;};
 const documents={terms:'Términos y condiciones',privacy:'Privacidad',refund:'Reembolsos',cookies:'Cookies'};
 const calendar=s=>s?s.split('-').reverse().join('/'):'Sin fecha';
 const money=n=>'Gs. '+Number(n).toLocaleString('es-PY');
 const date=s=>new Date(s).toLocaleString('es-PY',{timeZone:'America/Asuncion'});
 const css=el('style',`
 #msLegal{width:min(710px,96vw);max-height:90dvh;padding:0;overflow:auto;border:none;border-radius:18px;background:#f5f5fc;color:#1b1939;font:15px/1.5 system-ui;overflow-wrap:anywhere}
 #msLegal::backdrop{background:#0b102a9e}
 #msLegal header{position:sticky;top:0;z-index:1;display:flex;align-items:center;justify-content:space-between;background:#15163c;color:#fff;border-bottom:3px solid #f0c451;padding:12px 16px;font-size:19px}
 #msLegal section,#msLegal article{background:white;border:1px solid #dedbeb;border-radius:14px;padding:14px;margin:12px}
 #msLegal article{margin:10px 0}#msLegal p{margin:7px 0;color:#383553}#msLegal strong,#msLegal summary{font-weight:700;color:#362468}#msLegal summary{cursor:pointer;padding:9px 0}
 #msLegal button,#msLegal a,#msLegal input,#msLegal select,#msLegal textarea{font:inherit;box-sizing:border-box;border-radius:9px;min-height:44px;padding:10px;margin:4px 4px 4px 0;max-width:100%}
 #msLegal button,#msLegal a{display:inline-block;cursor:pointer;background:#5135a5;color:white;border:0;font-weight:600;text-decoration:none}
 #msLegal a,#msLegal header button{background:#efeafb;color:#39237f}#msLegal button:disabled{opacity:.6}
 #msLegal label{display:block;margin:5px 0;font-size:14px}#msLegal input,#msLegal select,#msLegal textarea{width:100%;border:1px solid #bab3d3;background:white;color:#151539}
 #msLegal [hidden]{display:none!important}#msLegal output{display:block;font-weight:650;color:#533097}
 #msLegal :focus-visible{outline:3px solid #bd8114;outline-offset:2px}
 @media print{body:has(#msLegal[open])>:not(#msLegal){display:none!important}#msLegal[open]{display:block!important;position:static!important;width:100%!important;max-height:none!important;height:auto!important;overflow:visible!important}#msLegal button,#msLegal a,#msLegal article details{display:none!important}#msLegal article{break-inside:avoid}#msLegal header{position:static;color:black}}
 #msLegalNav{display:flex;gap:10px;padding:12px 16px;color:inherit;align-items:center}
 `);document.head.append(css);
 function field(parent,title,type,items){
  const l=el('label',title),n=el(items?'select':type==='textarea'?'textarea':'input');
  if(items)for(const [value,label] of Object.entries(items))n.add(new Option(label,value));
  else if(type==='textarea')n.maxLength=500;
  else{n.type=type;if(type==='number'){n.min='1';n.step='1';n.inputMode='numeric';}}
  l.append(n);parent.append(l);return n;
 }
 function details(parent,title){const d=el('details');d.append(el('summary',title));parent.append(d);return d;}
 function action(parent,label,fn){
  const msg=el('output'),b=button(label,async()=>{
   b.disabled=true;msg.textContent='Procesando…';
   try{msg.textContent=await fn()||'';}catch(e){msg.textContent=e.message;}finally{b.disabled=false;}
  });parent.append(b,msg);
 }
 function calculator(parent,post){
  const amount=field(parent,'Pago neto del período en Gs. (sin servicios de alta)','number');
  const start=field(parent,'Inicio pagado','date'),end=field(parent,'Último día pagado','date'),unused=field(parent,'Primer día sin acceso','date');
  const options={'':'Seleccioná',none:'No contratada',done:'Realizada y excluida',pending:'Pendiente o parcial · revisión individual'};
  const setup=field(parent,'Implementación',null,options),custom=field(parent,'Personalización',null,options);
  const values=()=>({amount:Number(amount.value),start:start.value,end:end.value,unused:unused.value,setup:setup.value,custom:custom.value});
  let verified='';
  action(parent,'Calcular 50 %',async()=>{
   const x=values(),res=await post({action:'quote',...x});
   if(JSON.stringify(values())!==JSON.stringify(x))throw Error('Los datos cambiaron. Volvé a calcular.');
   verified=JSON.stringify(x);return res.left+' de '+res.days+' días sin usar · '+money(res.refund);
  });
  parent.addEventListener('input',()=>{verified='';parent.querySelector('output').textContent='';});
  return ()=>{if(!verified||verified!==JSON.stringify(values()))throw Error('Calculá primero el importe.');return values();};
 }
 async function open(){
  const auth=window.PanaderiaAuth,user=auth?.user,admin=user?.isPlatformAdmin===true||user?.is_platform_admin===true;
  if(!user||document.getElementById('msLegal'))return;
  const dialog=el('dialog');dialog.id='msLegal';dialog.setAttribute('aria-label',admin?'Centro legal':'Solicitudes y reembolsos');
  const head=el('header',dialog.getAttribute('aria-label')),body=el('div');
  head.append(button('Cerrar',()=>dialog.close()));dialog.append(head,body);document.body.append(dialog);
  dialog.onclose=()=>dialog.remove();dialog.showModal();
  const post=x=>{
   if(!dialog.open||window.PanaderiaAuth?.user?.id!==user.id)throw Error('La sesión cambió. Volvé a abrir el panel.');
   return auth.api(endpoint,{method:'POST',body:JSON.stringify(x)});
  };
  const reload=async(notice='')=>{
   const docs=el('section');body.replaceChildren(docs);
   if(notice)docs.append(el('strong',notice));
   docs.append(el('p','Paraguay · PY-2026.12.16-D'));
   for(const [path,name] of [['terminos','Términos'],['privacidad','Privacidad'],['reembolsos','Reembolsos'],['legal-cookies.html','Cookies']]){
    const a=el('a',name);a.href='/'+path;a.target='_blank';a.rel='noopener';docs.append(a);
   }
   docs.append(button('Configurar cookies',()=>{dialog.close();window.dispatchEvent(new Event('ms-open-storage'));}));
   if(!admin&&user.role!=='admin'){docs.append(el('p','Contactá al titular del negocio o escribí a matt7atx@gmail.com para consultas sobre tus datos.'));return;}
   if(admin){
    docs.append(el('p','Pendientes de revisión · RUC, domicilio completo y plazo contractual de reintegro. Revisá los datos de negocios a los 90 días del vencimiento o cancelación.'));
    calculator(details(docs,'Calculadora de reembolso'),post);
   }else{
    const newReq=el('section');body.append(newReq);
    newReq.append(el('strong','Nueva solicitud'),el('p','La devolución comercial es del 50 % del tiempo pagado sin usar. Se excluyen los trabajos ya realizados. Se mantienen los derechos legales.'));
    const kind=field(newReq,'Trámite',null,{refund:'Solicitar reembolso',cancel:'Solicitar cancelación de licencia',erase:'Solicitar eliminación de cuenta y datos'});
    const message=field(newReq,'Referencia opcional. No incluyas contraseñas ni datos bancarios.','textarea');
    newReq.append(el('p','Se enviará a revisión. No se cancelará el acceso ni se eliminarán datos al enviar la solicitud.'));
    action(newReq,'Enviar solicitud',async()=>{await post({kind:kind.value,message:message.value});await reload('Solicitud recibida.');});
   }
   const list=el('section');body.append(list);list.append(el('p','Consultando solicitudes…'));
   try{
    const {requests,consents,reviews=[],due=[],current,acceptance,version}=await auth.api(endpoint);
    if(auth.user?.id!==user.id||!dialog.open)return;
    if(!admin&&current){
     const title='Licencia '+current.plan+' · '+version;
     docs.append(el('p',title+(current.accepted?' · Aceptación registrada':'')));
     if(!current.accepted){
      const l=el('label'),accept=el('input');accept.type='checkbox';accept.style.cssText='width:18px;min-height:18px;vertical-align:middle';
      l.append(accept,document.createTextNode(acceptance));docs.append(l);
      action(docs,'Registrar aceptación',async()=>{
       if(!accept.checked)throw Error('Leé las condiciones y marcá la casilla si estás de acuerdo.');
       await post({action:'accept',accepted:true,version,license:current.id});await reload('Aceptación registrada.');
      });
     }
    }
    if(admin){
     const late=reviews.filter(r=>r.overdue);
     const alerts=el('section');body.insertBefore(alerts,list);
     alerts.append(el('strong','Seguimiento legal'),el('p',late.length+' documentos por revisar · '+due.length+' negocios con 90 días cumplidos'));
     const agenda=details(alerts,'Programar revisión de documentos');
     agenda.open=late.length>0;
     for(const [key,title] of Object.entries(documents)){
      const row=reviews.find(r=>r.document===key);
      agenda.append(el('p',title+' · '+(row?(row.overdue?'Revisar · ':'')+calendar(row.due):'Sin programar')));
     }
     const doc=field(agenda,'Documento',null,documents),next=field(agenda,'Próxima revisión','date');
     agenda.append(el('p','Al llegar la fecha recibirás un aviso en la campana del administrador durante el control diario.'));
     action(agenda,'Guardar fecha',async()=>{if(!next.value)throw Error('Elegí una fecha.');await post({action:'review',document:doc.value,due:next.value});await reload('Revisión programada.');});
     if(due.length){
      const review=details(alerts,'Revisar conservación de datos');
      review.append(el('p','Verificá respaldos, contratos y obligaciones pendientes. Este listado no borra información.'));
      for(const row of due)review.append(el('p',row.business+' · '+calendar(row.due)));
     }
    }
    list.replaceChildren(el('strong','Solicitudes · '+requests.length+'  '),button('Actualizar',()=>reload()));
    if(!requests.length)list.append(el('p','No hay solicitudes registradas.'));
    for(const r of requests){
     const box=el('article');list.append(box);
     const d=r.decision;
     box.append(el('strong',r.subject+' · '+(d?labels[d.action]:'En revisión')),el('p',r.business+' · '+r.author+' · '+date(r.created_at)),el('p',r.message));
     if(d)box.append(el('p',(d.amount?money(d.amount)+' · ':'')+d.reason));
     if(r.plan)box.append(el('p','Plan '+r.plan+' · '+(r.expires?'Vencimiento '+calendar(r.expires):'Sin vencimiento registrado')+' · Ref. '+String(r.license).slice(-8)));
     if(d?.calculation)box.append(el('p',money(d.calculation.base)+' · '+d.calculation.left+' de '+d.calculation.days+' días sin usar · 50 %'));
     if(!admin||d&&d.action!=='approve')continue;
     const form=details(box,d?(r.kind==='refund'?'Registrar devolución realizada':'Finalizar gestión'):'Revisar solicitud');
     if(d&&r.kind!=='refund'){
      const allowCancel=r.kind==='cancel'&&r.license&&r.license_revision&&['active','pending','suspended'].includes(r.license_status);
      const note=field(form,'Resultado o motivo para el titular','textarea');
      if(allowCancel){
       form.append(el('p','La baja es inmediata. No elimina los datos ni realiza un reembolso. Antes de continuar, verificá la licencia y acordá la fecha con el titular.'));
       action(form,'Cancelar esta licencia ahora',async()=>{
        if(!note.value.trim())throw Error('Indicá el motivo.');
        if(!confirm('¿Desactivar ahora la licencia '+r.plan+' de '+r.business+' (ref. '+r.license.slice(-8)+')? El negocio perderá el acceso.'))return '';
        await post({id:r.id,action:'cancel',confirm:true,license:r.license,revision:r.license_revision,reason:note.value});
        await reload('Licencia cancelada. Se registró el aviso al titular.');
       });
      }
      form.append(el('p','Para un trámite realizado por otra vía, registrá el resultado. Esta opción no cambia la licencia ni borra datos.'));
      action(form,'Registrar gestión manual finalizada',async()=>{
       if(!note.value.trim())throw Error('Indicá el resultado.');
       if(!confirm('¿Confirmás que ya realizaste la gestión de '+r.business+' por otra vía?'))return '';
       await post({id:r.id,action:'completed',confirm:true,reason:note.value});
       await reload('Resultado registrado.');
      });
      continue;
     }
     let mode,manual,calc;
     if(!d&&r.kind==='refund'){
      mode=field(form,'Criterio',null,{commercial:'Comercial · 50 % del saldo',manual:'Legal o individual · importe revisado'});
      const panel=el('div');form.append(panel);calc=calculator(panel,post);
      manual=field(form,'Reintegro por revisión individual en Gs.','number');
      mode.onchange=()=>{panel.hidden=mode.value!=='commercial';manual.parentNode.hidden=!panel.hidden;};mode.onchange();
     }
     const reason=field(form,d?'Referencia del pago realizado (sin datos bancarios)':'Fundamento de la decisión para el cliente','textarea');
     form.append(el('p','Esta acción registra la decisión. No ejecuta pagos, bajas ni borrados.'));
     for(const [key,label] of d?[['paid','Registrar reintegro ya pagado']]:[['approve','Aprobar para gestión'],['deny','Rechazar']]){
      action(form,label,async()=>{
       const params=key==='approve'&&mode?(mode.value==='commercial'?calc():{amount:Number(manual.value)}):{};
       if(!reason.value.trim())throw Error('Completá el motivo o referencia.');
       if(!confirm(label+' · '+r.business+'?'))return '';
       await post({id:r.id,action:key,reason:reason.value,mode:mode?.value,...params});await reload('Decisión registrada.');
      });
     }
    }
    if(admin){
     const records=el('section');body.append(records);
     records.append(el('strong','Aceptaciones · '+consents.length));
     for(const x of consents){const row=details(records,x.business+' · '+x.author+' · '+date(x.created_at));row.append(el('p',x.details.version+' · '+x.details.step),el('p',x.details.acceptance));}
     if(!consents.length)records.append(el('p','Aún no hay aceptaciones registradas.'));
     records.append(button('Imprimir / PDF',()=>window.print()),button('Descargar CSV para Excel',()=>{
      const cell=x=>'"'+String(x??'').replace(/^[\s]*[=+@-]/,"'$&").replaceAll('"','""')+'"';
      const lines=[['Tipo','Negocio','Usuario','Fecha','Estado / versión','Gs.'],...requests.map(r=>[r.subject,r.business,r.author,date(r.created_at),labels[r.decision?.action]||'En revisión',r.decision?.amount]),...consents.map(c=>['Aceptación',c.business,c.author,date(c.created_at),c.details.version])];
      const a=el('a');a.href=URL.createObjectURL(new Blob(['\ufeff'+lines.map(row=>row.map(cell).join(';')).join('\r\n')],{type:'text/csv;charset=utf-8'}));a.download='centro-legal.csv';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1500);
     }));
    }
   }catch(e){list.replaceChildren(el('p',e.message),button('Reintentar',()=>reload()));}
  };
  await reload();
 }
 document.addEventListener('click',e=>{if(e.target.closest('#msLegalAccount,#msLegalNav')){e.preventDefault();open();}});
})();
