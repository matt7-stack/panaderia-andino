(function(root){
'use strict';
const GUIDE=[["db","Base de datos desconectada","No se pudo conectar con el servidor, error de base de datos o HTTP 503.","Crítica",["Ejecutá el diagnóstico de disponibilidad y comprobá Base de datos, Rol de aplicación, Contexto firmado y Migraciones.","Usá Reintentar conexión una vez. Si vuelve a responder, verificá que las operaciones pendientes se hayan guardado antes de repetirlas.","Consultá el estado de Neon. Si el problema persiste, solicitá al responsable revisar el endpoint y la configuración del entorno correcto. No pegues credenciales en solicitudes.","Si se requiere recuperación, prepará un entorno aislado y verificá un respaldo antes de cualquier cambio en producción."],"La disponibilidad y los cuatro controles deben responder correctamente; confirmá una lectura y una operación controlada sin duplicar datos."],["server","Servidor o API no responde","HTTP 500, 502, 503 o solicitudes que vencen.","Alta",["Comprobá la conexión y el estado de Vercel. Identificá si afecta a todos los negocios o a uno solo.","Registrá el apartado, hora y mensaje sin datos privados. Revisá Actividad y alertas y el Panel de salud.","El responsable debe revisar los logs del despliegue activo y reproducir el problema en Preview antes de corregirlo."],"La operación responde sin errores y no crea registros duplicados."],["blank","Pantalla en blanco o botones que no funcionan","El apartado no carga, los botones no responden o aparece un error de JavaScript.","Alta",["Anotá el apartado, dispositivo y versión. No recargues si hay cambios sin guardar.","Cuando no haya operaciones pendientes, probá abrir el sistema en otra pestaña o navegador; compará con Preview.","Consultá Actividad y alertas; reproducí el error, aplicá la corrección en una rama y ejecutá las pruebas de navegador."],"El apartado abre y sus controles responden en PC y móvil, sin errores de JavaScript."],["login","Problemas para iniciar sesión","Sesión vencida, enlace inválido, usuario bloqueado o contraseña olvidada.","Alta",["Comprobá la disponibilidad antes de intentar otro ingreso.","Verificá estado, rol y licencia de la cuenta por los controles autorizados. Si olvidó la contraseña, generá un enlace privado de recuperación; nunca pidas su contraseña.","Si hay bloqueos o actividad sospechosa, revisá Centro de control y revocá sesiones solo si estás autorizado."],"El usuario vuelve a ingresar con sus propios permisos y las sesiones revocadas no funcionan."],["permissions","Permisos o acceso incorrecto","Un integrante no ve su módulo o puede ver información que no corresponde.","Crítica",["Verificá rol, permisos por módulo y negocios asignados; no eleves privilegios solo para sortear un error.","Si aparece información ajena, detené la operación, avisá al propietario y preservá los registros.","El responsable debe reproducir con cuentas de prueba, revisar el control del servidor y la revocación de sesiones."],"La cuenta accede solo a sus negocios y funciones autorizados."],["license","Error de licencia o precios","No se activa una licencia o el importe no coincide con el período.","Alta",["Revisá el catálogo vigente, el plan, el período, complementos y descuentos autorizados.","Comprobá si la activación ya fue registrada antes de reintentar; no dupliques cobros.","Si los datos no coinciden, registrá la incidencia y verificá el flujo de cotización y activación en Preview."],"El importe y el período coinciden con lo acordado y la licencia correcta está activa."],["backup","Respaldo fallido o datos faltantes","No se generó una copia, checksum inválido o información desaparecida.","Crítica",["Suspendé cambios sobre los datos afectados si es necesario y notificá al propietario.","Revisá fecha, alcance e integridad de las últimas copias y conservá los registros del fallo.","El responsable debe probar una restauración en una base aislada, comprobar registros y permisos y preparar un plan de recuperación reversible. Nunca sobrescribas producción desde el diagnóstico."],"La copia se verifica y una restauración de prueba recupera los datos esperados sin afectar otros negocios."],["slow","Sistema lento","Demora excesiva al cargar o guardar.","Media",["Ejecutá el diagnóstico y anotá la latencia observada; esa medida incluye la red del dispositivo.","Consultá el Panel de salud para revisar latencia p95, errores y solicitudes lentas; compará varias mediciones.","El responsable debe revisar consultas y efectuar pruebas de carga con datos sintéticos en Preview."],"El tiempo de respuesta mejora en mediciones repetidas sin aumentar errores."],["ai","MATT AI no responde","No abre el chat, no envía mensajes o aparece suspendido.","Media",["Comprobá disponibilidad, permisos del módulo y estado de suspensión o cuota.","No repitas una acción de escritura si no sabés si se guardó; verificá el registro en el módulo correspondiente.","Revisá consumo y errores con el administrador. No habilites proveedores de pago ni cambies límites sin autorización."],"El asistente responde dentro de los límites y las operaciones guiadas requieren las confirmaciones previstas."],["sync","Sincronización u operaciones pendientes","La aplicación indica pendiente, sin conexión o conflicto.","Alta",["No cierres sesión ni borres caché mientras existan cambios pendientes.","Restablecé la red, revisá el indicador de sincronización y comprobá cada registro antes de repetir una operación.","Si hay conflicto, conservá ambas versiones y pedí intervención autorizada; no fuerces una sobrescritura."],"No quedan cambios pendientes y los registros del servidor coinciden con los verificados."],["release","Problema después de una actualización","La versión publicada presenta errores o funciones ausentes.","Alta",["Identificá la versión y el momento en que empezó el problema. Compará la versión de producción con la de pruebas.","Reproducí el fallo en Preview y revisá cambios de código, esquema y compatibilidad de la PWA.","El propietario debe aprobar una corrección o reversión compatible con la base de datos y verificar el resultado."],"La versión publicada funciona, los datos se conservan y las comprobaciones de navegador y base de datos pasan."],["security","Actividad sospechosa o acceso no autorizado","Inicios de sesión extraños, cambios imprevistos o posible exposición de datos.","Crítica",["Avisá inmediatamente al propietario; preservá alertas, fechas y registros sin divulgar información sensible.","Usá los controles de seguridad autorizados para revisar y revocar sesiones afectadas; no borres el historial.","El responsable debe evaluar el alcance, contener el incidente y rotar secretos directamente en el proveedor si corresponde."],"El acceso no autorizado queda contenido y se verifica el aislamiento antes de cerrar la incidencia."]];
const CHECKS={database:'Base de datos',signedContext:'Contexto firmado',applicationRole:'Rol de aplicación',schema:'Migraciones requeridas'};
function interpret(status,payload){
 const checks=Object.fromEntries(Object.keys(CHECKS).map(k=>[k,typeof payload?.checks?.[k]==='boolean'?payload.checks[k]:null]));
 const state=status===200&&payload?.ok===true&&Object.values(checks).every(v=>v===true)?'ready':status===503||status===200?'not_ready':'unavailable';
 return {state,checks,httpStatus:Number.isInteger(status)?status:0,environment:['production','preview','development','local'].includes(payload?.environment)?payload.environment:null,commit:typeof payload?.commit==='string'&&/^[a-f0-9]{7,64}$/i.test(payload.commit)?payload.commit:null};
}
async function probe(fetcher,signal){
 try{const response=await fetcher('/api/health/ready',{method:'GET',credentials:'omit',cache:'no-store',signal});let payload=null;try{payload=await response.json();}catch(_){}return interpret(response.status,payload);}
 catch(_){return interpret(0,null);}
}

const stateLabels={ready:'Disponible',not_ready:'Controles pendientes o fallidos',unavailable:'Sin respuesta verificable',operational:'Operativo',healthy:'Saludable',warning:'Advertencia',critical:'Crítico',unknown:'Sin verificar',not_applicable:'No aplica',not_verified:'Sin verificar'};
const shortText=(v,max=160)=>typeof v==='string'?v.replace(/[\u0000-\u001f\u007f]/g,' ').trim().slice(0,max):'';
const num=v=>typeof v==='number'&&Number.isFinite(v)&&v>=0?v:typeof v==='string'&&/^\d+(?:\.\d+)?$/.test(v)&&Number.isFinite(Number(v))?Number(v):null;
const stamp=v=>typeof v==='string'&&Number.isFinite(Date.parse(v))?new Date(v).toISOString():null;
const localDate=v=>stamp(v)?new Intl.DateTimeFormat('es-PY',{timeZone:'America/Asuncion',day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}).format(new Date(v))+' (PY)':'Sin verificar';
const display=(v,suffix='')=>v===null||v===undefined||v===''?'Sin verificar':typeof v==='boolean'?(v?'Sí':'No'):typeof v==='number'?new Intl.NumberFormat('es-PY',{maximumFractionDigits:2}).format(v)+suffix:String(v)+suffix;
const checkText=v=>v===true?'Correcto':v===false?'Fallo detectado':'Sin verificar';
function metric(label,value,suffix=''){return [label,display(value,suffix)];}
function safeHealth(payload){
 const m=payload?.metrics,c=m?.checks;if(!c||typeof c!=='object')return null;
 const a=c.application||{},d=c.database||{},b=c.backups||{},s=c.security||{},v=c.versions||{},p=c.platform||{},tot=m.totals||{},modules=c.modules||{},lic=c.licenses||{};
 const verifiedStatus=x=>Object.hasOwn(stateLabels,x)?stateLabels[x]:'Sin verificar';
 const validCount=x=>num(x);
 const latest=Date.parse(b.latestCompatibleAt),captured=Date.parse(payload.capturedAt),hours=Number.isFinite(latest)&&Number.isFinite(captured)&&captured>=latest?Math.floor((captured-latest)/3600000):null;
 const report={capturedAt:stamp(payload.capturedAt),overall:verifiedStatus(payload.overall),groups:[
 {title:'Base de datos y rendimiento',rows:[metric('Estado de base de datos',verifiedStatus(d.status)),metric('Motor',shortText(d.serverVersion,40)||null),metric('Tiempo de consulta SQL',validCount(d.pingMs),' ms'),metric('Tamaño de base',num(d.sizeBytes)===null?null:Math.round(num(d.sizeBytes)/1048576*100)/100,' MiB'),metric('Migraciones registradas',validCount(d.appliedMigrations)),metric('Última migración',localDate(d.latestMigrationAt)),metric('Eventos de aplicación (24 h)',validCount(a.events24h)),metric('Errores de aplicación (24 h)',validCount(a.errors24h)),metric('Solicitudes de 5 s o más (24 h)',validCount(a.slowApi24h)),metric('Latencia promedio (24 h)',num(a.avgApiMs)>0?num(a.avgApiMs):null,' ms'),metric('Latencia p95 (24 h)',num(a.p95ApiMs)>0?num(a.p95ApiMs):null,' ms')]},
 {title:'Respaldos y continuidad',rows:[metric('Estado',verifiedStatus(b.status)),metric('Copias internas',validCount(b.total)),metric('Copias con checksum válido',validCount(b.valid)),metric('Copias con checksum inválido',num(b.total)!==null&&num(b.valid)!==null&&num(b.valid)<=num(b.total)?num(b.total)-num(b.valid):null),metric('Última copia',localDate(b.latestAt)),metric('Antigüedad de última copia compatible',hours,' h'),metric('Última restauración registrada',localDate(b.latestRestoreAt)),metric('Negocios sin copia reciente',validCount(b.businessesMissingBackup)),metric('Fallos del respaldo programado (7 días)',validCount(b.cronFailures7d)),metric('Última ejecución exitosa',localDate(b.latestCronSuccess)),metric('Snapshots de proveedor',verifiedStatus(b.providerSnapshots)),metric('Ensayo de restauración integral',verifiedStatus(b.restoreDrill))]},
 {title:'Seguridad y operación',rows:[metric('Estado de seguridad',verifiedStatus(s.status)),metric('Cuentas bloqueadas',validCount(s.lockedAccounts)),metric('Cuentas con fallos (24 h)',validCount(s.accountsWithFailures)),metric('Intentos fallidos o bloqueados (24 h)',validCount(tot.failedLogins24h)),metric('Eventos de auditoría (24 h)',validCount(tot.auditEvents24h)),metric('Negocios activos',validCount(tot.activeBusinesses)),metric('Usuarios activos',validCount(tot.activeUsers)),metric('Tickets abiertos',validCount(tot.openTickets)),metric('Módulos activos',validCount(modules.active)),metric('Módulos activos no implementados',validCount(modules.activeUnimplemented)),metric('Licencias próximas a vencer (7 días)',validCount(lic.expiring7d)),metric('Límites de usuarios superados',validCount(lic.userLimitExceeded))]},
 {title:'Versiones y despliegue',rows:[metric('Versión registrada en catálogo',shortText(v.latestPublishedVersion,60)||null),metric('Fecha de publicación registrada',localDate(v.latestPublishedAt)),metric('Paquetes con integridad inválida',validCount(v.invalidPublishedArtifacts)),metric('Paquetes no verificables',validCount(v.unverifiablePublishedArtifacts)),metric('Negocios con actualización pendiente',validCount(v.pendingBusinessUpdates)),metric('Región',shortText(p.region,30)||null),metric('Estado consultado de Vercel',verifiedStatus(p.deployment?.status)),metric('Registros externos',p.externalLogs==='not_connected'?'No conectados':'Sin verificar')]}
 ],findings:[]};
 if(num(a.errors24h)>0)report.findings.push('Hay errores registrados en las últimas 24 horas. Revisar Actividad y alertas.');
 if(num(a.slowApi24h)>0)report.findings.push('Hay solicitudes lentas registradas. Revisar consultas, red y latencia p95.');
 if(num(b.total)!==null&&num(b.valid)!==null&&num(b.valid)<num(b.total))report.findings.push('Existen copias internas con checksum inválido. No restaurarlas.');
 if(hours!==null&&hours>=168)report.findings.push('La última copia interna compatible tiene 7 días o más. Revisar los respaldos programados y las copias por negocio.');
 if(b.cronOverdue===true)report.findings.push('La revisión diaria automática de respaldos está pendiente. Revisar su última ejecución.');
 if(num(b.cronFailures7d)>0)report.findings.push('Hay ejecuciones fallidas de respaldo. Revisar el historial y verificar otra copia.');
 if(num(b.businessesMissingBackup)>0)report.findings.push('Existen negocios sin respaldo reciente. Revisar las copias por negocio.');
 if(num(s.lockedAccounts)>0)report.findings.push('Existen cuentas bloqueadas. Revisar Centro de control antes de desbloquear.');
 if(num(modules.activeUnimplemented)>0)report.findings.push('Hay módulos activos no implementados. Verificar catálogo y permisos.');
 if(num(v.invalidPublishedArtifacts)>0)report.findings.push('Hay paquetes de versión con checksum inválido. No distribuirlos.');
 if(p.deployment?.status!=='operational')report.findings.push('El estado del proveedor Vercel no fue confirmado como operativo. Consultar su página de estado.');
 return report;
}
function safeTeamHealth(sections){
 if(!sections||typeof sections!=='object')return null;
 const groups=[],findings=[];
 if(Array.isArray(sections.health?.rows)){
  const rows=sections.health.rows.slice(0,50).flatMap(r=>{const label=shortText(r.category,60);return label?[[label,display(num(r.records_count))+' eventos; promedio '+display(num(r.avg_duration_ms),' ms')+'; último '+localDate(r.updated_at)]]:[]});
  groups.push({title:'Eventos por categoría (24 h)',rows:rows.length?rows:[['Resultado','Sin eventos devueltos por la consulta autorizada.']]});
 }
 if(Array.isArray(sections.backups?.rows)){const b=sections.backups.rows[0]||{},v=sections.backups.verification||{};groups.push({title:'Respaldos autorizados',rows:[metric('Copias internas',num(b.records_count)),metric('Última copia',localDate(b.latest_backup_at)),metric('Copias restauradas alguna vez',num(b.restored_count)),metric('Últimas copias válidas por negocio',num(v.valid_backups)),metric('Últimas copias inválidas por negocio',num(v.invalid_backups)),metric('Negocios sin copia',num(v.missing_backups)),['Restauración integral','Sin verificar']]});if(num(v.invalid_backups)>0)findings.push('Se detectaron últimas copias con checksum inválido. No restaurarlas.');}
 if(Array.isArray(sections.security?.rows)){const s=sections.security.rows[0]||{};groups.push({title:'Seguridad autorizada',rows:[metric('Cuentas bloqueadas',num(s.locked_accounts)),metric('Eventos de seguridad (24 h)',num(s.security_events)),metric('Administradores activos',num(s.active_platform_users))]});}
 if(Array.isArray(sections.cloud?.rows)){const c=sections.cloud.rows[0]||{};groups.push({title:'Última instantánea de salud',rows:[metric('Fecha de instantánea',localDate(c.captured_at)),metric('Estado',stateLabels[c.overall_status]||'Sin verificar')]});}
 return groups.length?{capturedAt:new Date().toISOString(),overall:'Consulta parcial según permisos',groups,findings}:null;
}
function reportSections(report){
 const latest=report.samples?.at(-1)||{},responded=(report.samples||[]).filter(s=>s.httpStatus>0&&num(s.elapsedMs)!==null).map(s=>num(s.elapsedMs)),groups=[
 {title:'01 / Identificación',rows:[['Sistema','MATTSYSTEM'],['Informe',report.id],['Fecha de emisión',localDate(report.generatedAt)],['Responsable',report.actor?.name||'Sin sesión identificada'],['Puesto',report.actor?.role||'Diagnóstico público'],['Alcance',report.scope],['Entorno confirmado por API',display(latest.environment)],['Commit ejecutado',display(latest.commit)],['Origen del sistema',report.origin||'Sin verificar']]},
 {title:'02 / Disponibilidad y conexión',rows:[['Estado del último intento',stateLabels[latest.state]||'Sin verificar'],['Código HTTP',latest.httpStatus?String(latest.httpStatus):'Sin respuesta HTTP'],...Object.entries(CHECKS).map(([k,label])=>[label,checkText(latest.checks?.[k])]),['Duración total del diagnóstico',display(num(report.elapsedMs),' ms')],['Número de comprobaciones',String(report.samples?.length||0)],['Intentos con respuesta HTTP',String(responded.length)],['Duración media con respuesta HTTP',display(responded.length?Math.round(responded.reduce((a,b)=>a+b,0)/responded.length):null,' ms')],['Duración mínima / máxima',responded.length?display(Math.min(...responded),' ms')+' / '+display(Math.max(...responded),' ms'):'Sin verificar'],...((report.samples||[]).map((s,i)=>['Intento '+(i+1),localDate(s.checkedAt)+' | HTTP '+(s.httpStatus||'sin respuesta')+' | '+display(num(s.elapsedMs),' ms')+' | '+(stateLabels[s.state]||'Sin verificar')]))]}
 ];
 groups.push({title:'03 / Datos técnicos adicionales',rows:[['Origen de métricas',report.details?'Consulta autorizada del servidor':report.mode==='full'?'Consulta detallada no disponible':'Consulta detallada no solicitada'],['Fecha de captura',localDate(report.details?.capturedAt)],['Estado informado',report.details?.overall||'Sin verificar'],['PWA',report.pwa||'No comprobada en esta sesión'],['Tipo de diagnóstico',({quick:'Disponibilidad',full:'Completo',retry:'Reintento',latency:'Medición de conexión'})[report.mode]||'Sin verificar']]});
 if(report.details)groups.push(...report.details.groups);
 const recommendations=[...(report.details?.findings||[])];
 if(latest.state!=='ready')recommendations.unshift('Revisar conexión y estado de proveedores; reintentar una vez y escalar si persiste.');
 if(!report.details)recommendations.push('No concluir que no hay errores ni fallos de respaldo cuando la consulta detallada no está disponible.');
 recommendations.push('La prueba de disponibilidad y checksum no certifica recuperación integral. No cambiar credenciales ni restaurar producción desde este informe.');
 groups.push({title:'04 / Hallazgos y próximos pasos',rows:recommendations.map((s,i)=>['Acción '+(i+1),s])});
 if(report.history?.length)groups.push({title:'05 / Actividad de esta sesión',rows:report.history.map(x=>[localDate(x.at),x.action+' | '+x.result])});
 groups.push({title:'Alcance y limitaciones',rows:[['Medición','Las duraciones por intento incluyen la red del dispositivo. Las métricas de 24 h provienen de eventos registrados, no de una prueba de carga.'],['Trazabilidad','Informe generado en el navegador con datos de las API autorizadas. No es una auditoría firmada. La actividad mostrada corresponde a esta sesión.'],['Confidencialidad','Uso interno. No incluye claves, cadenas de conexión, identificadores de clientes, contenido de respaldos ni registros privados.']]});
 return groups;
}
// Minimal, deterministic PDF 1.4 writer: standard embedded-by-reader Helvetica fonts,
// WinAnsi hex strings, ASCII offsets, page breaks and repeating branded header/footer.
function pdfHex(value){
 const cp={0x20ac:128,0x2013:150,0x2014:151,0x2018:145,0x2019:146,0x201c:147,0x201d:148,0x2022:149,0x2026:133};
 return Array.from(String(value??'').normalize('NFC'),ch=>{const n=ch.codePointAt(0);return (cp[n]??(n>=32&&n<=255&&(n<127||n>=160)?n:63)).toString(16).padStart(2,'0');}).join('');
}
function wrapPdf(text,size,width){
 const words=String(text??'').replace(/\s+/g,' ').trim().split(' '),lines=[];let line='';
 const measure=s=>Array.from(s).reduce((n,c)=>n+(/[MW@%]/.test(c)?1:/[ilI.,:;'!| ]/.test(c)?0.33:/[A-ZÁÉÍÓÚÑ0-9]/.test(c)?0.74:0.61)*size,0);
 for(let word of words){while(measure(word)>width){let chunk='';for(const ch of word){if(measure(chunk+ch)>width&&chunk)break;chunk+=ch;}if(line){lines.push(line);line='';}lines.push(chunk);word=word.slice(chunk.length);}
 if(line&&measure(line+' '+word)>width){lines.push(line);line=word;}else line=line?line+' '+word:word;}
 if(line||!lines.length)lines.push(line);return lines;
}
function makePdf(report,customSections=null){
 const sections=customSections||reportSections(report),pages=[];let lines=[],y=0;
 function txt(x,yy,value,size=10,bold=false,color='0.10 0.16 0.22'){lines.push(color+' rg BT /'+(bold?'F2':'F1')+' '+size+' Tf 1 0 0 1 '+x+' '+yy+' Tm <'+pdfHex(value)+'> Tj ET');}
 function start(){lines=['0.03 0.25 0.29 rg 0 769 595 73 re f'];txt(40,809,'MATTSYSTEM',21,true,'1 1 1');txt(40,786,customSections?(report.title?'CENTRO TÉCNICO  /  '+String(report.title).toUpperCase():'CENTRO TÉCNICO  /  INFORME DE OPERACIÓN'):'CENTRO TÉCNICO  /  INFORME DE DIAGNÓSTICO',10,true,'1 1 1');y=744;}
 function finish(){lines.push('0.76 0.83 0.85 RG 0.6 w 40 47 m 555 47 l S');txt(40,32,'USO INTERNO  |  '+report.id,8,false,'0.35 0.42 0.48');txt(510,32,'Pág. '+(pages.length+1),8,false,'0.35 0.42 0.48');pages.push(lines.join('\n'));}
 function ensure(h){if(y-h<54){finish();start();}}
 function headingHeight(title){return wrapPdf(title,11,495).length*15+15;}
 function heading(title){const words=wrapPdf(title,11,495),h=headingHeight(title);lines.push('0.90 0.95 0.95 rg 40 '+(y-h+8)+' 515 '+(h-7)+' re f');words.forEach((word,i)=>txt(48,y-9-i*15,word,11,true,'0.03 0.35 0.39'));y-=h;}
 start();
 for(const section of sections){const first=section.rows[0]||['',''];const firstHeight=Math.max(wrapPdf(first[0],10,185).length,wrapPdf(first[1],10,310).length)*13+10;ensure(headingHeight(section.title)+firstHeight);heading(section.title);for(const [label,value] of section.rows){const labelLines=wrapPdf(label,10,185),valueLines=wrapPdf(value,10,310);const height=Math.max(labelLines.length,valueLines.length)*13+10;if(y-height<54){finish();start();heading(section.title+' (continuación)');}
 labelLines.forEach((s,i)=>txt(45,y-i*13,s,10,true));valueLines.forEach((s,i)=>txt(235,y-i*13,s,10));y-=height;lines.push('0.89 0.91 0.92 RG 0.5 w 40 '+(y+11)+' m 555 '+(y+11)+' l S');}y-=8;}
 finish();
 const objects=[null,'<< /Type /Catalog /Pages 2 0 R >>',null,'<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>','<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>'];
 const kids=[];for(const stream of pages){const id=objects.length;kids.push(id+' 0 R');objects.push('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents '+(id+1)+' 0 R >>','<< /Length '+stream.length+' >>\nstream\n'+stream+'\nendstream');}
 objects[2]='<< /Type /Pages /Count '+pages.length+' /Kids ['+kids.join(' ')+'] >>';
 let pdf='%PDF-1.4\n',offsets=[0];for(let i=1;i<objects.length;i++){offsets.push(pdf.length);pdf+=i+' 0 obj\n'+objects[i]+'\nendobj\n';}
 const xref=pdf.length;pdf+='xref\n0 '+objects.length+'\n0000000000 65535 f \n'+offsets.slice(1).map(x=>String(x).padStart(10,'0')+' 00000 n \n').join('')+'trailer\n<< /Size '+objects.length+' /Root 1 0 R >>\nstartxref\n'+xref+'\n%%EOF\n';
 return new TextEncoder().encode(pdf);
}



const OP_TYPES={diagnostic:'Diagnóstico',preflight:'Prevalidación',approval:'Autorización',verification:'Verificación posterior',executive:'Informe ejecutivo',integral:'Informe técnico integral',incidents:'Informe de incidencias',maintenance:'Informe de mantenimiento',updates:'Informe de actualizaciones',security:'Informe de seguridad',recovery:'Informe de recuperación',weekly:'Informe semanal'};
const OP_STATES={completed:'Completado',review:'Requiere revisión',failed:'No completado',authorized:'Autorizado, no ejecutado'};
function operationSections(r,archived){
 const sections=[{title:'01 / Identificación y resultado',rows:[['Sistema','MATTSYSTEM'],['Referencia',display(r.id)],['Tipo',OP_TYPES[r.type]||'Sin verificar'],['Operación',display(r.operation)],['Resultado',OP_STATES[r.outcome]||'Sin verificar'],['Responsable',display(r.actor?.name)],['Rol',display(r.actor?.role)],['Inicio',localDate(r.startedAt)],['Fin',localDate(r.capturedAt)],['Duración',display(r.durationMs,' ms')],['Entorno',display(r.environment)],['Commit ejecutado',display(r.commit)],['Despliegue',display(r.deploymentId)],['Referencia relacionada',display(r.reference)],['Archivo',archived?'Registro confirmado por el servidor':'Archivo no confirmado; evidencia parcial'],['Motivo',display(r.reason)],['Alcance',display(r.scope)]]}];
 for(const g of r.sections||[])sections.push({title:String(g.title||'Controles'),rows:(g.rows||[]).map(f=>[String(f.label),display(f.value,f.unit?' '+f.unit:'')])});
 sections.push({title:'Recomendaciones y límites',rows:[...(r.nextSteps||[]).map((s,i)=>['Acción '+(i+1),String(s)]),['Confidencialidad','Uso interno. Sin credenciales, contraseñas ni datos operativos de clientes.'],['Trazabilidad','Registro del servidor. No constituye certificación ni firma digital.']]});
 return sections;
}

function operationFileName(r){
 const kind=Object.hasOwn(OP_TYPES,r?.type)?r.type:'tecnico',id=/^[a-f0-9-]{36}$/i.test(r?.id||'')?r.id:'sin-referencia';
 const captured=r?.capturedAt||r?.captured_at,date=typeof captured==='string'&&/^\d{4}-\d{2}-\d{2}/.test(captured)?captured.slice(0,10):'sin-fecha';
 return 'MATTSYSTEM-'+kind+'-'+date+'-'+id+'.pdf';
}
function operationPdf(r,archived){
 return makePdf({id:'MS-OP-'+r.id,title:OP_TYPES[r.type]||'Informe técnico'},operationSections(r,archived));
}
function downloadTechnicalFile(bytes,filename,doc=document,urlApi=URL,schedule=setTimeout){
 // Force a file download, without an inline viewer, popup or document replacement.
 const blob=new Blob([bytes],{type:'application/octet-stream'}),url=urlApi.createObjectURL(blob),a=doc.createElement('a');
 try{a.href=url;a.download=filename;a.hidden=true;doc.body.append(a);a.click();}
 finally{a.remove();schedule(()=>urlApi.revokeObjectURL(url),30000);}
}

function archivedReport(row){
 const roles={administrator:row.actor_kind==='owner'?'Administrador principal':'Administrador secundario',commercial:'Ventas',support:'Soporte',technical:'Técnico'};
 const m=row.metrics||{},groups=[{title:'Evidencia del servidor al guardar',rows:[metric('Conexión de base al guardar',m.database?.available),metric('Contexto firmado al guardar',m.database?.signedContext),metric('Eventos registrados (24 h)',num(m.application?.events24h)),metric('Errores registrados (24 h)',num(m.application?.errors24h)),metric('Solicitudes lentas (24 h)',num(m.application?.slowApi24h)),metric('Latencia p95 registrada',num(m.application?.p95ApiMs),' ms')]}];
 if(m.backups)groups.push({title:'Respaldos',rows:[metric('Copias internas',num(m.backups.total)),metric('Copias válidas',num(m.backups.valid)),metric('Última copia',localDate(m.backups.latestAt)),metric('Fallos del cron (7 días)',num(m.backups.cronFailures7d))]});
 if(m.security)groups.push({title:'Seguridad',rows:[metric('Cuentas bloqueadas',num(m.security.lockedAccounts)),metric('Cuentas con fallos (24 h)',num(m.security.accountsWithFailures))]});
 if(m.licenses)groups.push({title:'Licencias',rows:[metric('Vencen en 7 días',num(m.licenses.expiring7d))]});
 const findings=[];
 if(num(m.application?.errors24h)>0)findings.push('Revisar errores de aplicación en Actividad y alertas.');
 if(num(m.application?.slowApi24h)>0)findings.push('Revisar latencia y solicitudes lentas.');
 if(num(m.backups?.total)!==null&&num(m.backups?.valid)!==null&&num(m.backups.valid)<num(m.backups.total))findings.push('Existen copias inválidas. No restaurarlas.');
 if(num(m.backups?.cronFailures7d)>0)findings.push('Revisar el historial de respaldos programados.');
 if(num(m.security?.lockedAccounts)>0)findings.push('Revisar cuentas bloqueadas en Centro de control.');
 if(num(m.licenses?.expiring7d)>0)findings.push('Revisar renovaciones de licencias.');
 findings.push('Los intentos de conexión son observaciones del navegador, no mediciones firmadas. La fecha de archivo y los indicadores adicionales provienen del servidor al guardar.');
 return {id:'MS-TEC-'+row.id,generatedAt:row.captured_at,mode:row.mode,actor:{name:shortText(row.actor_name,120)||'Sin identificar',role:roles[row.actor_role]||'Integrante'},scope:'Archivo técnico del servidor · datos según autorización',origin:null,elapsedMs:null,samples:(row.observations||[]).map(s=>({...s,checkedAt:null,environment:row.environment,commit:row.commit_sha})),details:{capturedAt:row.captured_at,overall:'Evidencia registrada; no certificación',groups,findings},pwa:'No archivada',history:[]};
}


function newArchiveId(crypto){
 const b=crypto.getRandomValues(new Uint8Array(16));b[6]=(b[6]&15)|64;b[8]=(b[8]&63)|128;
 const h=Array.from(b,v=>v.toString(16).padStart(2,'0')).join('');
 return h.slice(0,8)+'-'+h.slice(8,12)+'-'+h.slice(12,16)+'-'+h.slice(16,20)+'-'+h.slice(20);
}
async function shareTechnicalPdf(nav,file){
 if(!nav||typeof nav.share!=='function'||typeof nav.canShare!=='function'||!nav.canShare({files:[file]}))return 'unsupported';
 try{await nav.share({files:[file],title:'MATTSYSTEM · Informe técnico'});return 'shared';}
 catch(e){return e?.name==='AbortError'?'cancelled':'failed';}
}

const REPAIR_KINDS=Object.freeze({
 connection:{label:'Reparar conexión',next:'Si continúa el fallo, consultar Neon y Vercel; verificar el resultado de las escrituras antes de repetirlas.'},
 resources:{label:'Reparar recursos y pantalla en blanco',next:'Si los recursos no responden, abrir el diagnóstico independiente y preparar una corrección probada. No borrar caché ni forzar recarga.'},
 session:{label:'Comprobar sesión',next:'Si la sesión no es válida, conservar cambios pendientes y volver a ingresar por el acceso oficial. No restaurar ni ampliar permisos.'},
 sync:{label:'Recuperar conectividad de sincronización',next:'En el dispositivo afectado, conservar la pestaña, revisar el estado de sincronización y los conflictos. Nunca reenviar escrituras desde otra cuenta.'}
});
const REPAIR_STATES=Object.freeze({ok:'Comprobación correcta',failed:'Fallo observado',unknown:'Sin verificar',blocked:'Bloqueado por seguridad'});
function repairOutcome(before,after){return after==='ok'?'completed':after==='failed'?'failed':'review';}
function repairRecommendation(kind,before,after){return after==='ok'?(before==='failed'?'La comprobación volvió a responder. Verificá la función afectada antes de cerrar.':'La comprobación responde. No prueba que el módulo o los datos estén reparados.'):(REPAIR_KINDS[kind]?.next||'Revisar el problema con el responsable.');}
async function runSafeRepair(kind,env){
 if(!Object.hasOwn(REPAIR_KINDS,kind))throw TypeError('Operación no permitida');
 const check=async fn=>{try{const v=await fn();return Object.hasOwn(REPAIR_STATES,v)?v:'unknown';}catch(_){return 'unknown';}};
 const current=()=>env.current();
 if(!current())return {before:'blocked',after:'blocked',attempts:0};
 if(kind==='connection'||kind==='sync'){
  const probe=async()=>env.online()===false?'failed':await env.readiness();
  const before=await check(probe);if(!current())return {before,after:'blocked',attempts:1};
  if(before==='ok'||env.online()===false)return {before,after:before,attempts:1};
  await env.pause();if(!current())return {before,after:'blocked',attempts:1};
  const after=await check(probe);return {before,after:current()?after:'blocked',attempts:2};
 }
 if(kind==='session'){
  const before=await check(env.session);
  // Never reauthenticate, refresh credentials, or retry a rejected identity automatically.
  return {before,after:current()?before:'blocked',attempts:1};
 }
 const before=await check(env.resources);
 if(!current())return {before,after:'blocked',attempts:1};
 if(before==='ok')return {before,after:before,attempts:1};
 await check(env.update);if(!current())return {before,after:'blocked',attempts:1};
 const after=await check(env.resources);return {before,after:current()?after:'blocked',attempts:2};
}

function technicalDestinations(owner,hasHistory){
 if(owner)return [
  ['status','Estado del sistema','Disponibilidad y prevención'],['incidents','Incidencias','Expedientes y prioridades'],
  ['repair','Reparación','Acciones seguras'],['performance','Rendimiento','Medición y comparaciones'],
  ['database','Base de datos','Neon y PostgreSQL'],['infrastructure','Infraestructura','Vercel, cuotas y alertas'],
  ['tests','Pruebas técnicas','Controles verificables'],['recovery','Recuperación','Respaldos y versiones'],
  ['team','Equipo técnico','Tareas y autorizaciones'],['reports','Informes','Crear documentos PDF'],
  ['history','Historial','Documentos archivados'],['manual','Manual técnico','Guías de resolución']
 ];
 return [['status','Estado del sistema','Disponibilidad y diagnóstico'],['incidents','Incidencias','Resolución y seguimiento'],...(hasHistory?[['history','Historial','Documentos archivados']]:[]),['tools','Herramientas','Operaciones y monitoreo']];
}

// Independent background reads. Never reschedule a mutation, a foreground refresh or an order.
function createReadPacer(now,env=root){
 let until=0;
 const next=new Map(),pending=new Set(),streak=new Map();
 const stats={started:0,slow:0,failed:0,skippedBusy:0,skippedCooldown:0};
 function run(key,read,after){
  if(typeof read!=='function')return null;
  if(pending.has(key)){stats.skippedBusy++;return null;}
  if(now()<(next.get(key)||0)){stats.skippedCooldown++;return null;}
  const started=now();
  pending.add(key);stats.started++;
  if(started<until)next.set(key,Math.max(next.get(key)||0,started+90000));
  const finish=failed=>{
   pending.delete(key);
   const slow=now()-started>=5000;
   if(slow)stats.slow++;
   if(failed)stats.failed++;
   if(slow||failed){
    const count=Math.min(3,(streak.get(key)||0)+1);
    streak.set(key,count);
    next.set(key,Math.max(next.get(key)||0,now()+30000*2**(count-1)));
   }else{
    streak.delete(key);
    if((next.get(key)||0)<=now())next.delete(key);
   }
  };
  try{
   const result=read();
   if(result?.then)return Promise.resolve(result).then(
    ()=>{finish(false);return after?.();},
    ()=>{finish(true);return after?.();}
   );
   finish(false);
  }catch(_){finish(true);}
  return null;
 }
 function tick(user,business,data,notices){
  const auth=env.PanaderiaAuth;
  const current=()=>!!user&&env.PanaderiaAuth===auth&&auth?.user===user&&(auth.selectedBusinessId||'')===business&&!env.document?.hidden&&env.navigator?.onLine!==false;
  if(!current())return;
  // Serialize background reads even if another tick fires while notices are pending.
  if(pending.size){stats.skippedBusy++;return;}
  const notify=()=>{if(current())return run('notices',notices);};
  const task=run('data',data,notify);
  if(task)return task;
  return notify();
 }
 return {
  tick,
  limit(){until=now()+1800000;for(const key of ['data','notices'])next.set(key,Math.max(next.get(key)||0,now()+90000));},
  reset(){until=0;next.clear();streak.clear();},
  remaining(){return Math.max(0,until-now());},
  status(){return {...stats,pending:pending.size,dataWaitMs:Math.max(0,(next.get('data')||0)-now()),noticesWaitMs:Math.max(0,(next.get('notices')||0)-now())};}
 };
}
async function repairInstalledScripts(env){
 const result={checked:0,fixed:0,failed:0};
 const digest=async response=>{
  if(!response?.ok)return '';
  const hash=await env.crypto.subtle.digest('SHA-256',await response.clone().arrayBuffer());
  return Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,'0')).join('');
 };
 const names=await env.caches.keys();
 const build=env.document.querySelector('meta[name="mattsystem-build"]')?.content;
 const suffix=build?.match(/-([a-f0-9]{12})$/)?.[1];
 const name=suffix&&names.find(n=>/^mattsystem-pwa-v[0-9]+-[a-f0-9]{12}$/.test(n)&&n.endsWith('-'+suffix));
 if(!name)throw Error('uninstalled');
 const cache=await env.caches.open(name);
 for(const s of env.document.querySelectorAll('script[src]')){
  const url=new URL(s.src),expected=url.searchParams.get('msasset');
  if(url.origin!==env.location.origin||!/^\/[a-z0-9-]+\.js$/i.test(url.pathname)||!/^([a-f0-9]{64})$/.test(expected||''))continue;
  result.checked++;
  try{
   if(await digest(await cache.match(url.href))===expected)continue;
   const fresh=new URL(url.href);fresh.searchParams.set('verify','1');
   const res=await env.fetch(fresh.href,{credentials:'same-origin',cache:'no-store',redirect:'error',signal:env.AbortSignal.timeout(10000)});
   if(await digest(res)!==expected)throw Error('integrity');
   await cache.put(url.href,res);
   if(await digest(await cache.match(url.href))!==expected)throw Error('verify');
   result.fixed++;
  }catch(_){result.failed++;}
 }
 if(!result.checked)throw Error('unverified');
 return result;
}
if(typeof module==='object'&&module.exports){module.exports={createReadPacer,repairInstalledScripts,REPAIR_KINDS,REPAIR_STATES,repairOutcome,repairRecommendation,runSafeRepair,technicalDestinations,GUIDE,CHECKS,interpret,probe,safeHealth,safeTeamHealth,reportSections,makePdf,operationSections,archivedReport,newArchiveId,shareTechnicalPdf,operationFileName,operationPdf,downloadTechnicalFile};return;}
const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n;};
function installStyle(){
 if(document.getElementById('ms-tech-style'))return;
 const s=el('style');s.id='ms-tech-style';s.textContent=`
 body:not(.platform-admin) #page-admin-tecnico,body.admin-support-mode #page-admin-tecnico{display:none!important}
 .ms-tech{min-width:0;display:grid;gap:14px;color:inherit}
 .ms-tech *{box-sizing:border-box;min-width:0}
 .ms-tech-hero{background:linear-gradient(120deg,#063747,#067b82);color:white;border-radius:13px;padding:20px;display:grid;gap:8px}
 .ms-tech-hero h2,.ms-tech-hero p{margin:0;color:white}
 .ms-tech-hero h2{font-size:clamp(20px,3vw,28px)}
 .ms-tech-box,.ms-tech-case{border:1px solid #8295a755;border-radius:12px;padding:15px;background:var(--bs-body-bg,transparent);min-width:0}
 .ms-tech-box h2{font-size:18px;margin:0 0 9px}
 .ms-tech-checks{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,160px),1fr));gap:9px}
 .ms-tech-check{border:1px solid #8295a755;border-radius:10px;padding:12px;display:grid;gap:7px;overflow-wrap:anywhere}
 .ms-tech-check small{font-size:13px;opacity:.85}
 .ms-tech-check strong[data-state=ok]{color:#168348}
 .ms-tech-check strong[data-state=error]{color:#cb3939}
 .ms-tech-actions{display:flex;flex-wrap:wrap;gap:8px;margin:12px 0}
 .ms-tech-btn{min-height:44px;padding:8px 12px;max-width:100%;border:1px solid #8295a7;border-radius:8px;background:transparent;color:inherit;font:600 13px/1.4 system-ui;cursor:pointer;text-decoration:none;display:inline-flex;align-items:center;justify-content:center;text-align:center}
 .ms-tech-btn.primary{background:#076c75;border-color:#076c75;color:white}
 .ms-tech-btn:disabled{opacity:.55;cursor:not-allowed}
 .ms-tech-btn:focus-visible,.ms-tech summary:focus-visible,.ms-tech input:focus-visible{outline:2px solid #0b9caa;outline-offset:2px}
 .ms-tech-cases{display:grid;gap:8px;margin-top:12px}
 .ms-tech-case summary{cursor:pointer;font-weight:700;overflow-wrap:anywhere;line-height:1.4}
 .ms-tech-case p,.ms-tech-case ol{font-size:14px;line-height:1.55;margin:10px 0}
 .ms-tech-case li{margin-bottom:8px}
 .ms-tech-search{width:100%;min-height:44px;border:1px solid #8295a7;border-radius:8px;padding:8px 12px;background:transparent;color:inherit;font-size:16px}
 .ms-tech-status{overflow-wrap:anywhere;line-height:1.5;margin:10px 0}
 .ms-tech-note{font-size:13px;line-height:1.5;opacity:.9}
 .ms-tech [hidden]{display:none!important}
 .ms-tech-check strong{font-size:14px;overflow-wrap:anywhere}
 .ms-tech-case .ms-tech-checks{margin-top:12px}
 .ms-tech textarea{resize:vertical;height:auto}
 .ms-tech-hero{padding:18px 22px;gap:5px;border-radius:16px}
 .ms-tech-hero small{font-size:11px;font-weight:700;letter-spacing:.09em;color:#c5eeec}
 .ms-tech-hero p{font-size:14px;line-height:1.5}
 .ms-tech-nav{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,145px),1fr));gap:8px}
 .ms-tech-tab{display:flex;flex-direction:column;gap:4px;align-items:flex-start;justify-content:center;min-height:64px;padding:10px 13px;border:1px solid #8295a755;border-radius:11px;background:var(--bs-body-bg,transparent);color:inherit;text-align:left;cursor:pointer;line-height:1.35}
 .ms-tech-tab{min-width:0;overflow-wrap:anywhere}.ms-tech-tab strong{font-size:13px}.ms-tech-tab small{font-size:11px;opacity:.82}
 .ms-tech-tab[aria-pressed="true"]{background:#076c75;color:#fff;border-color:#076c75}
 .ms-tech-tab:focus-visible{outline:2px solid #0b9caa;outline-offset:2px}
 .ms-tech-pane{display:grid;gap:12px;min-width:0}
 .ms-tech-box{border-radius:14px;padding:18px;box-shadow:0 1px 3px #0000000c}
 .ms-tech-box>p{font-size:14px;line-height:1.55;margin:8px 0}
 .ms-tech-report-row{display:grid;grid-template-columns:minmax(0,1fr) minmax(125px,.40fr) auto;align-items:center;gap:12px;border:1px solid #8295a74a;border-radius:12px;padding:12px 14px;background:var(--bs-body-bg,transparent);overflow-wrap:anywhere}
 .ms-tech-report-main,.ms-tech-report-meta{display:grid;gap:4px;min-width:0}
 .ms-tech-report-main>strong{font-size:14px;line-height:1.4}.ms-tech-report-main small,.ms-tech-report-meta small{font-size:12px;opacity:.86;line-height:1.4}
 .ms-tech-report-ref{font-size:10px!important;opacity:.76!important}
 .ms-tech-report-state{justify-self:start;border:1px solid #8295a7;border-radius:6px;padding:4px 7px;font-size:11px;font-weight:700}
 .ms-tech-report-state[data-state="completed"]{color:#17683c;background:#e4f4e9;border-color:#b1d7bb}
 .ms-tech-report-state[data-state="review"]{color:#805300;background:#fff4d9;border-color:#e5ca89}
 .ms-tech-report-state[data-state="failed"]{color:#97332e;background:#fde8e6;border-color:#e8b3b0}
 .ms-tech-report-download{display:flex;flex-direction:column;align-items:stretch;justify-content:center;gap:5px}.ms-tech-download-note{font-size:11px;max-width:180px;overflow-wrap:anywhere}
 @media(max-width:650px){.ms-tech-nav{grid-template-columns:repeat(2,minmax(0,1fr))}.ms-tech-tab{min-height:55px;padding:9px}.ms-tech-report-row{grid-template-columns:minmax(0,1fr);gap:8px;padding:12px}.ms-tech-report-download{justify-content:stretch}.ms-tech-report-download>*{width:100%}}
 @media(max-width:350px){.ms-tech-tab strong{font-size:12px}.ms-tech-tab small{font-size:10px}}
 @media(max-width:600px){.ms-tech-box,.ms-tech-case{padding:12px}.ms-tech-hero{padding:15px}.ms-tech-actions>*{flex:1 1 135px}.ms-tech-checks{grid-template-columns:repeat(2,minmax(0,1fr))}}
 @media(max-width:350px){.ms-tech-checks{grid-template-columns:minmax(0,1fr)}}

 #page-admin-tecnico:has(.tech-organized)>.page-heading{display:none!important}
 #msTechnicalMount .tech-organized{container-type:inline-size;gap:12px}
 #msTechnicalMount .tech-organized .ms-tech-hero{background:linear-gradient(115deg,#191738,#49468e);border-radius:12px;position:relative;padding:16px 22px 16px 30px}
 #msTechnicalMount .tech-organized .ms-tech-hero:before{content:'';position:absolute;left:13px;top:18px;bottom:18px;width:4px;background:#ffcd43;border-radius:4px}
 #msTechnicalMount .tech-organized .ms-tech-hero small{color:#ffda52}
 #msTechnicalMount .tech-organized .ms-tech-hero p{font-size:13px;color:#efefff}
 #msTechnicalMount .tech-organized .ms-tech-nav{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px}
 #msTechnicalMount .tech-family{display:grid;grid-template-rows:auto repeat(3,1fr);gap:3px;padding:9px;border-radius:12px;border:1px solid #8b8bb44a;background:var(--bs-body-bg,#fff)}
 #msTechnicalMount .tech-caption{display:flex;gap:8px;align-items:center;color:#5644b6;font-size:13px;font-weight:700;padding:4px 7px 8px}
 html[data-mattsystem-theme="dark"] #msTechnicalMount .tech-caption{color:#c8bcff}
 #msTechnicalMount .tech-family .ms-tech-tab{min-height:38px;padding:7px 9px;border:0;border-radius:7px;color:inherit;background:transparent;text-align:left}
 #msTechnicalMount .tech-family .ms-tech-tab strong{font-weight:550}
 #msTechnicalMount .tech-family .ms-tech-tab:is(:hover,:focus-visible){background:#8d78ed24}
 #msTechnicalMount .tech-family .ms-tech-tab[aria-pressed=true]{background:#393374;color:white;box-shadow:inset 3px 0 #ffcd43}
 #msTechnicalMount .tech-family .ms-tech-tab small,#msTechnicalMount .tech-switch{display:none}
 #msTechnicalMount .tech-organized [hidden]{display:none!important}
 #msTechnicalMount .tech-organized .ms-tech-btn:not(.primary){color:var(--m8-accent,#5135bd);background:var(--m8-soft,#f2efff);border-color:var(--m8-line,#dbdced)}
 #msTechnicalMount .tech-organized .ms-tech-btn[aria-pressed=true]:not(.primary){background:#393374;color:white;box-shadow:inset 3px 0 #ffcd43}
 #msTechnicalMount .tech-organized .ms-tech-btn.primary{background:#4937ab;border-color:#4937ab;color:white}
 #msTechnicalMount .tech-organized .ms-tech-btn:focus-visible,#msTechnicalMount .tech-switch:focus-visible{outline:3px solid #9080ed;outline-offset:2px}
 #msTechnicalMount .tech-organized .ms-tech-box{border-radius:12px;border-color:#8b8bb44a}
 #msTechnicalMount .tech-organized .ms-tech-box h2{font-size:17px}
 /* Match the authenticated MATTSYSTEM workspace palette without changing the team/public tools. */
 #msTechnicalMount .tech-organized{--tech-surface:var(--ms-ui-surface,#fff);--tech-ink:var(--ms-ui-ink,#211d36);--tech-muted:var(--ms-ui-muted,#5e5a72);--tech-line:var(--ms-ui-border,#e3e0ee);--tech-soft:var(--ms-ui-accent-soft,#eee9ff);--tech-accent:var(--ms-ui-accent-ink,#4c3694);--tech-focus:var(--ms-ui-focus,#6246b9);--tech-button:var(--ms-brand-button,#6246b9);--tech-button-ink:var(--ms-brand-button-ink,#fff);--tech-ok:#17683c;--tech-error:#a22d2d;color:var(--tech-ink);color-scheme:light}
 html[data-mattsystem-theme="dark"] #msTechnicalMount .tech-organized,body.dark #msTechnicalMount .tech-organized{--tech-surface:var(--ms-ui-surface,#29254a);--tech-ink:var(--ms-ui-ink,#f1f5f9);--tech-muted:var(--ms-ui-muted,#d3cee5);--tech-line:var(--ms-ui-border,#49445f);--tech-soft:var(--ms-ui-accent-soft,#3a315e);--tech-accent:var(--ms-ui-accent-ink,#dcd2ff);--tech-focus:var(--ms-ui-focus,#d3c9ff);--tech-button:var(--ms-brand-button,#b9aaff);--tech-button-ink:var(--ms-brand-button-ink,#19162f);--tech-ok:#9af5b2;--tech-error:#ffb5b0;color-scheme:dark}
 #msTechnicalMount .tech-organized .ms-tech-hero{background:linear-gradient(115deg,#19162f,#44366c);padding:13px 18px 13px 27px;gap:4px}
 #msTechnicalMount .tech-organized .ms-tech-hero:before{left:11px;top:13px;bottom:13px;background:#f5ca85}
 #msTechnicalMount .tech-organized .ms-tech-hero>small{display:none}
 #msTechnicalMount .tech-organized .ms-tech-hero p{color:#e3ddf5}
 #msTechnicalMount .tech-organized :is(.tech-family,.ms-tech-box,.ms-tech-case,.ms-tech-report-row){background:var(--tech-surface);border-color:var(--tech-line)}
 #msTechnicalMount .tech-organized .tech-caption{color:var(--tech-accent)}
 #msTechnicalMount .tech-organized .tech-family .ms-tech-tab{min-height:44px;color:var(--tech-ink)}
 #msTechnicalMount .tech-organized .tech-family .ms-tech-tab:is(:hover,:focus-visible):not([aria-pressed=true]){background:var(--tech-soft);color:var(--tech-accent)}
 #msTechnicalMount .tech-organized .tech-family .ms-tech-tab[aria-pressed=true]{color:#fff;background:#44366c;box-shadow:inset 3px 0 #f5ca85}
 #msTechnicalMount .tech-organized .ms-tech-btn:not(.primary):not([aria-pressed=true]){color:var(--tech-accent);background:var(--tech-soft);border-color:var(--tech-line)}
 #msTechnicalMount .tech-organized .ms-tech-btn.primary{background:var(--tech-button);border-color:var(--tech-button);color:var(--tech-button-ink)}
 #msTechnicalMount .tech-organized :is(.ms-tech-btn,.tech-switch,.ms-tech-tab,.ms-tech-search,summary):focus-visible{outline:2px solid var(--tech-focus);outline-offset:2px}
 #msTechnicalMount .tech-organized .ms-tech-check strong[data-state=ok]{color:var(--tech-ok)}
 #msTechnicalMount .tech-organized .ms-tech-check strong[data-state=error]{color:var(--tech-error)}
 #msTechnicalMount .tech-organized :is(.ms-tech-note,.ms-tech-check>small){color:var(--tech-muted);opacity:1}
 @container(max-width:820px){
 #msTechnicalMount .tech-organized .ms-tech-nav{grid-template-columns:minmax(0,1fr)}
 #msTechnicalMount .tech-family{display:none}
 #msTechnicalMount .tech-switch{display:block;width:100%;font-size:16px;min-height:46px;border:1px solid #938bc6;border-radius:10px;padding:8px 11px;color:var(--tech-ink);background:var(--tech-surface)}
 #msTechnicalMount .tech-organized .ms-tech-actions .ms-tech-btn{flex:1 1 145px}
 }
 `;document.head.append(s);
}
function create({owner=false,onRequest=null,publicOnly=false,actor=null,loadDetails=null,submitRequest=null,historyApi=null,canSave=false}={}){
 installStyle();const panel=el('div',undefined,'ms-tech');
 const hero=el('div',undefined,'ms-tech-hero');hero.append(el('small','MATTSYSTEM / OPERACIONES'),el('h2',publicOnly?'Diagnóstico de disponibilidad':'Centro Técnico Integral'),el('p','Disponibilidad, mantenimiento e informes con evidencia verificable.'));panel.append(hero);
 const destinations=technicalDestinations(owner,typeof historyApi==='function');
 let syncFixes=()=>{},mountFixes,switcher;const panes={},tabs={};let currentPane='status',onHistorySelected=()=>{},onIncidentsSelected=()=>{},onReportsSelected=()=>{},loadedRepairCases=()=>{};
 function activatePane(key){if(!panes[key])return;currentPane=key;syncFixes();if(switcher){switcher.value=key;hero.querySelector("p").textContent=tabs[key].querySelector("strong").textContent+" · "+tabs[key].title;}for(const k of Object.keys(panes)){panes[k].hidden=k!==key;tabs[k].setAttribute('aria-pressed',String(k===key));}if(key==='history')onHistorySelected();if(key==='incidents')onIncidentsSelected();if(key==='reports')onReportsSelected();}
 if(!publicOnly){const navigation=el('nav',undefined,'ms-tech-nav');navigation.setAttribute('aria-label','Secciones del Centro Técnico');
  for(const [key,label,description] of destinations){const b=el('button',undefined,'ms-tech-tab');b.type='button';b.dataset.techTab=key;b.append(el('strong',label),el('small',description));b.setAttribute('aria-pressed',String(key===currentPane));b.addEventListener('click',()=>activatePane(key));tabs[key]=b;navigation.append(b);}

  if(owner){
   const groups=[
    ['Supervisión','bi-activity',['status','incidents','repair']],
    ['Rendimiento y recursos','bi-speedometer2',['performance','database','infrastructure']],
    ['Mantenimiento','bi-tools',['tests','recovery','team']],
    ['Documentación','bi-folder2-open',['reports','history','manual']]
   ];
   const select=el('select',undefined,'tech-switch');
   select.setAttribute('aria-label','Sección del Centro técnico');
   const byKey=new Map(destinations.map(item=>[item[0],item]));
   for(const [title,icon,keys] of groups){
    const group=el('div',undefined,'tech-family'),caption=el('div',undefined,'tech-caption');
    const mark=el('i',undefined,'bi '+icon);mark.setAttribute('aria-hidden','true');
    caption.append(mark,el('span',title));group.append(caption);
    const menu=el('optgroup');menu.label=title;
    for(const key of keys){
     const tab=tabs[key];if(!tab)continue;
     const [,title,description]=byKey.get(key);
     tab.title=description;
     group.append(tab);
     const option=el('option',title);option.value=key;menu.append(option);
    }
    navigation.append(group);select.append(menu);
   }
   select.value=currentPane;select.addEventListener('change',()=>activatePane(select.value));
   navigation.append(select);switcher=select;
   panel.classList.add('tech-organized');
   hero.querySelector('small').textContent='MATTSYSTEM · ADMINISTRACIÓN';
   hero.querySelector('h2').textContent='Centro técnico';
   hero.querySelector('p').textContent='Estado del sistema · Disponibilidad y prevención';
  }
  panel.append(navigation);
  for(const [key,label] of destinations){const pane=el('div',undefined,'ms-tech-pane');pane.dataset.techPane=key;pane.hidden=key!==currentPane;pane.setAttribute('aria-label',label);panes[key]=pane;panel.append(pane);}
 }
 function addSection(key,...sections){(publicOnly?panel:panes[key]||panes.status).append(...sections);}
 const box=el('section',undefined,'ms-tech-box'),grid=el('div',undefined,'ms-tech-checks'),actions=el('div',undefined,'ms-tech-actions'),cells={};
 box.append(el('h2','Disponibilidad del sistema'));
 for(const [key,label] of Object.entries(CHECKS)){const card=el('div',undefined,'ms-tech-check'),value=el('strong','Sin verificar');card.append(el('small',label),value);cells[key]=value;grid.append(card);}
 const status=el('p','Sin comprobación reciente. Ejecutá el diagnóstico para obtener el estado actual.','ms-tech-status');status.setAttribute('role','status');
 const meta=el('p','Última comprobación: —','ms-tech-note');
 let busy=false,report=null,pwa='No comprobada en esta sesión',archiveRequestId=null;const history=[];
 const identity=()=>owner?{name:shortText(root.PanaderiaAuth?.user?.name,100)||'Nombre no disponible',role:'Administrador principal'}:actor?{name:shortText(actor.name,100)||'Nombre no disponible',role:shortText(actor.role,80)||'Integrante'}:{name:'Sin sesión identificada',role:'Diagnóstico público'};
 const remember=(action,result)=>{history.push({at:new Date().toISOString(),action,result});if(history.length>20)history.shift();};
 const alive=()=>panel.isConnected&&(!owner||root.PanaderiaAuth?.user?.isPlatformAdmin===true&&!document.body.classList.contains('admin-support-mode'));
 const button=(parent,label,fn,primary=false)=>{const b=el('button',label,'ms-tech-btn'+(primary?' primary':''));b.type='button';b.addEventListener('click',fn);parent.append(b);return b;};
 const link=(parent,label,href)=>{const a=el('a',label,'ms-tech-btn');a.href=href;a.target='_blank';a.rel='noopener noreferrer';parent.append(a);};

 let refreshReportLibrary=()=>{},focusedBusy=false,opsCommandBusy=false;
 function reportDownloadLink(parent,r){
  const note=el('small','','ms-tech-download-note');note.setAttribute('role','status');
  const b=button(parent,'Descargar PDF',async()=>{
   if(b.disabled||!alive())return;b.disabled=true;b.textContent='Preparando…';note.textContent='';note.dataset.state='loading';
   const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),15000);
   try{
    const response=await root.fetch('/api/admin/technical-reports?id='+encodeURIComponent(r.id)+'&download=pdf',{credentials:'same-origin',cache:'no-store',signal:controller.signal,headers:{Accept:'application/pdf'}});
    if(response.status===401||response.status===403){if(note.isConnected){note.dataset.state='error';note.textContent='No se pudo descargar. Verificá tu sesión y conexión.';}return;}
    if(!response.ok||!/^application\/pdf(?:;|$)/i.test(response.headers.get('Content-Type')||'')||!/^attachment\b/i.test(response.headers.get('Content-Disposition')||''))throw Error('Archivo no disponible');
    const bytes=new Uint8Array(await response.arrayBuffer());
    if(bytes.length<32||bytes.length>4000000||String.fromCharCode(...bytes.slice(0,8))!=='%PDF-1.4')throw Error('Archivo inválido');
    if(!alive())return;downloadTechnicalFile(bytes,operationFileName(r));note.dataset.state='success';note.textContent='Descarga solicitada.';
   }catch(_){if(note.isConnected){note.dataset.state='error';note.textContent='No se pudo descargar. Verificá tu sesión y conexión.';}}
   finally{clearTimeout(timeout);b.disabled=false;b.textContent='Descargar PDF';}
  },true);b.setAttribute('aria-label','Descargar informe PDF');parent.append(note);return b;
 }
 function reportRecord(parent,r,archived,onDownload){
  const card=el('article',undefined,'ms-tech-report-row'),main=el('div',undefined,'ms-tech-report-main'),meta=el('div',undefined,'ms-tech-report-meta');
  const title=OP_TYPES[r.type]||'Informe técnico',result=OP_STATES[r.outcome]||'Sin verificar';
  main.append(el('strong',title),el('small',String(r.operation||title)),el('small',localDate(r.capturedAt||r.captured_at)+' · '+String(r.actor?.name||r.actor_name||'Responsable no verificado')),el('small','Versión: '+(r.commit?String(r.commit).slice(0,12):'Sin verificar')+' · '+r.id,'ms-tech-report-ref'));
  const badge=el('span',result,'ms-tech-report-state');badge.dataset.state=r.outcome||'unknown';
  meta.append(badge,el('small',archived?'Archivado':'Archivo no confirmado'));
  const tools=el('div',undefined,'ms-tech-report-download');
  if(archived)reportDownloadLink(tools,r);
  else if(onDownload)button(tools,'Descargar PDF',onDownload,true);
  card.append(main,meta,tools);parent.append(card);
 }
 function operationReportCard(parent,r,archived,status){
  if(!r||typeof r.id!=='string'||!/^[a-f0-9-]{36}$/i.test(r.id)||!Array.isArray(r.sections))return;
  reportRecord(parent,r,archived,()=>{if(!alive())return;try{downloadTechnicalFile(operationPdf(r,false),operationFileName(r));status.textContent='Descarga solicitada. Revisá tus archivos.';}catch(_){status.textContent='No se pudo generar el archivo.';}});
  if(archived)refreshReportLibrary();
 }
 const detailsView=el('section',undefined,'ms-tech-box');detailsView.hidden=true;
 const historyView=el('div',undefined,'ms-tech-cases');
 function showHistory(){historyView.replaceChildren();for(const h of history.slice().reverse()){const row=el('div',undefined,'ms-tech-check');row.append(el('strong',h.action),el('small',localDate(h.at)+' · '+h.result));historyView.append(row);}}
 function showDetails(){detailsView.replaceChildren();detailsView.hidden=false;detailsView.append(el('h2','Resultados detallados'),el('p',report.details?'Fuente: consulta autorizada. Captura: '+localDate(report.details.capturedAt):'No se obtuvo información detallada. Los datos no verificados no se interpretan como cero.','ms-tech-note'));
  for(const g of report.details?.groups||[]){const d=el('details',undefined,'ms-tech-case');d.append(el('summary',g.title));const grid=el('div',undefined,'ms-tech-checks');for(const [label,value] of g.rows){const c=el('div',undefined,'ms-tech-check');c.append(el('small',label),el('strong',value));grid.append(c);}d.append(grid);detailsView.append(d);}
  const list=el('ul');for(const msg of report.details?.findings||[])list.append(el('li',msg));if(list.children.length)detailsView.append(el('h3','Hallazgos'),list);
 }
 async function attempt(){const c=new AbortController(),start=performance.now(),timeout=setTimeout(()=>c.abort(),8000);try{return {...await probe(root.fetch.bind(root),c.signal),checkedAt:new Date().toISOString(),elapsedMs:Math.round(performance.now()-start)};}finally{clearTimeout(timeout);}}
 async function run(mode){
  if(busy||!alive())return;busy=true;for(const b of runButtons)b.disabled=true;copy.disabled=pdf.disabled=true;status.textContent='Ejecutando '+(mode==='retry'?'reintento de conexión':mode==='latency'?'tres mediciones de conexión':mode==='full'?'diagnóstico completo':'diagnóstico de disponibilidad')+'…';
  const start=performance.now(),samples=[];let details=null;
  try{
   samples.push(await attempt());const max=mode==='latency'?3:mode==='retry'&&samples[0].state!=='ready'?2:1;
   while(samples.length<max&&alive()){await new Promise(resolve=>setTimeout(resolve,500));if(!alive())return;samples.push(await attempt());}
   if(!alive())return;
   if(mode==='full'&&!publicOnly){try{details=owner?safeHealth(await root.PanaderiaAuth.api('/api/admin/health')):typeof loadDetails==='function'?safeTeamHealth(await loadDetails()):null;}catch(_){details=null;}}
   if(!alive())return;
   const result=samples.at(-1),elapsedMs=Math.round(performance.now()-start),generatedAt=new Date().toISOString();
   remember(mode==='retry'?'Reintentar conexión':mode==='latency'?'Medir latencia':mode==='full'?'Diagnóstico completo':'Diagnóstico de disponibilidad',stateLabels[result.state]+' · '+samples.length+' intento(s)'+(mode==='full'&&!details?' · métricas adicionales sin verificar':''));
   archiveRequestId=newArchiveId(root.crypto);
   report={id:'MS-TEC-'+generatedAt.replace(/[^0-9]/g,'').slice(0,17)+'-'+Array.from(root.crypto.getRandomValues(new Uint8Array(3)),v=>v.toString(16).padStart(2,'0')).join('').toUpperCase(),generatedAt,mode,actor:identity(),scope:owner?'Administrador principal · métricas globales':publicOnly?'Público · disponibilidad': 'Integrante · solo módulos autorizados',origin:location.origin,elapsedMs,samples,details,pwa,history:history.slice()};
   for(const [key,value] of Object.entries(result.checks)){const cell=cells[key];cell.textContent=checkText(value);cell.dataset.state=value===true?'ok':value===false?'error':'unknown';}
   status.textContent=(result.state==='ready'?'Conexión y controles disponibles.':result.state==='not_ready'?'Servicio no disponible o controles pendientes.':'Sin respuesta verificable.')+' HTTP '+(result.httpStatus||'sin respuesta')+(mode==='full'&&!details&&!publicOnly?' · diagnóstico adicional no disponible.':'');
   meta.textContent='Última comprobación: '+localDate(result.checkedAt)+' · '+elapsedMs+' ms · '+samples.length+' intento(s)'+(result.commit?' · '+result.commit.slice(0,12):'');showDetails();showHistory();
  }finally{busy=false;for(const b of runButtons)b.disabled=false;copy.disabled=pdf.disabled=!report;}
 }
 const check=button(actions,'Ejecutar diagnóstico',()=>run(publicOnly?'quick':'full'),true),reconnect=button(actions,'Reintentar conexión',()=>run('retry')),latency=button(actions,'Medir latencia (3 intentos)',()=>run('latency'));
 const runButtons=[check,reconnect,latency];
 if(!publicOnly){const update=button(actions,'Comprobar actualización PWA',async()=>{if(busy||!alive())return;busy=true;for(const b of runButtons)b.disabled=true;pdf.disabled=copy.disabled=true;try{
  const reg=await navigator.serviceWorker?.getRegistration();if(!reg)pwa='No hay service worker registrado';else{await reg.update();pwa=reg.waiting?'Actualización disponible; no activada':reg.installing?'Actualización en instalación; no activada manualmente':'Comprobación ejecutada; no hay actualización en espera visible';}
 }catch(_){pwa='No se pudo comprobar la actualización';}finally{busy=false;for(const b of runButtons)b.disabled=false;if(alive()){remember('Comprobar actualización PWA',pwa);status.textContent=pwa;if(report){report={...report,pwa,history:history.slice()};showDetails();}showHistory();}pdf.disabled=copy.disabled=!report;}});runButtons.push(update);}
 const copy=button(actions,'Copiar informe técnico',async()=>{if(!report||!alive())return;try{await navigator.clipboard.writeText(JSON.stringify({...report,generatedAt:new Date().toISOString()},null,2));status.textContent='Informe copiado sin credenciales ni datos de clientes.';}catch(_){status.textContent='No se pudo copiar automáticamente.';}});copy.disabled=true;
 const pdf=button(actions,'Descargar informe PDF',()=>{if(!report||!alive())return;try{const issued={...report};downloadTechnicalFile(makePdf(issued),'MATTSYSTEM-'+report.id+'.pdf');status.textContent='Descarga solicitada. Revisá tus archivos.';}catch(_){status.textContent='No se pudo generar el PDF; conservá los resultados y reintentá.';}},true);pdf.disabled=true;
 if(!publicOnly)button(actions,'Compartir PDF por correo u otra app',async()=>{if(busy||!alive()||!report){status.textContent='Ejecutá un diagnóstico antes de compartir el informe.';return;}try{const issued={...report,generatedAt:new Date().toISOString()},file=new File([makePdf(issued)],'MATTSYSTEM-'+report.id+'.pdf',{type:'application/pdf'});const result=await shareTechnicalPdf(navigator,file);if(!alive())return;status.textContent=result==='shared'?'Archivo entregado a la función de compartir del dispositivo; verificá el envío en la aplicación elegida.':result==='cancelled'?'Compartir cancelado.':result==='unsupported'?'Este navegador no permite compartir archivos. Descargá el PDF y adjuntalo desde Gmail.':'No se pudo compartir. Descargá el PDF y adjuntalo manualmente.';}catch(_){if(alive())status.textContent='No se pudo preparar el archivo. Descargá el PDF y adjuntalo manualmente.';}});
 box.append(grid,status,meta,actions,el('p','Los diagnósticos no cambian credenciales, reinician servicios ni restauran datos. La comprobación PWA no fuerza una recarga ni borra información.','ms-tech-note'));addSection('status',box,detailsView);

 if(owner){
  const ops=el('section',undefined,'ms-tech-box'),commandsGrid=el('div',undefined,'ms-tech-checks'),opsStatus=el('p','Consultá el catálogo de comandos autorizados.','ms-tech-note'),opsResults=el('div',undefined,'ms-tech-cases'),opsHistory=el('div',undefined,'ms-tech-cases'),opsActions=el('div',undefined,'ms-tech-actions');
  opsStatus.setAttribute('role','status');opsStatus.setAttribute('aria-live','polite');
  ops.append(el('h2','Operaciones técnicas'),el('p','Ejecutá comprobaciones predefinidas del servidor. Solo el administrador principal tiene acceso. Cada ejecución intenta guardar un registro de auditoría. No hay terminal libre, SQL arbitrario ni cambios operativos.'));
  let opsBusy=false,opsButtons=[],catalog=[];
  const labels={completed:'Consulta completada',review:'Requiere revisión',failed:'No completada'};
  function setOpsBusy(value){opsBusy=value;opsCommandBusy=value;refreshOps.disabled=value;for(const b of opsButtons)b.disabled=value;}
  function showOpsHistory(items){
   opsHistory.replaceChildren();if(!items.length){opsHistory.append(el('p','No hay ejecuciones registradas.','ms-tech-note'));return;}
   for(const item of items){const def=catalog.find(c=>c.id===item.command);if(!def)continue;const card=el('div',undefined,'ms-tech-check');card.append(el('strong',def.label+' · '+(labels[item.outcome]||'Sin verificar')),el('small',localDate(item.createdAt)+' · '+display(item.durationMs,' ms')));opsHistory.append(card);}
  }
  async function fetchOps(){
   const result=await root.PanaderiaAuth.api('/api/admin/technical-commands');
   if(!alive())return;
   if(!Array.isArray(result?.commands)||!Array.isArray(result?.history))throw Error('Sin confirmación');
   catalog=result.commands;commandsGrid.replaceChildren();opsButtons=[];
   for(const def of catalog){const card=el('div',undefined,'ms-tech-check');card.append(el('strong',def.label),el('small',def.description));const b=button(card,'Ejecutar',()=>void executeOps(def.id),true);b.disabled=opsBusy;opsButtons.push(b);commandsGrid.append(card);}
   showOpsHistory(result.history);
  }
  async function refreshCommands(){if(!alive()||opsBusy||focusedBusy)return;setOpsBusy(true);opsStatus.textContent='Consultando comandos e historial…';try{await fetchOps();if(alive())opsStatus.textContent='Comandos disponibles. Seleccioná una comprobación.';}catch(_){if(alive())opsStatus.textContent='No se pudo consultar el catálogo o el historial.';}finally{if(alive())setOpsBusy(false);}}
  async function executeOps(command){
   if(!alive()||opsBusy||focusedBusy||!catalog.some(c=>c.id===command))return;
   setOpsBusy(true);opsResults.replaceChildren();opsStatus.textContent='Ejecutando comprobación…';
   try{
    const result=await root.PanaderiaAuth.api('/api/admin/technical-commands',{method:'POST',body:JSON.stringify({command})});
    if(!alive())return;if(result?.command!==command||!Array.isArray(result.groups))throw Error('Sin confirmación');
    for(const g of result.groups){const card=el('div',undefined,'ms-tech-box');card.append(el('h2',g.title));const grid=el('div',undefined,'ms-tech-checks');for(const f of g.rows||[]){const cell=el('div',undefined,'ms-tech-check');cell.append(el('small',f.label),el('strong',display(f.value,f.unit?' '+f.unit:'')));grid.append(cell);}card.append(grid);opsResults.append(card);}
    opsResults.append(el('p',result.scope||'Consulta limitada.','ms-tech-note'));operationReportCard(opsResults,result.report,result.reportRecorded===true,opsStatus);
    opsStatus.textContent=(labels[result.outcome]||'Sin verificar')+' · '+localDate(result.capturedAt)+(result.historyRecorded===true?' · Registrada en auditoría.':' · No se confirmó el registro de auditoría.');
    try{await fetchOps();}catch(_){if(alive())opsStatus.textContent+=' No se pudo actualizar el historial.';}
   }catch(_){if(alive()){opsStatus.textContent='No se confirmó la comprobación. Consultá el historial antes de repetirla.';try{await fetchOps();}catch(__){}}}
   finally{if(alive())setOpsBusy(false);}
  }
  const refreshOps=button(opsActions,'Cargar comandos e historial',()=>void refreshCommands());
  ops.append(opsActions,opsStatus,commandsGrid,opsResults,el('h2','Historial de comandos (últimos 30)'),opsHistory,el('p','Las comprobaciones son de solo lectura. Prepará y autorizá cambios en el apartado siguiente; la ejecución externa requiere revisión.','ms-tech-note'));addSection('tests',ops);
 }

 if(owner){
  const section=el('section',undefined,'ms-tech-box'),state=el('p','Consultá las versiones disponibles de producción.','ms-tech-note'),controls=el('div',undefined,'ms-tech-actions'),list=el('div',undefined,'ms-tech-checks'),results=el('div',undefined,'ms-tech-cases'),log=el('div',undefined,'ms-tech-cases');
  state.setAttribute('role','status');state.setAttribute('aria-live','polite');
  section.append(el('h2','Preparar actualizaciones y parches'),el('p','Simulá los controles previos y autorizá una versión READY concreta. El sistema no publica ni revierte automáticamente: la autorización queda registrada para ejecutar el cambio en Vercel.'));
  let busyChange=false,planTicket=null,chosen=null,available=[],actionButtons=[];
  const kindLabels={update:'Actualización',patch:'Parche preparado',rollback:'Reversión'};
  function disableChanges(v){busyChange=v;loadChanges.disabled=v;for(const b of actionButtons)b.disabled=v;}
  function showApprovals(items){
   log.replaceChildren();if(!items.length){log.append(el('p','Sin autorizaciones registradas.','ms-tech-note'));return;}
   for(const item of items){
    const c=el('div',undefined,'ms-tech-check'),observedLabels={target_active:'La versión de destino está activa en el dominio',base_active:'La versión de origen sigue activa',different_active:'El dominio sirve otra versión',unverified:'Versión activa sin verificar'};
    c.append(el('strong',(kindLabels[item.kind]||'Cambio')+' · Autorización registrada'),el('small',localDate(item.createdAt)+' · '+String(item.baseCommit).slice(0,12)+' → '+String(item.targetCommit).slice(0,12)),el('p',observedLabels[item.observed]||observedLabels.unverified,'ms-tech-note'));
    if(item.targetId&&item.baseId)button(c,'Verificar estado posterior',async()=>{
     if(!alive()||busyChange)return;disableChanges(true);clearPlan();state.textContent='Comprobando dominio y controles técnicos…';
     try{const r=await root.PanaderiaAuth.api('/api/admin/technical-reports',{method:'POST',body:JSON.stringify({action:'verify',reference:item.id})});if(!alive())return;if(!r?.report)throw Error('Sin confirmación');operationReportCard(results,r.report,r.reportRecorded===true,state);state.textContent=(OP_STATES[r.report.outcome]||'Sin verificar')+(r.reportRecorded?' · Informe archivado.':' · Archivo no confirmado.');}
     catch(_){if(alive())state.textContent='No se confirmó la verificación posterior.';}finally{if(alive())disableChanges(false);}
    });
    if(item.targetId&&item.baseId)button(c,'Copiar referencia técnica',async()=>{
     if(!alive())return;
     const lines=['MATTSYSTEM | Autorización registrada (no ejecutada por el sistema)','Operación: '+(kindLabels[item.kind]||'Cambio'),'Referencia: '+String(item.id),'Origen: '+item.baseId+' · '+item.baseCommit,'Destino: '+item.targetId+' · '+item.targetCommit,'Antes de ejecutar: verificar nuevamente versión activa, pruebas, esquema y recuperación.'];
     try{await navigator.clipboard.writeText(lines.join('\n'));if(alive())state.textContent='Referencia copiada. No se ejecutó ningún cambio.';}catch(_){if(alive())state.textContent='No se pudo copiar la referencia.';}
    });
    log.append(c);
   }
  }
  function clearPlan(){planTicket=null;chosen=null;results.replaceChildren();}
  async function load(){if(!alive()||busyChange)return;disableChanges(true);clearPlan();state.textContent='Consultando despliegues…';try{
    const data=await root.PanaderiaAuth.api('/api/admin/technical-changes');if(!alive())return;
    if(!Array.isArray(data?.candidates)||!Array.isArray(data?.history))throw Error('Sin confirmación');
    available=data.candidates;list.replaceChildren();actionButtons=[];
    state.textContent=!data.configured?'Integración de consulta de Vercel no configurada. No se permiten autorizaciones.':!data.activeVerified||!data.environmentMatches?'No se pudo verificar el dominio o la versión activa de producción.':!data.historyAvailable?'Historial de despliegues no disponible.':'Versión activa: '+String(data.active?.commit||'').slice(0,12)+(available.length?' · Seleccioná una versión candidata.':' · No hay versiones candidatas READY.');
    for(const d of available){const c=el('div',undefined,'ms-tech-check');c.append(el('strong','Commit '+String(d.commit).slice(0,12)),el('small',localDate(d.createdAt)));for(const kind of d.kinds||[]){if(!Object.hasOwn(kindLabels,kind))continue;const b=button(c,'Prevalidar '+kindLabels[kind].toLowerCase(),()=>void simulate(kind,d.id));b.disabled=true;actionButtons.push(b);}list.append(c);}
    showApprovals(data.history);
   }catch(_){if(alive()){list.replaceChildren();state.textContent='No se pudo consultar el estado de las versiones.';}}finally{if(alive())disableChanges(false);}
  }
  async function simulate(kind,targetId){
   if(!alive()||busyChange)return;disableChanges(true);clearPlan();state.textContent='Comprobando versión y continuidad…';
   try{
    const plan=await root.PanaderiaAuth.api('/api/admin/technical-changes',{method:'POST',body:JSON.stringify({action:'simulate',kind,targetId})});
    if(!alive())return;if(!Array.isArray(plan?.checks))throw Error('Sin confirmación');
    const card=el('div',undefined,'ms-tech-box');card.append(el('h2','Resultado de prevalidación'),el('p','Versión activa '+String(plan.active?.commit||'Sin verificar').slice(0,12)+' → '+String(plan.target?.commit||'Sin verificar').slice(0,12)));
    const grid=el('div',undefined,'ms-tech-checks');for(const check of plan.checks){const c=el('div',undefined,'ms-tech-check'),v=el('strong',check.ok===true?'Correcto':'Sin confirmar');v.dataset.state=check.ok===true?'ok':'error';c.append(el('small',check.label),v);grid.append(c);}card.append(grid,el('p',plan.scope,'ms-tech-note'));results.append(card);operationReportCard(results,plan.report,plan.reportRecorded===true,state);
    if(plan.ready!==true||typeof plan.ticket!=='string'){state.textContent='Prevalidación incompleta. Autorización bloqueada.';return;}
    planTicket=plan.ticket;chosen={kind,targetId};state.textContent='Controles automáticos correctos. Confirmá las verificaciones manuales antes de autorizar.';
    const form=el('div',undefined,'ms-tech-box');form.append(el('h2','Aprobación del administrador'));
    const checklist={previewTested:'Probé el commit candidato en un entorno aislado.',schemaCompatible:'Verifiqué la compatibilidad de datos y migraciones.',recoveryPlan:'Verifiqué el respaldo y el procedimiento de recuperación.',manualExecution:'Entiendo que esta autorización no ejecuta el cambio.'},checks={};
    for(const [key,label] of Object.entries(checklist)){const row=el('label',undefined,'ms-tech-note'),input=el('input');input.type='checkbox';input.style.marginRight='8px';row.append(input,document.createTextNode(label));form.append(row,el('div'));checks[key]=input;}
    const password=el('input');password.type='password';password.autocomplete='current-password';password.maxLength=200;password.className='ms-tech-search';password.placeholder='Contraseña actual';password.setAttribute('aria-label','Contraseña actual del administrador');form.append(password);
    const b=button(form,'Registrar autorización',async()=>{
     if(!alive()||busyChange||!planTicket||!chosen)return;
     if(!Object.values(checks).every(c=>c.checked)||!password.value){state.textContent='Confirmá todos los controles e ingresá tu contraseña actual.';return;}
     const payload={action:'approve',...chosen,ticket:planTicket,currentPassword:password.value,checks:Object.fromEntries(Object.keys(checks).map(k=>[k,true]))};password.value='';disableChanges(true);b.disabled=true;
     try{
      const r=await root.PanaderiaAuth.api('/api/admin/technical-changes',{method:'POST',body:JSON.stringify(payload)});
      if(!alive())return;if(r?.authorized!==true||r.executed!==false||!Array.isArray(r.history))throw Error('Sin confirmación');
      clearPlan();showApprovals(r.history);operationReportCard(results,r.report,r.reportRecorded===true,state);state.textContent='Autorización registrada. No se ejecutó ningún cambio. Referencia: '+String(r.reference||'');
     }catch(_){if(alive()){clearPlan();state.textContent='No se confirmó la autorización. Actualizá el historial y repetí la prevalidación si corresponde.';}}
     finally{if(alive())disableChanges(false);}
    },true);
    form.append(el('p','La prevalidación vence en 10 minutos. La contraseña no se guarda en el historial.','ms-tech-note'));results.append(form);
   }catch(_){if(alive())state.textContent='No se pudo completar la prevalidación.';}finally{if(alive())disableChanges(false);}
  }
  const loadChanges=button(controls,'Consultar versiones y autorizaciones',()=>void load(),true);
  link(controls,'Gestionar despliegues en Vercel','https://vercel.com/mattaye2831-7602/mattsystem');
  section.append(controls,state,list,results,el('h2','Historial de autorizaciones'),el('p','El estado observado se consulta en el dominio oficial. No prueba que una autorización haya causado la publicación.','ms-tech-note'),log,el('p','Los parches deben existir como versiones preparadas y probadas. Este control no ejecuta código libre, no modifica la base de datos y no sustituye las pruebas de recuperación.','ms-tech-note'));addSection('recovery',section);
 }


 if(owner){
  const section=el('section',undefined,'ms-tech-box'),controls=el('div',undefined,'ms-tech-actions'),state=el('p','Consultá los informes de operaciones técnicas.','ms-tech-note'),list=el('div',undefined,'ms-tech-cases'),detail=el('div',undefined,'ms-tech-cases');
  state.setAttribute('role','status');state.setAttribute('aria-live','polite');
  section.append(el('h2','Informes de operaciones técnicas'),el('p','Informes de diagnósticos autorizados, prevalidaciones, aprobaciones y verificaciones posteriores. El informe semanal es independiente.'));
  const date=el('input');date.type='date';date.className='ms-tech-search';date.setAttribute('aria-label','Fecha del informe (PY)');
  const type=el('select');type.className='ms-tech-search';type.setAttribute('aria-label','Tipo de operación');
  const outcome=el('select');outcome.className='ms-tech-search';outcome.setAttribute('aria-label','Resultado');
  function options(select,items,placeholder){const first=el('option',placeholder);first.value='';select.append(first);for(const [id,name] of Object.entries(items)){const o=el('option',name);o.value=id;select.append(o);}}
  options(type,OP_TYPES,'Todas las operaciones');options(outcome,OP_STATES,'Todos los resultados');
  const filters=el('div',undefined,'ms-tech-checks');for(const [label,input] of [['Fecha (PY)',date],['Operación',type],['Resultado',outcome]]){const c=el('div',undefined,'ms-tech-check');c.append(el('small',label),input);filters.append(c);}
  let busyReports=false;
  async function loadReports(){
   if(!alive()||busyReports)return;busyReports=true;dirtyReports=false;refresh.disabled=true;list.replaceChildren();detail.replaceChildren();state.textContent='Consultando archivo…';
   try{const query=new URLSearchParams();if(date.value)query.set('date',date.value);if(type.value)query.set('type',type.value);if(outcome.value)query.set('outcome',outcome.value);const data=await root.PanaderiaAuth.api('/api/admin/technical-reports?'+query.toString());if(!alive())return;if(!Array.isArray(data?.reports))throw Error('Sin confirmación');
    for(const item of data.reports){if(/^[a-f0-9-]{36}$/i.test(item.id||''))reportRecord(list,item,true);}
    state.textContent=data.reports.length?data.reports.length+' informes'+(data.more?' · Hay más resultados; refiná los filtros.':''):'No hay informes registrados para estos filtros.';
   }catch(_){if(alive()){state.textContent='No se pudo consultar el archivo. Volvé a actualizar.';dirtyReports=true;}}finally{if(alive()){busyReports=false;refresh.disabled=false;const queued=refreshQueued;refreshQueued=false;if(queued&&currentPane==='history')queueMicrotask(()=>void loadReports());}}
  }
  const refresh=button(controls,'Actualizar archivo',()=>void loadReports(),true);
  let dirtyReports=true,refreshQueued=false;
  refreshReportLibrary=()=>{dirtyReports=true;if(currentPane==='history'){if(busyReports)refreshQueued=true;else void loadReports();}};
  onHistorySelected=()=>{if(dirtyReports&&!busyReports)void loadReports();};
  button(controls,'Limpiar filtros',()=>{if(busyReports)return;date.value='';type.value='';outcome.value='';void loadReports();});
  section.append(filters,controls,state,list,el('p','Hasta 50 informes por consulta. Usá los filtros para encontrar registros anteriores. Los documentos se descargan directamente.','ms-tech-note'));addSection('history',section);
 }

 if(owner){
  const section=el('section',undefined,'ms-tech-box'),actions=el('div',undefined,'ms-tech-actions'),state=el('p','Elegí un formato y creá el documento con datos actuales.','ms-tech-note'),results=el('div',undefined,'ms-tech-cases'),caseSection=el('section',undefined,'ms-tech-box'),caseActions=el('div',undefined,'ms-tech-actions'),caseState=el('p','Consultá las señales y expedientes registrados.','ms-tech-note'),caseResults=el('div',undefined,'ms-tech-cases'),cases=el('div',undefined,'ms-tech-cases');
  state.setAttribute('role','status');state.setAttribute('aria-live','polite');
  section.append(el('h2','Informes técnicos integrales y resolución de incidencias'),el('p','Creá uno de los ocho formatos con indicadores, interpretación, recomendaciones y fuentes. El detalle completo se incluye en el PDF, no en la pantalla.'));caseState.setAttribute('role','status');caseState.setAttribute('aria-live','polite');caseState.dataset.state='idle';caseSection.append(el('h2','Resolución de incidencias'),el('p','Detectá demoras, registrá hipótesis y verificá las correcciones. Las acciones de producción se autorizan por separado.'));
  const format=el('select');format.className='ms-tech-search';format.setAttribute('aria-label','Formato de informe');
  for(const key of ['executive','integral','incidents','maintenance','updates','security','recovery','weekly']){
   const o=el('option',OP_TYPES[key]);o.value=key;format.append(o);
  }
  format.value='integral';
  let reportBusy=false,caseBusy=false,loadedCases=false;
  function lockReport(value){reportBusy=value;for(const b of section.querySelectorAll('button,select,input'))b.disabled=value;}
  function lockCases(value){caseBusy=value;for(const b of caseSection.querySelectorAll('button,select,input'))b.disabled=value;}

  const fixBox=el('section',undefined,'ms-tech-box'),faults=el('div'),localState=el('p','', 'ms-tech-note'),fixActions=el('div',undefined,'ms-tech-actions');
  localState.setAttribute('role','status');
  fixBox.append(el('h2','Resolver errores y demoras'),faults,el('p','Las acciones se aplican solo en este navegador. Los eventos de las últimas 24 h incluyen otros dispositivos. No se repiten cobros ni se borran datos.','ms-tech-note'),fixActions,localState);
  addSection('incidents',fixBox);
  let repairing=false;
  function fixButton(kind,label,work){
   const action=button(fixActions,label,async()=>{
    if(repairing||!alive())return;
    repairing=true;const actor=root.PanaderiaAuth.user;
    for(const b of fixActions.querySelectorAll('button'))b.disabled=true;
    localState.textContent='Comprobando…';
    try{
     const result=await work();
     if(alive()&&actor===root.PanaderiaAuth.user)localState.textContent=result;
    }catch(e){if(alive())localState.textContent=e.message==='uninstalled'?'No hay una copia instalada de esta versión. Si el error se repite, requiere revisión del código.':'No se pudo verificar el resultado. La incidencia sigue abierta.';}
    finally{repairing=false;for(const b of fixActions.querySelectorAll('button'))b.disabled=false;}
   });
   action.dataset.repairKind=kind;
  }
  fixButton('application','Reparar archivos de la aplicación',async()=>{
   const r=await repairInstalledScripts(root);
   return 'Archivos comprobados: '+r.checked+' · Reparados y verificados: '+r.fixed+' · Sin recuperar: '+r.failed+'. '+(r.fixed?'Guardá tu trabajo y volvé a abrir el sistema para cargar los archivos. ':'')+(r.failed?'Revisá la conexión o la versión publicada.':r.fixed?'Comprobá la acción que fallaba.':'Archivos íntegros. Si el error persiste, hay que revisar el código.');
  });
  fixButton('performance','Reducir consultas por 30 min',async()=>{
   pacer().limit();return 'En este navegador, las consultas automáticas de datos y avisos tendrán un intervalo mínimo de 90 segundos durante 30 minutos. Las consultas manuales y los guardados no cambian.';
  });
  fixButton('performance','Restablecer frecuencia',async()=>{pacer().reset();return 'Frecuencia normal restablecida. Se mantiene la protección ante consultas lentas.';});
  fixButton('performance','Reintentar notificaciones y medir',async()=>{
   const start=performance.now(),r=await root.PanaderiaAuth.api('/api/notifications');
   if(!Array.isArray(r?.notifications))throw Error('invalid');
   const elapsed=Math.round(performance.now()-start);
   return 'Notificaciones · '+elapsed+' ms. '+(elapsed>=5000?'La demora continúa.':'La lectura respondió en menos de 5 segundos. Una sola prueba no confirma la resolución.');
  });
  fixButton('both','Verificar si se repite',async()=>{
   const since=lastCheck;
   const data=await root.PanaderiaAuth.api('/api/admin/technical-incidents');
   if(!data?.observations||!alive())throw Error('unknown');
   render(data);
   if(!since)return 'Primera lectura registrada. Volvé a verificar después de usar la función afectada.';
   const repeat=data.observations.items.some(x=>Date.parse(x.last)>since);
   return repeat?'Se registraron nuevas demoras o errores desde la consulta anterior.':'Sin nuevos eventos desde la consulta anterior. Confirmá que la función se usó correctamente antes de cerrar.';
  });
  const original=document.createComment('local-repairs');
  fixBox.before(original);
  mountFixes=(target,kind)=>{
   if(target){target.append(fixBox);onIncidentsSelected();}
   else original.after(fixBox);
   for(const action of fixActions.children){
    action.hidden=!!kind&&action.dataset.repairKind!=='both'&&action.dataset.repairKind!==kind;
   }
   fixBox.querySelector('h2').textContent=kind?'Eventos recientes y acciones locales':'Resolver errores y demoras';
  };
  let lastCheck=0;
  function showObservations(summary){
   faults.replaceChildren();
   if(!summary){faults.append(el('p','Sin datos verificados.'));return;}
   lastCheck=Date.parse(summary.at);
   const remaining=pacer().remaining();
   faults.append(el('p','Últimas 24 h · '+localDate(summary.at)+(remaining?' · Frecuencia reducida por '+Math.ceil(remaining/60000)+' min':'')));
   if(!summary.items.length)faults.append(el('p','Sin errores ni solicitudes de 5 segundos o más en esta ventana.'));
   for(const item of summary.items){
    const row=el('div',undefined,'ms-tech-check');
    row.append(el('strong',item.label+' · '+item.count),el('small','Última vez: '+localDate(item.last)+(item.ms?' · Máximo: '+item.ms+' ms':'')));
    faults.append(row);
   }
  }
  function render(data){
   showObservations(data.observations);
   cases.replaceChildren();const ids=new Set(data.incidents.map(i=>i.id)),states=data.states||{},catalog=data.actions||[];
   const detected=el('div',undefined,'ms-tech-box');detected.append(el('h2','Solicitudes lentas detectadas'),el('p','Últimas 24 horas, hasta 30 señales de 5 segundos o más. No constituyen una causa confirmada.','ms-tech-note'));
   const pending=data.signals.filter(s=>!ids.has(s.id));
   if(!pending.length){const empty=el('p','No hay nuevas señales en esta muestra.','ms-tech-note');empty.dataset.incidentEmpty='true';detected.append(empty);}
   for(const s of pending){const c=el('div',undefined,'ms-tech-check');c.append(el('strong',s.route||'Operación no identificada'),el('small',localDate(s.at)+' · '+display(s.duration,' ms')));button(c,'Registrar diagnóstico',()=>void step({action:'diagnose',id:s.id}),true);detected.append(c);}
   cases.append(detected);
   const failed=el('div',undefined,'ms-tech-box');failed.append(el('h2','Reparaciones sin resolver'),el('p','Informes fallidos archivados en los últimos siete días. Registrá un expediente vinculado para dar seguimiento. No representan una caída global.','ms-tech-note'));
   const pendingRepairs=(Array.isArray(data.repairSignals)?data.repairSignals:[]).filter(s=>!ids.has(s.id)&&Object.hasOwn(REPAIR_KINDS,s.kind));
   if(!pendingRepairs.length)failed.append(el('p','No hay reparaciones fallidas sin expediente en esta muestra.','ms-tech-note'));
   for(const s of pendingRepairs){const c=el('div',undefined,'ms-tech-check');c.append(el('strong',REPAIR_KINDS[s.kind].label),el('small',localDate(s.at)+' · '+s.id));button(c,'Abrir expediente de reparación',()=>void step({action:'diagnose-repair',id:s.id}),true);failed.append(c);}
   cases.append(failed);
   const tracked=el('div',undefined,'ms-tech-box');tracked.append(el('h2','Expedientes registrados'),el('p','El origen es una hipótesis. Aplicar una solución se registra como declaración, no como ejecución automática.','ms-tech-note'));
   if(!data.incidents.length)tracked.append(el('p','Todavía no hay expedientes.','ms-tech-note'));
   for(const i of data.incidents){
    const c=el('details',undefined,'ms-tech-case');c.append(el('summary',(i.source==='repair'?(REPAIR_KINDS[i.repairKind]?.label||'Reparación'):(i.route||'Operación no identificada'))+' · '+(i.source==='repair'&&i.state==='observed'?'Comprobación posterior correcta':(states[i.state]||'Sin verificar'))+' · Prioridad '+({low:'baja',medium:'media',high:'alta',critical:'crítica'}[i.priority]||'sin asignar')),el('p','Evento: '+localDate(i.eventAt)+' · '+(i.source==='repair'?'Informe de reparación':display(i.duration,' ms'))+' · '+i.id),el('p','Actualizado: '+localDate(i.updatedAt)+' · revisión '+i.revision,'ms-tech-note'));
    const compare=el('div',undefined,'ms-tech-checks');
    if(i.source==='repair'){for(const [label,value] of [['Antes',REPAIR_STATES[i.repairBefore?.after]||'Sin verificar'],['Después',REPAIR_STATES[i.repairAfter?.after]||'Sin verificar']]){const cell=el('div',undefined,'ms-tech-check');cell.append(el('small',label),el('strong',value));compare.append(cell);}if(i.repairAfter?.id)c.append(el('p','Informe posterior: '+i.repairAfter.id,'ms-tech-note'));}
    else for(const [title,m] of [['Antes (24 h)',i.baseline],['Después (máximo 24 h)',i.after]]){const item=el('div',undefined,'ms-tech-check');item.append(el('strong',title),el('small','Muestras: '+display(m?.samples)+' · p95: '+display(m?.p95,' ms')),el('small','Lentas: '+display(m?.slow)+' · errores: '+display(m?.errors)));compare.append(item);}
    c.append(compare);
    const selected=catalog.find(a=>a.id===i.cause);if(selected)c.append(el('p','Hipótesis: '+selected.label),el('p',selected.steps));
    const group=el('div',undefined,'ms-tech-actions');
    if(i.state!=='closed'){
     const priority=el('select');priority.className='ms-tech-search';priority.setAttribute('aria-label','Prioridad de la incidencia');for(const [value,label] of [['low','Baja'],['medium','Media'],['high','Alta'],['critical','Crítica']]){const option=el('option',label);option.value=value;priority.append(option);}priority.value=i.priority||'medium';c.append(priority);button(group,'Guardar prioridad',()=>void step({action:'priority',id:i.id,revision:i.revision,priority:priority.value}));
    }
    if(['diagnosed','planned','authorized','review'].includes(i.state)){
     const cause=el('select');cause.className='ms-tech-search';cause.setAttribute('aria-label','Hipótesis de causa');
     for(const a of catalog){const o=el('option',a.label);o.value=a.id;cause.append(o);}
     cause.value=i.cause||'unknown';c.append(cause);
     button(group,'Guardar propuesta',()=>void step({action:'plan',id:i.id,revision:i.revision,cause:cause.value}));
    }
    if(i.state==='planned')button(group,'Autorizar propuesta',()=>{if(confirm('¿Registrar autorización de esta propuesta? No ejecuta cambios ni reemplaza la prevalidación de despliegue.'))void step({action:'authorize',id:i.id,revision:i.revision,confirmed:true});},true);
    if(i.state==='authorized')button(group,'Registrar solución aplicada externamente',()=>{if(confirm('Confirmá solo si la solución fue autorizada, probada y aplicada por el responsable. MATTSYSTEM no ejecutará ningún cambio.'))void step({action:'declare',id:i.id,revision:i.revision,confirmed:true});});
    if(['declared','review','observed'].includes(i.state)&&i.appliedAt)button(group,i.source==='repair'?'Consultar comprobación posterior':'Verificar rendimiento posterior',()=>void step({action:'verify',id:i.id,revision:i.revision}),true);
    if(i.source==='repair'&&['declared','review'].includes(i.state)&&i.appliedAt)c.append(el('p','Volvé a ejecutar la misma comprobación en Reparación y archivá un resultado correcto antes de verificar este expediente.','ms-tech-note'));
    if(i.state==='observed'){c.append(el('p',i.source==='repair'?'Comprobación local posterior correcta; falta la prueba funcional.':'Sin recurrencia en la muestra posterior. Aún se requiere comprobación funcional.','ms-tech-note'));button(group,'Cerrar con prueba funcional confirmada',()=>{if(confirm('Confirmá que el responsable verificó la función en un entorno autorizado y que el resultado fue correcto.'))void step({action:'close',id:i.id,revision:i.revision,confirmed:true});});}
    if(i.state==='closed')c.append(el('p','Cierre registrado tras observación y declaración de prueba funcional.','ms-tech-note'));
    c.append(group);tracked.append(c);
   }
   cases.append(tracked);
  }
  async function loadCases(){const data=await root.PanaderiaAuth.api('/api/admin/technical-incidents');if(!alive())return;if(!Array.isArray(data?.signals)||!Array.isArray(data?.incidents)||!Array.isArray(data?.actions))throw Error('Sin confirmación');render(data);}
  async function step(input){
   if(caseBusy||!alive())return;lockCases(true);caseResults.replaceChildren();caseState.textContent='Guardando evidencia de la incidencia…';
   try{const data=await root.PanaderiaAuth.api('/api/admin/technical-incidents',{method:'POST',body:JSON.stringify(input)});if(!alive())return;if(data?.reportRecorded!==true||!data.report||data.incident?.id!==input.id)throw Error('Sin confirmación');operationReportCard(caseResults,data.report,true,caseState);caseState.textContent='Evidencia registrada. Descargá el PDF desde su ficha.';await loadCases();}
   catch(_){if(alive())caseState.textContent='No se pudo confirmar la operación o actualizar la lista. Consultá el archivo antes de repetirla.';}
   finally{if(alive())lockCases(false);}
  }
  button(actions,'Crear informe',async()=>{
   if(reportBusy||!alive())return;lockReport(true);results.replaceChildren();state.textContent='Recopilando información técnica…';
   try{const data=await root.PanaderiaAuth.api('/api/admin/technical-reports',{method:'POST',body:JSON.stringify({action:'generate',format:format.value})});if(!alive())return;if(data?.report?.type!==format.value)throw Error('Sin confirmación');operationReportCard(results,data.report,data.reportRecorded===true,state);state.textContent=data.reportRecorded===true?'Informe generado y archivado. Descargá el PDF desde su ficha.':'Informe disponible, pero el archivo no fue confirmado.';}
   catch(_){if(alive())state.textContent='No se pudo generar el informe. Revisá la disponibilidad.';}
   finally{if(alive())lockReport(false);}
  },true);
  async function refreshCases(){if(caseBusy||!alive())return;lockCases(true);caseState.dataset.state='loading';caseState.textContent='Consultando señales y expedientes…';try{await loadCases();if(alive()){loadedCases=true;caseState.dataset.state='ready';caseState.textContent='Consulta actualizada.';}}catch(_){if(alive()){caseState.dataset.state='error';caseState.textContent='No se pudo comprobar la lista. Reintentá la consulta.';}}finally{if(alive())lockCases(false);}}
  button(caseActions,'Consultar solicitudes lentas',()=>void refreshCases(),true);
  loadedRepairCases=()=>{loadedCases=false;};onIncidentsSelected=()=>{if(!loadedCases&&!caseBusy)void refreshCases();};
  button(actions,'Ver historial',()=>activatePane('history'));
  const selectBox=el('div',undefined,'ms-tech-check');selectBox.append(el('small','Formato de informe'),format);
  section.append(selectBox,actions,state,results,el('p','El formato semanal manual no modifica el envío automático configurado.','ms-tech-note'));addSection('reports',section);
  caseSection.append(caseActions,caseState,caseResults,cases,el('p','No se realizan reparaciones automáticas, restauraciones ni pruebas con datos reales.','ms-tech-note'));addSection('incidents',caseSection);
 }


 if(owner){
  // Owner-only, on-demand controls. All queries use the existing audited server allowlist.
  const focusedButtons=[];
  function workspace(key,title,description){const section=el('section',undefined,'ms-tech-box');section.append(el('h2',title),el('p',description));addSection(key,section);return section;}
  function shortcuts(section,items){const row=el('div',undefined,'ms-tech-actions');for(const [label,page] of items){const b=button(row,label,()=>{});b.dataset.adminGo=page;}section.append(row);}
  function go(section,label,key){const row=el('div',undefined,'ms-tech-actions');button(row,label,()=>activatePane(key));section.append(row);}
  function focusedCommand(key,title,description,commands){
   const section=workspace(key,title,description),controls=el('div',undefined,'ms-tech-actions'),state=el('p','Sin consulta en esta sesión.','ms-tech-note'),results=el('div',undefined,'ms-tech-cases');
   state.setAttribute('role','status');state.setAttribute('aria-live','polite');
   for(const [id,label] of commands){
    const b=button(controls,label,async()=>{
     if(focusedBusy||opsCommandBusy||!alive())return;
     focusedBusy=true;for(const item of focusedButtons)item.disabled=true;state.textContent='Consultando evidencia del servidor…';results.replaceChildren();
     try{
      const result=await root.PanaderiaAuth.api('/api/admin/technical-commands',{method:'POST',body:JSON.stringify({command:id})});
      if(!alive())return;if(result?.command!==id||!Array.isArray(result.groups))throw Error('Sin confirmación');
      for(const g of result.groups){const card=el('div',undefined,'ms-tech-case'),metrics=el('div',undefined,'ms-tech-checks');card.append(el('h3',g.title));for(const field of g.rows||[]){const cell=el('div',undefined,'ms-tech-check');cell.append(el('small',field.label),el('strong',display(field.value,field.unit?' '+field.unit:'')));metrics.append(cell);}card.append(metrics);results.append(card);}
      results.append(el('p',result.scope||'Consulta limitada.','ms-tech-note'));operationReportCard(results,result.report,result.reportRecorded===true,state);
      state.textContent=(result.outcome==='completed'?'Consulta completada':result.outcome==='review'?'Requiere revisión':'Resultado sin verificar')+' · '+localDate(result.capturedAt)+(result.historyRecorded===true?' · Evidencia archivada.':' · Archivo no confirmado.');
     }catch(_){if(alive())state.textContent='No se confirmó el resultado. Consultá el historial antes de repetir la comprobación.';}
     finally{focusedBusy=false;for(const item of focusedButtons)item.disabled=false;}
    },true);focusedButtons.push(b);
   }
   section.append(controls,state,results);return section;
  }
  const prevention=focusedCommand('status','Prevención y señales de riesgo','Evaluá telemetría y respaldos programados sin añadir consultas automáticas. Los avisos existentes no se modifican.',[['detectar-riesgos','Evaluar señales de riesgo']]);go(prevention,'Abrir incidencias','incidents');
  const repair=workspace('repair','Centro de reparación inteligente','Elegí el síntoma, ejecutá una comprobación segura y revisá su resultado. Los diagnósticos estándar conservan informes y alertas. Las acciones locales muestran el resultado en pantalla. No borra datos, no fuerza recargas, no repite escrituras y no modifica permisos.');
  const repairSelect=el('select');repairSelect.className='ms-tech-search';repairSelect.setAttribute('aria-label','Problema a resolver');
  for(const [key,def] of Object.entries(REPAIR_KINDS)){const option=el('option',def.label);option.value=key;repairSelect.append(option);}
  const repairHint=el('p',REPAIR_KINDS.connection.next,'ms-tech-note'),repairState=el('p','Sin reparación ejecutada.','ms-tech-status'),repairResult=el('div',undefined,'ms-tech-cases'),repairActions=el('div',undefined,'ms-tech-actions');
  repairState.setAttribute('role','status');repairState.setAttribute('aria-live','polite');
  repairSelect.addEventListener('change',()=>{repairHint.textContent=REPAIR_KINDS[repairSelect.value]?.next||'';});
  let repairBusy=false,pendingRepair=null;
  const repairIdentity=root.PanaderiaAuth?.user;
  const sameRepairSession=()=>alive()&&root.PanaderiaAuth?.user===repairIdentity&&!root.PanaderiaAuth?.selectedBusinessId;
  async function boundedFetch(path,options){const c=new AbortController(),timer=setTimeout(()=>c.abort(),6000);try{return await root.fetch(path,{...options,signal:c.signal,cache:'no-store',redirect:'error'});}finally{clearTimeout(timer);}}
  async function resourceCheck(){
   const checks=await Promise.all([['/app.bundle.html',/text\/html/i],['/technical-center.js',/javascript|ecmascript/i],['/manifest.webmanifest',/json|manifest/i],['/sw.js',/javascript|ecmascript/i]].map(async ([path,mime])=>{try{const res=await boundedFetch(path,{method:'HEAD',credentials:'omit'});return res.ok&&mime.test(res.headers.get('Content-Type')||'');}catch(_){return false;}}));
   return checks.every(Boolean)?'ok':'failed';
  }
  const repairEnv={
   current:sameRepairSession,online:()=>navigator.onLine,pause:()=>new Promise(resolve=>setTimeout(resolve,500)),
   readiness:async()=>{const c=new AbortController(),timer=setTimeout(()=>c.abort(),8000);try{const r=await probe(root.fetch.bind(root),c.signal);return r.state==='ready'?'ok':'failed';}finally{clearTimeout(timer);}},
   session:async()=>{const r=await boundedFetch('/api/auth/me',{method:'GET',credentials:'same-origin'});if([401,403].includes(r.status))return 'blocked';if(!r.ok)return 'failed';const v=await r.json();return v?.authenticated===true&&v.user?.id===repairIdentity?.id&&v.user?.isPlatformAdmin===true?'ok':'blocked';},
   resources:resourceCheck,
   update:async()=>{const reg=await navigator.serviceWorker?.getRegistration();if(!reg)return 'unknown';let timer;try{return await Promise.race([reg.update().then(()=> 'ok'),new Promise(resolve=>{timer=setTimeout(()=>resolve('unknown'),5000);})]);}finally{clearTimeout(timer);}}
  };
  function localRepairPdf(item){
   const title=REPAIR_KINDS[item.kind].label;
   const sections=[{title:'Identificación y alcance',rows:[['Sistema','MATTSYSTEM'],['Responsable',identity().name],['Fecha',localDate(item.at)],['Referencia',item.requestId],['Operación',title],['Origen','Observación local no certificada por servidor']]},{title:'Evidencia antes y después',rows:[['Antes',REPAIR_STATES[item.before]],['Después',REPAIR_STATES[item.after]],['Intentos',String(item.attempts)],['Resultado',repairRecommendation(item.kind,item.before,item.after)],['Archivo en servidor','No confirmado en esta copia']]},{title:'Próximos pasos',rows:[['Procedimiento',REPAIR_KINDS[item.kind].next],['Protección','No se modificaron datos ni credenciales. No se certifica recuperación funcional.']]}];
   downloadTechnicalFile(makePdf({id:item.requestId,title:'Informe de reparación local'},sections),'MATTSYSTEM-reparacion-local-'+item.requestId+'.pdf');
  }
  function renderRepair(item){
   repairResult.replaceChildren();const summary=el('div',undefined,'ms-tech-checks');
   for(const [label,value] of [['Antes',REPAIR_STATES[item.before]],['Después',REPAIR_STATES[item.after]],['Intentos',String(item.attempts)]]){const cell=el('div',undefined,'ms-tech-check');cell.append(el('small',label),el('strong',value));summary.append(cell);}
   repairResult.append(summary,el('p',repairRecommendation(item.kind,item.before,item.after)));
   const row=el('div',undefined,'ms-tech-actions');button(row,'Descargar evidencia local PDF',()=>{if(!sameRepairSession())return;try{localRepairPdf(item);}catch(_){repairState.textContent='No se pudo preparar el PDF local.';}});
   repairResult.append(row);
  }
  function setRepairBusy(v){repairBusy=v;runRepair.disabled=v;retryArchive.disabled=v||!pendingRepair;repairSelect.disabled=v;}
  async function archiveRepair(item){
   if(!sameRepairSession()||navigator.onLine===false){repairState.textContent='Resultado local. Sin conexión o sesión verificable: no se pudo enviar alerta ni archivar. Conservá el PDF.';return;}
   try{
    const result=await root.PanaderiaAuth.api('/api/admin/technical-repair',{method:'POST',body:JSON.stringify({requestId:item.requestId,kind:item.kind,before:item.before,after:item.after,attempts:item.attempts})});
    if(!sameRepairSession())return;
    if(result?.reportRecorded!==true||result.report?.reference!==item.requestId)throw Error('Sin confirmación');
    operationReportCard(repairResult,result.report,true,repairState);
    const emailText=({accepted:' Correo aceptado por el servicio; recepción sin verificar.',duplicate:' Correo agrupado con una alerta reciente.',compat_accepted:' Correo técnico genérico aceptado; consultá el expediente para ver el detalle. Recepción sin verificar.',compat_duplicate:' Aviso técnico genérico agrupado con una alerta reciente.',quota:' Cuota de correo alcanzada.',disabled:' Correo no disponible en este entorno.',not_repeated:' Correo no reenviado para evitar duplicados.',unconfirmed:' Correo sin confirmación.',busy:' Servicio de correo ocupado.'})[result.email]||'';
    if(item.after==='failed'){const follow=el('div',undefined,'ms-tech-actions');button(follow,'Abrir seguimiento en Incidencias',()=>{loadedRepairCases();activatePane('incidents');},true);repairResult.append(follow);}
    if(result.alert==='unconfirmed'){repairState.textContent='Informe archivado; alerta interna no confirmada. Podés reintentar sin duplicar el informe.'+emailText;return;}
    pendingRepair=null;
    repairState.textContent='Informe archivado. '+(result.alert==='registered'?'Alerta interna registrada; entrega push no certificada.':result.alert==='recent'?'Ya existe una alerta reciente para este problema.':'No corresponde una alerta automática; revisá las recomendaciones.')+emailText;
   }catch(_){if(sameRepairSession())repairState.textContent='No se confirmó el archivo ni la alerta. Conservá el PDF y reintentá solo el envío cuando vuelva la conexión.';}
  }
  const runRepair=button(repairActions,'Ejecutar reparación segura',async()=>{
   if(!REPAIR_KINDS[repairSelect.value]||repairBusy||busy||focusedBusy||opsCommandBusy||!sameRepairSession())return;
   if(pendingRepair&&!confirm('Hay evidencia sin confirmación de archivo o alerta. Descargá el PDF o confirmá que querés iniciar otro diagnóstico.'))return;
   const kind=repairSelect.value;if(!Object.hasOwn(REPAIR_KINDS,kind))return;setRepairBusy(true);repairResult.replaceChildren();repairState.textContent='Comprobando antes y después…';
   try{const result=await runSafeRepair(kind,repairEnv);if(!sameRepairSession())return;pendingRepair={kind,...result,requestId:newArchiveId(root.crypto),at:new Date().toISOString()};renderRepair(pendingRepair);await archiveRepair(pendingRepair);}
   catch(_){if(sameRepairSession())repairState.textContent='No se pudo ejecutar la comprobación. No se confirma una reparación.';}
   finally{if(sameRepairSession())setRepairBusy(false);}
  },true);
  const retryArchive=button(repairActions,'Reintentar solo archivo y alerta',async()=>{if(repairBusy||!pendingRepair||!sameRepairSession())return;setRepairBusy(true);try{renderRepair(pendingRepair);await archiveRepair(pendingRepair);}finally{if(sameRepairSession())setRepairBusy(false);}});
  retryArchive.disabled=true;
  repair.append(repairSelect,repairHint,repairActions,repairState,repairResult,el('p','Sincronización: la recuperación de conectividad no confirma el guardado de registros; se debe revisar la cola y el estado en el dispositivo del negocio. Sesión: comprobar identidad no crea ni renueva credenciales.','ms-tech-note'));
  const standard=el('div'),local=el('div'),quickFixes=el('div',undefined,'ms-tech-actions');
  standard.append(repairActions,repairState,repairResult,repair.lastElementChild);
  repair.append(standard,local);
  repairSelect.before(quickFixes);
  const localKinds={
   performance:['Rendimiento y solicitudes lentas','Medí las notificaciones, reducí temporalmente las consultas automáticas y volvé a medir. Para otras demoras, revisá las rutas en Intervenciones avanzadas.'],
   application:['Error de aplicación','Verificá los archivos instalados y recuperá las copias dañadas. Si los archivos están íntegros y el error se repite, abrí una incidencia para revisar el código.']
  };
  for(const [key,[label]] of Object.entries(localKinds)){
   const option=el('option',label);option.value=key;repairSelect.append(option);
   button(quickFixes,label,()=>{if(repairBusy||!sameRepairSession())return;repairSelect.value=key;syncFixes();});
  }
  syncFixes=()=>{
   const key=repairSelect.value,choice=localKinds[key];
   standard.hidden=!!choice;local.hidden=!choice;
   repairHint.textContent=choice?.[1]||REPAIR_KINDS[key]?.next||'';
   for(const b of quickFixes.children)b.setAttribute('aria-pressed',String(b.textContent===choice?.[0]));
   if(choice&&currentPane==='repair')mountFixes(local,key);
   else if(local.firstChild)mountFixes(null,null);
  };
  repairSelect.addEventListener('change',syncFixes);syncFixes();
  const repairMore=workspace('repair','Intervenciones avanzadas y emergencia','Si la acción local no basta, utilizá las herramientas autorizadas. Las correcciones de código y las recuperaciones de datos requieren pruebas aisladas.');
  go(repairMore,'Diagnosticar módulos y permisos','tests');go(repairMore,'Optimizar rendimiento · diagnosticar rutas','performance');go(repairMore,'Preparar corrección y autorización','incidents');go(repairMore,'Preparar una versión o reversión','recovery');
  shortcuts(repairMore,[['Modo de emergencia · mantenimiento','admin-maintenance'],['Revisar sesiones y seguridad','admin-security-overview']]);
  const repairLinks=el('div',undefined,'ms-tech-actions');link(repairLinks,'Abrir diagnóstico independiente','/diagnostico.html');repairMore.append(repairLinks,el('p','El modo de mantenimiento puede interrumpir el acceso de los clientes: no se activa automáticamente.','ms-tech-note'));
  const perf=focusedCommand('performance','Diagnóstico de rendimiento por operación','Métricas de 24 horas agrupadas por rutas autorizadas, sin parámetros privados. La latencia del navegador incluye red y servidor. La medición SQL es diferente: no se restan muestras distintas para atribuir causas.',[['diagnosticar-rutas','Identificar operaciones lentas'],['diagnosticar-rendimiento','Actualizar rendimiento (promedio y p95)'],['diagnosticar-errores','Clasificar errores de aplicación'],['comparar-rendimiento','Comparar últimas 48 horas']]);
  const perfActions=el('div',undefined,'ms-tech-actions');button(perfActions,'Medir conexión (3 intentos)',()=>{if(!busy&&alive()){activatePane('status');latency.click();}});perf.append(perfActions);
  const pacingStatus=el('p','', 'ms-tech-note');pacingStatus.setAttribute('role','status');
  const showPacing=()=>{const p=pacer().status();pacingStatus.textContent='En esta sesión: '+p.started+' lecturas automáticas · '+p.skippedBusy+' consultas simultáneas evitadas · '+p.skippedCooldown+' lecturas aplazadas · '+p.slow+' demoras ≥5 s · '+p.failed+' fallos detectados por el control. Espera actual: datos '+Math.ceil(p.dataWaitMs/1000)+' s, avisos '+Math.ceil(p.noticesWaitMs/1000)+' s.';};
  button(perfActions,'Consultar protección de consultas',showPacing);showPacing();perf.append(pacingStatus);go(perf,'Comparar antes y después por incidencia','incidents');go(perf,'Generar informe comparativo','reports');
  const database=focusedCommand('database','Control de Neon y PostgreSQL','Consultas agregadas de solo lectura, sin consultas privadas, credenciales ni identificadores de sesión. La visibilidad depende del rol de aplicación.',[['inspeccionar-neon','Inspeccionar conexiones, índices y almacenamiento'],['verificar-db','Verificar rol, contexto y migraciones']]);go(database,'Consultar recuperación','recovery');
  const infra=focusedCommand('infrastructure','Infraestructura y consumo','Identificá el commit y las operaciones costosas. Las cuotas de Fluid Active CPU, transferencia y Neon se consultan en las cuentas oficiales; no se deducen de la latencia.',[['consultar-version','Consultar versión ejecutada'],['diagnosticar-rutas','Consultar operaciones costosas']]);
  const providers=el('div',undefined,'ms-tech-actions');link(providers,'Abrir proyecto Vercel','https://vercel.com/mattaye2831-7602/mattsystem');link(providers,'Abrir consola de Neon','https://console.neon.tech/');infra.append(providers,el('p','Sin nuevos intervalos automáticos ni contratación de servicios. Las cuotas exactas del proveedor quedan sin verificar en esta pantalla.','ms-tech-note'));
  const tests=focusedCommand('tests','Pruebas de controles','Lecturas de disponibilidad, seguridad y respaldos. No equivalen a pruebas funcionales autenticadas con datos de prueba.',[['diagnosticar','Ejecutar diagnóstico general'],['verificar-seguridad','Comprobar controles de seguridad'],['verificar-respaldos','Comprobar evidencia de respaldos']]);
  const qa=el('div',undefined,'ms-tech-actions');link(qa,'Consultar pruebas aisladas en GitHub','https://github.com/matt7-stack/panaderia-andino/actions');tests.append(qa,el('p','Las pruebas funcionales de autenticación, permisos, licencias y movimientos corresponden a QA con datos sintéticos. No se ejecutan escrituras de prueba contra clientes reales.','ms-tech-note'));
  const recovery=focusedCommand('recovery','Continuidad y recuperación','Verificá copias y versión antes de una intervención. El checksum no demuestra restauración integral. Toda recuperación real requiere un entorno aislado y autorización.',[['verificar-respaldos','Verificar copias y cobertura'],['consultar-version','Verificar versión registrada']]);shortcuts(recovery,[['Administrar respaldos','admin-backups'],['Versiones y nube','admin-version-published']]);
  const team=workspace('team','Gestión del equipo técnico','Asigná tareas y solicitudes mediante Equipo de trabajo y conservá la referencia de la incidencia. Las consultas globales y las autorizaciones de cambios siguen reservadas al administrador principal.');
  shortcuts(team,[['Equipo de trabajo y tareas','admin-equipo'],['Integrantes','admin-equipo-integrantes'],['Permisos por módulo','admin-equipo-permisos'],['Autorizaciones','admin-equipo-autorizaciones'],['Historial del equipo','admin-equipo-historial']]);go(team,'Consultar expedientes y prioridades','incidents');
 }

 if(!publicOnly){const activity=el('section',undefined,'ms-tech-box');activity.append(el('h2','Actividad del diagnóstico'),el('p','Registro temporal de esta sesión, incluido en el PDF.','ms-tech-note'),historyView);addSection('history',activity);}
 if(typeof submitRequest==='function'&&!publicOnly){
  const ticket=el('section',undefined,'ms-tech-box'),input=el('textarea');ticket.append(el('h2','Solicitar intervención técnica'),el('p','Describí la operación, hora, duración, hipótesis, prueba en QA y solución propuesta sin contraseñas, claves ni datos de clientes. La solicitud queda pendiente de aprobación.'));input.className='ms-tech-search';input.rows=3;input.maxLength=1000;input.placeholder='Síntomas y apartado afectado';input.setAttribute('aria-label','Descripción de la incidencia');ticket.append(input);const buttons=el('div',undefined,'ms-tech-actions');
  const send=button(buttons,'Enviar solicitud al administrador',async()=>{if(busy||!alive())return;const message=input.value.trim();if(!message){status.textContent='Escribí una descripción de la incidencia.';return;}if(!confirm('¿Enviar la solicitud de intervención al administrador principal?'))return;busy=true;send.disabled=true;for(const b of runButtons)b.disabled=true;try{const result=await submitRequest(message);if(!alive())return;if(result?.request?.status!=='pending')throw Error('No confirmada');remember('Solicitar intervención','Solicitud pendiente de aprobación');input.value='';status.textContent='Solicitud registrada y pendiente de aprobación.';if(report)report={...report,history:history.slice()};showHistory();}catch(_){if(alive())status.textContent='No se pudo confirmar la solicitud. Revisá el historial antes de repetirla.';}finally{busy=false;send.disabled=false;for(const b of runButtons)b.disabled=false;}});ticket.append(buttons);addSection('incidents',ticket);
 }
 if(!publicOnly){
  const monitoring=el('section',undefined,'ms-tech-box');monitoring.append(el('h2','Monitoreo y alertas'),el('p','Sin contratar servicios de pago: usá un monitor externo de la web y las alertas internas diarias existentes.'));
  const cards=el('div',undefined,'ms-tech-checks');
  for(const [label,value] of [['Correo externo','Configuración y entrega sin verificar'],['Monitoreo recomendado','Web estática cada 5 minutos'],['Base de datos','Diagnóstico manual y comprobación diaria existente'],['Avisos internos','Respaldos, errores, rendimiento, bloqueos y vencimientos']]){const c=el('div',undefined,'ms-tech-check');c.append(el('small',label),el('strong',value));cards.append(c);}
  const buttons=el('div',undefined,'ms-tech-actions');link(buttons,'Configurar monitor gratuito','https://uptimerobot.com/quick-monitor-setup/');link(buttons,'Ver demostración sin datos reales','/demo.html');
  const url=el('input',undefined,'ms-tech-search');url.value='https://mattsystem.bbroot.com/diagnostico.html';url.readOnly=true;url.setAttribute('aria-label','URL del monitor web estático');
  button(buttons,'Copiar URL de monitoreo',async()=>{try{await navigator.clipboard.writeText(url.value);status.textContent='URL copiada.';}catch(_){url.focus();url.select();status.textContent='Copiá la dirección seleccionada.';}});
  monitoring.append(cards,el('p','Dirección HTTP recomendada (la consulta externa no ejecuta JavaScript ni abre la base):','ms-tech-note'),url,buttons,el('p','Confirmá tu correo en el proveedor para activar los avisos de caída y restablecimiento. No ingreses tarjetas ni contrates un plan. No monitorees /api/health/ready cada cinco minutos sin revisar la cuota de Neon: podría impedir su reposo. El estado del monitor externo no se consulta desde esta pantalla.','ms-tech-note'));
  addSection(owner?'infrastructure':'tools',monitoring);

  if(owner){
   const weekly=el('section',undefined,'ms-tech-box'),weeklyCards=el('div',undefined,'ms-tech-checks'),weeklyActions=el('div',undefined,'ms-tech-actions');
   const weeklyStatus=el('strong','Sin verificar'),weeklyNote=el('p','Consultando permiso de envío semanal…','ms-tech-note');
   weeklyStatus.setAttribute('role','status');weeklyNote.setAttribute('aria-live','polite');
   const statusCard=el('div',undefined,'ms-tech-check');statusCard.append(el('small','Permiso de envío'),weeklyStatus);weeklyCards.append(statusCard);
   for(const [label,value] of [['Programación acordada','Miércoles · 08:00 (Paraguay)'],['Destino','Correo oficial de MATTSYSTEM'],['Motor de informes','Tarea externa de ChatGPT']]){
    const c=el('div',undefined,'ms-tech-check');c.append(el('small',label),el('strong',value));weeklyCards.append(c);
   }
   let weeklyEnabled=null,weeklyBusy=false;
   function syncWeekly(){
    weeklyStatus.textContent=weeklyEnabled===true?'Habilitado':weeklyEnabled===false?'Desactivado':'Sin verificar';
    weeklyStatus.dataset.state=weeklyEnabled===true?'ok':'unknown';
    toggleWeekly.textContent=weeklyEnabled===true?'Desactivar informe semanal':weeklyEnabled===false?'Activar informe semanal':'Informe semanal';
    toggleWeekly.disabled=weeklyBusy||weeklyEnabled===null;
    refreshWeeklyBtn.disabled=weeklyBusy;
   }
   async function loadWeekly(next){
    if(!alive()||weeklyBusy)return;
    weeklyBusy=true;syncWeekly();
    weeklyNote.textContent=typeof next==='boolean'?'Guardando configuración…':'Consultando configuración…';
    try{
     const options=typeof next==='boolean'?{method:'PUT',body:JSON.stringify({enabled:next})}:{};
     const result=await root.PanaderiaAuth.api('/api/admin/weekly-technical-report',options);
     if(!alive())return;
     if(typeof result?.enabled!=='boolean'||(typeof next==='boolean'&&result.enabled!==next))throw Error('Sin confirmación');
     weeklyEnabled=result.enabled;
     weeklyNote.textContent=weeklyEnabled?'Envío autorizado. La ejecución y entrega dependen de la tarea externa.':'Informe semanal desactivado. La tarea externa consultará este permiso y omitirá el informe y el correo.';
     if(result.updatedAt)weeklyNote.textContent+=' · Último cambio: '+localDate(result.updatedAt);
    }catch(_){if(alive()){weeklyEnabled=null;weeklyNote.textContent='No se pudo confirmar la configuración. Actualizá el estado antes de intentar otro cambio.';}}
    finally{weeklyBusy=false;if(alive())syncWeekly();}
   }
   const toggleWeekly=button(weeklyActions,'Informe semanal',()=>{if(weeklyEnabled!==null)void loadWeekly(!weeklyEnabled);},true);
   const refreshWeeklyBtn=button(weeklyActions,'Actualizar estado',()=>void loadWeekly());
   weekly.append(el('h2','Informe técnico semanal'),el('p','Administrá el permiso de generación y envío del informe independiente. Este control no cambia la frecuencia de ChatGPT ni detiene las alertas inmediatas o los respaldos. Solo está disponible para el administrador principal.'),weeklyCards,weeklyActions,weeklyNote,el('p','La tarea externa permanece programada para comprobar el permiso. Su estado y la entrega del correo no se verifican desde esta pantalla.','ms-tech-note'));
   addSection('reports',weekly);syncWeekly();let weeklyLoaded=false;onReportsSelected=()=>{if(!weeklyLoaded){weeklyLoaded=true;void loadWeekly();}};
  }
  const archiveApi=owner?async(command,payload={})=>root.PanaderiaAuth.api('/api/admin/technical-history',command==='list'?{}:{method:'POST',body:JSON.stringify(payload)}):historyApi;
  if(typeof archiveApi==='function'){
   const archive=el('section',undefined,'ms-tech-box'),archiveStatus=el('p','Consultá los informes guardados.','ms-tech-note'),archiveList=el('div',undefined,'ms-tech-cases'),controls=el('div',undefined,'ms-tech-actions');
   archiveStatus.setAttribute('role','status');archive.append(el('h2','Historial técnico permanente'),el('p','Conserva observaciones de conexión y métricas obtenidas por el servidor al guardar. El PDF archivado se reconstruye con esa evidencia; no es una copia exacta del informe temporal. El historial no se borra al cerrar sesión.'),archiveStatus);
   let archiveBusy=false;
   async function refreshArchive(){if(!alive()||archiveBusy)return;archiveBusy=true;refresh.disabled=true;if(save)save.disabled=true;archiveStatus.textContent='Consultando historial…';try{const result=await archiveApi('list');if(!alive())return;if(!Array.isArray(result?.items))throw Error('No disponible');archiveList.replaceChildren();for(const item of result.items){const r=archivedReport(item),card=el('div',undefined,'ms-tech-check');card.append(el('strong',r.actor.name+' · '+r.actor.role),el('small',localDate(item.captured_at)+' · '+item.mode+' · '+String(item.environment)));button(card,'Descargar PDF archivado',()=>{if(!alive())return;try{downloadTechnicalFile(makePdf(r),'MATTSYSTEM-'+r.id+'.pdf');archiveStatus.textContent='Descarga solicitada. Revisá tus archivos.';}catch(_){archiveStatus.textContent='No se pudo preparar el PDF.';}});archiveList.append(card);}archiveStatus.textContent=result.items.length+' informe(s) guardados · últimos 100.';}catch(_){if(alive())archiveStatus.textContent='No se pudo consultar el historial. No se confirma que esté vacío.';}finally{archiveBusy=false;refresh.disabled=false;if(save)save.disabled=false;}}
   const refresh=button(controls,'Consultar historial',refreshArchive);
   const save=owner||canSave?button(controls,'Guardar diagnóstico en historial',async()=>{if(!alive()||busy||archiveBusy)return;if(!report||!archiveRequestId){archiveStatus.textContent='Ejecutá un diagnóstico antes de guardarlo.';return;}archiveBusy=true;refresh.disabled=save.disabled=true;try{const result=await archiveApi('save',{requestId:archiveRequestId,mode:report.mode,samples:report.samples.map(({httpStatus,elapsedMs,state,checks})=>({httpStatus,elapsedMs,state,checks}))});if(!alive())return;if(result?.ok!==true)throw Error('No confirmado');archiveStatus.textContent=result.duplicate?'Este diagnóstico ya estaba guardado.':'Diagnóstico archivado correctamente por el servidor.';}catch(_){if(alive())archiveStatus.textContent='No se confirmó el guardado. Podés reintentar sin duplicar el registro.';}finally{archiveBusy=false;refresh.disabled=save.disabled=false;}},true):null;
   archive.append(controls,archiveList);addSection('history',archive);
  }
 }
 const tools=el('section',undefined,'ms-tech-box'),links=el('div',undefined,'ms-tech-actions');tools.append(el('h2','Herramientas y accesos'));
 link(links,'Estado de Neon','https://neonstatus.com/');link(links,'Estado de Vercel','https://www.vercel-status.com/');
 if(!publicOnly)link(links,'Diagnóstico sin iniciar sesión','/diagnostico.html');
 if(owner){
   for(const [label,page] of [['Panel de salud','salud-sistema'],['Actividad y alertas','actividad'],['Respaldos','admin-backups'],['Seguridad','admin-security-overview'],['Mantenimiento','admin-maintenance'],['Versiones y nube','admin-version-published'],['MATT AI','admin-matt-ai'],['Soporte','admin-support']]){
    const b=button(links,label,()=>{});b.dataset.adminGo=page;
   }
 }else if(typeof onRequest==='function')button(links,'Ver solicitudes y tareas',onRequest);
 tools.append(links,el('p','Las operaciones privilegiadas se realizan desde sus controles autorizados. No se ejecuta SQL arbitrario, no se muestran secretos ni se modifica producción desde este diagnóstico.','ms-tech-note'));addSection(owner?'infrastructure':'tools',tools);
 const guides=el('section',undefined,'ms-tech-box');guides.append(el('h2','Guía de resolución de incidencias'),el('p','Buscá el caso y seguí los pasos en orden. No marques una incidencia como resuelta sin verificar el resultado.'));
 const search=el('input',undefined,'ms-tech-search');search.type='search';search.placeholder='Buscar: base de datos, licencia, respaldo…';search.setAttribute('aria-label','Buscar en la guía técnica');guides.append(search);
 const count=el('p','','ms-tech-note');count.setAttribute('role','status');guides.append(count);
 const cases=el('div',undefined,'ms-tech-cases');
 const normalize=v=>String(v).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
 const records=GUIDE.filter(c=>!publicOnly||['db','server','blank','login','sync','slow'].includes(c[0])).map(c=>{
  const d=el('details',undefined,'ms-tech-case');d.append(el('summary',c[1]+' · Prioridad '+c[3].toLowerCase()),el('p',c[2]));
  const list=el('ol');for(const step of c[4])list.append(el('li',step));d.append(list,el('strong','Cómo comprobar que se resolvió'),el('p',c[5]));cases.append(d);return {d,words:normalize(c.join(' '))};
 });
 function filter(){const q=normalize(search.value.trim());let visible=0;for(const r of records){r.d.hidden=!!q&&!r.words.includes(q);if(!r.d.hidden)visible++;}count.textContent=visible+' procedimientos disponibles';}
 search.addEventListener('input',filter);filter();guides.append(cases);addSection(owner?'manual':'incidents',guides);return panel;
}

