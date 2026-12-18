'use strict';
const types={
 barberias_peluquerias:['offer','visit'],centros_estetica:['offer','visit','pack'],empresas_servicios:['offer','visit'],
 talleres_mecanicos:['job'],reparacion_celulares_computadoras:['job'],tiendas_ropa_calzados:['variant'],
 farmacias:['batch'],electronica_tecnologia:['serial'],ferreterias:['terms','list'],distribuidoras:['terms','account','route'],comercios_generales:['account'],otro_rubro:['account']
};
const fields={
 offer:'alias duration online',visit:'offer guest phone address recurrence detail photo',pack:'guest phone title total sessions detail',
 job:'guest model phone diagnosis parts cost labor warranty photo',serial:'guest phone serial warranty total installments detail',
 variant:'color size',batch:'laboratory presentation lot prescription',terms:'minimum price',account:'customer price',list:'title detail',route:'title address detail'
};
const uuid=/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
function invalid(){throw new TypeError('Datos de rubro inválidos');}
function normalize(p,sector,external=false){
 if(!p||typeof p!=='object'||!(external?['track','book','cancel','move']:['new','edit','status','move','session','link','share']).includes(p.op))invalid();
 const op=p.op,k=external?'visit':p.kind;
 if(!external&&!types[sector]?.includes(k))invalid();
 const out={op,kind:k};
 for(const key of ['id','requestId','staff','product','sale'])if(p[key]){if(typeof p[key]!=='string'||!uuid.test(p[key]))invalid();out[key]=p[key];}
 if(op!=='track'&&!out.requestId)invalid();
 if(!['book','new'].includes(op)){
   if(!out.id)invalid();
   if(op!=='track'&&(!Number.isSafeInteger(p.revision)||p.revision<1))invalid();
   out.revision=p.revision;
 }
 if(external||op==='share'){if(typeof p.key!=='string'||!/^[0-9a-f]{64}$/.test(p.key))invalid();out.key=p.key;}
 if(op==='link'&&!out.sale)invalid();
 if(op==='status'){if(!['working','ready','done','cancelled'].includes(p.status))invalid();out.status=p.status;}
 if(op==='move'||(k==='visit'&&['new','book'].includes(op))){
   if(!/^20\d\d-\d\d-\d\d$/.test(p.date)||!/^([01]\d|2[0-3]):[0-5]\d$/.test(p.time))invalid();
   out.date=p.date;out.time=p.time;
 }
 if(!['new','edit','book'].includes(op))return out;
 if(op==='edit'&&!['route','job'].includes(k))invalid();
 const data=out.data={};
 for(const name of (external?'guest phone offer':op==='edit'&&k==='route'?'delivered returned collected':op==='edit'?'diagnosis parts cost labor warranty photo':fields[k]).split(' ')){
   const v=p.data?.[name];
   if(name==='photo'){
     if(!v)continue;
     if(typeof v!=='string'||v.length>320000||!/^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]+=*$/u.test(v))invalid();
     data.photo=v;
   }else if(['online','prescription'].includes(name))data[name]=v===true;
   else if(['duration','total','sessions','cost','labor','installments','minimum','price','delivered','returned','collected'].includes(name)){
     if(!Number.isSafeInteger(v)||v<(['labor','cost','delivered','returned','collected'].includes(name)?0:1)||v>({duration:720,sessions:500,installments:120,minimum:1000000}[name]||1000000000))invalid();
     data[name]=v;
   }else{
     if(v!=null&&typeof v!=='string')invalid();
     const val=(v||'').trim();
     if(val.length>(['detail','diagnosis','parts'].includes(name)?1600:160)||/[\x00-\x08\x0b-\x1f]/.test(val))invalid();
     if(['alias','guest','title','model','lot','presentation','laboratory','serial','size','color','offer','phone'].includes(name)&&!val)invalid();
     if(name==='phone'&&!/^\+?[0-9 ()-]+$/.test(val))invalid();
     data[name]=name==='phone'?val.replace(/\D/g,''):val;
   }
 }
 if(data.phone!==undefined&&!/^\d{6,18}$/.test(data.phone))invalid();
 if(k==='account'){if(!uuid.test(data.customer))invalid();data.minimum=1;}
 if(k==='job'){data.total=data.cost+data.labor;if(op==='new')data.title=data.model;}
 if(k==='visit'&&!uuid.test(data.offer))invalid();
 if(k==='offer'&&sector==='empresas_servicios')data.online=false;
 return out;
}
const errors={forbidden:'No tenés acceso a esta operación.',occupied:'El profesional ya tiene un turno a esa hora.',conflict:'El registro o el pago ya existe. Actualizá la vista.',changed:'El registro cambió o ya finalizó. Actualizá la vista.',amount:'El pago supera el saldo pendiente.',capacity:'Se alcanzó el límite de turnos o sesiones.',booking_time:'Elegí una fecha futura dentro del horario de atención.',not_found:'El enlace venció o no es válido.',unavailable:'El servicio no está disponible.'};
function reply(send,res,result){
 if(!result||result.error)return send(res,result?.error==='forbidden'?403:409,{error:errors[result?.error]||'Revisá los datos ingresados.'});
 return send(res,200,result,{'Cache-Control':'private, no-store'});
}
async function act(sql,send,res,bid,br,sys,raw,sector,external=false){
 let p;try{p=normalize(raw,sector,external);}catch{return send(res,400,{error:'Revisá los campos, importes y teléfono.'});}
 const [row]=await sql`SELECT public.app_sector_action(${bid}::uuid,${br}::uuid,${sys},${JSON.stringify(p)}::jsonb) result`;
 return reply(send,res,row?.result);
}
async function board(sql,bid,br,sector,owner,uid){
 const [entries,staff,products,sales,meta]=await Promise.all([
 sql`SELECT e.id,e.number,e.kind,e.status,e.revision,e.staff_id,e.product_id,e.starts_at,e.ends_at,e.body-'photo' AS data,e.body?'photo' AS photo,
  (SELECT coalesce(jsonb_agg(jsonb_build_object('event',v.event,'at',v.created_at,'amount',CASE WHEN s.status='completed' THEN v.amount END,'ticket',s.sale_number) ORDER BY v.created_at),'[]'::jsonb)
   FROM app_sector_events v LEFT JOIN app_sales s ON s.id=v.sale_id AND s.business_id=v.business_id AND s.branch_id=v.branch_id WHERE v.entry_id=e.id) AS history
  FROM app_sector_entries e WHERE e.business_id=${bid} AND e.branch_id=${br} AND e.sector=${sector}
  ORDER BY (e.status IN ('done','cancelled')),e.starts_at NULLS LAST,e.number DESC LIMIT 1000`,
 owner?sql`SELECT u.id,u.name FROM app_users u WHERE u.business_id=${bid} AND u.active AND NOT u.is_platform_admin AND (u.role='admin' OR (u.permissions @> '{"sales.view":true}' AND EXISTS(SELECT 1 FROM app_user_branch_access a WHERE a.user_id=u.id AND a.business_id=u.business_id AND a.branch_id=${br} AND a.can_view))) ORDER BY u.name`:[],
 sql`SELECT p.id,p.name,p.unit,p.sale_price,COALESCE(i.stock,0) stock FROM app_products p LEFT JOIN app_branch_inventory i ON i.business_id=p.business_id AND i.branch_id=${br} AND i.product_id=p.id WHERE p.business_id=${bid} AND p.active ORDER BY p.name LIMIT 2000`,
 sql`SELECT s.id,s.sale_number,s.total FROM app_sales s WHERE s.business_id=${bid} AND s.branch_id=${br} AND s.status='completed' AND (${owner}::boolean OR s.actor_user_id=${uid}) AND NOT EXISTS(SELECT 1 FROM app_sector_events v WHERE v.sale_id=s.id) ORDER BY s.created_at DESC LIMIT 100`,
 sql`SELECT catalog_slug FROM app_business_config WHERE business_id=${bid}`]);
 return {entries,staff,products,sales,sector,owner,slug:meta[0]?.catalog_slug};
}
module.exports={types,normalize,act,board};
