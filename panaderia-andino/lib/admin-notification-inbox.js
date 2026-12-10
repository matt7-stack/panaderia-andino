'use strict';
const PAGE_SIZE=10;
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
function filters(params){
 const page=Number(params.get('page')||1),state=params.get('state')||'all',type=params.get('type')||'all',days=Number(params.get('days')||0),search=String(params.get('q')||'').trim().slice(0,100);
 if(!Number.isSafeInteger(page)||page<1||page>1000000||!['all','unread','read','archived'].includes(state)||!['all','technical','important','commercial','other'].includes(type)||![0,7,30,90].includes(days))throw Error('Filtros no válidos.');
 return {page,state,type,days,search};
}
async function list(sql,userId,f){
 const rows=await sql`
 WITH visible AS (
 SELECT n.id,n.type,n.title,n.message,n.read_at,n.archived_at,n.created_at,b.name AS business_name,
 (n.type='system_activity') AS technical,
 (n.type IN ('license_expiry','financial') OR (n.type='system_activity' AND (n.title ILIKE '%fall%' OR n.title ILIKE '%error%' OR n.title ILIKE '%revisar%' OR n.title ILIKE '%incomplet%' OR n.title ILIKE '%inválid%'))) AS important
 FROM app_notifications n LEFT JOIN businesses b ON b.id=n.business_id
 LEFT JOIN app_notification_preferences p ON p.user_id=n.user_id
 WHERE n.user_id=${userId}
 AND CASE WHEN n.type IN ('system_activity','admin_message','license_expiry','employee_offboarding') THEN COALESCE((p.preferences->>'system')::boolean,TRUE) WHEN n.type='financial' THEN COALESCE((p.preferences->>'financial')::boolean,TRUE) ELSE COALESCE((p.preferences->>'support')::boolean,TRUE) END
 ), stats AS (
 SELECT count(*) FILTER(WHERE archived_at IS NULL)::int AS active,count(*) FILTER(WHERE archived_at IS NULL AND read_at IS NULL)::int AS unread,count(*) FILTER(WHERE archived_at IS NULL AND important)::int AS important,count(*) FILTER(WHERE archived_at IS NOT NULL)::int AS archived FROM visible
 ), filtered AS (
 SELECT *,count(*) OVER(PARTITION BY type,title)::int AS repetitions FROM visible
 WHERE CASE WHEN ${f.state}='archived' THEN archived_at IS NOT NULL ELSE archived_at IS NULL END
 AND (${f.state} NOT IN ('unread','read') OR (${f.state}='unread' AND read_at IS NULL) OR (${f.state}='read' AND read_at IS NOT NULL))
 AND (${f.type}='all' OR (${f.type}='technical' AND technical) OR (${f.type}='important' AND important) OR (${f.type}='commercial' AND type IN ('admin_message','license_expiry','financial')) OR (${f.type}='other' AND NOT technical AND type NOT IN ('admin_message','license_expiry','financial')))
 AND (${f.days}::int=0 OR created_at>=now()-(${f.days}::int*interval '1 day'))
 AND (${f.search}='' OR strpos(lower(title||' '||message),lower(${f.search}))>0)
 ), total AS (SELECT count(*)::int AS n FROM filtered),
 paging AS (SELECT greatest(1,least(${f.page}::int,greatest(1,ceil(n/${PAGE_SIZE}::numeric)::int))) AS page,n FROM total),
 page_rows AS (SELECT * FROM filtered ORDER BY created_at DESC,id DESC LIMIT ${PAGE_SIZE} OFFSET (SELECT (page-1)*${PAGE_SIZE} FROM paging))
 SELECT paging.page,paging.n AS total,stats.*,COALESCE((SELECT jsonb_agg(to_jsonb(r) ORDER BY r.created_at DESC,r.id DESC) FROM page_rows r),'[]'::jsonb) AS notifications FROM paging CROSS JOIN stats`;
 const r=rows[0]||{};return {notifications:Array.isArray(r.notifications)?r.notifications:[],page:Number(r.page)||1,total:Number(r.total)||0,pageSize:PAGE_SIZE,counts:{active:Number(r.active)||0,unread:Number(r.unread)||0,important:Number(r.important)||0,archived:Number(r.archived)||0}};
}
async function change(sql,userId,input){
 const action=input?.action,id=String(input?.id||'');
 if(action==='read_all'){
  const rows=await sql`WITH changed AS (UPDATE app_notifications n SET read_at=now() WHERE n.user_id=${userId} AND n.archived_at IS NULL AND n.read_at IS NULL AND CASE WHEN n.type IN ('system_activity','admin_message','license_expiry','employee_offboarding') THEN COALESCE((SELECT (p.preferences->>'system')::boolean FROM app_notification_preferences p WHERE p.user_id=n.user_id),TRUE) WHEN n.type='financial' THEN COALESCE((SELECT (p.preferences->>'financial')::boolean FROM app_notification_preferences p WHERE p.user_id=n.user_id),TRUE) ELSE COALESCE((SELECT (p.preferences->>'support')::boolean FROM app_notification_preferences p WHERE p.user_id=n.user_id),TRUE) END RETURNING 1) SELECT count(*)::int AS changed FROM changed`;
  return {ok:true,changed:Number(rows[0]?.changed)||0};
 }
 if(!['read','archive','restore'].includes(action)||!UUID.test(id))return {error:'Acción o aviso inválido.',status:400};
 const rows=await sql`UPDATE app_notifications SET read_at=CASE WHEN ${action}='read' THEN COALESCE(read_at,now()) ELSE read_at END,archived_at=CASE WHEN ${action}='archive' THEN COALESCE(archived_at,now()) WHEN ${action}='restore' THEN NULL ELSE archived_at END WHERE user_id=${userId} AND id=${id}::uuid AND (${action}<>'archive' OR read_at IS NOT NULL) RETURNING id`;
 return rows.length?{ok:true,changed:1}:{error:'No se encontró el aviso o debe marcarse como leído antes de archivarlo.',status:404};
}
module.exports={PAGE_SIZE,filters,list,change};