let paceScope=null;
function pacer(){
 const user=root.PanaderiaAuth?.user,business=root.PanaderiaAuth?.selectedBusinessId||'';
 if(!paceScope||user!==paceScope.user||business!==paceScope.business)paceScope={user,business,clock:createReadPacer(()=>Date.now())};
 return paceScope.clock;
}
root.MattsystemTechnicalCenter=Object.freeze({create,poll:(...args)=>pacer().tick(...args)});
root.addEventListener('panaderia:logout',()=>{paceScope=null;});
document.getElementById('msHealthResolve')?.addEventListener('click',()=>{
 if(root.PanaderiaAuth?.user?.isPlatformAdmin!==true||document.body.classList.contains('admin-support-mode'))return;
 const link=document.getElementById('adminTechnicalNav');if(!link||link.hidden)return;
 link.click();
 document.querySelector('#msTechnicalMount [data-tech-tab="incidents"]')?.click();
});

function sync(){
 const pub=document.querySelector('[data-ms-public-diagnostics]');if(pub&&!pub.children.length)pub.append(create({publicOnly:true}));
 const mount=document.getElementById('msTechnicalMount');if(!mount)return;
 const allowed=root.PanaderiaAuth?.user?.isPlatformAdmin===true&&!document.body.classList.contains('admin-support-mode');
 if(!allowed){mount.replaceChildren();return;}
 if(document.getElementById('page-admin-tecnico')?.classList.contains('active')&&!mount.children.length)mount.append(create({owner:true}));
}
root.addEventListener('panaderia:logout',()=>document.getElementById('msTechnicalMount')?.replaceChildren());
 root.addEventListener('panaderia:authenticated',()=>{document.getElementById('msTechnicalMount')?.replaceChildren();sync();});
 root.addEventListener('panaderia:pagenavigate',sync);
 if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',sync,{once:true});else sync();
 Promise.resolve(root.PanaderiaAuthReady).then(sync).catch(()=>{});
})(typeof window==='undefined'?globalThis:window);
