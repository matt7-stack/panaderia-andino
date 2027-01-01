/* MATTSYSTEM V1: client presentation only. Original navigation and permission gates remain authoritative. */
(()=> {
 'use strict';
 const $=(s,r=document)=>r.querySelector(s), $$=(s,r=document)=>Array.from(r.querySelectorAll(s));
 /* Installation action: works wherever the browser exposes an install prompt, with manual instructions otherwise. */
 let nativeInstallPrompt=null,installedHere=false,installBusy=false;
 const displayMode=window.matchMedia('(display-mode: standalone)');
 const installStyle=document.createElement('style');installStyle.textContent='[data-ms-install-app][hidden]{display:none!important}';document.head.append(installStyle);
 function installationRefresh(){const installed=installedHere||displayMode.matches||navigator.standalone===true;for(const b of $$('[data-ms-install-app]')){b.hidden=installed;b.disabled=installBusy;}}
 window.addEventListener('beforeinstallprompt',event=>{event.preventDefault();nativeInstallPrompt=event;installationRefresh();});
 window.addEventListener('appinstalled',()=>{installedHere=true;nativeInstallPrompt=null;installationRefresh();});
 displayMode.addEventListener?.('change',installationRefresh);
 function installHelp(){const ios=/iPad|iPhone|iPod/i.test(navigator.userAgent)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);window.alert(ios?'En Safari, tocá Compartir y Agregar a inicio. Activá Abrir como app web si aparece.':'Abrí MATTSYSTEM en Chrome o Edge. En el menú del navegador elegí Instalar aplicación o Agregar a la pantalla de inicio, si está disponible.');}
 async function requestInstall(){
  if(installBusy||installedHere||displayMode.matches||navigator.standalone===true)return;
  if(!nativeInstallPrompt){installHelp();return;}
  const p=nativeInstallPrompt;nativeInstallPrompt=null;installBusy=true;installationRefresh();
  try{await p.prompt();const choice=await p.userChoice;if(choice?.outcome==='accepted')installedHere=true;}catch(_){installHelp();}finally{installBusy=false;installationRefresh();}
 }
 function installControl(id,login=false){const el=document.createElement('button');el.type='button';el.id=id;el.dataset.msInstallApp='';el.className=login?'ms-login-install':'account-action';el.setAttribute('aria-label','Instalar MATTSYSTEM');el.title='Instalar MATTSYSTEM';if(!login){const i=document.createElement('i');i.className='bi bi-download';i.setAttribute('aria-hidden','true');el.append(i);}const label=document.createElement('span');label.textContent=login?'Instalar':'Instalar aplicación';el.append(label);el.addEventListener('click',requestInstall);return el;}
 /* Branded access screen only. The portal theme, authentication, and session handlers stay unchanged. */
 function polishAccess(){
  const gate=$('#authGate'),card=gate?.querySelector('.auth-card'),access=gate?.querySelector('#authContent');
  if(!card||!access||gate.dataset.msLoginLayout)return;
  gate.dataset.msLoginLayout='v1';
  // Both self-service registration and administrator invitations are supported.
  const firstStep=gate.querySelector('.ms-v1-steps li:first-child small');
  if(firstStep)firstStep.textContent='Registrá tu negocio o usá una invitación del administrador.';
  const commercialText=gate.querySelector('.auth-commercial-link a')?.firstChild;
  if(commercialText?.nodeType===Node.TEXT_NODE&&commercialText.nodeValue.trim()==='Conocer planes y licencias')commercialText.nodeValue='Conocer planes y suscripciones ';
  const loginStyle=document.createElement('style');loginStyle.id='ms-v1-login-reference';
  loginStyle.textContent=`
 html.auth-locked body.auth-locked #authGate#authGate[data-ms-login-layout]:not(.auth-gate-hidden){--login-bg:#0c1230;--login-panel:#101a40;--login-surface:#162047;--login-ink:#e3eaff;--login-muted:#aebcdc;--login-edge:#30447d;--login-accent:#79d2f7;--login-focus:#70caff;display:grid!important;grid-template-columns:minmax(0,47fr) minmax(0,53fr)!important;grid-template-rows:minmax(min-content,1fr)!important;place-items:stretch!important;padding:0!important;background:var(--login-bg)!important;height:100dvh!important;overflow-y:auto!important;overflow-x:hidden!important;scrollbar-gutter:auto!important}
 html.auth-locked body.auth-locked #authGate#authGate[data-ms-login-layout][data-ms-login-palette=light]:not(.auth-gate-hidden){--login-bg:#f5f7fd;--login-surface:#fff;--login-ink:#202843;--login-muted:#52617e;--login-edge:#bac7e2;--login-accent:#135d8c;--login-focus:#5443b3}
 html.auth-locked:has(#authGate[data-ms-login-layout]:not(.auth-gate-hidden)),html.auth-locked body:has(#authGate[data-ms-login-layout]:not(.auth-gate-hidden)){background:#0c1230!important}
 #authGate#authGate[data-ms-login-layout] .ms-v1-intro{background:var(--login-panel)!important;padding:clamp(28px,4vw,52px)!important;min-width:0}
 #authGate#authGate[data-ms-login-layout] .ms-v1-intro h2{font-size:clamp(30px,2.7vw,39px)!important;font-weight:750!important;line-height:1.16;margin:0 0 14px!important}
 #authGate#authGate[data-ms-login-layout] .ms-v1-intro>p{font-size:15px!important;line-height:1.6!important}
 #authGate#authGate[data-ms-login-layout] .ms-v1-features span{font-size:14px!important;min-height:44px;gap:10px}
 #authGate#authGate[data-ms-login-layout] .ms-v1-steps li{padding-block:13px}
 #authGate#authGate[data-ms-login-layout] .ms-v1-steps li::marker{content:''}
 #authGate#authGate[data-ms-login-layout] .ms-v1-steps strong{font-size:14px!important}
 #authGate#authGate[data-ms-login-layout] .ms-v1-steps small{font-size:13px!important}
 html.auth-locked body.auth-locked #authGate#authGate[data-ms-login-layout] .auth-card.auth-card{--access-bg:var(--login-bg);--access-text:var(--login-ink);--access-muted:var(--login-muted);--access-accent:var(--login-accent);--access-field:var(--login-surface);--access-soft:var(--login-surface);--access-border:var(--login-edge);--access-focus:var(--login-focus);display:grid!important;grid-template-columns:minmax(0,1fr);grid-template-rows:auto 1fr auto;align-items:start!important;align-content:stretch!important;justify-items:stretch!important;gap:20px!important;min-height:100%!important;max-width:none!important;width:100%!important;padding:28px clamp(28px,3.8vw,52px) 22px!important;background:var(--login-bg)!important;color:var(--login-ink)!important;box-shadow:none!important;border:0!important;border-radius:0!important;margin:0!important}
 #authGate#authGate[data-ms-login-layout] .auth-card>*{max-width:none!important;width:100%;margin:0!important}
 #authGate#authGate[data-ms-login-layout] .auth-card .ms-login-main{align-self:center;justify-self:center;max-width:400px!important;width:100%;min-width:0;padding-block:15px}
 #authGate#authGate[data-ms-login-layout] .ms-login-header{display:flex;align-items:center;justify-content:flex-end;gap:12px;min-width:0}
 #authGate#authGate[data-ms-login-layout] .auth-card .auth-brand{display:none!important}
 html.auth-locked body.auth-locked #authGate#authGate[data-ms-login-layout] .auth-card .mattsystem-appearance{justify-self:end;display:flex!important;align-items:center;gap:9px;background:transparent!important;border:0!important;padding:0!important;max-width:100%!important;width:max-content!important;color:var(--login-muted)!important}
 #authGate#authGate[data-ms-login-layout] .mattsystem-appearance select{background:var(--login-surface)!important;border:1px solid var(--login-edge)!important;color:var(--login-ink)!important;width:116px!important;max-width:100%!important;min-height:44px!important;font-size:14px!important;border-radius:10px!important;color-scheme:dark}
 #authGate[data-ms-login-palette=light] .mattsystem-appearance select{color-scheme:light}
 html.auth-locked body.auth-locked #authGate#authGate[data-ms-login-layout] .auth-card .auth-heading h1{color:var(--login-ink)!important;font-size:clamp(29px,3vw,36px)!important;font-weight:750!important;line-height:1.18;letter-spacing:-.5px;margin:8px 0 7px!important}
 html.auth-locked body.auth-locked #authGate#authGate[data-ms-login-layout] .auth-card .auth-heading>span{color:var(--login-accent)!important;font-size:12px!important;letter-spacing:1.5px}
 #authGate#authGate[data-ms-login-layout] .auth-heading>span::before{display:none!important;content:none!important}
 html.auth-locked body.auth-locked #authGate#authGate[data-ms-login-layout] .auth-card :is(.auth-heading p,.auth-footnote,.auth-commercial-link,.auth-legal-links){color:var(--login-muted)!important;font-size:14px!important;line-height:1.5}
 #authGate#authGate[data-ms-login-layout] .auth-heading p{margin:0 0 22px!important}
 html.auth-locked body.auth-locked #authGate#authGate[data-ms-login-layout] .auth-card .auth-form{display:grid!important;gap:7px!important}
 html.auth-locked body.auth-locked #authGate#authGate[data-ms-login-layout] .auth-card .auth-form label{color:var(--login-ink)!important;font-size:14px!important;font-weight:650!important;margin:5px 0 0!important}
 html.auth-locked body.auth-locked #authGate#authGate[data-ms-login-layout] .auth-card .auth-form input{background-color:var(--login-surface)!important;color:var(--login-ink)!important;border:1px solid var(--login-edge)!important;border-radius:12px!important;min-height:50px!important;font-size:16px!important;box-shadow:none!important;max-width:100%;width:100%;padding:12px 14px!important}
 html.auth-locked body.auth-locked #authGate#authGate[data-ms-login-layout] .auth-card .auth-form input::placeholder{color:var(--login-muted)!important;opacity:.88;font-size:14px!important}
 #authGate#authGate[data-ms-login-layout] .auth-form #authEmail{margin-bottom:5px}
 #authGate#authGate[data-ms-login-layout] .auth-password-field{position:relative;min-width:0}
 html.auth-locked body.auth-locked #authGate#authGate[data-ms-login-layout] .auth-card .auth-password-field input{padding-right:52px!important}
 html.auth-locked body.auth-locked #authGate#authGate[data-ms-login-layout] .auth-card :is(a,#loginForgotAccess,.auth-password-toggle,.auth-legal-links button){color:var(--login-accent)!important}
 #authGate#authGate[data-ms-login-layout] .auth-password-toggle{width:44px!important;height:44px!important;min-height:44px;background:transparent!important;border:0!important}
 #authGate#authGate[data-ms-login-layout] .ms-login-forgot{justify-self:stretch;text-align:right;margin:0!important}
 #authGate#authGate[data-ms-login-layout] #loginForgotAccess{padding:7px 0!important;min-height:44px;font-size:14px!important;white-space:normal;background:transparent!important;border:0!important;box-shadow:none!important}
 #authGate#authGate[data-ms-login-layout] #forgotAccessHelp:not([hidden]){text-align:left;padding:12px!important;border:1px solid var(--login-edge)!important;border-radius:10px;background:var(--login-surface)!important;color:var(--login-ink)!important;font-size:13px!important;line-height:1.55}
 #authGate#authGate[data-ms-login-layout] :is(.ms-login-caps,#forgotAccessHelp)[hidden]{display:none!important}
 #authGate#authGate[data-ms-login-layout] .ms-login-caps:not([hidden]){font-size:13px;line-height:1.3;color:#f4c86b;margin:0}
 #authGate[data-ms-login-palette=light] .ms-login-caps:not([hidden]){color:#79500b}
 #authGate#authGate[data-ms-login-layout] .auth-submit{min-height:52px!important;font-size:16px!important;border:0!important;border-radius:12px!important;margin-top:5px!important;justify-content:center!important}
 #authGate#authGate[data-ms-login-layout] .auth-submit:not(:disabled){background:linear-gradient(100deg,#3057e6,#087bab)!important;color:#fff!important}
 #authGate#authGate[data-ms-login-layout] .auth-support-actions{position:relative;display:grid!important;gap:0!important;margin:24px 0 0!important;padding-top:24px}
 #authGate#authGate[data-ms-login-layout] .auth-support-actions::before{content:'o';position:absolute;top:-8px;left:0;right:0;display:block;text-align:center;padding:0 11px;color:var(--login-muted);font-size:12px;background:linear-gradient(var(--login-edge),var(--login-edge)) left center/46% 1px no-repeat,linear-gradient(var(--login-edge),var(--login-edge)) right center/46% 1px no-repeat}
 html.auth-locked body.auth-locked #authGate#authGate[data-ms-login-layout] #loginActivateLicense{min-height:48px!important;display:grid!important;place-items:center!important;border:1px solid var(--login-edge)!important;color:var(--login-ink)!important;background:transparent!important;border-radius:12px!important;font-size:15px!important;font-weight:650!important}
 #authGate#authGate[data-ms-login-layout] .ms-login-main .auth-commercial-link{margin:12px 0 0!important;text-align:center;font-size:13px!important}
 #authGate#authGate[data-ms-login-layout] .ms-login-main .auth-footnote{margin:10px 0 0!important;text-align:center;font-size:12px!important}
 #authGate#authGate[data-ms-login-layout] .auth-legal-links{display:flex!important;justify-content:space-between!important;align-items:center;flex-wrap:wrap;gap:10px 14px!important;padding:0!important;border:0!important;font-size:12px!important}
 #authGate#authGate[data-ms-login-layout] .auth-legal-links .ms-login-copyright{font-size:12px;color:var(--login-muted);margin-right:auto}
 #authGate#authGate[data-ms-login-layout] .auth-legal-links :is(a,button){font-size:12px!important}
 #authGate#authGate[data-ms-login-layout] :is(input,button,select,a):focus-visible{outline:2px solid var(--login-focus)!important;outline-offset:2px}
 @media(max-width:840px){
  html.auth-locked body.auth-locked #authGate#authGate[data-ms-login-layout]:not(.auth-gate-hidden){grid-template-columns:minmax(0,1fr)!important;grid-template-rows:minmax(min-content,1fr)!important}
  #authGate#authGate[data-ms-login-layout] .ms-v1-intro{display:none!important}
  html.auth-locked body.auth-locked #authGate#authGate[data-ms-login-layout] .auth-card.auth-card{display:flex!important;flex-direction:column;align-items:center!important;justify-content:flex-start!important;gap:12px!important;padding:max(20px,env(safe-area-inset-top)) max(18px,env(safe-area-inset-right)) max(20px,env(safe-area-inset-bottom)) max(18px,env(safe-area-inset-left))!important}
  /* Mobile-specific brand remains available even if the browser scrolls to the email field. */
  html.auth-locked body.auth-locked #authGate#authGate[data-ms-login-layout] .ms-login-header.ms-login-header{position:sticky;top:0;z-index:3;display:flex!important;justify-content:space-between;align-items:center;gap:10px;max-width:400px!important;width:100%;padding:8px 0;background:var(--login-bg)}
  html.auth-locked body.auth-locked #authGate#authGate[data-ms-login-layout] .auth-card.auth-card .auth-brand.auth-brand{display:flex!important;flex:1 1 auto;min-width:0;max-width:none!important;width:auto!important;padding:0!important;margin:0!important;border:0!important;align-items:center;gap:9px!important}
  html.auth-locked body.auth-locked #authGate#authGate[data-ms-login-layout] .auth-brand .auth-brand-icon{display:grid!important;place-items:center;width:38px!important;height:38px!important;flex:0 0 38px!important;background:var(--login-surface)!important;border:1px solid var(--login-edge)!important;border-radius:10px!important}
  html.auth-locked body.auth-locked #authGate#authGate[data-ms-login-layout] .auth-brand img{display:block!important;max-width:100%;width:34px!important;height:34px!important;object-fit:contain}
  html.auth-locked body.auth-locked #authGate#authGate[data-ms-login-layout] .auth-brand strong{color:var(--login-ink)!important;font-size:15px!important;letter-spacing:.2px!important;line-height:1.15!important}
  html.auth-locked body.auth-locked #authGate#authGate[data-ms-login-layout] .auth-brand small{color:var(--login-muted)!important;font-size:9px!important;letter-spacing:.8px!important;line-height:1.2!important}
  html.auth-locked body.auth-locked #authGate#authGate[data-ms-login-layout] .auth-card .mattsystem-appearance{flex:0 0 auto;align-self:center;gap:5px!important}
  #authGate#authGate[data-ms-login-layout] .mattsystem-appearance span{position:absolute;clip-path:inset(50%);width:1px;height:1px;overflow:hidden;white-space:nowrap}
  #authGate#authGate[data-ms-login-layout] .mattsystem-appearance select{width:106px!important;min-height:44px!important;font-size:13px!important}
  #authGate#authGate[data-ms-login-layout] .ms-login-main{margin:0 auto!important;padding:4px 0!important}
  #authGate#authGate[data-ms-login-layout] .auth-heading p{margin-bottom:16px!important}
  #authGate#authGate[data-ms-login-layout] .auth-support-actions{margin-top:18px!important;padding-top:18px!important}
  #authGate#authGate[data-ms-login-layout] .auth-legal-links{margin-top:auto!important;justify-content:center!important;max-width:400px!important;gap:6px 12px!important}
  #authGate#authGate[data-ms-login-layout] .auth-legal-links .ms-login-copyright{flex:1 1 100%;text-align:center;margin:0!important}
  #authGate#authGate[data-ms-login-layout] .auth-legal-links :is(a,button){padding:6px 0!important;margin:0!important;min-height:0!important}
  #authGate#authGate[data-ms-login-layout] #loginForm :is(input,button){scroll-margin-top:75px}
 }

 /* MATTSYSTEM premium access palette — decorative layers only, no new assets or requests. */
 html.auth-locked body.auth-locked #authGate#authGate[data-ms-login-layout]:not(.auth-gate-hidden){
  --login-glass:#121b3cdb;--login-glass-border:#7980bd54;--login-gold:#e1b966;--login-field:#19254b;--login-glow:rgba(96,71,204,.33);--login-blue-glow:rgba(13,126,181,.23);--login-grid:rgba(131,154,224,.045);--login-shadow:rgba(3,7,27,.45)
 }
 html.auth-locked body.auth-locked #authGate#authGate[data-ms-login-layout][data-ms-login-palette=light]:not(.auth-gate-hidden){
  --login-glass:#ffffffd9;--login-glass-border:#b8c5e7;--login-gold:#875811;--login-field:#f7f9ff;--login-glow:rgba(112,83,218,.15);--login-blue-glow:rgba(62,148,208,.14);--login-grid:rgba(79,88,167,.055);--login-shadow:rgba(48,64,119,.13)
 }
 html.auth-locked body.auth-locked #authGate#authGate[data-ms-login-layout] .auth-card.auth-card{
  background-color:var(--login-bg)!important;
  background-image:radial-gradient(ellipse at 100% 0%,var(--login-glow) 0%,transparent 49%),radial-gradient(ellipse at 0% 87%,var(--login-blue-glow) 0%,transparent 56%),linear-gradient(130deg,transparent 0%,rgba(110,103,220,.05) 56%,transparent 100%),repeating-linear-gradient(135deg,transparent 0px,transparent 39px,var(--login-grid) 40px,var(--login-grid) 41px,transparent 42px,transparent 81px)!important;
  background-attachment:scroll!important
 }
 #authGate#authGate[data-ms-login-layout] .ms-v1-intro{
  position:relative;isolation:isolate;overflow:hidden;
  background-color:#101a40!important;
  background-image:radial-gradient(ellipse at 0% 0%,rgba(82,64,182,.32),transparent 55%),radial-gradient(ellipse at 95% 95%,rgba(17,119,158,.21),transparent 57%),repeating-linear-gradient(135deg,transparent 0px,transparent 47px,rgba(149,164,237,.04) 48px,transparent 49px,transparent 96px)!important;
  border-right:1px solid #56639570!important
 }
 #authGate#authGate[data-ms-login-layout] .ms-v1-intro::before{
  content:'';position:absolute;width:480px;height:480px;bottom:-310px;right:-220px;border:1px solid #c3ad7060;border-radius:50%;
  box-shadow:0 0 0 38px #8f96d210,0 0 0 82px #8f96d20c,0 0 0 130px #8f96d208;z-index:-1;pointer-events:none
 }
 #authGate#authGate[data-ms-login-layout] .ms-v1-intro header img{box-shadow:0 6px 24px rgba(4,10,37,.4),0 0 18px rgba(70,137,227,.16);border-color:#7583ce80!important}
 #authGate#authGate[data-ms-login-layout] .ms-v1-features span{background:linear-gradient(135deg,#25315ba1,#131e40bd)!important;border-color:#6271a449!important;box-shadow:0 2px 5px #070c201e}
 #authGate#authGate[data-ms-login-layout] .ms-v1-steps{background:linear-gradient(150deg,#26356085,#172341d6)!important;border-color:#7b83b55c!important;box-shadow:0 14px 32px rgba(5,13,43,.23)}
 #authGate#authGate[data-ms-login-layout] .auth-card .ms-login-main{
  position:relative;isolation:isolate;box-sizing:border-box;max-width:448px!important;
  border:1px solid var(--login-glass-border)!important;border-radius:22px!important;
  background:linear-gradient(145deg,var(--login-glass),var(--login-glass))!important;
  box-shadow:0 20px 48px var(--login-shadow),inset 0 1px rgba(196,198,255,.08)!important;padding:26px 24px 21px!important
 }
 #authGate#authGate[data-ms-login-layout] .auth-card .ms-login-main::before{
  content:'';position:absolute;top:0;left:24px;right:24px;height:2px;border-radius:0 0 8px 8px;background:linear-gradient(90deg,transparent,var(--login-gold) 50%,transparent);pointer-events:none
 }
 #authGate#authGate[data-ms-login-layout] .auth-card .ms-login-main::after{
  content:'';position:absolute;width:90px;height:90px;right:12px;top:11px;background:radial-gradient(circle,rgba(148,125,255,.13),transparent 70%);z-index:-1;pointer-events:none
 }
 html.auth-locked body.auth-locked #authGate#authGate[data-ms-login-layout] .auth-card .auth-heading>span{color:var(--login-gold)!important;letter-spacing:1.7px}
 html.auth-locked body.auth-locked #authGate#authGate[data-ms-login-layout] .auth-card .auth-form input{
  background-color:var(--login-field)!important;border-color:var(--login-glass-border)!important;box-shadow:inset 0 2px 4px rgba(3,10,34,.09)!important;
 }
 html.auth-locked body.auth-locked #authGate#authGate[data-ms-login-layout] .auth-card .auth-form input:focus{
  border-color:var(--login-accent)!important;box-shadow:0 0 0 3px rgba(104,121,219,.17)!important
 }
 #authGate#authGate[data-ms-login-layout] .auth-submit:not(:disabled){
  background:linear-gradient(105deg,#5142c3 0%,#3157d5 48%,#0873a4 100%)!important;
  border:1px solid rgba(168,180,255,.27)!important;box-shadow:0 8px 19px rgba(29,77,183,.35)!important
 }
 #authGate#authGate[data-ms-login-layout] .auth-submit:not(:disabled):hover{filter:brightness(1.08)}
 html.auth-locked body.auth-locked #authGate#authGate[data-ms-login-layout] #loginActivateLicense{
  background:linear-gradient(100deg,rgba(128,108,222,.10),transparent)!important;
  border-color:var(--login-glass-border)!important;text-decoration:none!important
 }
 #authGate#authGate[data-ms-login-layout] .auth-legal-links{color:var(--login-muted)!important}
 #authGate#authGate[data-ms-login-layout] .auth-brand-icon{box-shadow:0 6px 18px rgba(4,9,30,.24),inset 0 1px rgba(225,185,102,.15)}
 @media(max-width:840px){
  html.auth-locked body.auth-locked #authGate#authGate[data-ms-login-layout] .auth-card.auth-card{gap:14px!important;padding-inline:max(12px,env(safe-area-inset-left)) max(12px,env(safe-area-inset-right))!important}
  html.auth-locked body.auth-locked #authGate#authGate[data-ms-login-layout] .ms-login-header.ms-login-header{
   background:linear-gradient(100deg,var(--login-bg),var(--login-field))!important;box-sizing:border-box;border:1px solid var(--login-glass-border);border-radius:14px;padding:8px 10px!important;box-shadow:0 4px 16px var(--login-shadow)
  }
  #authGate#authGate[data-ms-login-layout] .auth-card .ms-login-main{padding:20px 16px 17px!important;border-radius:18px!important}
  #authGate#authGate[data-ms-login-layout] .auth-card .ms-login-main::before{left:20px;right:20px}
  #authGate#authGate[data-ms-login-layout] .ms-login-main .auth-commercial-link{margin-top:13px!important}
  #authGate#authGate[data-ms-login-layout] .auth-legal-links{padding-inline:7px!important}
 }
 @media(max-width:350px){
  #authGate#authGate[data-ms-login-layout] .auth-card .ms-login-main{padding-inline:13px!important}
  html.auth-locked body.auth-locked #authGate#authGate[data-ms-login-layout] .auth-brand strong{font-size:14px!important}
  html.auth-locked body.auth-locked #authGate#authGate[data-ms-login-layout] .auth-brand small{font-size:8px!important}
  #authGate#authGate[data-ms-login-layout] .mattsystem-appearance select{width:92px!important}
 }

 html.auth-locked body.auth-locked #authGate#authGate[data-ms-login-layout] .auth-card .mattsystem-appearance{margin:0!important}
 /* Compact, single-viewport sign-in. Overflow remains available for keyboards, zoom and expanded help. */
 html.auth-locked body.auth-locked #authGate#authGate[data-ms-login-layout]:not(.auth-gate-hidden){position:fixed!important;inset:0!important;width:100%!important;height:100dvh!important;overscroll-behavior-y:contain}
 #authGate#authGate[data-ms-login-layout] .ms-login-theme-toggle{display:grid!important;place-items:center;flex:none;width:44px;height:44px;min-height:44px;padding:0!important;margin:0!important;border-radius:12px;border:1px solid var(--login-glass-border)!important;background:var(--login-field)!important;color:var(--login-gold)!important;cursor:pointer;box-shadow:0 2px 8px var(--login-shadow)}
 #authGate#authGate[data-ms-login-layout] .ms-login-install{flex:none;min-height:44px;min-width:48px;max-width:78px;padding:0 6px!important;border:1px solid var(--login-glass-border);border-radius:10px;background:var(--login-field);color:var(--login-ink);font:650 12px/1.2 system-ui;cursor:pointer}
 #authGate#authGate[data-ms-login-layout] .ms-login-install[hidden],#accountMenuPanel [data-ms-install-app][hidden]{display:none!important}
 @media(max-width:840px){html.auth-locked body.auth-locked #authGate#authGate[data-ms-login-layout] .ms-login-header.ms-login-header{gap:4px!important}.ms-login-install{font-size:10px!important}}
 #authGate#authGate[data-ms-login-layout] .ms-login-theme-toggle svg{width:21px;height:21px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}
 @media(max-width:840px){
  html.auth-locked body.auth-locked #authGate#authGate[data-ms-login-layout]:has(#loginForm) .auth-card.auth-card{gap:8px!important;padding:max(8px,env(safe-area-inset-top)) max(12px,env(safe-area-inset-right)) max(8px,env(safe-area-inset-bottom)) max(12px,env(safe-area-inset-left))!important;justify-content:safe center!important}
  html.auth-locked body.auth-locked #authGate#authGate[data-ms-login-layout]:has(#loginForm) .ms-login-header.ms-login-header{flex:none;padding:4px 8px!important}
  #authGate#authGate[data-ms-login-layout]:has(#loginForm) .auth-card .ms-login-main{flex:none;padding:14px 16px 12px!important}
  html.auth-locked body.auth-locked #authGate#authGate[data-ms-login-layout]:has(#loginForm) .auth-card .auth-heading h1{font-size:27px!important;margin:4px 0 3px!important}
  #authGate#authGate[data-ms-login-layout]:has(#loginForm) .auth-heading p{margin:0 0 8px!important}
  html.auth-locked body.auth-locked #authGate#authGate[data-ms-login-layout]:has(#loginForm) .auth-card .auth-form{gap:3px!important}
  html.auth-locked body.auth-locked #authGate#authGate[data-ms-login-layout]:has(#loginForm) .auth-card .auth-form label{margin:2px 0 0!important}
  html.auth-locked body.auth-locked #authGate#authGate[data-ms-login-layout]:has(#loginForm) .auth-card .auth-form input{min-height:44px!important;padding-block:8px!important}
  #authGate#authGate[data-ms-login-layout] .auth-form #authEmail{margin-bottom:2px}
  #authGate#authGate[data-ms-login-layout] #loginForgotAccess{min-height:44px;padding:4px 0!important}
  #authGate#authGate[data-ms-login-layout] .auth-submit{min-height:46px!important;margin-top:0!important}
  #authGate#authGate[data-ms-login-layout] .auth-support-actions{margin-top:12px!important;padding-top:12px!important}
  html.auth-locked body.auth-locked #authGate#authGate[data-ms-login-layout] #loginActivateLicense{min-height:44px!important}
  #authGate#authGate[data-ms-login-layout] .ms-login-main .auth-commercial-link{margin:4px 0 0!important}
  #authGate#authGate[data-ms-login-layout] .ms-login-main .auth-commercial-link a{display:inline-flex;align-items:center;min-height:44px}
  #authGate#authGate[data-ms-login-layout] .ms-login-main .auth-footnote{margin:0!important}
  #authGate#authGate[data-ms-login-layout]:has(#loginForm) .auth-legal-links{flex:none;margin-top:0!important;gap:0 10px!important;justify-content:center!important;padding:0!important;line-height:1.2!important}
  #authGate#authGate[data-ms-login-layout] .auth-legal-links :is(a,button){padding:5px 0!important;min-height:28px!important}
 }
 @media(max-width:840px) and (max-height:720px){
  #authGate#authGate[data-ms-login-layout]:has(#loginForm) .auth-heading>span{display:none!important}
  #authGate#authGate[data-ms-login-layout]:has(#loginForm) .auth-heading p{display:none!important}
  #authGate#authGate[data-ms-login-layout]:has(#loginForm) .auth-card .ms-login-main{padding:11px 14px 8px!important}
  #authGate#authGate[data-ms-login-layout] .auth-support-actions{margin-top:6px!important;padding-top:0!important}
  #authGate#authGate[data-ms-login-layout] .auth-support-actions::before{display:none!important}
  #authGate#authGate[data-ms-login-layout]:has(#loginForm) .ms-login-main .auth-commercial-link{margin:0!important}
  #authGate#authGate[data-ms-login-layout]:has(#loginForm) .auth-legal-links :is(a,button){min-height:24px!important;padding:3px 0!important}
 }
 @media(max-width:840px) and (max-height:570px){
  html.auth-locked body.auth-locked #authGate#authGate[data-ms-login-layout]:has(#loginForm) .auth-card.auth-card{gap:4px!important;padding-block:max(5px,env(safe-area-inset-top)) max(5px,env(safe-area-inset-bottom))!important}
  #authGate#authGate[data-ms-login-layout] .auth-legal-links .ms-login-copyright{font-size:11px}
 }

 /* Explicit contrast tokens override any inherited workspace theme in the independent access palette. */
 html.auth-locked body.auth-locked #authGate#authGate[data-ms-login-layout][data-ms-login-palette=light] .auth-card.auth-card .auth-form.auth-form input{
  color:#202843!important;background:#f7f9ff!important;border:1px solid #a8b5d1!important;color-scheme:light!important;-webkit-text-fill-color:#202843!important
 }
 html.auth-locked body.auth-locked #authGate#authGate[data-ms-login-layout][data-ms-login-palette=light] .auth-card.auth-card .auth-form.auth-form input::placeholder{
  color:#52617e!important;opacity:1!important;-webkit-text-fill-color:#52617e!important
 }
 html.auth-locked body.auth-locked #authGate#authGate[data-ms-login-layout][data-ms-login-palette=light] .auth-card.auth-card :is(a,#loginForgotAccess,.auth-password-toggle,.auth-legal-links button){color:#174c77!important}
 html.auth-locked body.auth-locked #authGate#authGate[data-ms-login-layout][data-ms-login-palette=dark] .auth-card.auth-card .auth-form.auth-form input{
  color:#f0f4ff!important;background:#19254b!important;border-color:#6375a5!important;color-scheme:dark!important;-webkit-text-fill-color:#f0f4ff!important
 }
 html.auth-locked body.auth-locked #authGate#authGate[data-ms-login-layout][data-ms-login-palette=dark] .auth-card.auth-card .auth-form.auth-form input::placeholder{
  color:#bac7e4!important;opacity:1!important;-webkit-text-fill-color:#bac7e4!important
 }
 /* Browser autofill must remain legible in the independently selected login palette. */
 html.auth-locked body.auth-locked #authGate#authGate[data-ms-login-layout][data-ms-login-palette=light] .auth-card.auth-card .auth-form.auth-form input:-webkit-autofill{box-shadow:0 0 0 1000px #f7f9ff inset!important;-webkit-text-fill-color:#202843!important;caret-color:#202843!important}
 html.auth-locked body.auth-locked #authGate#authGate[data-ms-login-layout][data-ms-login-palette=dark] .auth-card.auth-card .auth-form.auth-form input:-webkit-autofill{box-shadow:0 0 0 1000px #19254b inset!important;-webkit-text-fill-color:#f0f4ff!important;caret-color:#f0f4ff!important}
 #authGate#authGate[data-ms-login-layout] .ms-subscription-actions{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}
 #authGate#authGate[data-ms-login-layout] .ms-subscription-actions a{display:flex!important;align-items:center;justify-content:center;text-align:center;min-height:44px!important;border:1px solid var(--login-edge);border-radius:10px;padding:6px 8px;font-size:13px!important;line-height:1.25;text-decoration:none!important;white-space:normal}
 #authGate#authGate[data-ms-login-layout] .ms-subscription-actions #msCreateBusiness{background:var(--login-surface);font-weight:750}

 /* Keep the language selector inside its own heading grid, never floating beside the form. */
 #authGate#authGate[data-ms-login-layout] #authContent{display:flow-root!important;width:100%!important;min-width:0!important;max-width:100%!important}
 #authGate#authGate[data-ms-login-layout] #authContent:has(#loginForm)>.auth-heading{display:grid!important;grid-template-columns:minmax(0,1fr) auto;column-gap:8px;align-items:center;width:100%;min-width:0}
 #authGate#authGate[data-ms-login-layout] .auth-heading>#msLoginLanguage{float:none!important;position:static!important;grid-column:2;grid-row:1/3;align-self:center;width:112px!important;max-width:100%!important;min-width:0!important;min-height:44px!important;font-size:14px!important}
 #authGate#authGate[data-ms-login-layout] .auth-heading>span{grid-column:1;grid-row:1;min-width:0}
 #authGate#authGate[data-ms-login-layout] .auth-heading>h1{grid-column:1;grid-row:2;min-width:0;overflow-wrap:break-word}
 #authGate#authGate[data-ms-login-layout] .auth-heading>p{grid-column:1/-1;grid-row:3}
 html.auth-locked body.auth-locked #authGate#authGate[data-ms-login-layout] .auth-card #loginForm.auth-form{clear:both!important;grid-template-columns:minmax(0,1fr)!important;width:100%!important;max-width:100%!important;min-width:0!important;justify-items:stretch!important}
 #authGate#authGate[data-ms-login-layout] #loginForm :is(.auth-password-field,#authEmail,#authPassword,#authLoginButton){box-sizing:border-box;width:100%!important;min-width:0!important;max-width:100%!important}
 @media(max-width:350px){
  #authGate#authGate[data-ms-login-layout] .auth-heading>#msLoginLanguage{width:92px!important;font-size:12px!important}
 }
 /* A short or zoomed screen and expanded help must never clip interactive content. */
 @media(max-height:500px){
  html.auth-locked body.auth-locked #authGate#authGate[data-ms-login-layout]:has(#loginForm) .auth-card.auth-card{justify-content:flex-start!important}
  html.auth-locked body.auth-locked #authGate#authGate[data-ms-login-layout] .ms-login-header.ms-login-header{position:relative!important}
 }
 `;
  document.head.append(loginStyle);
  const appearance=card.querySelector('[data-mattsystem-appearance]');let appearanceRow=appearance?.closest('.mattsystem-appearance');
  if(appearance&&appearanceRow){
   // Access preference is separate from the authenticated workspace. No credentials or session data are stored.
   const key='mattsystem_login_appearance_v1',allowed=['light','dark','auto'],media=window.matchMedia('(prefers-color-scheme: dark)');
   let preference='dark';try{const value=localStorage.getItem(key);if(allowed.includes(value))preference=value}catch(_){}
   const theme=document.createElement('button');theme.type='button';theme.className='ms-login-theme-toggle';theme.dataset.msLoginAppearance='';
   const moon='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20.9 13.4A9 9 0 0 1 10.6 3.1 9 9 0 1 0 20.9 13.4Z"/></svg>';
   const sun='<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M4.9 4.9l1.4 1.4m11.4 11.4 1.4 1.4m0-14.2-1.4 1.4M6.3 17.7l-1.4 1.4"/></svg>';
   const row=document.createElement('div');row.className='mattsystem-appearance';row.append(theme);appearanceRow.replaceWith(row);appearanceRow=row;
   const apply=()=>{const palette=preference==='auto'?(media.matches?'dark':'light'):preference;gate.dataset.msLoginPalette=palette;const dark=palette==='dark';theme.innerHTML=dark?sun:moon;const label=dark?'Cambiar a modo claro':'Cambiar a modo oscuro';theme.setAttribute('aria-label',label);theme.title=label;};
   theme.addEventListener('click',()=>{preference=gate.dataset.msLoginPalette==='dark'?'light':'dark';try{localStorage.setItem(key,preference)}catch(_){}apply()});
   media.addEventListener?.('change',()=>{if(preference==='auto')apply()});apply();
  }
  const wrapper=document.createElement('div');wrapper.className='ms-login-main';access.before(wrapper);
  const header=document.createElement('div');header.className='ms-login-header';wrapper.before(header);
  const brand=card.querySelector('.auth-brand');if(brand)header.append(brand);header.append(installControl('msLoginInstall',true));if(appearanceRow)header.append(appearanceRow);installationRefresh();
  wrapper.append(access);const commercial=card.querySelector('.auth-commercial-link'),footnote=card.querySelector('.auth-footnote');
  if(commercial)wrapper.append(commercial);if(footnote)wrapper.append(footnote);
  const legal=card.querySelector('.auth-legal-links');if(legal){const copy=document.createElement('span');copy.className='ms-login-copyright';copy.textContent='© 2026 MATTSYSTEM · V1';legal.prepend(copy)}
  function layoutForm(){
   const form=access.querySelector('#loginForm'),forgot=access.querySelector('#loginForgotAccess'),button=form?.querySelector('#authLoginButton'),password=form?.querySelector('#authPassword');
   if(!form||!forgot||!button||!password||form.dataset.msLoginPolished)return;
   form.dataset.msLoginPolished='true';const row=forgot.parentElement;row.classList.add('ms-login-forgot');button.before(row);
   const activation=form.querySelector('#loginActivateLicense')||access.querySelector('#loginActivateLicense');if(activation&&!access.querySelector('#msCreateBusiness')){const register=document.createElement('a');register.id='msCreateBusiness';register.href='/registro.html';register.textContent='Crear mi negocio';register.style.cssText='display:inline-flex;align-items:center;min-height:44px;color:var(--access-accent);font-size:12px;font-weight:700;text-decoration:none';activation.after(register);const manage=document.createElement('a');manage.id='msLoginSubscription';manage.href='/suscripcion.html';manage.textContent='Mi suscripción';manage.style.cssText=register.style.cssText;const actions=document.createElement('div');actions.className='ms-subscription-actions';activation.before(actions);actions.append(manage,register);activation.hidden=true;activation.style.setProperty('display','none','important');}
   const caps=document.createElement('p');caps.className='ms-login-caps';caps.hidden=true;caps.setAttribute('role','status');caps.textContent='⚠ Bloq Mayús activado';password.closest('.auth-password-field').after(caps);
   const check=event=>{caps.hidden=!event.getModifierState?.('CapsLock')};password.addEventListener('keydown',check);password.addEventListener('keyup',check);password.addEventListener('blur',()=>{caps.hidden=true});
  }
  layoutForm();new MutationObserver(layoutForm).observe(access,{childList:true,subtree:true});
 }
 polishAccess();
 const accountInstallPanel=$('#accountMenuPanel');if(accountInstallPanel&&!$('#msAccountInstall')){const control=installControl('msAccountInstall');const update=$('#msCheckUpdate',accountInstallPanel);if(update)update.before(control);else accountInstallPanel.append(control);installationRefresh();}
 const body=document.body, side=$('#sidebar'), nav=side?.querySelector('.nav-menu'), toggle=$('#menuToggle'), header=$('.topbar.account-topbar'), main=$('.main-content'), content=main?.querySelector('.page-content'), home=$('#page-dashboard'), backdrop=$('#sidebarBackdrop');
 if(!nav||!toggle||!header||!main||!content||!home||!backdrop||$('#msV1Dock'))return;
 const scope='html body[data-ms-client-session][data-ms-v1-shell][data-ms-v1-shell][data-ms-v1-shell]:not(.platform-admin):not(.auth-locked):not(.admin-support-mode)';
 const style=document.createElement('style');style.id='ms-v1-client-shell-style';style.textContent=`
 #menuToggle>.v1-icon{display:none}
 ${scope} #menuToggle>.v1-icon{display:block}
 ${scope} #menuToggle>i{display:none}
 ${scope} .v1-icon{flex:none;display:block}
 ${scope} #msV1DrawerNav .v1-icon{color:var(--v1-purple);width:18px;height:18px}
 ${scope} #msV1Dock button[aria-current=page] .v1-icon{color:var(--v1-gold)}
 #msHomeHero,#msHomePrimaryActions,#msHomeOverview,#msHomeChart,#msClientHomeActivity,#msHomeLaunch,#msHomeBack,#msV1Home,#msV1Bell,#msV1DrawerHeader,#msV1DrawerNav,#msV1DrawerFooter,#msV1Dock,#msV1Context,#msV1Attention{display:none}
 ${scope}{overflow:hidden!important;--v1-navy:#191b3a;--v1-gold:#e9c16a;--v1-paper:#fff;--v1-bg:#f4f5fa;--v1-ink:#23223e;--v1-muted:#66677e;--v1-line:#e3e4ed;--v1-purple:#5942af;--v1-soft:#efebff}
 ${scope.replace("html","html[data-mattsystem-theme=dark]")}{--v1-paper:#232641;--v1-bg:#14162b;--v1-ink:#f5f3ff;--v1-muted:#c3c2d9;--v1-line:#3b3d59;--v1-purple:#d0c3ff;--v1-soft:#383052}
 ${scope} .app-shell,${scope} .main-content{box-sizing:border-box;height:var(--ms-v1-height,100dvh)!important;min-height:0!important;max-height:var(--ms-v1-height,100dvh)!important;width:100%!important;max-width:100%!important;overflow:hidden!important;margin:0!important}
 ${scope} .main-content{display:flex!important;flex-direction:column!important;background:var(--v1-bg)!important}
 ${scope} .topbar.account-topbar{position:relative!important;inset:auto!important;flex:0 0 auto;display:flex!important;align-items:center!important;gap:8px!important;min-height:56px!important;height:auto!important;width:100%!important;box-sizing:border-box;padding:calc(6px + env(safe-area-inset-top)) max(12px,env(safe-area-inset-right)) 6px max(12px,env(safe-area-inset-left))!important;background:linear-gradient(110deg,#181a39,#36266a)!important;color:white!important;border:0!important;border-bottom:2px solid var(--v1-gold)!important;z-index:1005!important}
 ${scope} #menuToggle,${scope} #msV1Bell,${scope} #accountMenuToggle{display:flex!important;align-items:center;justify-content:center;flex:none;min-width:44px;min-height:44px;background:#ffffff14!important;color:white!important;border:1px solid #ffffff25!important;border-radius:10px!important;box-shadow:none!important}
 ${scope} #menuToggle i,${scope} #msV1Bell i{font-size:21px}
 ${scope} #msV1Home{display:flex;align-items:center;gap:8px;background:none;border:0;color:white;min-width:0;min-height:44px;padding:0;font:750 14px/1 system-ui;letter-spacing:.025em;cursor:pointer;white-space:nowrap}
 ${scope} #msV1Home img{width:35px;height:35px;border-radius:9px;flex:none}
 ${scope} #msV1Home span{overflow:hidden;text-overflow:ellipsis}
 ${scope} #msV1Home:disabled{opacity:.9;cursor:default}
 ${scope} #msV1Home:focus-visible{outline:2px solid var(--v1-gold);outline-offset:2px;border-radius:8px}
 ${scope} .topbar.account-topbar .breadcrumb-label{flex:1 1 auto!important;min-width:0!important;display:flex!important;justify-content:center;overflow:hidden;white-space:nowrap;color:#e1def4!important;font-size:12px!important}
 ${scope} #topbarCurrentDate,${scope} #c8Bell,${scope} #msOwnerToolbar,${scope} #msMobileShortcuts{display:none!important}
 ${scope} .topbar.account-topbar .topbar-actions{display:flex!important;align-items:center!important;gap:7px!important;flex:none;margin-left:auto!important;min-width:0!important}
 ${scope} #accountMenuToggle .avatar{background:#ffffff20!important;color:#fff!important}
 ${scope} #accountMenuToggle .avatar[data-v1-initials]:not(:has(img))::before{content:attr(data-v1-initials);font:750 12px/1 system-ui;color:#fff}
 ${scope} #accountMenuToggle .avatar[data-v1-initials]:not(:has(img))>i{display:none!important}
 /* The old fixed shortcut bar must never overlay the V1 dock. */
 ${scope} #msMobileShortcuts#msMobileShortcuts#msMobileShortcuts,${scope} .topbar #c8Bell#c8Bell{display:none!important}
 ${scope} #msV1Home{flex:1 1 auto;min-width:0}
 ${scope} #msV1Home span{color:white!important;display:block!important}
 ${scope} #msV1Bell:not([hidden]){margin-left:auto}
 ${scope} .topbar.account-topbar .breadcrumb-label{flex:0 1 auto!important}
 ${scope} #msV1Dock button span{white-space:normal;overflow:visible;text-overflow:clip;overflow-wrap:normal;font-size:11px;line-height:1.15}
 /* The existing dashboard period filter owns the original month input. Guard the compact header during initialization. */
 ${scope} .topbar.account-topbar .topbar-actions>#globalMonthPicker:not([hidden]):not(.d-none){display:none!important}
 ${scope} #accountMenuPanel{max-height:calc(var(--ms-v1-height,100dvh) - 76px)!important;overflow-y:auto!important;z-index:1010!important}
 ${scope} #msV1Bell{position:relative}
 ${scope} #msV1Bell[hidden]{display:none!important}
 ${scope} #msV1Bell span:not([hidden]){position:absolute;top:1px;right:1px;background:var(--v1-gold);color:#191b3a;border-radius:10px;padding:2px 4px;font:700 10px/1.1 system-ui}
 ${scope} .page-content{position:relative!important;flex:1 1 0!important;min-height:0!important;max-height:none!important;width:100%!important;max-width:1600px!important;overflow-y:auto!important;overflow-x:hidden!important;overscroll-behavior-y:contain;padding:16px max(16px,env(safe-area-inset-right)) 22px max(16px,env(safe-area-inset-left))!important;scroll-padding:18px 0 30px!important;margin:0 auto!important;background:var(--v1-bg)!important}
 ${scope} #msV1Dock:not([hidden]){display:flex!important;position:relative!important;flex:0 0 auto;justify-content:center;gap:4px;align-items:stretch;min-height:62px;background:var(--v1-navy);border-top:1px solid #454263;padding:5px max(5px,env(safe-area-inset-right)) calc(5px + env(safe-area-inset-bottom)) max(5px,env(safe-area-inset-left));z-index:1000}
 ${scope}[data-ms-v1-keyboard] #msV1Dock{display:none!important}
 ${scope} #msV1Dock button{position:relative;display:grid;align-content:center;justify-items:center;gap:4px;flex:1 1 0;max-width:150px;min-width:0;min-height:53px;padding:5px 2px;background:none;border:0;border-radius:9px;color:#dedcf0;font:650 11px/1.1 system-ui;text-align:center;cursor:pointer}
 ${scope} #msV1Dock i{font-size:20px;line-height:1}
 ${scope} #msV1Dock button span{max-width:100%;overflow:visible;text-overflow:clip;white-space:normal;overflow-wrap:anywhere}
 ${scope} #msV1Dock button[aria-current=page]{background:#5942af;color:white}
 ${scope} #msV1Dock button[aria-current=page] i{color:var(--v1-gold)}
 ${scope} #sidebar.sidebar,${scope}.c8-folded #sidebar.sidebar{display:flex!important;position:fixed!important;top:0!important;left:0!important;bottom:0!important;width:min(58vw,300px)!important;min-width:0!important;max-width:58vw!important;height:var(--ms-v1-height,100dvh)!important;min-height:0!important;max-height:none!important;box-sizing:border-box;flex-direction:column;gap:0!important;padding:0!important;background:var(--v1-paper)!important;color:var(--v1-ink)!important;border:0!important;box-shadow:6px 0 24px #10102b30!important;transform:translateX(-110%)!important;transition:transform .2s ease!important;visibility:hidden;pointer-events:none;z-index:1042!important;overflow:hidden!important}
 ${scope} #sidebar.sidebar.open,${scope}.c8-folded #sidebar.sidebar.open{transform:translateX(0)!important;visibility:visible;pointer-events:auto}
 ${scope} #sidebar.sidebar>.brand,${scope} #sidebar.sidebar>.sidebar-label,${scope} #sidebar.sidebar>.nav-menu,${scope} #sidebar.sidebar>.sidebar-bottom{display:none!important}
 ${scope} #sidebarBackdrop.show{display:block!important;position:fixed!important;inset:0!important;background:#10132b80!important;z-index:1041!important}
 ${scope} #msV1DrawerHeader{display:flex;align-items:center;flex:none;gap:8px;padding:calc(9px + env(safe-area-inset-top)) 12px 9px;border-bottom:1px solid var(--v1-line);background:var(--v1-paper);color:var(--v1-ink)}
 ${scope} #msV1DrawerHeader .v1-drawer-id{flex:1;min-width:0;display:grid;gap:3px}
 ${scope} #msV1DrawerHeader strong,${scope} #msV1DrawerHeader small{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
 ${scope} #msV1DrawerHeader small{color:var(--v1-muted);font-size:12px}
 ${scope} #msV1DrawerHeader button{color:var(--v1-ink);border:0;border-radius:9px;background:var(--v1-bg);min-width:40px!important;min-height:40px!important;padding:4px!important;margin:0!important;font-size:17px}
 ${scope} #msV1DrawerNav{display:block;flex:1 1 auto;min-height:0;padding:7px 8px 9px!important;overflow-y:auto;touch-action:pan-y pinch-zoom;overscroll-behavior:contain;scrollbar-width:thin;scrollbar-color:#c1b8e4 transparent;background:var(--v1-paper)!important;color:var(--v1-ink)!important}
 ${scope} #msV1DrawerNav section{margin:0 0 8px!important;padding:0!important}
 ${scope} #msV1DrawerNav h2{font:750 11px/1.25 system-ui;letter-spacing:.025em;text-transform:uppercase;color:var(--v1-muted);background:var(--v1-bg);border-left:3px solid var(--v1-gold);border-radius:6px;padding:5px 8px!important;margin:0 0 3px!important}
 ${scope} #msV1DrawerNav button{width:100%;display:flex;align-items:center;gap:9px!important;text-align:left;min-height:38px!important;min-block-size:38px!important;height:auto!important;border:0;background:var(--v1-paper)!important;color:var(--v1-ink)!important;padding:5px 8px!important;margin:0!important;border-radius:8px;font:600 15px/1.25 system-ui!important;cursor:pointer}
 ${scope} #msV1DrawerNav button i{font-size:16px;color:var(--v1-purple);width:18px;text-align:center}
 ${scope} #msV1DrawerNav button[aria-current=page]{background:var(--v1-soft)!important;color:var(--v1-purple)!important;font-weight:750!important}
 ${scope} #msV1DrawerNav button:hover{background:var(--v1-soft)!important}
 ${scope} #msV1DrawerNav button:focus-visible, ${scope} #msV1DrawerHeader button:focus-visible{outline:2px solid var(--v1-purple);outline-offset:-2px}
 ${scope} #msV1DrawerNav button .v1-icon{flex-shrink:0}
 ${scope} #msV1DrawerNav button span:not(.v1-nav-count){min-width:0;overflow-wrap:anywhere}
 ${scope} :is(#msV1Dock,#msV1DrawerNav,#msV1Home,#msV1Bell,#msV1DrawerHeader) button:focus-visible,${scope} #msV1Home:focus-visible{outline:2px solid var(--v1-gold);outline-offset:-2px}
 ${scope} #msV1DrawerHeader .v1-drawer-avatar{display:grid;place-items:center;width:34px;height:34px;flex:none;border-radius:9px;background:var(--v1-soft);color:var(--v1-purple);font:750 16px/1 system-ui}
 ${scope} #msV1DrawerHeader strong{font-size:15px;line-height:1.2}
 ${scope} #msV1DrawerNav button .v1-nav-count{margin-left:auto;flex:none;background:var(--v1-gold);color:#342614;border-radius:7px;padding:3px 6px;font:700 11px/1.2 system-ui}
 ${scope} #msV1DrawerFooter{display:grid;flex:0 0 auto;gap:4px;padding:5px 9px calc(5px + env(safe-area-inset-bottom));border-top:1px solid var(--v1-line);background:var(--v1-paper);color:var(--v1-ink)}
 ${scope} #msV1DrawerFooter .v1-interface{display:grid;gap:4px}
 ${scope} #msV1DrawerFooter .v1-interface[hidden]{display:none!important}
 ${scope} #msV1DrawerFooter .v1-interface-label{font:750 13px/1.25 system-ui}
 ${scope} #msV1DrawerFooter .v1-versions{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:5px}
 ${scope} #msV1DrawerFooter button{min-height:34px!important;min-block-size:34px!important;height:auto!important;border:0;border-radius:7px;background:var(--v1-bg);color:var(--v1-purple);font:700 12px/1.2 system-ui!important;padding:4px!important;margin:0!important;cursor:pointer}
 ${scope} #msV1DrawerFooter button[aria-pressed=true]{background:#5942af;color:white}
 ${scope} #msV1DrawerFooter button:disabled{opacity:.62;cursor:default}
 ${scope} #msV1DrawerFooter .v1-drawer-end{display:flex;align-items:center;justify-content:space-between;gap:8px;border-top:1px solid var(--v1-line);padding-top:4px}
 ${scope} #msV1DrawerFooter .v1-drawer-end button{min-width:74px;color:var(--v1-ink);display:flex;align-items:center;justify-content:center;gap:6px}
 ${scope} #msV1DrawerFooter small{color:var(--v1-muted);font:700 10px/1.2 system-ui}
 ${scope} #msV1DrawerFooter button:focus-visible{outline:2px solid #a37926;outline-offset:2px}
 @media(max-height:520px){${scope} #msV1DrawerFooter{padding-top:3px;gap:3px}${scope} #msV1DrawerFooter .v1-drawer-end{padding-top:3px}}
 ${scope} #page-dashboard.active{display:flex!important;flex-direction:column;gap:12px}
 ${scope} #page-dashboard.active>.page-heading{order:-30;background:none!important;box-shadow:none!important;border:0!important;border-radius:0!important;padding:4px 0!important;margin:0!important;min-height:0!important}
 ${scope} #page-dashboard.active>.page-heading:before{display:none!important}
 ${scope} #page-dashboard.active>.page-heading .eyebrow,${scope} #page-dashboard.active>.page-heading .heading-icon{display:none!important}
 ${scope} #page-dashboard.active>.page-heading h1{font-size:clamp(21px,4vw,29px)!important;color:var(--v1-ink)!important;margin:0!important}
 ${scope} #page-dashboard.active>.page-heading .page-subtitle{font-size:12px!important;line-height:1.35!important;max-width:70ch}
 ${scope} #readinessBusinessIdentity:not([hidden]){order:-40;margin:0!important;padding:10px 12px!important;background:var(--v1-paper)!important;border:1px solid var(--v1-line)!important;box-shadow:none!important;border-radius:12px!important}
 ${scope} #readinessBusinessIdentity #readinessBusinessTitle{font-size:16px!important}
 ${scope} #msV1Context:not([hidden]){display:flex;order:-39;align-items:center;gap:8px;margin:0;padding:9px 11px;background:var(--v1-soft);color:var(--v1-ink);border-radius:9px;font:600 12px/1.3 system-ui}
 ${scope} #msV1Attention:not([hidden]){display:flex;order:-38;align-items:center;gap:9px;border:1px solid #c09239;background:var(--v1-paper);color:var(--v1-ink);border-radius:12px;padding:10px 12px;min-height:46px;text-align:left;font:650 13px/1.3 system-ui}
 ${scope} #msV1Attention i{color:#b88329}
 ${scope} #msV1Attention span:last-child{margin-left:auto;color:var(--v1-purple)}
 ${scope} #msSatisfactionClient:not([hidden]){order:-37}
 ${scope} #readinessOnboarding:not([hidden]){order:-36}
 ${scope} #msClientDaily:not([hidden]){order:-35}
 ${scope} #msEasyToday:not([hidden]){order:-24}
 ${scope} #msClientPeriodFilter:not([hidden]){order:-23}
 ${scope} #page-dashboard.active>.summary-grid{order:-22;gap:10px!important;margin:0!important}
 ${scope} #page-dashboard.active :is(.panel,.summary-card){border-radius:13px!important;border:1px solid var(--v1-line)!important;background:var(--v1-paper)!important;box-shadow:0 2px 8px #24234d08!important}
 ${scope} #page-dashboard.active>.panel{margin-block:0!important}
 ${scope} #page-dashboard.active .summary-card{padding:12px!important;min-width:0!important}
 ${scope} #page-dashboard.active .summary-tag{display:none!important}
 ${scope} #page-dashboard.active .summary-card h2{font-size:clamp(17px,4.7vw,26px)!important;overflow-wrap:anywhere}
 ${scope} #page-dashboard.active .summary-label{font-size:12px!important}
 ${scope} #page-dashboard.active .ms-daily-head h3{font-size:16px!important}
 ${scope} #page-dashboard.active #msExperienceDailyDescription{font-size:12px!important;margin-bottom:8px!important}
 /* Level changes affect presentation, never the menu authorization set. */
 ${scope} #page-dashboard #msClientDailyActions.ms-daily-grid{display:grid!important;gap:7px!important;grid-template-columns:repeat(2,minmax(0,1fr))!important}
 ${scope} #page-dashboard #msClientDaily .ms-daily-head{gap:8px!important;margin-bottom:8px!important}
 ${scope} #page-dashboard #msClientDaily #msExperienceDailyDescription{display:none!important}
 ${scope} #page-dashboard #msClientDailyActions .ms-daily-action:not([hidden]){padding:8px 9px!important;min-height:52px!important;gap:8px!important;align-items:center!important;border-radius:9px!important;background:var(--v1-bg)!important;border:1px solid var(--v1-line)!important}
 ${scope} #page-dashboard #msClientDailyActions .ms-daily-action>svg{color:var(--v1-purple);background:var(--v1-soft);border-radius:7px;padding:6px;width:30px;height:30px;box-sizing:border-box;flex:none}
 ${scope} #page-dashboard #msClientDailyActions .ms-daily-action>i{width:30px!important;height:30px!important;flex:0 0 30px!important;font-size:16px!important;background:var(--v1-soft)!important;color:var(--v1-purple)!important}
 ${scope} #page-dashboard #msClientDailyActions .ms-daily-action strong{font-size:13px!important;color:var(--v1-ink)!important;line-height:1.3!important}
 ${scope} #page-dashboard #msClientDailyActions .ms-daily-action small{display:none!important}
 ${scope} #page-dashboard #msClientDailyActions .ms-daily-action::after{display:none!important}
 ${scope}[data-ms-experience="complete"] #page-dashboard #msClientDailyActions.ms-daily-grid{grid-template-columns:repeat(2,minmax(0,1fr))!important}
 ${scope}[data-ms-experience="complete"] #page-dashboard #msClientDailyActions .ms-daily-action:not([hidden]){min-height:58px!important}
 ${scope}[data-ms-experience="complete"] #page-dashboard #msClientDailyActions .ms-daily-action small{display:block!important;color:var(--v1-muted)!important;font-size:12px!important}
 ${scope}[data-ms-experience="simple"] #page-dashboard #msClientDailyActions .ms-daily-action:not(:first-child){display:none!important}
 ${scope}[data-ms-experience="simple"] #page-dashboard #msClientDailyActions .ms-daily-action:first-child{background:#5942af!important;color:white!important;min-height:48px!important}
 ${scope}[data-ms-experience="simple"] #page-dashboard #msClientDailyActions .ms-daily-action:first-child strong{color:white!important}
 ${scope}[data-ms-experience="simple"] #page-dashboard #msClientDailyActions.ms-daily-grid{grid-template-columns:minmax(0,1fr)!important}
 ${scope} #msV1Context{justify-content:space-between}
 ${scope} #msV1Context .v1-context-version{margin-left:auto;white-space:nowrap;color:var(--v1-purple);font-weight:750}
 ${scope} #msV1DrawerFooter .v1-version-hint{font-size:11px;line-height:1.35;color:var(--v1-muted);margin:0}
 ${scope} #page-dashboard.active{gap:8px!important}
 ${scope} #page-dashboard:has(#msV1Context:not([hidden])) #msDashboardExperienceLabel{display:none!important}
 ${scope} #page-dashboard.active>.page-heading .page-subtitle{color:var(--v1-muted)!important}
 ${scope} #page-dashboard.active>.page-heading .ms-home-labels:has(#msClientPlanLabel[hidden]){display:none!important}
 ${scope} #page-dashboard.active>.page-heading h1{font-size:19px!important;line-height:1.25!important}
 ${scope} #page-dashboard.active>.page-heading .btn.btn-bakery:not([hidden]){min-height:44px!important;padding:7px 12px!important;background:#5942af!important;color:#fff!important}
 ${scope} .page-content .ms-experience-details:not(.ms-experience-expanded)>summary{padding:9px 11px!important;min-height:44px!important;border:1px solid var(--v1-line)!important;border-radius:9px!important;color:var(--v1-ink)!important;background:var(--v1-paper)!important;font-size:13px!important}
 ${scope} .page-content .ms-experience-details.ms-experience-expanded>summary{display:none!important}
 ${scope} #page-dashboard>.ms-experience-details{margin:0!important}
 
 ${scope} #readinessBusinessIdentity:not([hidden]){margin:0!important}
 ${scope} #page-dashboard #msClientDaily{margin:0!important}
 ${scope} #page-dashboard #msClientDailyHelp{min-height:40px!important;padding:6px 10px!important}
 ${scope} #page-dashboard #readinessBusinessTitle{font-size:17px!important}
 ${scope} #page-dashboard #readinessBusinessIdentity .d-flex{gap:9px!important}
 ${scope} #page-dashboard #readinessBusinessIdentity .ms-store-icon{width:38px!important;height:38px!important}
 ${scope} .page-content .panel :is(.panel-heading,.section-heading){margin-bottom:8px!important}
 ${scope} .page-content .panel :is(h2,h3){overflow-wrap:anywhere}
 ${scope} .page-content .form-label{font-size:13px!important;line-height:1.35!important;margin-bottom:5px!important}
 ${scope} .page-content .row.g-3{row-gap:10px!important}
 ${scope} .page-content .btn:not(.btn-icon){white-space:normal!important}
 ${scope} .page-content #erpRequestModuleButton{background:var(--v1-paper)!important;color:var(--v1-purple)!important;border:1px solid var(--v1-line)!important;min-height:40px!important}
 ${scope} #licensedModuleContent>.page-heading:has(#erpRequestModuleButton){border:0!important;min-height:0!important;margin:0 0 6px!important;padding:0!important}
 ${scope} #licensedModulePanel .licensed-module-panel-heading{position:static!important;align-items:center!important;padding:10px 12px!important}
 ${scope} #licensedModuleDescription{font-size:12px!important;line-height:1.35!important}
 @media(max-width:370px){${scope} #page-dashboard #msClientDailyActions.ms-daily-grid{grid-template-columns:minmax(0,1fr)!important}}

 ${scope}[data-ms-experience="simple"] #msClientDailyActions{grid-template-columns:minmax(0,1fr)!important}
 /* The dashboard's actual summary panels are wrapped by the saved experience
    controller. Give those wrappers real layout boxes so their order is reliable. */
 ${scope} #page-dashboard.active>.ms-experience-details{display:block!important;min-width:0}
 ${scope} #page-dashboard .ms-experience-details:has(> :is([hidden],.d-none,.ms-dashboard-hidden)),
 ${scope} #page-dashboard .ms-experience-details:has(> .summary-grid:not(:has(>.summary-card:not(.ms-dashboard-hidden):not([hidden]):not(.d-none)))){display:none!important}
 ${scope} #page-dashboard.active>.ms-experience-details:has(>.summary-grid){order:-22}
 ${scope} #page-dashboard.active>.ms-experience-details:has(>#msEasyToday){order:-24}
 ${scope} #page-dashboard.active>.ms-experience-details:has(>#msSmartSummary){order:-21}
 ${scope} #page-dashboard.active .summary-grid{gap:8px!important;margin:0!important}
 ${scope} #page-dashboard.active #readinessOnboarding{order:-12}
 ${scope} #page-dashboard.active>.page-heading{order:-11}
 ${scope} #page-dashboard.active>.content-grid{order:-10;gap:10px!important}
 ${scope} #page-dashboard.active .content-grid>.ms-experience-details.ms-experience-expanded{display:contents}
 ${scope}[data-ms-experience="complete"] #page-dashboard.active #msClientPeriodFilter{order:-36}
 ${scope}[data-ms-experience="complete"] #page-dashboard.active>.ms-experience-details:has(>.summary-grid),
 ${scope}[data-ms-experience="complete"] #page-dashboard.active>.summary-grid{order:-35}
 ${scope}[data-ms-experience="complete"] #page-dashboard.active>.ms-experience-details:has(>#msEasyToday),
 ${scope}[data-ms-experience="complete"] #page-dashboard.active>#msEasyToday{order:-34}
 ${scope}[data-ms-experience="complete"] #page-dashboard.active #msClientDaily{order:-33}
 ${scope}[data-ms-experience="complete"] #page-dashboard.active>.ms-experience-details:has(>#msSmartSummary){order:-32}
 ${scope}[data-ms-experience="complete"] #page-dashboard.active>.content-grid{order:-31}
 ${scope}[data-ms-experience="complete"] #page-dashboard.active .summary-card{border-top:2px solid var(--v1-purple)!important}
 ${scope}[data-ms-experience="complete"] #page-dashboard.active .summary-card.pending-card{border-top-color:#bd913f!important}
 ${scope}[data-ms-experience="complete"] #page-dashboard.active .summary-foot{display:flex!important;flex-wrap:wrap;gap:4px}
 @media(max-width:640px){${scope} #page-dashboard.active .summary-grid{grid-template-columns:repeat(2,minmax(0,1fr))!important}}
 @media(max-width:370px){${scope}[data-ms-experience="complete"] #page-dashboard #msClientDailyActions.ms-daily-grid{grid-template-columns:minmax(0,1fr)!important}}
 @media(min-width:900px){${scope}[data-ms-experience="complete"] #page-dashboard #msClientDailyActions.ms-daily-grid{grid-template-columns:repeat(3,minmax(0,1fr))!important}}
 /* Sector boards use the same controls, with compact grouped rows and accessible summaries. */
 ${scope} .work-body>details,${scope} .work-body [data-entry]{border:1px solid var(--v1-line)!important; border-radius:9px; padding:0 10px!important;margin:7px 0!important;background:var(--v1-paper)}
 ${scope} .work-body summary{min-height:44px;display:list-item;padding:11px 0!important;line-height:1.35;cursor:pointer;color:var(--v1-ink);font-weight:650;overflow-wrap:anywhere}
 ${scope} .work-body details[open]>summary{border-bottom:1px solid var(--v1-line);margin-bottom:8px}
 ${scope} .work-body details[open]{padding-bottom:10px!important}
 ${scope} .work-body [data-entry] details{margin:8px 0}
 ${scope} .work-body .btn-primary{background:#5942af!important;border-color:#5942af!important;color:#fff!important}
 ${scope} .work-body>input[type=search]{margin:10px 0!important}
 /* Shared private workspaces. The existing panel/form nodes and handlers remain intact. */
 ${scope} .page-content{max-width:1200px!important}
 ${scope} .page-content .page-view.active:not(#page-dashboard)>.page-heading{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;padding:0 0 12px!important;margin:0 0 12px!important;min-height:0!important;background:none!important;box-shadow:none!important;border:0!important;border-bottom:1px solid var(--v1-line)!important;border-radius:0!important}
 ${scope} .page-content :is(.page-heading,.licensed-module-panel-heading) h1,${scope} #licensedModuleTitle{font-size:clamp(20px,3vw,26px)!important;line-height:1.25!important;margin:0!important;color:var(--v1-ink)!important}
 ${scope} .page-content .page-heading .eyebrow,${scope} #licensedModulePanel>.licensed-module-panel-heading .eyebrow{display:none!important}
 ${scope} .page-content :is(.page-heading,.licensed-module-panel-heading) .page-subtitle{font-size:13px!important;line-height:1.4!important;margin:4px 0 0!important;color:var(--v1-muted)!important}
 ${scope} .page-content :is(.panel,.settings-card,.table-panel,.licensed-module-card){border-radius:12px!important;box-shadow:0 2px 8px #24234d08!important;border:1px solid var(--v1-line)!important}
 ${scope} .page-content :is(.panel,.settings-card,.table-panel){padding:14px!important}
 ${scope} .page-content :is(.panel-heading,.section-heading){gap:9px!important;margin-bottom:10px!important;min-height:0!important}
 ${scope} .page-content :is(.panel-heading h2,.panel-heading h3,.settings-card h3){font-size:clamp(16px,2.5vw,19px)!important;line-height:1.3!important}
 ${scope} .page-content :is(.btn,.form-control,.form-select){min-height:40px!important;font-size:14px!important}
 ${scope} .page-content .btn{padding:7px 12px!important;border-radius:9px!important}
 ${scope} .page-content :is(.btn-bakery,.ms-pos-primary){background:#5942af!important;border-color:#5942af!important;color:#fff!important}
 ${scope} .page-content .btn-outline-bakery{color:var(--v1-purple)!important;border-color:#bdb2e4!important;background:var(--v1-paper)!important}
 ${scope} .page-content :is(.btn-bakery,.ms-pos-primary):hover{background:#46348e!important;border-color:#46348e!important}
 ${scope} .page-content #erpTabs[hidden],${scope} .page-content #erpTabs[data-v1-all-duplicated],${scope} .page-content #erpTabs [data-v1-duplicate]{display:none!important}
 ${scope} #licensedModuleContent>.page-heading>div:first-child:has(>h1):not(:has(button,input,select,a)){display:none!important}
 ${scope} #licensedModuleContent>.page-heading:has(>div:nth-child(2)>button[hidden]){display:none!important}
 ${scope} .page-content .ms-kitchen-order>div:first-child{display:flex;gap:6px;flex-wrap:wrap;justify-content:space-between}
 ${scope} .page-content .ms-kitchen-order small.d-block{display:block}
 ${scope} .page-content .ms-inventory-summary{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;margin:10px 0}
 ${scope} .page-content .ms-inventory-summary>div{display:grid;gap:3px;padding:9px;background:var(--v1-bg);border-radius:9px}
 ${scope} .page-content .ms-inventory-item{display:flex;align-items:center;justify-content:space-between;gap:9px;padding:10px 0;border-bottom:1px solid var(--v1-line)}
 ${scope} .page-content .ms-inventory-item small,${scope} .page-content .ms-stock-badge{display:block}
 ${scope} .page-content .ms-stock-value{text-align:right;flex:none}
 ${scope} .page-content #catalogPageContent .ms-catalog-tab{min-height:48px!important;border-radius:9px!important}

 ${scope} .page-content :is(.table th,.table td){padding:9px 10px!important;vertical-align:middle!important}
 ${scope} .page-content .table-responsive{max-width:100%;overflow-x:auto}
 ${scope} .page-content #licensedModulesGrid .licensed-module-card:not([hidden]){min-height:0!important;padding:12px!important;align-self:stretch}
 ${scope} .page-content #licensedModulesGrid{gap:10px!important}
 ${scope}.licensed-module-modal-active::after{display:none!important;content:none!important}
 ${scope}.licensed-module-modal-active #page-modulos.active>:not(#licensedModulePanel){display:none!important}
 ${scope} #licensedModulePanel.licensed-module-modal-open:not([hidden]){position:relative!important;inset:auto!important;z-index:auto!important;max-height:none!important;overflow:visible!important;padding:0!important;margin:0!important;width:100%!important;background:transparent!important;border:0!important;box-shadow:none!important;border-radius:0!important}
 ${scope} #licensedModulePanel .licensed-module-panel-heading{display:flex;align-items:flex-start;justify-content:space-between;gap:10px;flex-wrap:wrap;padding:0 0 12px!important;border-bottom:1px solid var(--v1-line)}
 ${scope} #licensedModulePanel #licensedModuleContent{margin-top:12px!important}
 ${scope} .page-content :is(#page-erp,#page-carta,#page-catalogo,#licensedModuleContent,.page-view)>.page-heading{background:transparent!important;color:var(--v1-ink)!important;box-shadow:none!important;border-radius:0!important;border-left:0!important}
 ${scope} .page-content :is(#page-erp,#page-carta,#page-catalogo,#licensedModuleContent,.page-view)>.page-heading h1{color:var(--v1-ink)!important;font-size:clamp(20px,3vw,26px)!important}
 ${scope} .page-content :is(#page-erp,#page-carta,#page-catalogo,#licensedModuleContent,.page-view)>.page-heading .page-subtitle{color:var(--v1-muted)!important}
 ${scope} .page-content :is(#page-erp,#page-carta,#page-catalogo,#licensedModuleContent,.page-view) :is(.btn-bakery,.ms-pos-primary){background:#5942af!important;border-color:#5942af!important;color:white!important}
 ${scope} .page-content :is(#page-erp,#page-carta,#page-catalogo,#licensedModuleContent,.page-view) .btn-outline-bakery{color:var(--v1-purple)!important;border-color:#bdb2e4!important;background:var(--v1-paper)!important}
 ${scope} #licensedModulePanel .licensed-module-panel-heading{background:var(--v1-paper)!important;color:var(--v1-ink)!important;border:1px solid var(--v1-line)!important;border-radius:12px!important;padding:12px!important;box-shadow:none!important}
 ${scope} #licensedModulePanel .licensed-module-panel-heading #licensedModuleTitle{color:var(--v1-ink)!important}
 ${scope} #licensedModulePanel .licensed-module-panel-heading #licensedModuleDescription{color:var(--v1-muted)!important}
 ${scope} #licensedModulePanel .licensed-module-panel-heading #closeLicensedModule{background:var(--v1-bg)!important;color:var(--v1-purple)!important;border:1px solid var(--v1-line)!important}
 ${scope} #licensedModuleContent>.page-heading{padding:0 0 10px!important;margin:0 0 10px!important}
 ${scope} :is(#erpContent,#cartaPageContent,#catalogPageContent,#licensedModuleContent){min-width:0;max-width:100%}
 ${scope} .page-content .ms-kitchen-order{padding:10px!important;margin-bottom:8px!important;min-height:0!important}
 ${scope} .page-content [data-kitchen-board] .row{row-gap:10px!important}
 ${scope} .page-content [data-pos-panel] .ms-pos-primary{min-height:46px!important;padding:9px 12px!important}
 ${scope} .page-content :is([data-pos-form],[data-kitchen-board],#erpContent,#catalogPageContent) :is(input,select,textarea){max-width:100%}
 @media(max-width:600px){
  ${scope} .page-content :is(.panel,.settings-card,.table-panel){padding:11px!important}
  ${scope} .page-content :is(.btn,.form-control,.form-select){min-height:44px!important}
  ${scope} .page-content :is(input.form-control,select.form-select,textarea.form-control){font-size:16px!important}
  ${scope} .page-content .page-view.active:not(#page-dashboard)>.page-heading{align-items:flex-start}
 }
 @media(max-width:600px){
 ${scope} .topbar.account-topbar{gap:6px!important;padding-inline:max(8px,env(safe-area-inset-left)) max(8px,env(safe-area-inset-right))!important}
 ${scope} #msV1Home{font-size:12px;flex:1 1 auto;overflow:hidden}
 ${scope} #msV1Home img{width:31px;height:31px}
 ${scope} .topbar.account-topbar .breadcrumb-label{position:absolute!important;width:1px!important;height:1px!important;clip-path:inset(50%);overflow:hidden!important}
 ${scope} #accountMenuToggle :is(.account-trigger-label,.user-chevron){display:none!important}
 ${scope} #accountMenuToggle{padding:4px!important}
 ${scope} #msWorkModeExit:not([hidden]){max-width:65px;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
 ${scope} .page-content{padding:11px max(10px,env(safe-area-inset-right)) 18px max(10px,env(safe-area-inset-left))!important}
 ${scope} #page-dashboard.active>.summary-grid{grid-template-columns:repeat(2,minmax(0,1fr))!important}
 ${scope} #page-dashboard.active .summary-card{padding:10px!important}
 ${scope} #page-dashboard.active .summary-foot{font-size:10px!important}
 }
 @media(max-width:520px){
 ${scope} #msV1DrawerHeader{display:grid;grid-template-columns:30px minmax(0,1fr) 36px;gap:4px 6px;padding:calc(8px + env(safe-area-inset-top)) 8px 8px}
 ${scope} #msV1DrawerHeader .v1-drawer-id{display:contents}
 ${scope} #msV1DrawerHeader .v1-drawer-avatar{grid-column:1;grid-row:1;width:30px;height:30px;font-size:14px}
 ${scope} #msV1DrawerHeader strong{grid-column:2;grid-row:1;align-self:center;font-size:14px;min-width:0}
 ${scope} #msV1DrawerHeader small{grid-column:1/-1;grid-row:2;font-size:11.5px;min-width:0;white-space:normal;line-height:1.25;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow-wrap:anywhere}
 ${scope} #msV1DrawerHeader button{grid-column:3;grid-row:1;min-width:36px!important;min-height:36px!important;font-size:17px}
 ${scope} #msV1DrawerNav{padding:6px 7px 9px!important;overflow-x:hidden}
 ${scope} #msV1DrawerNav h2{font-size:10.5px;line-height:1.2;padding:4px 6px!important;overflow-wrap:anywhere}
 ${scope} #msV1DrawerNav section{margin-bottom:7px!important}
 ${scope} #msV1DrawerNav button{gap:8px!important;padding:5px 6px!important;font:600 14.5px/1.2 system-ui!important;min-width:0!important;white-space:normal!important}
 ${scope} #msV1DrawerNav button .v1-icon,${scope} #msV1DrawerNav button i{width:18px;height:18px;font-size:17px}
 ${scope} #msV1DrawerNav button .v1-nav-count{padding:2px 3px;font-size:10px}
 ${scope} #msV1DrawerFooter{padding:6px 7px calc(6px + env(safe-area-inset-bottom));gap:5px;min-width:0}
 ${scope} #msV1DrawerFooter .v1-interface{gap:3px;min-width:0}
 ${scope} #msV1DrawerFooter .v1-interface-label{font-size:12px}
 ${scope} #msV1DrawerFooter .v1-versions{gap:3px}
 ${scope} #msV1DrawerFooter button{min-width:0!important;padding:2px!important;font:700 11.5px/1.2 system-ui!important;white-space:normal!important;overflow-wrap:anywhere}
 ${scope} #msV1DrawerFooter .v1-version-hint{font-size:10px;line-height:1.2;overflow-wrap:anywhere}
 ${scope} #msV1DrawerFooter .v1-drawer-end{gap:4px;padding-top:3px}
 ${scope} #msV1DrawerFooter .v1-drawer-end button{min-width:54px!important;gap:3px}
 ${scope} #msV1DrawerFooter .v1-drawer-end small{font-size:9px;text-align:right;min-width:0;overflow-wrap:anywhere}
 }
 @media(prefers-reduced-motion:reduce){${scope} #sidebar.sidebar{transition:none!important}}
 /* V1 unified contrast 20261220-2: one color system for private workspaces.
    Pair backgrounds and foregrounds, including dynamically moved ERP headers. */
 ${scope} .page-content{
  --ms-ui-bg:var(--v1-bg);--ms-ui-surface:var(--v1-paper);--ms-ui-ink:var(--v1-ink);--ms-ui-muted:var(--v1-muted);--ms-ui-border:var(--v1-line);
  --ms-ui-accent:var(--v1-purple);--ms-ui-accent-ink:var(--v1-purple);--ms-ui-accent-soft:var(--v1-soft);
  --ms-canvas:var(--v1-bg);--ms-surface:var(--v1-paper);--ms-text:var(--v1-ink);--ms-muted:var(--v1-muted);--ms-border:var(--v1-line);
  --ms-accent:var(--v1-purple);--ms-accent-text:var(--v1-purple);--ms-accent-soft:var(--v1-soft);--ms-control:var(--v1-paper);--ms-accent-strong:#5942af;
  --bs-body-color:var(--v1-ink);--bs-body-bg:var(--v1-paper);--bs-secondary-color:var(--v1-muted);--bs-border-color:var(--v1-line);
  color:var(--v1-ink)!important;background-color:var(--v1-bg)!important;
 }
 ${scope}[data-ms-v1-shell][data-ms-v1-shell] .page-content :is(.page-view[id],#licensedModuleContent,#page-erp) .page-heading{
  background-color:var(--v1-paper)!important;background-image:none!important;color:var(--v1-ink)!important;
  border:1px solid var(--v1-line)!important;border-inline-start:3px solid var(--v1-purple)!important;border-radius:10px!important;
  box-shadow:none!important;padding:11px 13px!important;margin:0 0 12px!important;min-height:0!important;height:auto!important;isolation:isolate;
 }
 ${scope}[data-ms-v1-shell][data-ms-v1-shell] .page-content :is(.page-view[id],#licensedModuleContent,#page-erp) .page-heading::before,${scope}[data-ms-v1-shell][data-ms-v1-shell] .page-content :is(.page-view[id],#licensedModuleContent,#page-erp) .page-heading::after{display:none!important;content:none!important}
 ${scope}[data-ms-v1-shell][data-ms-v1-shell] .page-content :is(.page-view[id],#licensedModuleContent,#page-erp) .page-heading :is(h1,h2,.heading-page-icon){color:var(--v1-ink)!important;-webkit-text-fill-color:currentColor}
 ${scope}[data-ms-v1-shell][data-ms-v1-shell] .page-content :is(.page-view[id],#licensedModuleContent,#page-erp) .page-heading .page-subtitle{color:var(--v1-muted)!important;-webkit-text-fill-color:currentColor}
 ${scope}[data-ms-v1-shell][data-ms-v1-shell] .page-content :is(.page-view[id],#licensedModuleContent,#page-erp) .page-heading>div:first-child{background:none!important;color:inherit!important;min-width:0;flex:1 1 auto!important}
 ${scope}[data-ms-v1-shell][data-ms-v1-shell] .page-content #page-dashboard.active>.page-heading{background:transparent!important;border:0!important;padding:4px 0!important;margin:0!important}
 ${scope}[data-ms-v1-shell][data-ms-v1-shell] .page-content #licensedModuleContent>.page-heading{background:transparent!important;border:0!important;padding:0 0 8px!important;margin:0 0 8px!important}
 ${scope}[data-ms-v1-shell][data-ms-v1-shell] .page-content :is(.panel,.settings-card,.summary-card,.table-panel,.invoices-panel,.invoice-summary-card,.licensed-module-card):not(.alert):not(.badge){background-color:var(--v1-paper)!important;background-image:none!important;color:var(--v1-ink)!important;border-color:var(--v1-line)!important}
 ${scope}[data-ms-v1-shell][data-ms-v1-shell] .page-content :is(.panel-heading,.table-heading,.section-heading,.invoice-toolbar,.filter-bar){background-color:transparent!important;background-image:none!important;color:var(--v1-ink)!important}
 ${scope}[data-ms-v1-shell][data-ms-v1-shell] .page-content :is(.panel,.settings-card,.table-panel,.summary-card) :is(.panel-heading,.section-heading,.table-heading)>:is(h2,h3,h4),
 ${scope}[data-ms-v1-shell][data-ms-v1-shell] .page-content :is(.panel,.settings-card,.table-panel,.summary-card)>:is(h2,h3,h4){color:var(--v1-ink)!important}
 ${scope}[data-ms-v1-shell][data-ms-v1-shell] .page-content :is(.panel,.settings-card,.summary-card,.table-panel) .text-muted:not(.badge):not(.btn):not(.ms-pos-primary *){color:var(--v1-muted)!important}
 ${scope}[data-ms-v1-shell][data-ms-v1-shell] .page-content :is(.form-control,.form-select,.filter-select){background-color:var(--v1-paper)!important;color:var(--v1-ink)!important;border-color:var(--v1-line)!important}
 ${scope}[data-ms-v1-shell][data-ms-v1-shell] .page-content :is(.form-control,.form-select)::placeholder{color:var(--v1-muted)!important;opacity:1}
 ${scope}[data-ms-v1-shell][data-ms-v1-shell] .page-content :is(.form-label,.form-check-label){color:var(--v1-ink)!important}
 ${scope}[data-ms-v1-shell][data-ms-v1-shell] .page-content :is(.table,.data-table,.invoice-table){--bs-table-color:var(--v1-ink);--bs-table-bg:var(--v1-paper);--bs-table-striped-color:var(--v1-ink);--bs-table-striped-bg:var(--v1-bg);--bs-table-hover-color:var(--v1-ink);--bs-table-hover-bg:var(--v1-soft);--bs-table-border-color:var(--v1-line);color:var(--v1-ink)!important}
 ${scope}[data-ms-v1-shell][data-ms-v1-shell] .page-content :is(.table,.data-table,.invoice-table) thead th{background:var(--v1-soft)!important;color:var(--v1-ink)!important;border-color:var(--v1-line)!important}
 ${scope}[data-ms-v1-shell][data-ms-v1-shell] .page-content :is(.btn-bakery,.btn-primary,.ms-pos-primary):not(:disabled):not(.disabled){background:#5942af!important;border-color:#5942af!important;color:white!important}
 ${scope}[data-ms-v1-shell][data-ms-v1-shell] .page-content :is(.btn-outline-bakery,.btn-outline-primary,.btn-outline-secondary):not(:disabled):not(.disabled):not(.active){background:var(--v1-paper)!important;border-color:var(--v1-purple)!important;color:var(--v1-purple)!important}
 ${scope}[data-ms-v1-shell][data-ms-v1-shell] .page-content :is(.btn-bakery,.btn-primary,.ms-pos-primary):not(:disabled):not(.disabled):hover{background:#46348e!important;border-color:#46348e!important;color:white!important}
 ${scope}[data-ms-v1-shell][data-ms-v1-shell] .page-content :is(.btn-outline-bakery,.btn-outline-primary,.btn-outline-secondary):not(:disabled):not(.disabled):hover{background:var(--v1-soft)!important;color:var(--v1-purple)!important}
 ${scope} .page-content [data-kitchen-board]>.row>section>.border{border-color:var(--v1-line)!important;border-radius:10px!important;background:var(--v1-bg)!important;padding:12px!important}
 ${scope} .page-content [data-kitchen-board]>.row>section h4{color:var(--v1-ink)!important;font-weight:650}
 ${scope} .page-content [data-kitchen-board]>.row>section>.border .badge.bg-primary{background:#5942af!important;color:white!important}
 ${scope} .page-content [data-kitchen-board]>.row>section>.border .badge.bg-warning{background:#f2cd75!important;color:#35260b!important}
 ${scope} .page-content [data-kitchen-board]>.row>section>.border .badge.bg-success{background:#176d4d!important;color:white!important}
 ${scope} .page-content [data-kitchen-board]>div:first-child .btn{min-height:44px!important}
 ${scope} .page-content .page-footer{color:var(--v1-muted)!important;border-color:var(--v1-line)!important;font-size:12px!important;padding-top:14px!important}
 ${scope} .page-content .page-footer :is(a,button){color:var(--v1-purple)!important;font-size:12px!important}
 @media(max-width:600px){${scope}[data-ms-v1-shell][data-ms-v1-shell] .page-content :is(.page-view[id],#licensedModuleContent,#page-erp) .page-heading{padding:10px 11px!important;gap:8px!important}${scope}[data-ms-v1-shell][data-ms-v1-shell] .page-content #page-dashboard.active>.page-heading,${scope}[data-ms-v1-shell][data-ms-v1-shell] .page-content #licensedModuleContent>.page-heading{padding:4px 0!important}}
 /* Compact legacy page headings even when the previous mobile layout used a vertical flex axis. */
 ${scope}[data-ms-v1-shell][data-ms-v1-shell] .page-content .page-view.active:not(#page-dashboard)>.page-heading{display:flex!important;flex-flow:row wrap!important;align-items:center!important;align-content:flex-start!important;justify-content:space-between!important;gap:9px!important}
 ${scope}[data-ms-v1-shell][data-ms-v1-shell] .page-content .page-view.active:not(#page-dashboard)>.page-heading>div:first-child{flex:1 1 220px!important;min-height:0!important}
 ${scope}[data-ms-v1-shell][data-ms-v1-shell] .page-content .page-view.active:not(#page-dashboard)>.page-heading>.heading-actions{flex:0 1 auto!important;min-height:0!important;margin:0!important}
 @media(max-width:600px){${scope}[data-ms-v1-shell][data-ms-v1-shell] .page-content .page-view.active:not(#page-dashboard)>.page-heading>div:first-child{flex:1 1 100%!important}${scope}[data-ms-v1-shell][data-ms-v1-shell] .page-content .page-view.active:not(#page-dashboard)>.page-heading>.heading-actions{width:100%;flex:1 1 100%!important}}
 /* V1 client workspace polish 20261220-3. Shared private UI only; no public storefront or platform-admin selectors. */
 ${scope} .page-content{--v1-control-radius:9px;--v1-panel-gap:12px;font-size:14px;line-height:1.5}
 ${scope} .page-content :is(.panel,.settings-card,.table-panel,.invoice-summary-card,.licensed-module-card){min-width:0}
 ${scope} .page-content :is(.panel,.settings-card,.table-panel)+:is(.panel,.settings-card,.table-panel){margin-top:var(--v1-panel-gap)!important}
 ${scope} .page-content :is(.panel,.settings-card,.table-panel) :is(h2,h3,h4){overflow-wrap:anywhere}
 ${scope} .page-content :is(.panel-heading,.section-heading,.table-heading){display:flex;align-items:flex-start;justify-content:space-between;flex-wrap:wrap;gap:10px!important}
 ${scope} .page-content :is(.panel-heading,.section-heading,.table-heading)>div{min-width:0;flex:1 1 160px}
 ${scope} .page-content :is(.panel-heading,.section-heading,.table-heading) p{margin:3px 0 0!important;color:var(--v1-muted)!important;line-height:1.4}
 ${scope} .page-content :is(.summary-grid,.invoice-summary-grid,.settings-grid,.content-grid){gap:var(--v1-panel-gap)!important}
 ${scope} .page-content :is(.summary-card,.invoice-summary-card){padding:12px!important}
 ${scope} .page-content :is(.summary-label,.invoice-summary-card small){color:var(--v1-muted)!important}
 ${scope} .page-content :is(.settings-tabs,.heading-actions,.filter-bar,.invoice-toolbar,.table-bottom-actions){display:flex;flex-wrap:wrap;align-items:center;gap:8px!important}
 ${scope} .page-content :is(.settings-tab,.ms-catalog-tab){display:flex;align-items:center;justify-content:center;gap:8px;padding:9px 12px!important;min-height:44px!important;color:var(--v1-ink)!important;background:var(--v1-paper)!important;border:1px solid var(--v1-line)!important;border-radius:9px!important;white-space:normal}
 ${scope} .page-content :is(.settings-tab.active,.ms-catalog-tab[aria-pressed=true]){background:var(--v1-soft)!important;color:var(--v1-purple)!important;border-color:var(--v1-purple)!important;font-weight:700}
 ${scope} .page-content :is(.search-field,.date-field,.filter-select,.preference-select){min-width:0;max-width:100%;border-radius:9px!important}
 ${scope} .page-content :is(.search-field,.date-field,.filter-select,.preference-select){background:var(--v1-paper)!important;color:var(--v1-ink)!important;border-color:var(--v1-line)!important}
 ${scope} .page-content :is(.search-field,.date-field) input{background:transparent!important;color:var(--v1-ink)!important;min-width:0}
 ${scope} .page-content :is(.form-control,.form-select,.filter-select,.preference-select){border-radius:var(--v1-control-radius)!important;min-height:44px!important;font-size:14px!important;line-height:1.4!important;box-shadow:none!important}
 ${scope} .page-content :is(.form-control,.form-select,.filter-select,.preference-select):focus-visible{outline:2px solid var(--v1-purple)!important;outline-offset:2px}
 ${scope} .page-content :is(.form-label,.settings-form>label){font-size:13px!important;line-height:1.35!important;font-weight:650;margin-bottom:5px!important}
 ${scope} .page-content :is(.settings-form,.row[data-erp-form]){row-gap:10px!important}
 ${scope} .page-content .btn{min-height:44px!important;line-height:1.35!important;white-space:normal!important;max-width:100%;font-size:13px!important;box-shadow:none!important}
 ${scope} .page-content .btn:focus-visible,${scope} .page-content :is(.settings-tab,.ms-catalog-tab):focus-visible{outline:2px solid var(--v1-purple)!important;outline-offset:2px}
 ${scope} .page-content .btn-outline-danger:not(:disabled){color:#b42338!important;background:var(--v1-paper)!important;border:1px solid #b42338!important}
 ${scope.replace("html","html[data-mattsystem-theme=dark]")} .page-content .btn-outline-danger:not(:disabled){color:#ffb4bf!important;border-color:#ffb4bf!important}
 ${scope} .page-content :is(.preference-row,.category-list,.info-note,.empty-state){border-color:var(--v1-line)!important;color:var(--v1-ink)!important}
 ${scope} .page-content :is(.info-note,.empty-state){background:var(--v1-bg)!important;border-radius:10px!important;padding:12px!important}
 ${scope} .page-content .table-responsive{border:1px solid var(--v1-line)!important;border-radius:10px;overscroll-behavior-x:contain}
 ${scope} .page-content :is(.table,.data-table,.invoice-table){margin-bottom:0!important}
 ${scope} .page-content :is(.table,.data-table,.invoice-table) tbody td{border-color:var(--v1-line)!important}
 ${scope} .page-content .table-bottom{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px}
 ${scope} .page-content [data-kitchen-board]>div:first-child,${scope} .page-content [data-kitchen-board]>div:first-child>div:last-child,${scope} .page-content [data-kitchen-board]>.row>section>.border>div:first-child{display:flex!important;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px!important}
 ${scope} .page-content [data-kitchen-board]>div:first-child>div:last-child{justify-content:flex-start}
 ${scope} .page-content [data-kitchen-board]>.row>section>.border>div:first-child h4{margin:0!important}
 ${scope} .page-content [data-kitchen-board] .badge{display:inline-flex!important;align-items:center;justify-content:center;min-width:27px;min-height:25px;border-radius:7px;padding:4px 8px;font-size:12px!important;font-weight:750}
 ${scope} .page-content [data-kitchen-board] .ms-kitchen-order ul{padding-left:0;list-style:none}
 ${scope} .page-content [data-kitchen-board] .ms-kitchen-order li{padding:8px 0;border-bottom:1px solid var(--v1-line)}
 ${scope} .page-content [data-kitchen-board] .ms-kitchen-order button[data-kitchen-order]{width:100%}
 ${scope} .page-content .ms-inventory-item{padding:10px!important;gap:12px!important}
 ${scope} .page-content .ms-inventory-item>div:first-child{min-width:0;overflow-wrap:anywhere}
 ${scope} .page-content .ms-stock-badge{display:block!important;width:max-content;margin-left:auto;margin-top:3px;padding:3px 6px;border-radius:6px;font:650 11px/1.35 system-ui;background:#e4f3eb!important;color:#176247!important}
 ${scope} .page-content [data-stock-state=low] .ms-stock-badge{background:#fff0cc!important;color:#75500c!important}
 ${scope} .page-content [data-stock-state=out] .ms-stock-badge{background:#ececf1!important;color:#4e5060!important}
 ${scope} .page-content #erpBranchSelect{width:100%;max-width:360px}
 ${scope} .page-content .erp-line-item{border:1px solid var(--v1-line);padding:10px!important;border-radius:10px;background:var(--v1-bg);margin:0 0 10px!important}
 ${scope} .page-content .erp-line-item [data-erp-remove-row]{min-width:44px}
 ${scope} #accountMenuPanel{background:var(--v1-paper)!important;color:var(--v1-ink)!important;border:1px solid var(--v1-line)!important;border-radius:13px!important;box-shadow:0 7px 25px #14162b35!important;padding:10px!important;overscroll-behavior:contain}
 ${scope} #accountMenuPanel :is(.account-menu-heading,.account-group-label){color:var(--v1-muted)!important}
 ${scope} #accountMenuPanel :is(.account-action,.ms-experience-setting){color:var(--v1-ink)!important;background:var(--v1-paper)!important;border-radius:8px!important;min-height:44px}
 ${scope} #accountMenuPanel .account-action:hover{background:var(--v1-soft)!important;color:var(--v1-purple)!important}
 ${scope} #accountMenuPanel .account-action i{color:var(--v1-purple)!important}
 ${scope} #accountMenuPanel .account-menu-identity{color:var(--v1-ink)!important;background:var(--v1-bg)!important;border-radius:9px!important;padding:9px!important}
 ${scope} #accountMenuPanel .account-menu-identity small{color:var(--v1-muted)!important}
 ${scope} #accountMenuPanel select{background:var(--v1-paper)!important;color:var(--v1-ink)!important;border:1px solid var(--v1-line)!important;border-radius:8px;min-height:44px}
 @media(max-width:600px){
  ${scope} .page-content :is(.form-control,.form-select,.filter-select,.preference-select){font-size:16px!important}
  ${scope} .page-content :is(.settings-tabs,.heading-actions,.filter-bar,.invoice-toolbar){gap:7px!important}
  ${scope} .page-content .settings-tabs>.settings-tab{flex:1 1 135px}
  ${scope} .page-content .erp-purchase-item{display:grid!important;grid-template-columns:minmax(0,1fr) minmax(0,1fr) auto;gap:8px!important}
  ${scope} .page-content .erp-purchase-item>div{width:auto!important;min-width:0;max-width:100%;padding:0!important}
  ${scope} .page-content .erp-purchase-item>div:first-child{grid-column:1/-1}
  ${scope} .page-content #licensedModulePanel .licensed-module-panel-heading{gap:8px!important}
  ${scope} .page-content #licensedModulePanel .licensed-module-panel-heading>div:first-child{flex:1 1 170px;min-width:0}
 }
 @media(max-width:360px){${scope} .page-content .erp-purchase-item{grid-template-columns:minmax(0,1fr) minmax(0,1fr)}${scope} .page-content .erp-purchase-item>div:last-child{grid-column:1/-1;justify-self:end}}


 /* Dashboard hierarchy: title and greeting never sit below operational summaries. */
 ${scope}[data-ms-v1-shell][data-ms-v1-shell] .page-content #page-dashboard.active{gap:10px!important;align-items:stretch!important}
 ${scope}[data-ms-v1-shell][data-ms-v1-shell] .page-content #page-dashboard.active>#readinessBusinessIdentity:not([hidden]){order:-60!important;margin:0!important;padding:11px 13px!important;border:1px solid var(--v1-line)!important;border-inline-start:4px solid var(--v1-purple)!important;border-radius:13px!important;background:var(--v1-paper)!important;box-shadow:0 2px 6px #24234d08!important}
 ${scope}[data-ms-v1-shell][data-ms-v1-shell] #readinessBusinessIdentity>div{flex-wrap:nowrap!important;gap:10px!important}
 ${scope}[data-ms-v1-shell][data-ms-v1-shell] #readinessBusinessIdentity>div>div{min-width:0;flex:1}
 ${scope}[data-ms-v1-shell][data-ms-v1-shell] #readinessBusinessIdentity #readinessBusinessTitle{font-size:clamp(17px,4.4vw,22px)!important;line-height:1.25!important;letter-spacing:-.015em;overflow-wrap:anywhere;color:var(--v1-ink)!important}
 ${scope}[data-ms-v1-shell][data-ms-v1-shell] #readinessBusinessIdentity>div>div>small{display:none!important}
 ${scope}[data-ms-v1-shell][data-ms-v1-shell] #readinessBusinessIdentity :is(#readinessBusinessLogo,.ms-store-icon):not([hidden]){flex-shrink:0}
 ${scope}[data-ms-v1-shell][data-ms-v1-shell] #readinessBusinessIdentity #readinessBusinessLogo:not([hidden]){display:block;width:40px;height:40px;border-radius:9px}
 ${scope}[data-ms-v1-shell][data-ms-v1-shell] .page-content #page-dashboard.active>.page-heading:has(#dashboardGreeting){order:-59!important;display:flex!important;align-items:center!important;justify-content:space-between!important;flex-wrap:wrap!important;gap:9px!important;padding:12px 14px!important;margin:0!important;min-height:0!important;border:1px solid #7665b760!important;border-radius:13px!important;background:radial-gradient(ellipse at top right,#6655b148,transparent 70%),linear-gradient(115deg,#201d42,#39316b)!important;color:#fff!important;box-shadow:0 2px 7px #191b3a16!important}
 ${scope}[data-ms-v1-shell][data-ms-v1-shell] .page-content #page-dashboard.active>.page-heading:has(#dashboardGreeting)>div:first-child{display:flex!important;flex:1 1 250px!important;flex-direction:column!important;gap:4px!important;min-width:0!important;width:auto!important}
 ${scope}[data-ms-v1-shell][data-ms-v1-shell] .page-content #page-dashboard.active>.page-heading:has(#dashboardGreeting) h1{order:-3!important;color:#fff!important;font:750 clamp(19px,4.7vw,25px)/1.22 system-ui!important;margin:0!important;letter-spacing:-.02em!important;overflow-wrap:anywhere}
 ${scope}[data-ms-v1-shell][data-ms-v1-shell] .page-content #page-dashboard.active>.page-heading:has(#dashboardGreeting) .ms-home-labels{order:-2!important;margin:0!important;gap:4px!important}
 ${scope}[data-ms-v1-shell][data-ms-v1-shell] .page-content #page-dashboard.active>.page-heading:has(#dashboardGreeting) #msClientPlanLabel:not([hidden]){color:#f5d68b!important;background:transparent!important;border:0!important;padding:0!important;margin:0!important;font:650 11px/1.35 system-ui!important}
 ${scope}[data-ms-v1-shell][data-ms-v1-shell] .page-content #page-dashboard.active>.page-heading:has(#dashboardGreeting) .page-subtitle{order:-1!important;color:#e9e6f9!important;font:400 12px/1.4 system-ui!important;margin:0!important}
 ${scope}[data-ms-v1-shell][data-ms-v1-shell] .page-content #page-dashboard.active>.page-heading:has(#dashboardGreeting)>.btn.btn-bakery:not([hidden]){flex:0 0 auto!important;width:auto!important;min-height:40px!important;border-radius:9px!important;padding:7px 11px!important;color:#211b45!important;background:#e7dfff!important;border:0!important;margin:0!important;font-weight:700!important}
 ${scope}[data-ms-v1-shell][data-ms-v1-shell] #page-dashboard.active>#msV1Context:not([hidden]){order:-58!important;padding:8px 10px!important;margin:0!important;gap:6px;min-width:0;flex-wrap:wrap}
 ${scope}[data-ms-v1-shell][data-ms-v1-shell] #msV1Context>span:first-of-type{min-width:0;overflow-wrap:anywhere;flex:1}
 ${scope}[data-ms-v1-shell][data-ms-v1-shell] #page-dashboard.active>#msV1Attention:not([hidden]){order:-57!important}
 ${scope}[data-ms-v1-shell][data-ms-v1-shell] #page-dashboard.active>#msSatisfactionClient:not([hidden]){order:-56!important}
 ${scope}[data-ms-v1-shell][data-ms-v1-shell] #page-dashboard.active>[data-shift-bar]{order:-55!important;margin:0!important;min-width:0}
 ${scope}[data-ms-v1-shell][data-ms-v1-shell] #page-dashboard.active>[data-shift-bar]>.panel{margin:0!important;padding:10px 12px!important}
 ${scope}[data-ms-v1-shell][data-ms-v1-shell] #page-dashboard.active>[data-shift-bar]>.panel>div:first-child{flex:1 1 115px!important}
 ${scope}[data-ms-v1-shell][data-ms-v1-shell] .page-content #page-dashboard.active>:is(.panel,.summary-grid,.content-grid,.ms-experience-details,#msClientPeriodFilter){margin-block:0!important;min-width:0}
 ${scope}[data-ms-v1-shell][data-ms-v1-shell] .page-content #page-dashboard.active #msClientDaily:not([hidden]){padding:12px!important}
 ${scope}[data-ms-v1-shell][data-ms-v1-shell] .page-content #page-dashboard.active #msClientDaily .ms-daily-head{margin:0 0 7px!important;align-items:center!important}
 ${scope}[data-ms-v1-shell][data-ms-v1-shell] .page-content #page-dashboard.active #msClientDaily .ms-daily-action:not([hidden]){flex-direction:row!important;align-items:center!important;min-height:44px!important;padding:7px 9px!important;gap:8px!important}
 ${scope}[data-ms-v1-shell][data-ms-v1-shell] .page-content #page-dashboard.active #msClientDaily .ms-daily-action>span{flex:1!important;min-width:0;width:auto!important}
 ${scope}[data-ms-v1-shell][data-ms-v1-shell] #page-dashboard.active>#readinessOnboarding:not([hidden]){order:-15!important;padding:10px 12px!important;margin:0!important}
 ${scope}[data-ms-v1-shell][data-ms-v1-shell] #page-dashboard.active #msOnboardingDetails>summary{padding:0!important;min-height:34px!important;cursor:pointer}
 ${scope}[data-ms-v1-shell][data-ms-v1-shell] #page-dashboard.active #msOnboardingDetails:not([open])>:not(summary){display:none!important}
 ${scope}[data-ms-v1-shell][data-ms-v1-shell] #page-dashboard.active #readinessOnboardingSteps>div{gap:5px!important;padding:4px 0!important;font-size:13px}
 ${scope}[data-ms-v1-shell][data-ms-v1-shell] #page-dashboard.active #readinessOnboardingSteps>div>span{flex:1;min-width:0;overflow-wrap:anywhere}
 ${scope}[data-ms-v1-shell][data-ms-v1-shell] #page-dashboard.active #msClientPeriodFilter:not([hidden]){padding:0!important;width:100%;max-width:none!important}
 ${scope}[data-ms-v1-shell][data-ms-v1-shell] #page-dashboard.active #msClientPeriodFilter>summary{display:flex!important;align-items:center;gap:7px;min-height:40px;padding:8px 10px!important;border:1px solid var(--v1-line)!important;border-radius:9px!important;color:var(--v1-purple)!important;background:var(--v1-soft)!important}
 ${scope}[data-ms-v1-shell][data-ms-v1-shell] #page-dashboard.active #msClientPeriodFilter:not([open])>#globalMonthPicker{display:none!important}
 ${scope}[data-ms-v1-shell][data-ms-v1-shell] #page-dashboard.active #msClientPeriodFilter[open]>#globalMonthPicker{display:flex!important;width:100%!important;max-width:none!important;margin:6px 0 0!important;padding:8px 10px!important;border:1px solid var(--v1-line)!important;border-radius:9px!important;background:var(--v1-paper)!important}
 ${scope}[data-ms-v1-shell][data-ms-v1-shell] #page-dashboard.active #msClientPeriodFilter #monthFilter{min-width:0;flex:1;max-width:100%;color:var(--v1-ink)!important}
 ${scope}[data-ms-v1-shell][data-ms-v1-shell] #page-dashboard.active>.content-grid{margin:0!important;gap:10px!important}
 ${scope}[data-ms-v1-shell][data-ms-v1-shell] #page-dashboard.active>.content-grid>.ms-experience-details{margin:0!important}
 @media(max-width:520px){
  ${scope}[data-ms-v1-shell][data-ms-v1-shell] .page-content #page-dashboard.active>.page-heading:has(#dashboardGreeting)>div:first-child{flex:1 1 100%!important}
  ${scope}[data-ms-v1-shell][data-ms-v1-shell] .page-content #page-dashboard.active>.page-heading:has(#dashboardGreeting)>.btn.btn-bakery:not([hidden]){width:100%!important}
  ${scope}[data-ms-v1-shell][data-ms-v1-shell] .page-content #page-dashboard.active #msClientDaily .ms-daily-grid{grid-template-columns:minmax(0,1fr)!important}
  ${scope}[data-ms-v1-shell][data-ms-v1-shell] #page-dashboard.active #msClientDailyActions .ms-daily-action small{line-height:1.25!important}
 }
 `;
 document.head.append(style);
 function make(tag,id,cls){const node=document.createElement(tag);if(id)node.id=id;if(cls)node.className=cls;return node;}
 const iconPaths={
  'bi-printer':'M6 9V3h12v6M6 17H3V9h18v8h-3M6 14h12v7H6zM17 12h1',
  'bi-plus-circle':'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18m-4.5 9h9M12 7.5v9','bi-dash-circle':'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18m-4.5 9h9','bi-calendar-event':'M3 6h18v15H3zM7 3v6m10-6v6M3 11h18m-14 5h3m4 0h3','bi-list':'M4 6h16M4 12h16M4 18h16','bi-x-lg':'m6 6 12 12M18 6 6 18','bi-house-door-fill':'m3 11 9-8 9 8M5 10v11h14V10M10 21v-7h4v7','bi-bell':'M18 8a6 6 0 0 0-12 0c0 7-3 8-3 9h18c0-1-3-2-3-9M10 21h4','bi-box-arrow-right':'M13 3H4v18h9M9 12h12m-4-4 4 4-4 4','bi-person-circle':'M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM4 21v-2a8 8 0 0 1 16 0v2','bi-people-fill':'M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM2 21v-2a7 7 0 0 1 14 0v2M17 4a4 4 0 0 1 0 7m1 3a6 6 0 0 1 4 6','bi-geo-alt':'M20 10c0 5-8 11-8 11S4 15 4 10a8 8 0 0 1 16 0ZM12 13a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z','bi-search':'M15 15l6 6M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0Z','bi-bag-check':'M5 8h14l2 13H3L5 8Zm3 0V6a4 4 0 0 1 8 0v2m-7 6 2 2 4-4','bi-fire':'M12 2c0 5-6 6-6 12a6 6 0 0 0 12 0c0-4-3-8-6-12Zm0 19c-3-2-3-5 0-8 3 3 3 6 0 8Z','bi-bicycle':'M7 20a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm11 0a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM7 16l5-8 6 8M10 8h5','bi-shop-window':'M3 8l2-5h14l2 5M3 8v3a3 3 0 0 0 6 0 3 3 0 0 0 6 0 3 3 0 0 0 6 0V8H3m2 6v7h14v-7M10 21v-5h4v5','bi-journal-text':'M5 3h14v18H5zM8 7h8M8 11h8M8 15h5','bi-box-seam':'m3 7 9-4 9 4v10l-9 4-9-4V7Zm0 0 9 4 9-4M12 11v10','bi-arrow-left-right':'M3 7h18m-4-4 4 4-4 4M21 17H3m4-4-4 4 4 4','bi-receipt-cutoff':'M5 3h14v18l-3-2-4 2-4-2-3 2V3Zm3 5h8m-8 4h8m-8 4h4','bi-book-half':'M3 4c4-1 7 0 9 2 2-2 5-3 9-2v15c-4-1-7 0-9 2-2-2-5-3-9-2V4Zm9 2v15','bi-headset':'M3 13v-2a9 9 0 0 1 18 0v5l-4 4h-5M3 12h4v5H3zM17 12h4v5h-4z','bi-gear-fill':'M12 3v3m0 12v3M3 12h3m12 0h3M6 6l2 2m8 8 2 2m0-12-2 2m-8 8-2 2M18 12a6 6 0 1 1-12 0 6 6 0 0 1 12 0Z','bi-info-circle':'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18ZM12 11v6m0-10v1','bi-exclamation-circle':'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18ZM12 7v6m0 3v1','cash':'M3 6h18v13H3zM3 11h18M7 15h3','sales':'M4 3h16v18H4zM8 7h8M8 11h8M8 15h4','reports':'M4 3v18h17M8 16v-5m5 5V7m5 9V4','bi-grid':'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z'
 };
 function drawIcon(icon){const n='http://www.w3.org/2000/svg',s=document.createElementNS(n,'svg'),p=document.createElementNS(n,'path');s.setAttribute('viewBox','0 0 24 24');s.setAttribute('width','20');s.setAttribute('height','20');s.setAttribute('aria-hidden','true');s.setAttribute('class','v1-icon');p.setAttribute('d',iconPaths[icon]||iconPaths['bi-grid']);p.setAttribute('fill','none');p.setAttribute('stroke','currentColor');p.setAttribute('stroke-width','1.7');p.setAttribute('stroke-linecap','round');p.setAttribute('stroke-linejoin','round');s.append(p);return s;}
 const button=(id,label,icon)=>{const b=make('button',id);b.type='button';b.setAttribute('aria-label',label);if(icon)b.append(drawIcon(icon));return b;};
 toggle.append(drawIcon('bi-list'));
 const brand=button('msV1Home','Inicio del negocio activo');
 const logo=make('img');logo.src='/icons/icon.svg?v=4';logo.alt='';const title=make('span');title.textContent='MATTSYSTEM';brand.append(logo,title);toggle.after(brand);
 const bell=button('msV1Bell','Notificaciones','bi-bell');const badge=make('span');badge.hidden=true;bell.append(badge);$('#accountMenu')?.before(bell);
 const drawerHeader=make('div','msV1DrawerHeader');const avatar=make('span',null,'v1-drawer-avatar');avatar.setAttribute('aria-hidden','true');const ident=make('div',null,'v1-drawer-id');const name=make('strong'),business=make('small');ident.append(name,business);const close=button(null,'Cerrar menú','bi-x-lg');drawerHeader.append(avatar,ident,close);
 const drawer=make('nav','msV1DrawerNav');drawer.setAttribute('aria-label','Módulos del negocio');const footer=make('div','msV1DrawerFooter'),versionBox=make('div',null,'v1-interface'),versionLabel=make('span',null,'v1-interface-label');versionLabel.textContent='Versión de interfaz';
 const versions=make('div',null,'v1-versions');versions.setAttribute('role','group');versions.setAttribute('aria-label','Versión de interfaz');
 const versionKeys=['complete','intermediate','simple'],versionHints=['Completa · todas las herramientas','Intermedia · accesos y resumen','Esencial · tarea principal'];const versionHint=make('p',null,'v1-version-hint');versionHint.setAttribute('aria-live','polite');const versionButtons=versionKeys.map((key,i)=>{const b=button(null,'Versión '+(i+1));b.textContent='Versión '+(i+1);b.dataset.versionKey=key;b.setAttribute('aria-pressed','false');b.addEventListener('click',()=>{const setting=$('#msExperienceSetting'),select=$('#msExperienceLevel');if(!enabled()||!available(setting)||!available(select)||!['admin','supervisor','employee'].includes(window.PanaderiaAuth.user.role)||select.value===key)return;if(window.PanaderiaAuth.user.role==='employee'){setOpen(false,true);if(home.classList.contains('active'))content.scrollTop=0;}select.value=key;select.dispatchEvent(new Event('change',{bubbles:true}));if(body.dataset.msExperience===key){setOpen(false,true);if(home.classList.contains('active'))content.scrollTop=0;}else{select.value=body.dataset.msExperience||select.value;}schedule();});return b;});versions.append(...versionButtons);versionBox.append(versionLabel,versions,versionHint);
 const drawerEnd=make('div',null,'v1-drawer-end'),logout=button(null,'Salir','bi-box-arrow-right'),logoutText=make('span'),revision=make('small');logoutText.textContent='Salir';logout.append(logoutText);revision.textContent='MATTSYSTEM V1';drawerEnd.append(logout,revision);footer.append(versionBox,drawerEnd);side.prepend(drawerHeader,drawer,footer);
 const dock=make('nav','msV1Dock');dock.hidden=true;dock.setAttribute('aria-label','Accesos de uso diario');main.append(dock);
 const context=make('div','msV1Context');context.hidden=true;const branchIcon=make('i',null,'bi bi-geo-alt');branchIcon.setAttribute('aria-hidden','true');const branchText=make('span');const contextVersion=make('span',null,'v1-context-version');context.append(branchIcon,branchText,contextVersion);const homeHeading=home.querySelector(':scope > .page-heading'),businessIdentity=$('#readinessBusinessIdentity',home);if(homeHeading&&businessIdentity)homeHeading.before(businessIdentity);const greetingHeading=homeHeading?.querySelector('h1'),planLabels=homeHeading?.querySelector('.ms-home-labels');if(greetingHeading&&planLabels)planLabels.before(greetingHeading);if(homeHeading)homeHeading.after(context);else home.prepend(context);
 const attention=button('msV1Attention','Ver notificaciones','bi-exclamation-circle');attention.hidden=true;const attentionText=make('span'),attentionLink=make('span');attentionLink.textContent='Ver';attention.append(attentionText,attentionLink);context.after(attention);

 // The home screen is a launcher, not an accordion. Original dashboard data remains
 // mounted, with its own full review screen and existing permissions/actions.
 const launch=make('section','msHomeLaunch'),launchTitle=make('h2'),launchGrid=make('div',null,'ms-home-launch-grid');
 launchTitle.textContent='Accesos rápidos';launch.append(launchTitle,launchGrid);context.after(launch);
 const backHome=button('msHomeBack','Volver al inicio','bi-arrow-left');const backLabel=make('span');backLabel.textContent='Volver al inicio';backHome.append(backLabel);context.after(backHome);

 // A single, full-width daily overview; existing detail views stay mounted.
 const hero=make('section','msHomeHero'),heroIcon=make('div',null,'ms-home-hero-icon'),heroBody=make('div',null,'ms-home-hero-body'),heroName=make('h2'),heroGreeting=make('p'),heroMeta=make('div',null,'ms-home-hero-meta'),heroBranch=make('span'),heroCash=make('span',null,'ms-home-cash');heroMeta.append(heroBranch,heroCash);heroBody.append(heroName,heroGreeting,heroMeta);hero.append(heroIcon,heroBody);home.prepend(hero);
 const primaryActions=make('section','msHomePrimaryActions');primaryActions.hidden=true;primaryActions.setAttribute('aria-label','Acciones principales');hero.after(primaryActions);
 const overview=make('section','msHomeOverview'),overviewHead=make('div',null,'ms-home-section-head'),overviewTitle=make('h2'),period=make('select','msHomePeriod'),metrics=make('div',null,'ms-home-metrics');
 period.setAttribute('aria-label','Período');for(const [v,label] of [['today','Hoy'],['week','Últimos 7 días'],['month','Este mes']])period.add(new Option(label,v));overviewHead.append(overviewTitle,period);const control=make('div','msHomeControl','mt-2');control.hidden=true;overview.append(overviewHead,metrics,control);home.append(overview);
 const chart=make('section','msHomeChart'),chartHead=make('div',null,'ms-home-section-head'),chartTitle=make('h2'),chartPeriod=make('span',null,'ms-home-period-label'),chartBody=make('div',null,'ms-home-chart-body'),chartLegend=make('div',null,'ms-home-chart-legend');
 const chartSource=make('select','msHomeChartSource');chartSource.setAttribute('aria-label','Origen del gráfico');chartSource.add(new Option('Ventas y gastos','operational'));chartSource.add(new Option('Movimientos generales','general'));chartSource.hidden=true;chartHead.append(chartTitle,chartPeriod);chart.append(chartHead,chartSource,chartBody,chartLegend);home.append(chart);
 const activity=make('section','msClientHomeActivity'),activityHead=make('div',null,'ms-home-section-head'),activityTitle=make('h2'),activityButton=button(null,'Ver todo'),activityList=make('div',null,'ms-home-activity-list');activityTitle.textContent='Actividad reciente';activityButton.textContent='Ver todo';activityHead.append(activityTitle,activityButton);activity.append(activityHead,activityList);home.append(activity);
 const homeMoney=n=>'Gs. '+Number(n).toLocaleString('es-PY',{maximumFractionDigits:0});
 const localDay=()=>{const p=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Asuncion',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date());return ['year','month','day'].map(k=>p.find(x=>x.type===k).value).join('-');};
 const dayShift=(day,offset)=>{const d=new Date(day+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+offset);return d.toISOString().slice(0,10);};
 const locale=()=>({es:'es-PY',en:'en-US',pt:'pt-BR'}[document.documentElement.lang.split('-')[0]]||'es-PY');
 const put=(el,value)=>{value=String(value??'');if(el.textContent!==value)el.textContent=value;};
 const sum=(rows,key,from,to)=>rows.filter(r=>r.day>=from&&r.day<=to).reduce((a,r)=>a+Math.max(0,Number(r[key])||0),0);
 let boardKey='',boardData=null,boardAt=0,boardBusy=false,boardEpoch=0,boardRevision=0,boardQueued=false,boardSignature='',activityRoute='',boardSource='';
 function clearBoard(){boardEpoch++;boardKey='';boardData=null;boardAt=0;boardBusy=false;boardSignature='';boardSource='';period.value='today';chartSource.value='operational';chartSource.hidden=true;metrics.replaceChildren();control.replaceChildren();control.hidden=true;chartBody.replaceChildren();chartLegend.replaceChildren();chartLegend.hidden=true;delete chart.dataset.chartState;activityList.replaceChildren();heroCash.hidden=true;}
 function buildBoard(items){
  if(!enabled()||window.PanaderiaAuth?.user?.role==='employee'||!home.classList.contains('active'))return;
  const u=window.PanaderiaAuth.user,branch=window.MattsystemClientBranchLabel?.()||'',day=localDay(),branchKey=window.MattsystemHomeBranchKey?.()||'';
  const access=JSON.stringify([u.id,u.businessId||u.business_id,u.role,u.permissions,u.license?.modules,branchKey,items.map(i=>i.key)]);
  if(access!==boardKey){clearBoard();boardKey=access;}
  put(heroName,$('#readinessBusinessTitle')?.textContent?.trim()||u.businessName||'Mi negocio');put(heroGreeting,$('#dashboardGreeting')?.textContent||'¡Buen día!');
  const weekday=new Intl.DateTimeFormat(locale(),{weekday:'long',timeZone:'America/Asuncion'}).format(new Date());put(heroBranch,[branch,weekday].filter(Boolean).join(' · '));
  const icon='bi-shop-window';if(!heroIcon.firstChild)heroIcon.append(drawIcon(icon));
  const availableData=boardData?.data||{},general=window.MattsystemHomeGeneralData?.()||null,has=key=>items.some(i=>i.key===key);
  const wantsSales=has('sales'),wantsCash=has('cash'),wantsOrders=has('pedidos')||has('delivery');
  const sales=wantsSales?availableData.sales:null,cash=wantsCash?availableData.cash:null,orders=wantsOrders?availableData.delivery:null;
  const useGeneral=!wantsSales&&!wantsCash&&!!general,showGeneral=!!general&&has('movimientos');
  chartSource.hidden=!(showGeneral&&(wantsSales||wantsCash));
  if(!showGeneral)chartSource.value='operational';
  const financeRows=useGeneral?general.days:null,canShowSales=!!sales,canShowCash=!!cash,canShowOrders=!!orders;
  heroCash.hidden=!canShowCash;heroCash.className='ms-home-cash'+(cash?.cashOpen?' is-open':' is-closed');if(canShowCash)put(heroCash,cash.cashOpen?'Caja abierta':'Caja cerrada');
  const from=period.value==='month'?day.slice(0,7)+'-01':period.value==='week'?dayShift(day,-6):day;
  const title=period.value==='month'?'Este mes':period.value==='week'?'Últimos 7 días':'Hoy';
  const fields=[];
  if(wantsSales)fields.push(['Ventas',canShowSales?homeMoney(sum(sales.days,'amount',from,day)):'—','sales']);
  if(wantsCash)fields.push(['Gastos',canShowCash?homeMoney(sum(cash.days,'amount',from,day)):'—','cash']);
  if(useGeneral)fields.push(['Ingresos',homeMoney(sum(financeRows,'income',from,day)),'movimientos'],['Gastos',homeMoney(sum(financeRows,'expense',from,day)),'movimientos']);
  const industry=u.businessConfig?.industry,orderLabel=industry==='panaderias'?'Encargos':isGastro()?'Pedidos':(items.find(i=>['pedidos','delivery'].includes(i.key))?.label||'Pedidos');
  if(wantsOrders){fields.push([orderLabel,canShowOrders?String(sum(orders.days,'count',from,day)):'—','pedidos'],[isGastro()?'En preparación':'Pendientes',canShowOrders?String(sum(orders.days,isGastro()?'preparing':'pending',from,day)):'—',isGastro()?'cocina':'pedidos']);}
  else if(wantsSales)fields.push(['Ventas registradas',canShowSales?String(sum(sales.days,'count',from,day)):'—','sales']);
  else if(useGeneral)fields.push(['Movimientos',String(sum(financeRows,'count',from,day)),'movimientos']);
  const series=[],generalChart=useGeneral||(showGeneral&&chartSource.value==='general');
  if(generalChart)series.push(['Ingresos',general.days,'income'],['Gastos',general.days,'expense']);else{if(sales)series.push(['Ventas',sales.days,'amount']);if(cash)series.push(['Gastos',cash.days,'amount']);}
  const bins=[];
  if(period.value==='month'){for(let i=0;i<31;i+=7){const start=dayShift(from,i);if(start>day)break;const end=dayShift(start,6)>day?day:dayShift(start,6);bins.push({start,end,label:start===end?String(Number(start.slice(-2))):Number(start.slice(-2))+'–'+Number(end.slice(-2))});}}
  else for(let d=from;d<=day;d=dayShift(d,1))bins.push({start:d,end:d,label:period.value==='today'?'Hoy':new Intl.DateTimeFormat(locale(),{weekday:'short',timeZone:'UTC'}).format(new Date(d+'T12:00:00Z')).replace('.','')});
  const values=bins.map(b=>series.map(v=>sum(v[1],v[2],b.start,b.end)));
  const src=orders?'pedidos':sales?'sales':cash?'cash':useGeneral?'movimientos':'';
  const level=body.dataset.msExperience||'complete';
  if(level==='complete'&&canShowSales&&wantsOrders)fields.push(['Ventas registradas',String(sum(sales.days,'count',from,day)),'sales']);
  if(level==='complete'&&canShowSales&&canShowCash)fields.push(['Ventas menos gastos',homeMoney(sum(sales.days,'amount',from,day)-sum(cash.days,'amount',from,day)),'reports']);
  if(level==='complete'&&useGeneral)fields.push(['Saldo',homeMoney(sum(financeRows,'income',from,day)-sum(financeRows,'expense',from,day)),'movimientos']);
  const recent=(orders?.recent||sales?.recent||cash?.recent||(useGeneral?general?.recent:null)||[]).slice(0,level==='simple'?1:3);
  const chartHasSources=wantsSales||wantsCash||showGeneral||useGeneral,chartIncomplete=!generalChart&&(wantsSales&&!sales||wantsCash&&!cash);
  // A new scope has not finished its first read, even before the request is marked busy.
  // Keep loading distinct from a completed failed read and from a confirmed zero period.
  const boardPending=boardBusy||(boardAt===0&&typeof window.MattsystemHomeData==='function'),chartPending=!generalChart&&boardPending;
  const alerts=navigator.onLine?[['Pedidos con más de 24 h',orders?.attention?.delayed,has('pedidos')?'pedidos':'delivery'],['Cierres con diferencia (30 días)',cash?.attention?.differences,'cash'],['Arqueos pendientes',cash?.attention?.pending,'cash'],['Productos sin stock',availableData.inventory?.attention?.out,'inventory'],['Productos con stock bajo',availableData.inventory?.attention?.low,'inventory']].filter(([,n,route])=>has(route)&&Number(n)>0):[];
  const key=JSON.stringify([access,title,fields,alerts,series.map(v=>v[0]),bins,values,recent,src,level,generalChart,showGeneral,chartHasSources,chartIncomplete,!!boardData,boardPending,chartPending,navigator.onLine,locale()]);
  if(key===boardSignature)return;boardSignature=key;
  put(overviewTitle,title);overview.hidden=!fields.length&&!alerts.length;metrics.replaceChildren();control.replaceChildren();control.hidden=!alerts.length;
  if(alerts.length){const heading=make('h3',null,'fs-6 mb-2');heading.textContent='Por revisar';control.append(heading);for(const [label,value,route] of alerts){const item=button(null,label);item.className='btn btn-outline-bakery w-100 d-flex justify-content-between align-items-center gap-2 text-start mb-1';const caption=make('span'),badge=make('strong',null,'badge bg-warning text-dark');caption.textContent=label;badge.textContent=String(value);item.append(caption,badge);item.addEventListener('click',()=>go(route));control.append(item);}}
  for(const [label,value,route] of fields){const target=items.find(i=>i.key===route)||(route==='pedidos'?items.find(i=>i.key==='delivery'):null);const el=target?button(null,label):make('div');el.className='ms-home-metric';const a=make('span'),b=make('strong');a.textContent=label;b.textContent=value;const glyph=drawIcon(({sales:'sales',cash:'cash',pedidos:'bi-bag-check',cocina:'bi-fire',reports:'reports',movimientos:'bi-arrow-left-right'}[route]||'bi-grid'));el.append(glyph,a,b);if(target)el.addEventListener('click',()=>go(target.key));metrics.append(el);}
  chart.hidden=!chartHasSources;chartBody.replaceChildren();chartLegend.replaceChildren();chartLegend.hidden=true;put(chartPeriod,title);
  const heading=generalChart?'Movimientos generales':series.length?series.map(v=>v[0]).join(' y '):'Ventas y gastos';
  put(chartTitle,chartSource.hidden?heading:'Actividad financiera');
  const max=Math.max(0,...values.flat());
  if(series.length&&max>0){
   chart.dataset.chartState='data';chartLegend.hidden=false;
   const step=Math.max(1,10**Math.floor(Math.log10(max/4||1))),ceiling=Math.max(4,Math.ceil(max/(step*4))*step*4);
   const axis=make('div',null,'ms-home-axis'),plot=make('div',null,'ms-home-plot');plot.style.setProperty('--ms-chart-columns',String(bins.length));axis.setAttribute('aria-label','Importes en guaraníes');
   for(let i=4;i>=0;i--){const label=make('span');label.textContent=new Intl.NumberFormat(locale(),{notation:'compact',maximumFractionDigits:1}).format(ceiling*i/4);axis.append(label);}
   for(let i=0;i<bins.length;i++){const group=make('div',null,'ms-home-bar-group'),bars=make('div',null,'ms-home-bars'),label=make('span',null,'ms-home-day');label.textContent=bins[i].label;for(let j=0;j<series.length;j++){const bar=make('div',null,'ms-home-bar '+(series[j][0]==='Gastos'?'expense':'income'));bar.style.height=(values[i][j]/ceiling*100)+'%';bar.classList.toggle('is-zero',values[i][j]===0);bar.title=series[j][0]+' · '+bins[i].start+(bins[i].end!==bins[i].start?' – '+bins[i].end:'')+': '+homeMoney(values[i][j]);bar.setAttribute('aria-label',bar.title);bars.append(bar);}group.append(bars,label);plot.append(group);}
   chartBody.append(axis,plot);
   for(const [name,rows,key] of series){const li=make('div',null,'ms-home-legend-item'),dot=make('i',null,name==='Gastos'?'expense':'income'),label=make('span'),amount=make('strong');label.textContent=name;amount.textContent=homeMoney(sum(rows,key,from,day));li.append(dot,label,amount);chartLegend.append(li);}
  }else{
   const hasConfirmedEmpty=series.length>0&&!chartIncomplete&&!chartPending&&navigator.onLine;
   chart.dataset.chartState=hasConfirmedEmpty?'empty':!navigator.onLine?'offline':chartPending?'loading':'unavailable';
   const empty=make('div',null,hasConfirmedEmpty?'ms-home-zero-note':'ms-home-chart-empty');
   const icon=make('div',null,'ms-home-empty-icon');icon.append(drawIcon('reports'));icon.setAttribute('aria-hidden','true');
   const label=make('span');label.textContent=hasConfirmedEmpty?'Sin movimientos en este período':!navigator.onLine?'Sin conexión':chartPending?'Cargando indicadores…':'Indicadores no disponibles';empty.append(icon,label);
   if(hasConfirmedEmpty&&period.value!=='month'){const more=button(null,'Ver este mes');more.textContent='Ver este mes';more.addEventListener('click',()=>{period.value='month';buildBoard(actual());});empty.append(more);}
   chartBody.append(empty);
  }
  activity.hidden=!src&&!wantsSales&&!wantsCash&&!wantsOrders;activityList.replaceChildren();activityRoute=src==='pedidos'?(has('pedidos')?'pedidos':'delivery'):src;activityButton.hidden=!activityRoute||!has(activityRoute);
  const states={pending:'Pendiente',confirmed:'Confirmado',preparing:'En preparación',ready:'Listo',out_for_delivery:'En camino',delivered:'Entregado',cancelled:'Cancelado',completed:'Completado',income:'Ingreso',expense:'Gasto'};
  for(const r of recent){const row=make('div',null,'ms-home-activity-row'),icon=make('div',null,'ms-home-activity-icon'),label=make('div',null,'ms-home-activity-label'),name=make('strong'),time=make('small'),status=make('span',null,'ms-home-status'),amount=make('strong',null,'ms-home-activity-amount');icon.append(drawIcon(src==='pedidos'?'bi-bag-check':src==='sales'?'sales':'cash'));name.textContent=String(r.number||'—');const dt=new Date(r.created_at);time.textContent=Number.isFinite(dt.getTime())?new Intl.DateTimeFormat(locale(),String(r.created_at).length===10?{dateStyle:'short',timeZone:'UTC'}:{dateStyle:'short',timeStyle:'short',timeZone:'America/Asuncion'}).format(dt):'';label.append(name,time);status.textContent=states[r.status]||'—';status.classList.toggle('good',['ready','delivered','completed','income'].includes(r.status));status.classList.toggle('wait',['pending','confirmed','preparing'].includes(r.status));amount.textContent=homeMoney(r.amount);row.append(icon,label,status,amount);activityList.append(row);}
  if(!recent.length&&!activity.hidden){const empty=make('p',null,'ms-home-empty');empty.textContent=!navigator.onLine?'Sin conexión':boardPending?'Cargando actividad…':'Sin actividad reciente disponible';activityList.append(empty);}
  if(!navigator.onLine||wantsSales&&!sales||wantsCash&&!cash||wantsOrders&&!orders){const notice=make('p',null,'ms-home-empty');notice.textContent=!navigator.onLine?'Sin conexión · datos no actualizados':boardPending?(boardData?'Actualizando indicadores…':'Cargando indicadores…'):'Algunos indicadores no están disponibles';metrics.append(notice);}
 }
 // Reuse the latest scoped dashboard during ordinary navigation. Real operations
 // and branch/session events invalidate it, even if a request is already in flight.
 function queueBoardRefresh(){
  if(boardQueued)return;boardQueued=true;
  requestAnimationFrame(()=>{boardQueued=false;refreshBoard();});
 }
 function invalidateBoard(){boardRevision++;boardAt=0;queueBoardRefresh();}
 function refreshBoard(force=false){
  if(document.hidden||!enabled()||window.PanaderiaAuth?.user?.role==='employee'||!home.classList.contains('active')||home.dataset.msHomeView!=='launch')return;
  const items=actual();buildBoard(items);
  if(boardBusy||!navigator.onLine||(!force&&Date.now()-boardAt<45000)||!window.MattsystemHomeData)return;
  const epoch=boardEpoch,key=boardKey,revision=boardRevision;boardBusy=true;boardAt=Date.now();buildBoard(items);
  Promise.resolve(window.MattsystemHomeData()).then(data=>{if(epoch!==boardEpoch||key!==boardKey||revision!==boardRevision||!enabled())return;boardData=data;}).catch(()=>{}).finally(()=>{
   if(epoch!==boardEpoch||key!==boardKey)return;
   boardBusy=false;buildBoard(actual());
   if(revision!==boardRevision)queueBoardRefresh();
  });
 }
 period.addEventListener('change',()=>buildBoard(actual()));chartSource.addEventListener('change',()=>buildBoard(actual()));activityButton.addEventListener('click',()=>{if(activityRoute)go(activityRoute);});
 window.addEventListener('online',invalidateBoard);window.addEventListener('offline',()=>{boardSignature='';buildBoard(actual());});
 document.addEventListener('visibilitychange',()=>{if(!document.hidden)refreshBoard();});
 window.addEventListener('panaderia:pagenavigate',queueBoardRefresh);
 for(const ev of ['panaderia:branch-changed','mattsystem:client-branch-ready','panaderia:authenticated','mattsystem:operation-recorded','mattsystem:sale-changed','mattsystem:home-data-changed','panaderia:expenses-saved'])window.addEventListener(ev,invalidateBoard);
 setInterval(()=>refreshBoard(),45000);
 let launchSignature='';
 function homeView(view){
  if(home.dataset.msHomeView!==view)home.dataset.msHomeView=view;
  if(view==='summary'){
   for(const d of home.querySelectorAll('details'))if(!d.hidden&&!d.open)d.open=true;
   requestAnimationFrame(()=>window.dispatchEvent(new Event('resize')));
  }
  content.scrollTop=0;if(view==='launch')requestAnimationFrame(()=>refreshBoard());
 }
 backHome.addEventListener('click',()=>{homeView('launch');(primaryActions.querySelector('button')||launchGrid.querySelector('button'))?.focus({preventScroll:true});});
 function syncLauncher(items,level){
  if(window.PanaderiaAuth?.user?.role==='employee'){primaryActions.hidden=true;primaryActions.replaceChildren();launchGrid.replaceChildren();launchSignature='';return;}
  if(!home.dataset.msHomeView)home.dataset.msHomeView='launch';
  const priority=isGastro()?['pedidos','cash','productos','carta','inventory','reports','cocina','repartos','sales','catalogo','movimientos','notas']:['sales','cash','productos','inventory','pedidos','movimientos','notas','reports','customers','catalogo'];
  const routine=daily(items).filter(i=>i.key!=='dashboard');
  const keys=[...new Set([...routine.map(i=>i.key),...priority])].filter(k=>k!=='dashboard');
  const preferred=keys.map(k=>items.find(i=>i.key===k)).filter(Boolean);
  const more=items.filter(i=>!['dashboard','account','notificaciones','search','info','contacto-soporte','guia-uso'].includes(i.key)&&!preferred.some(p=>p.key===i.key));
  const limit=level==='simple'?4:level==='complete'?10:6;
  const entries=[...preferred,...more].slice(0,limit),main=entries.slice(0,3),secondary=entries.slice(main.length);
  const canReview=items.some(i=>i.key==='dashboard');
  const next=JSON.stringify([entries.map(i=>[i.key,i.label,i.icon,shortLabel(i)]),canReview,level]);
  if(next!==launchSignature){
   launchSignature=next;
   primaryActions.replaceChildren(...main.map((i,index)=>{const b=navButton(i,true);b.dataset.msHomePrimary=String(index===0);return b;}));primaryActions.hidden=!main.length;
   launchGrid.replaceChildren(...secondary.map(i=>navButton(isGastro()?{...i,label:({pedidos:'Pedidos',productos:'Disponibilidad',cash:'Caja',carta:'Carta'}[i.key]||i.label)}:i)));
   if(canReview){const b=button(null,'Resumen del negocio','reports'),label=make('span');label.textContent='Resumen del negocio';b.append(label);b.dataset.msHomeSummary='';b.addEventListener('click',()=>{if(!enabled()||!actual().some(i=>i.key==='dashboard'))return;homeView('summary');backHome.focus({preventScroll:true});});launchGrid.append(b);}
  }
  if(home.dataset.msHomeView==='summary')for(const d of home.querySelectorAll('details'))if(!d.hidden&&!d.open)d.open=true;
 }
 const enabled=()=>{const u=window.PanaderiaAuth?.user;return !!(u&&['admin','supervisor','employee'].includes(u.role)&&!u.isPlatformAdmin&&!u.is_platform_admin&&u.license?.valid===true&&body.hasAttribute('data-ms-client-session')&&!body.classList.contains('auth-locked')&&!body.classList.contains('platform-admin')&&!body.classList.contains('admin-support-mode'));};
 const available=el=>!!el&&!el.hidden&&!el.disabled&&!el.classList.contains('d-none')&&!el.classList.contains('disabled')&&el.getAttribute('aria-hidden')!=='true'&&el.getAttribute('aria-disabled')!=='true'&&!el.classList.contains('admin-only-menu');
 const labelOverrides={dashboard:'Inicio',modulos:'Herramientas',cocina:'Cocina',repartos:'Repartos',catalogo:'Mi catálogo online',reports:'Informes',info:'Mi suscripción','contacto-soporte':'Contactar a soporte','guia-uso':'Guía de uso'};
 const isGastro=()=>['restaurantes','cafeterias_bares'].includes(window.PanaderiaAuth?.user?.businessConfig?.industry);
 const agendaIndustries=new Set(['barberias_peluquerias','centros_estetica','empresas_servicios']);
 const workshopIndustries=new Set(['talleres_mecanicos','reparacion_celulares_computadoras']);
 function salesLabel(industry){return agendaIndustries.has(industry)?'Agenda y ventas':workshopIndustries.has(industry)?'Órdenes de trabajo y ventas':null;}
 const nativeRoutes={dashboard:'dashboard',movements:'movimientos',invoices:'notas',products:'productos',employees:'empleados',delivery:'pedidos'};
 const groups=[['Principal',['dashboard','dispositivos','notificaciones']],['Ventas y pedidos',['sales','cash','pedidos','carta','cocina','repartos','catalogo','delivery','waiter','bar','sector','reservations','appointments','orders']],['Productos e inventario',['productos','products','inventory','recipes','production','waste','scanner']],['Compras y contactos',['purchases','suppliers','customers','fidelidad']],['Finanzas',['movimientos','notas','receivables','reports','expenses','commissions']],['Negocio y equipo',['empleados','employees','branches','users','configuracion','info','modulos']],['Cuenta y ayuda',['account','guia-uso','contacto-soporte','search']]];

 const extraAdmin=new Set(['erp','admin-inicio','administracion','salud-sistema','actividad','seguridad','reportes-globales','accesos-rapidos','novedades']);
 const modePages={cashier:['pedidos','carta','modulos','notificaciones','info'],kitchen:['cocina','notificaciones','info'],dispatch:['repartos','notificaciones','info']};
 function actual(){
  if(!enabled())return [];
  const staff=window.PanaderiaAuth.user.role==='employee'&&body.dataset.staffMode,mode=staff||body.dataset.msOwnerWorkMode, items=new Map();
  for(const link of $$('.nav-link[data-page-link],.ms-eight-module[data-client-module]',nav)){
   if(!available(link))continue;
   const page=link.dataset.pageLink,key=page||link.dataset.clientModule;
   if(!key||key.startsWith('admin-')||extraAdmin.has(key))continue;
   // These are existing gastronomic-only routes. Non-gastronomic order modules keep their own keys.
   if(!isGastro()&&['cocina','repartos','carta','bar','waiter'].includes(key))continue;
   if(staff&&['info','notificaciones'].includes(page))continue;
   if(mode&&!(staff&&page==='dashboard')&&(page?!modePages[mode]?.includes(page):!(mode==='cashier'&&['cash','sales'].includes(key))))continue;
   if(!page){const card=$$('.licensed-module-card[data-module-key]',document).find(x=>x.dataset.moduleKey===key);if(!card||card.disabled||card.getAttribute('aria-disabled')==='true'||card.getAttribute('aria-hidden')==='true')continue; /* Search-hidden licensed cards remain available. */}
   // Active delivery service may be disabled; retain a real dispatch route if the existing system allows pending deliveries.
   const industry=window.PanaderiaAuth?.user?.businessConfig?.industry;
   const sectorLabel=(key==='sales'&&salesLabel(industry))||(industry==='panaderias'?{pedidos:'Encargos y retiros',delivery:'Encargos y retiros',production:'Producción'}[key]:/barber|peluquer|estetic|servicio|taller|reparacion/i.test(industry||'')&&key==='cash'?'Caja y cobros':null);
   const label=(isGastro()?{sales:'Ventas',cash:'Caja',pedidos:'Caja de pedidos',productos:'Platos y disponibilidad',inventory:'Inventario',recipes:'Recetas',production:'Producción',purchases:'Compras',suppliers:'Proveedores',customers:'Clientes',branches:'Sucursales',movimientos:'Movimientos (ingresos y gastos)'}[key]:sectorLabel)||labelOverrides[key]||link.querySelector('span')?.textContent?.trim()||link.textContent.trim();
   const icon=[...(link.querySelector('i')?.classList||[])].find(x=>x.startsWith('bi-'))||'bi-grid';
   const current=page?link.classList.contains('active')||link.getAttribute('aria-current')==='page':!!$('.licensed-module-card.is-current[data-module-key="'+CSS.escape(key)+'"]');
   items.set(key,{key,label,icon,link,active:current});
  }
  for(const card of $$('.licensed-module-card[data-module-key]',document)){
   const key=card.dataset.moduleKey;if(!key||!available(nav.querySelector('[data-page-link=modulos]'))||items.has(key)||items.has(nativeRoutes[key])||nav.querySelector('[data-client-module="'+CSS.escape(key)+'"]')||card.disabled||card.getAttribute('aria-disabled')==='true'||card.getAttribute('aria-hidden')==='true')continue;
   if(mode&&!(mode==='cashier'&&['cash','sales'].includes(key)))continue;
   const label=(key==='sales'&&salesLabel(window.PanaderiaAuth?.user?.businessConfig?.industry))||(isGastro()?{sales:'Ventas',cash:'Caja',inventory:'Inventario',recipes:'Recetas',production:'Producción',purchases:'Compras',suppliers:'Proveedores',customers:'Clientes',branches:'Sucursales'}[key]:null)||card.querySelector('strong')?.textContent?.trim()||card.textContent.trim();
   const icon=[...(card.querySelector('i')?.classList||[])].find(x=>x.startsWith('bi-'))||'bi-grid';
   items.set(key,{key,label,icon,link:card,active:card.classList.contains('is-current')});
  }
  for(const [alias,native] of Object.entries(nativeRoutes)){if(alias!==native&&items.has(native)&&items.has(alias))items.delete(alias);}
  if([...items.values()].some(x=>x.active&&(x.link.dataset.clientModule||x.link.dataset.moduleKey))&&items.has('modulos'))items.get('modulos').active=false;
  const account=$('#accountMenuToggle'),search=$('#msOwnerSearch'),toolbar=$('#msOwnerToolbar');
  if(available(account))items.set('account',{key:'account',label:'Mi cuenta',icon:'bi-person-circle',link:account,active:false});
  if(available(search)&&available(toolbar))items.set('search',{key:'search',label:'Buscar apartados',icon:'bi-search',link:search,active:false});
  return [...items.values()];
 }
 const shortLabel=(x)=>{const u=window.PanaderiaAuth?.user,industry=u?.businessConfig?.industry||'';
  // Sales already hosts the sector-work agenda and job board. These are shortcuts to Sales, not new modules.
  if(x.key==='sales'){if(workshopIndustries.has(industry))return 'Órdenes';if(agendaIndustries.has(industry))return 'Agenda';}
  if(['productos','products'].includes(x.key)){if(isGastro())return 'Platos';if(agendaIndustries.has(industry))return 'Servicios';if(workshopIndustries.has(industry))return 'Repuestos';}
  if(industry==='panaderias'&&['pedidos','delivery'].includes(x.key))return 'Encargos';
  if(/barber|peluquer|estetic|servicio|taller|reparacion/i.test(industry)&&x.key==='cash')return 'Cobros';
  return ({pedidos:'Pedidos',productos:'Stock',movimientos:'Movimientos',notificaciones:'Alertas',modulos:'Módulos',configuracion:'Ajustes',receivables:'Cobros',catalogo:'Catálogo',inventory:'Inventario',cash:'Caja',sales:'Ventas',production:'Producir'}[x.key]||x.label.split(' y ')[0]);};
 // Profile and industry only change shortcut order; actual() remains the single route/permission filter.
 const employeeShortcutPriority={waiter:['pedidos','waiter','carta','sales','cash'],cashier:['cash','pedidos','sales','carta','productos'],kitchen:['cocina','production','recipes','productos','inventory'],dispatch:['repartos','delivery','pedidos','customers'],sales:['sales','productos','cash','customers','inventory','pedidos'],inventory:['inventory','productos','purchases','suppliers','production','recipes'],services:['sales','appointments','sector','orders','customers','cash','productos']};
 function employeeShortcutProfile(u){
  if(u?.role!=='employee')return null;
  const state=window.MattsystemEmployeeWorkspace?.getState?.();
  // The employee workspace owns the selected profile. Ignore a previous tenant/session snapshot.
  const scope=JSON.stringify([u.id,u.businessId||u.business_id,u.permissions,u.license?.modules,u.businessConfig?.modules,u.businessConfig?.industry]);
  return state?.scope===scope?state.effectiveProfile:null;
 }
 function daily(items){
  const u=window.PanaderiaAuth?.user,industry=u?.businessConfig?.industry||'',match=(rx)=>items.filter(x=>rx.test(x.label)).map(x=>x.key);
  const gastro=['restaurantes','cafeterias_bares'].includes(industry),bakery=/panader/i.test(industry),services=/barber|peluquer|estetic|servicio|taller|reparacion/i.test(industry),workshop=/taller|reparacion/i.test(industry);
  const tasks=gastro?['pedidos','cash',...match(/mesero/i),'cocina','repartos','carta','sales']:bakery?['production',...match(/encargo|retiro/i),'pedidos','delivery','sales','cash','inventory','productos']:workshop?[...match(/orden.*trabajo|taller/i),'sales','cash','customers','inventory']:services?[...match(/agenda|cita|turno/i),'sales','cash','receivables','customers','notas']:['sales','cash','inventory','productos','pedidos','movimientos','notas'];
  const preferred=employeeShortcutPriority[employeeShortcutProfile(u)]||[];
  const sector=window.MattsystemIndustryProfiles?.forUser?.(u)?.priority||[];
  const order=['dashboard',...preferred,...tasks,...sector.flatMap(key=>[nativeRoutes[key]||key,key]),...items.filter(x=>groups[1][1].includes(x.key)||groups[2][1].includes(x.key)).map(x=>x.key)];
  return [...new Set(order)].map(key=>items.find(x=>x.key===key)).filter(Boolean).slice(0,5);
 }
 const isOpen=()=>side.classList.contains('open');
 function syncToggle(){if(!enabled())return;toggle.setAttribute('aria-controls','sidebar');toggle.setAttribute('aria-expanded',String(isOpen()));toggle.setAttribute('aria-label',isOpen()?'Cerrar menú':'Abrir menú');}
 let drawerOwnsInert=false;
 function syncDrawerAccessibility(){
  const open=enabled()&&isOpen();
  if(open){
   side.setAttribute('role','dialog');side.setAttribute('aria-modal','true');side.setAttribute('aria-label','Menú del negocio');
   if(!main.inert){main.inert=true;drawerOwnsInert=true;}
  }else{
   side.removeAttribute('role');side.removeAttribute('aria-modal');side.removeAttribute('aria-label');
   if(drawerOwnsInert){main.inert=false;drawerOwnsInert=false;}
  }
 }
 function setOpen(open,returnFocus=false){
  if(!enabled()&&open)return;
  side.classList.toggle('open',open);backdrop.classList.toggle('show',open);syncToggle();syncDrawerAccessibility();
  if(open)close.focus({preventScroll:true});else if(returnFocus)toggle.focus({preventScroll:true});
 }
 function modalActive(){return !!$('.modal.show,dialog[open],#accountMenuPanel:not([hidden])');}
 const brandDestination=items=>items.find(x=>x.key==='dashboard')||daily(items)[0]||items.find(x=>!['account','search'].includes(x.key));
 function go(key){
  const target=actual().find(x=>x.key===key);
  if(!target)return;
  // The original link is the single navigation path, including its existing permission and draft guards.
  if(key==='account'||key==='search'){setOpen(false);target.link.click();return;}
  if(key==='dashboard'&&home.classList.contains('active')){homeView('launch');content.scrollTo({top:0,behavior:'auto'});setOpen(false,true);return;}
  if(target.active){setOpen(false,true);return;}
  if(window.MattsystemClientNavigationGuard?.()===false)return;
  if(home.dataset.msHomeView==='summary')homeView('launch');setOpen(false);if(target.link.dataset.moduleKey){const entry=nav.querySelector('[data-page-link=modulos]');if(available(entry))entry.click();if($('#page-modulos')?.classList.contains('active')){if(typeof window.MattsystemOpenLicensedModule==='function')window.MattsystemOpenLicensedModule(target.key);else target.link.click();}}else target.link.click();content.scrollTop=0;
 }
 function navButton(item,short=false){const b=button(null,short?shortLabel(item):item.label,({cash:'cash',sales:'sales',reports:'reports',inventory:'bi-box-seam',production:'bi-box-seam',recipes:'bi-journal-text',purchases:'bi-bag-check',suppliers:'bi-person-circle',customers:'bi-person-circle',branches:'bi-shop-window',receivables:'cash'}[item.key]||item.icon));b.dataset.msV1Key=item.key;const text=make('span');text.textContent=short?shortLabel(item):item.label;b.append(text);if(!short&&item.key==='notificaciones'){const c=make('span',null,'v1-nav-count');c.hidden=true;b.append(c);}if(item.active)b.setAttribute('aria-current','page');b.addEventListener('click',()=>go(item.key));return b;}
 let signature='',queued=false,actor='',homeLevel='';
 function syncHomeLevel(level){
  const today=$('#msEasyToday'),period=$('#msClientPeriodFilter');
  if(today){
   let wrap=today.parentElement;
   if(!wrap.hasAttribute('data-v1-today-details')){
    wrap=make('details',null,'ms-experience-details');wrap.dataset.v1TodayDetails='';
    const summary=make('summary');summary.textContent='Mi negocio hoy';wrap.append(summary);today.before(wrap);wrap.append(today);
   }
   if(wrap.dataset.level!==level){wrap.dataset.level=level;wrap.open=true;wrap.classList.add('ms-experience-expanded');}
  }
  if(homeLevel!==level){homeLevel=level;if(period)period.open=level==='complete';}
 }
 function clearHomeLevel(){
  const wrap=$('[data-v1-today-details]');if(wrap){const today=$('#msEasyToday');if(today)wrap.before(today);wrap.remove();}homeLevel='';
 }

 function sync(){
  queued=false;
  if(!enabled()){
   if(body.hasAttribute('data-ms-v1-shell')){setOpen(false);delete body.dataset.msV1Shell;delete body.dataset.msV1Keyboard;const exp=$('#msExperienceLevel'),label=$('#msExperienceSetting span');if(label?.lastChild?.nodeType===3)label.lastChild.textContent=' Nivel de experiencia';if(exp)for(const [i,opt] of Array.from(exp.options).entries())if(versionKeys.includes(opt.value))opt.textContent=['Simple · Esencial','Intermedio · Más herramientas','Completo · Todo lo habilitado'][i];body.style.removeProperty('--ms-v1-height');}
   clearHomeLevel();clearBoard();delete home.dataset.msHomeView;launchSignature='';primaryActions.hidden=true;primaryActions.replaceChildren();launchGrid.replaceChildren();dock.hidden=true;context.hidden=true;attention.hidden=true;bell.hidden=true;drawer.replaceChildren();dock.replaceChildren();signature='';actor='';return;
  }
  const u=window.PanaderiaAuth.user,key=JSON.stringify([u.id,u.businessId,u.role,u.businessConfig?.industry,body.dataset.msOwnerWorkMode||'']);
  if(actor!==key){setOpen(false);actor=key;signature='';homeLevel='';homeView('launch');const onboarding=$('#msOnboardingDetails',home);if(onboarding)onboarding.open=false;}
  body.dataset.msV1Shell='';
  const items=actual(), shortcuts=daily(items);
  for(const icon of $$('#msClientDailyActions .ms-daily-action>i')){
   const iconName=[...icon.classList].find(x=>x.startsWith('bi-'));
   const aliases={'bi-cart':'sales','bi-cart3':'sales','bi-cash-stack':'cash','bi-boxes':'bi-box-seam','bi-box':'bi-box-seam','bi-bag':'bi-bag-check','bi-calendar-check':'bi-calendar-event','bi-calendar3':'bi-calendar-event','bi-calendar':'bi-calendar-event','bi-cash-coin':'cash','bi-wallet2':'cash','bi-people':'bi-people-fill','bi-bar-chart':'reports','bi-book':'bi-book-half','bi-gear':'bi-gear-fill','bi-receipt':'bi-receipt-cutoff','bi-plus-circle':'bi-plus-circle','bi-dash-circle':'bi-dash-circle','bi-truck':'bi-bicycle'};
   icon.replaceWith(drawIcon(aliases[iconName]||iconName));
  }
  // Only remove duplicate shortcuts when the same authorized destination exists in the drawer.
  const tabs=$('#erpTabs');if(tabs){const list=$$('[data-erp-tab]',tabs);for(const tab of list){const key=tab.dataset.erpTab;tab.toggleAttribute('data-v1-duplicate',items.some(i=>i.key===key||(key==='products'&&i.key==='productos')||(key==='delivery'&&i.key==='pedidos')));}tabs.toggleAttribute('data-v1-all-duplicated',list.length>0&&list.every(t=>t.hasAttribute('data-v1-duplicate')));}
  const sig=JSON.stringify([items.map(({key,label,icon,active})=>[key,label,icon,active]),shortcuts.map(x=>[x.key,shortLabel(x)])]);
  if(signature!==sig){
   signature=sig;const known=new Set(groups.flatMap(g=>g[1]));
   const sections=groups.map(([label,keys])=>[label,keys.map(k=>items.find(x=>x.key===k)).filter(Boolean)]);
   const others=items.filter(x=>!known.has(x.key));if(others.length)sections.splice(sections.length-1,0,['Otros módulos',others]);
   const focusedKey=drawer.contains(document.activeElement)?document.activeElement.dataset.msV1Key:null;
   const previousScroll=drawer.scrollTop;
   drawer.replaceChildren();for(const [label,entries] of sections){if(!entries.length)continue;const section=make('section'),heading=make('h2');heading.textContent=label;section.append(heading,...entries.map(x=>navButton(x)));drawer.append(section);}
   if(isOpen())drawer.scrollTop=previousScroll;
   if(focusedKey&&isOpen()){const restored=$$('[data-ms-v1-key]',drawer).find(el=>el.dataset.msV1Key===focusedKey);(restored||close).focus({preventScroll:true});}
   dock.replaceChildren(...shortcuts.map(x=>navButton(x,true)));dock.hidden=!shortcuts.length;
  }
  const safeHome=brandDestination(items);brand.disabled=!safeHome;const brandLabel=safeHome?'MATTSYSTEM — Ir a '+safeHome.label+' del negocio activo':'MATTSYSTEM';brand.setAttribute('aria-label',brandLabel);brand.title=brandLabel;
  const userName=String(u.name||'Mi cuenta');avatar.textContent=userName.trim().split(/\s+/).slice(0,2).map(w=>w[0]?.toUpperCase()||'').join('')||'M';
  $('#accountMenuToggle .avatar')?.setAttribute('data-v1-initials',avatar.textContent);
  const businessName=$('#readinessBusinessTitle')?.textContent?.trim()||u.businessName||'Mi negocio';
  const roles={admin:'Dueño',supervisor:'Supervisor',employee:'Empleado'},industryLabel=window.MattsystemIndustryProfiles?.forUser?.(u)?.label||(isGastro()?'Gastronomía':String(u.businessConfig?.industry||'').replace(/_/g,' '));
  business.textContent=[businessName,roles[u.role]||u.role].filter(Boolean).join(' · ');
  const setting=$('#msExperienceSetting'),experience=$('#msExperienceLevel');
  if(setting&&experience){const label=setting.querySelector('span');if(label&&label.lastChild?.nodeType===3)label.lastChild.textContent=' Versión de interfaz';for(const [i,opt] of Array.from(experience.options).entries())if(versionKeys.includes(opt.value)&&opt.textContent!=='Versión '+(versionKeys.indexOf(opt.value)+1))opt.textContent='Versión '+(versionKeys.indexOf(opt.value)+1);}
  for(const id of ['msDashboardExperienceLabel','msOpsExperienceLabel']){const label=document.getElementById(id),index=versionKeys.indexOf(experience?.value);if(label&&!label.hidden&&index>=0)label.textContent='Versión '+(index+1);}
  versionBox.hidden=!available(setting)||!['admin','supervisor','employee'].includes(u.role)||!experience||(u.role==='employee'&&!window.MattsystemEmployeeWorkspace);
  const appliedLevel=body.dataset.msExperience||experience?.value,index=versionKeys.indexOf(appliedLevel);
  if(u.role!=='employee')syncHomeLevel(appliedLevel);syncLauncher(items,appliedLevel);refreshBoard();
  for(const b of versionButtons){b.disabled=versionBox.hidden||!available(experience);b.setAttribute('aria-pressed',String(appliedLevel===b.dataset.versionKey));}
  const pending=$('#msExperienceLevelHint')?.textContent||'';
  versionHint.textContent=u.role==='employee'?pending:experience?.disabled?'Sincronizando preferencia…':/pendiente de sincronizar|guardado en este dispositivo/i.test(pending)?'Guardado en este dispositivo · pendiente de sincronizar':versionHints[index]||'Elegí tu versión de interfaz';
  contextVersion.textContent=index>=0?'Versión '+(index+1):'';
  logout.hidden=!available($('#logoutTopButton'));

  const select=$('#erpBranchSelect'),option=select?.selectedOptions?.[0];
  const branch=window.MattsystemClientBranchLabel?.()||(option&&select.value&&select.value!=='all'?option.textContent.trim():'');
  name.textContent=branch||businessName;
  business.textContent=[branch&&businessName!==branch?businessName:industryLabel,roles[u.role]||u.role].filter(Boolean).join(' · ');
  context.hidden=!branch;branchText.textContent=branch?'Sucursal activa: '+branch:'';
  bell.hidden=!items.some(x=>x.key==='notificaciones');const countEl=$('#notificationNavCount'),count=!bell.hidden&&countEl&&!countEl.hidden&&!countEl.classList.contains('d-none')?Number(countEl.textContent)||0:0;
  const navBadge=$('#msV1DrawerNav [data-ms-v1-key="notificaciones"] .v1-nav-count');if(navBadge){navBadge.hidden=count<=0;navBadge.textContent=count>99?'99+':String(count);}
  badge.hidden=count<=0;badge.textContent=count>99?'99+':String(count);bell.setAttribute('aria-label',count?'Notificaciones sin leer: '+count:'Notificaciones');
  attention.hidden=count<=0;attentionText.textContent=count===1?'1 notificación sin leer':count+' notificaciones sin leer';
  const panel=$('#licensedModulePanel');if(panel&&!panel.hidden&&panel.classList.contains('licensed-module-modal-open')){panel.removeAttribute('aria-modal');panel.setAttribute('role','region');panel.setAttribute('aria-labelledby','licensedModuleTitle');}
  if(panel&&!panel.hidden&&panel.classList.contains('licensed-module-modal-open')&&items.some(i=>i.key==='sales'&&i.active)){
   const heading=$('#licensedModuleTitle'),sector=salesLabel(u.businessConfig?.industry);
   if(heading&&sector&&heading.textContent!==sector)heading.textContent=sector;
  }
  syncToggle();syncDrawerAccessibility();viewport();
  window.MattsystemStartup?.check();
 }
 function schedule(){if(!queued){queued=true;requestAnimationFrame(sync);}}
 brand.addEventListener('click',()=>{if(!enabled())return;const target=brandDestination(actual());if(target)go(target.key);});
 bell.addEventListener('click',()=>go('notificaciones'));attention.addEventListener('click',()=>go('notificaciones'));close.addEventListener('click',()=>setOpen(false,true));logout.addEventListener('click',()=>{if(enabled()&&available($('#logoutTopButton'))&&window.MattsystemClientNavigationGuard?.()!==false){setOpen(false);$('#logoutTopButton').click();}});
 document.addEventListener('click',e=>{
  if(enabled()&&e.target.closest('#closeLicensedModule')&&window.MattsystemClientNavigationGuard?.()===false){e.preventDefault();e.stopImmediatePropagation();}
 },true);
 document.addEventListener('click',e=>{if(enabled()&&e.target.closest('#menuToggle')){e.preventDefault();e.stopImmediatePropagation();if(!modalActive())setOpen(!isOpen(),true);}},true);
 backdrop.addEventListener('click',()=>{if(enabled())setOpen(false,true);});
 document.addEventListener('keydown',e=>{
  if(!enabled())return;
  if(!isOpen()){
   if(e.key==='Escape'&&!modalActive()&&$('#licensedModulePanel:not([hidden]).licensed-module-modal-open')&&window.MattsystemClientNavigationGuard?.()===false){e.preventDefault();e.stopImmediatePropagation();}
   return;
  }
  if(e.key==='Escape'){e.preventDefault();e.stopImmediatePropagation();setOpen(false,true);return;}
  if(e.key!=='Tab')return;
  const focusable=$$('button:not(:disabled)',side).filter(el=>el.getClientRects().length&&getComputedStyle(el).visibility==='visible');
  if(!focusable.length){e.preventDefault();return;}
  const first=focusable[0],last=focusable.at(-1),active=document.activeElement;
  if(e.shiftKey&&(active===first||!side.contains(active))){e.preventDefault();last.focus();}
  else if(!e.shiftKey&&(active===last||!side.contains(active))){e.preventDefault();first.focus();}
 },true);
 // Touch navigation: leave the OS edge alone, accept a deliberate horizontal drag from the left half.
 const gestureBlocked='input,textarea,select,[contenteditable],[role=slider],[role=spinbutton],[role=combobox],.carousel,[data-carousel],.table-responsive,[data-no-swipe],dialog,.modal';
 let gesture=null,swipedUntil=0,swipedTarget=null;
 function horizontalScroller(el){for(let p=el;p&&p!==content&&p!==side;p=p.parentElement){const x=getComputedStyle(p).overflowX;if(/auto|scroll/.test(x)&&p.scrollWidth>p.clientWidth+3)return true;}return false;}
 document.addEventListener('click',e=>{
  if(!enabled()||performance.now()>=swipedUntil||!(e.target instanceof Element))return;
  const action=e.target.closest('button,a,[role=button]');if(action&&swipedTarget===action){e.preventDefault();e.stopImmediatePropagation();}
 },true);
 document.addEventListener('touchstart',e=>{
  gesture=null;if(!enabled()||modalActive()||e.touches.length!==1||!(e.target instanceof Element)||horizontalScroller(e.target)||e.target.closest(gestureBlocked))return;
  // Pinch zoom and a focused editor must never trigger navigation.
  if(window.visualViewport&&window.visualViewport.scale!==1)return;
  if(document.activeElement?.matches('input:not([type=button]):not([type=checkbox]):not([type=radio]),textarea,[contenteditable=true]'))return;
  const t=e.touches[0],open=isOpen(),edge=Math.min(240,innerWidth*.55);
  if(open?!side.contains(e.target):!(t.clientX>=18&&t.clientX<=edge&&content.contains(e.target)))return;
  gesture={id:t.identifier,x:t.clientX,y:t.clientY,open,time:performance.now(),locked:false,target:e.target.closest('button,a,[role=button]')};
 },{capture:true,passive:true});
 document.addEventListener('touchmove',e=>{
  const g=gesture;if(!g)return;
  if(e.touches.length!==1||!enabled()||modalActive()||isOpen()!==g.open){gesture=null;return;}
  const t=e.touches[0];if(t.identifier!==g.id){gesture=null;return;}
  const dx=t.clientX-g.x,dy=t.clientY-g.y,directed=g.open?-dx:dx;
  if(!g.locked){
   if(Math.abs(dy)>15&&Math.abs(dy)>=Math.abs(dx)*.8||directed < -14){gesture=null;return;}
   if(directed>=18&&directed>=Math.abs(dy)*1.55)g.locked=true;
  }
  // Only a confirmed horizontal drawer gesture cancels the default touch behavior.
  if(g.locked&&e.cancelable)e.preventDefault();
 },{capture:true,passive:false});
 document.addEventListener('touchcancel',()=>{gesture=null;},{capture:true,passive:true});
 document.addEventListener('touchend',e=>{
  const g=gesture;gesture=null;if(!g||!enabled()||modalActive()||isOpen()!==g.open)return;
  const t=Array.from(e.changedTouches).find(t=>t.identifier===g.id);if(!t)return;
  const dx=t.clientX-g.x,dy=t.clientY-g.y,directed=g.open?-dx:dx;
  if(!g.locked||performance.now()-g.time>1600||directed<56||directed<1.4*Math.abs(dy))return;
  if(e.cancelable)e.preventDefault();
  swipedUntil=performance.now()+400;swipedTarget=g.target;setOpen(!g.open,true);
 },{capture:true,passive:false});
 let baseline=0;
 function viewport(){
  if(!enabled())return;const vv=window.visualViewport;
  if(!vv||vv.scale!==1){body.style.removeProperty('--ms-v1-height');return;}
  const h=Math.round(vv.height);if(h>0)body.style.setProperty('--ms-v1-height',h+'px');
  const edit=document.activeElement?.matches('input:not([type=button]):not([type=checkbox]):not([type=radio]),textarea,[contenteditable=true]');
  if(!edit)baseline=h;
  const keyboard=!!edit&&baseline>h+100;body.toggleAttribute('data-ms-v1-keyboard',keyboard);
  if(keyboard&&content.contains(document.activeElement)){const box=document.activeElement.getBoundingClientRect(),area=content.getBoundingClientRect();if(box.bottom>area.bottom-12||box.top<area.top)document.activeElement.scrollIntoView({block:'nearest',inline:'nearest'});}
 }
 window.visualViewport?.addEventListener('resize',viewport);window.addEventListener('resize',viewport);document.addEventListener('focusin',()=>{if(enabled())requestAnimationFrame(viewport);});document.addEventListener('focusout',()=>requestAnimationFrame(viewport));
 new MutationObserver(schedule).observe(nav,{subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:['class','hidden','aria-hidden','aria-disabled','disabled','aria-current']});
 new MutationObserver(()=>{syncToggle();if(enabled())syncDrawerAccessibility();}).observe(side,{attributes:true,attributeFilter:['class']});
 new MutationObserver(schedule).observe(body,{attributes:true,attributeFilter:['class','data-ms-client-session','data-ms-owner-work-mode','data-ms-experience']});
 const grid=$('#licensedModulesGrid');if(grid)new MutationObserver(schedule).observe(grid,{subtree:true,childList:true,attributes:true,attributeFilter:['class','hidden','disabled','aria-hidden']});
 for(const el of [$('#msExperienceSetting'),$('#msExperienceLevel'),$('#logoutTopButton')])if(el)new MutationObserver(schedule).observe(el,{attributes:true,attributeFilter:['hidden','disabled','aria-hidden','class']});
 const modulePanel=$('#licensedModulePanel');if(modulePanel)new MutationObserver(schedule).observe(modulePanel,{attributes:true,attributeFilter:['class','hidden']});
 const identity=$('#readinessBusinessTitle');if(identity)new MutationObserver(schedule).observe(identity,{childList:true,characterData:true,subtree:true});
 document.addEventListener('change',e=>{if(e.target.id==='erpBranchSelect')schedule();});
 for(const event of ['panaderia:authenticated','panaderia:logout','panaderia:pagenavigate','panaderia:business-addons-ready','panaderia:branch-changed','mattsystem:erp-module-changed','mattsystem:client-branch-ready','mattsystem:experience-changed','ms:employee-interface-changed'])window.addEventListener(event,schedule);
 Promise.resolve(window.PanaderiaAuthReady).then(schedule,schedule);schedule();
})();

/* MATTSYSTEM: signed subscription payment portal. Keeps the legacy manual buttons available. */
(()=>{
 'use strict';
 const page=document.getElementById('page-info');
 if(!page||document.getElementById('msSubscriptionPortalLink'))return;
 const a=document.createElement('a');a.id='msSubscriptionPortalLink';a.href='/suscripcion.html';a.className='btn btn-bakery btn-sm';a.textContent='Gestionar suscripción';
 const panel=document.createElement('article');panel.id='msSubscriptionPortalCard';panel.className='panel settings-card mb-3';panel.hidden=true;
 const h=document.createElement('h3');h.textContent='Pagos y solicitudes';h.className='mb-1';const p=document.createElement('p');p.className='text-muted small mb-2';p.textContent='Enviá comprobantes, solicitá cambios o consultá el estado de tu suscripción.';
 panel.append(h,p,a);const old=document.getElementById('msCommercialSubscription');if(old)old.before(panel);else page.prepend(panel);
 const sync=()=>{const u=window.PanaderiaAuth?.user;panel.hidden=!u||u.role!=='admin'||u.isPlatformAdmin===true||u.is_platform_admin===true||!(u.businessId||u.business_id);};
 for(const e of ['panaderia:authenticated','panaderia:logout','panaderia:pagenavigate'])window.addEventListener(e,sync);Promise.resolve(window.PanaderiaAuthReady).then(sync);sync();
})();
/* MATTSYSTEM interface language preference: login, account, navigation and common headings. */
(()=>{
'use strict';
if(document.documentElement.dataset.msLanguageReady)return;
document.documentElement.dataset.msLanguageReady='true';
const names={es:'Español',en:'English',pt:'Português'},langs=Object.keys(names),rows=[["Seguridad","Security","Segurança"],["Tema","Theme","Tema"],["Idioma","Language","Idioma"],["Actividad financiera","Financial activity","Atividade financeira"],["Idioma / Language","Language","Idioma"],["Centro de gestión","Management center","Central de gestão"],["Usuarios y permisos","Users and permissions","Usuários e permissões"],["Cotizador comercial","Sales quote calculator","Orçamentos comerciais"],["Seguimiento de ventas","Sales tracking","Acompanhamento de vendas"],["Centro de control","Control center","Central de controle"],["Gestión de plataforma","Platform management","Gestão da plataforma"],["Análisis y control","Analytics and control","Análise e controle"],["Interfaz del empleado","Employee interface","Interface do funcionário"],["Versión predeterminada","Default version","Versão padrão"],["Pantalla de inicio","Home screen","Tela inicial"],["Según sus permisos","Based on permissions","Conforme as permissões"],["Versión 1 · Completa","Version 1 · Complete","Versão 1 · Completa"],["Versión 2 · Operativa","Version 2 · Operational","Versão 2 · Operacional"],["Versión 3 · Esencial","Version 3 · Essential","Versão 3 · Essencial"],["Mozo","Waiter","Garçom"],["Cajero","Cashier","Caixa"],["Cocinero","Cook","Cozinheiro"],["Repartidor","Delivery driver","Entregador"],["Vendedor","Salesperson","Vendedor"],["Encargado de inventario","Inventory staff","Responsável pelo estoque"],["Barbería o salón","Barber or salon","Barbearia ou salão"],["Permitir que cambie su versión","Allow version changes","Permitir alterar a versão"],["La pantalla muestra únicamente las funciones que ya tiene autorizadas.","The screen shows only functions already authorized.","A tela mostra apenas as funções já autorizadas."],["Guardar interfaz","Save interface","Salvar interface"],["Guardando interfaz…","Saving interface…","Salvando interface…"],["Interfaz guardada.","Interface saved.","Interface salva."],["No se pudo guardar la interfaz.","Could not save the interface.","Não foi possível salvar a interface."],["Versión asignada por el dueño.","Version assigned by the owner.","Versão definida pelo proprietário."],["Elegí tu versión. Conservás los mismos permisos.","Choose your version. Your permissions stay the same.","Escolha sua versão. Suas permissões continuam iguais."],["Iniciar sesión","Sign in","Entrar"],["BIENVENIDO","WELCOME","BEM-VINDO"],["Ingresá con tu cuenta para acceder al panel.","Sign in to access your dashboard.","Entre com sua conta para acessar o painel."],["Correo electrónico","Email","E-mail"],["Contraseña","Password","Senha"],["Ingresá tu contraseña","Enter password","Digite a senha"],["Ingresar al sistema","Sign in","Entrar no sistema"],["Olvidé mi contraseña","Forgot password","Esqueci minha senha"],["Crear mi negocio","Create my business","Criar meu negócio"],["Mi suscripción","My subscription","Minha assinatura"],["MI CUENTA","MY ACCOUNT","MINHA CONTA"],["Mi perfil","My profile","Meu perfil"],["Cambiar contraseña","Change password","Alterar senha"],["Mis dispositivos","My devices","Meus dispositivos"],["Cuenta y seguridad","Account & security","Conta e segurança"],["Preferencias y herramientas","Preferences & tools","Preferências e ferramentas"],["Comprobar actualización","Check for updates","Verificar atualização"],["Instalar aplicación","Install app","Instalar aplicativo"],["Instalar app","Install app","Instalar app"],["Pantalla completa","Full screen","Tela cheia"],["Salir de pantalla completa","Exit full screen","Sair da tela cheia"],["Salir","Sign out","Sair"],["Inicio","Home","Início"],["Volver","Back","Voltar"],["Negocios","Businesses","Negócios"],["Mis negocios","My businesses","Meus negócios"],["Notificaciones","Notifications","Notificações"],["Ventas","Sales","Vendas"],["Caja","Cash register","Caixa"],["Pedidos","Orders","Pedidos"],["Caja de pedidos","Order desk","Caixa de pedidos"],["Cocina","Kitchen","Cozinha"],["Carta","Menu","Cardápio"],["Repartos","Deliveries","Entregas"],["Mesas","Tables","Mesas"],["Inventario","Inventory","Estoque"],["Productos","Products","Produtos"],["Productos y costos","Products & costs","Produtos e custos"],["Platos y disponibilidad","Dishes & availability","Pratos e disponibilidade"],["Habilitado","Enabled","Habilitado"],["Pausado","Paused","Pausado"],["Pausados","Paused","Pausados"],["Sin límite","Unlimited","Sem limite"],["Disponibilidad comercial","Commercial availability","Disponibilidade comercial"],["Disponibilidad no verificada","Availability not verified","Disponibilidade não verificada"],["No verificado","Not verified","Não verificado"],["Mi catálogo online","My online catalog","Meu catálogo online"],["Catálogo","Catalog","Catálogo"],["Recetas","Recipes","Receitas"],["Producción","Production","Produção"],["Compras","Purchases","Compras"],["Proveedores","Suppliers","Fornecedores"],["Clientes","Customers","Clientes"],["Empleados","Employees","Funcionários"],["Gastos","Expenses","Despesas"],["Ingresos","Income","Receitas"],["Estadísticas","Statistics","Estatísticas"],["Informes","Reports","Relatórios"],["Configuración","Settings","Configurações"],["Suscripciones","Subscriptions","Assinaturas"],["Licencias","Subscriptions","Assinaturas"],["Suscripciones y licencias","Subscriptions and licenses","Assinaturas e licenças"],["Usuarios","Users","Usuários"],["Equipo","Team","Equipe"],["Nube","Cloud","Nuvem"],["Soporte","Support","Suporte"],["Técnico","Technical","Técnico"],["Centro técnico","Technical center","Central técnica"],["Administración","Administration","Administração"],["Cotizador","Quotes","Orçamentos"],["PRINCIPAL","MAIN","PRINCIPAL"],["VENTAS Y PEDIDOS","SALES & ORDERS","VENDAS E PEDIDOS"],["PRODUCTOS E INVENTARIO","PRODUCTS & STOCK","PRODUTOS E ESTOQUE"],["COMPRAS Y CONTACTOS","PURCHASES & CONTACTS","COMPRAS E CONTATOS"],["Versión de interfaz","Interface version","Versão da interface"],["Versión 1","Version 1","Versão 1"],["Versión 2","Version 2","Versão 2"],["Versión 3","Version 3","Versão 3"],["Actualizar","Refresh","Atualizar"],["Guardar","Save","Salvar"],["Cancelar","Cancel","Cancelar"],["Cerrar","Close","Fechar"],["Gestionar suscripción","Manage subscription","Gerenciar assinatura"],["GESTIÓN EMPRESARIAL","BUSINESS MANAGEMENT","GESTÃO EMPRESARIAL"],["Todo tu negocio,","Your entire business,","Todo o seu negócio,"],["en un solo panel.","in one dashboard.","em um só painel."],["Gestioná ventas, stock, clientes y tu catálogo online desde cualquier equipo, con la información siempre al día.","Manage sales, stock, customers and your online catalog from any device, with up-to-date information.","Gerencie vendas, estoque, clientes e seu catálogo online de qualquer dispositivo, sempre com informações atualizadas."],["Stock","Stock","Estoque"],["Catálogo online","Online catalog","Catálogo online"],["Reportes","Reports","Relatórios"],["Primeros pasos","Getting started","Primeiros passos"],["Recibí tu acceso","Get access","Receba seu acesso"],["Registrá tu negocio o usá una invitación del administrador.","Register your business or use an administrator invitation.","Cadastre seu negócio ou use um convite do administrador."],["Creá tu contraseña","Create your password","Crie sua senha"],["Elegí una contraseña segura desde el enlace.","Choose a secure password using the link.","Escolha uma senha segura pelo link."],["Ingresá al sistema","Sign in to the system","Entre no sistema"],["Iniciá sesión con tu correo y tu contraseña.","Sign in using your email and password.","Entre com seu e-mail e sua senha."],["Acceso protegido","Secure access","Acesso protegido"],["Copias de seguridad","Backups","Cópias de segurança"],["Soporte técnico","Technical support","Suporte técnico"],["Instalar","Install","Instalar"],["Instalar MATTSYSTEM","Install MATTSYSTEM","Instalar MATTSYSTEM"],["Mostrar contraseña","Show password","Mostrar senha"],["Ocultar contraseña","Hide password","Ocultar senha"],["Cambiar a modo claro","Switch to light mode","Mudar para modo claro"],["Cambiar a modo oscuro","Switch to dark mode","Mudar para modo escuro"],["Conocer planes y suscripciones","Explore plans and subscriptions","Conhecer planos e assinaturas"],["Acceso privado · Uso autorizado","Private access · Authorized use","Acesso privado · Uso autorizado"],["Términos y condiciones","Terms and conditions","Termos e condições"],["Política de privacidad","Privacy policy","Política de privacidade"],["Cookies","Cookies","Cookies"],["Preferencias de cookies","Cookie preferences","Preferências de cookies"],["Información legal","Legal information","Informações legais"],["⚠ Bloq Mayús activado","⚠ Caps Lock is on","⚠ Caps Lock ativado"],["Cerrar menú","Close menu","Fechar menu"],["Abrir menú","Open menu","Abrir menu"],["Guardar cambios","Save changes","Salvar alterações"],["Buscar","Search","Pesquisar"],["Agregar","Add","Adicionar"],["Editar","Edit","Editar"],["Eliminar","Delete","Excluir"],["Ver detalle","View details","Ver detalhes"],["Nuevo","New","Novo"],["Exportar","Export","Exportar"],["Imprimir","Print","Imprimir"],["Panel de salud","System health","Saúde do sistema"],["Novedades","What's new","Novidades"],["Planes","Plans","Planos"],["Pagos","Payments","Pagamentos"],["Movimientos","Transactions","Movimentações"],["Agenda","Schedule","Agenda"],["Reservas","Reservations","Reservas"],["Complementos","Add-ons","Complementos"],["Facturas","Invoices","Faturas"],["Notas","Notes","Notas"],["Cuentas por cobrar","Accounts receivable","Contas a receber"],["Contratos","Contracts","Contratos"],["Ajustes","Settings","Ajustes"],["El administrador te proporciona un enlace privado.","Your administrator provides a private link.","O administrador fornece um link privado."],["Conocer planes y licencias","Explore plans and subscriptions","Conhecer planos e assinaturas"],["Volver al sistema","Back to the system","Voltar ao sistema"],["Volver al login","Back to sign in","Voltar ao login"],["Administrá tu plan y los pagos de tu negocio.","Manage your plan and business payments.","Gerencie seu plano e os pagamentos do negócio."],["Comprobando acceso…","Checking access…","Verificando acesso…"],["Ingresá con tu cuenta de dueño","Sign in with your owner account","Entre com sua conta de proprietário"],["Ingresar","Sign in","Entrar"],["¿Todavía no tenés cuenta?","Don’t have an account yet?","Ainda não tem conta?"],["Tu negocio","Your business","Seu negócio"],["Cerrar sesión","Sign out","Sair"],["Pago de suscripción","Subscription payment","Pagamento da assinatura"],["Datos para transferir","Bank transfer details","Dados para transferência"],["Transferí únicamente el importe indicado. La activación o renovación se realiza después de verificar el pago.","Transfer only the indicated amount. Activation or renewal takes place after payment is verified.","Transfira apenas o valor indicado. A ativação ou renovação ocorre após a verificação do pagamento."],["Referencia de la transferencia","Transfer reference","Referência da transferência"],["Número de operación o referencia bancaria","Transaction number or bank reference","Número da operação ou referência bancária"],["Comprobante (JPEG, PNG o PDF; máximo 1,1 MB)","Receipt (JPEG, PNG or PDF; maximum 1.1 MB)","Comprovante (JPEG, PNG ou PDF; máximo 1,1 MB)"],["Confirmo que realicé la transferencia por el importe indicado y solicito la activación o renovación. La carga del archivo no confirma el pago.","I confirm I made the transfer for the stated amount and request activation or renewal. Uploading a file does not confirm payment.","Confirmo que fiz a transferência do valor indicado e solicito a ativação ou renovação. O envio do arquivo não confirma o pagamento."],["Enviar comprobante","Submit receipt","Enviar comprovante"],["Ya tenés un comprobante en revisión. No vuelvas a transferir por esta solicitud.","You already have a receipt under review. Do not transfer again for this request.","Você já tem um comprovante em análise. Não transfira novamente para esta solicitação."],["El administrador todavía no publicó sus datos bancarios. No realices ninguna transferencia hasta recibir los datos confirmados.","The administrator has not published bank details yet. Do not make a transfer until you receive confirmed details.","O administrador ainda não publicou os dados bancários. Não transfira até receber os dados confirmados."],["Tu suscripción necesita una revisión del administrador. Podés enviar una solicitud en el apartado de abajo.","Your subscription needs administrator review. You can submit a request below.","Sua assinatura precisa de análise do administrador. Envie uma solicitação abaixo."],["Solicitar un cambio","Request a change","Solicitar uma alteração"],["¿Qué necesitás?","What do you need?","O que você precisa?"],["Cambiar plan","Change plan","Alterar plano"],["Cambiar complementos","Change add-ons","Alterar complementos"],["No renovar al vencimiento","Do not renew at expiry","Não renovar no vencimento"],["Ayuda para contratar o renovar","Help subscribing or renewing","Ajuda para assinar ou renovar"],["MATTSYSTEM no realiza cobros automáticos. Esta solicitud informa al administrador que no querés renovar; no elimina tus datos ni cancela de inmediato el acceso vigente.","MATTSYSTEM does not charge automatically. This request tells the administrator you do not wish to renew; it does not delete your data or immediately cancel current access.","MATTSYSTEM não realiza cobranças automáticas. Esta solicitação informa que você não quer renovar; não exclui seus dados nem cancela imediatamente o acesso atual."],["Plan solicitado","Requested plan","Plano solicitado"],["Detalle de la solicitud","Request details","Detalhes da solicitação"],["Contanos qué querés cambiar o consultar","Tell us what you want to change or ask","Conte o que deseja alterar ou consultar"],["Enviar solicitud","Submit request","Enviar solicitação"],["Mis solicitudes","My requests","Minhas solicitações"],["¿Necesitás que el administrador cree o active tu negocio manualmente?","Need the administrator to create or activate your business manually?","Precisa que o administrador crie ou ative seu negócio manualmente?"],["Contactar al administrador","Contact administrator","Contatar o administrador"],["Creá tu negocio","Create your business","Crie seu negócio"],["Elegí el plan que querés probar y verificá tu correo. No se realizará ningún cobro automático.","Choose a plan to try and verify your email. There will be no automatic charge.","Escolha um plano para testar e verifique seu e-mail. Não haverá cobrança automática."],["Cargando planes disponibles…","Loading available plans…","Carregando planos disponíveis…"],["Nombre y apellido","Full name","Nome completo"],["Nombre del negocio","Business name","Nome do negócio"],["Rubro","Business sector","Ramo de atividade"],["Seleccioná el rubro","Select sector","Selecione o ramo"],["Plan","Plan","Plano"],["Complementos opcionales","Optional add-ons","Complementos opcionais"],["Acepto iniciar la prueba gratuita y he leído los","I agree to start the free trial and have read the","Aceito iniciar o teste gratuito e li os"],["términos","terms","termos"],["y la","and the","e a"],["privacidad","privacy policy","privacidade"],["Enviar enlace de verificación","Send verification link","Enviar link de verificação"],["Nueva contraseña (mínimo 12 caracteres)","New password (minimum 12 characters)","Nova senha (mínimo 12 caracteres)"],["Repetí la contraseña","Repeat password","Repita a senha"],["Crear negocio e iniciar prueba","Create business and start trial","Criar negócio e iniciar teste"],["Confirmá tu cuenta","Verify your account","Confirme sua conta"],["Creá tu contraseña para iniciar la prueba gratuita.","Create a password to start the free trial.","Crie sua senha para iniciar o teste gratuito."],["El registro en línea aún no está habilitado. Contactá al administrador para crear tu negocio.","Online registration is not yet enabled. Contact the administrator to create your business.","O cadastro online ainda não está habilitado. Contate o administrador para criar seu negócio."],["La prueba gratuita no está disponible en este momento.","The free trial is not available right now.","O teste gratuito não está disponível no momento."],["Enviando enlace…","Sending link…","Enviando link…"],["Las contraseñas no coinciden.","Passwords do not match.","As senhas não coincidem."],["Creando tu negocio…","Creating your business…","Criando seu negócio…"],["Contratar mi plan","Subscribe to my plan","Contratar meu plano"],["Renovar suscripción","Renew subscription","Renovar assinatura"],["Primer pago","First payment","Primeiro pagamento"],["Renovación","Renewal","Renovação"],["Mensual","Monthly","Mensal"],["Anual","Annual","Anual"],["Básico","Basic","Básico"],["Profesional","Professional","Profissional"],["Empresa","Enterprise","Empresa"],["Todavía no hay solicitudes.","No requests yet.","Ainda não há solicitações."],["Ingresando…","Signing in…","Entrando…"],["Sesión cerrada.","Signed out.","Sessão encerrada."],["Solicitudes actualizadas.","Requests updated.","Solicitações atualizadas."],["Enviando comprobante…","Submitting receipt…","Enviando comprovante…"],["Comprobante enviado. Esperá la verificación del administrador.","Receipt submitted. Wait for administrator verification.","Comprovante enviado. Aguarde a verificação do administrador."],["Enviando solicitud…","Submitting request…","Enviando solicitação…"],["Solicitud enviada al administrador.","Request sent to administrator.","Solicitação enviada ao administrador."],["Despensa / minimercado","Grocery / minimarket","Mercearia / minimercado"],["Ropa y calzados","Clothing and footwear","Roupas e calçados"],["Ferretería","Hardware store","Ferragem"],["Electrónica y tecnología","Electronics and technology","Eletrônica e tecnologia"],["Comercio general","General retail","Comércio geral"],["Panadería","Bakery","Padaria"],["Restaurante / gastronomía","Restaurant / food service","Restaurante / gastronomia"],["Cafetería / bar","Café / bar","Cafeteria / bar"],["Frutería / verdulería","Fruit / vegetable shop","Frutaria / quitanda"],["Taller mecánico","Auto repair shop","Oficina mecânica"],["Barbería / peluquería","Barbershop / hair salon","Barbearia / salão de beleza"],["Centro de estética","Beauty center","Centro de estética"],["Reparación de equipos","Equipment repair","Reparação de equipamentos"],["Servicios","Services","Serviços"],["Farmacia","Pharmacy","Farmácia"],["Distribuidora","Distributor","Distribuidora"],["Otro rubro","Other industry","Outro setor"],["Sucursales","Branches","Filiais"],["Pedidos y entregas","Orders and deliveries","Pedidos e entregas"],["Negocio creado.","Business created.","Negócio criado."],["Negocio creado. Ya podés iniciar sesión. Tu prueba dura 15 días.","Business created. You can now sign in. Your trial lasts 15 days.","Negócio criado. Você já pode entrar. Seu teste dura 15 dias."],["¡Bienvenido a MATTSYSTEM!","Welcome to MATTSYSTEM!","Bem-vindo ao MATTSYSTEM!"],["Nivel de experiencia","Experience level","Nível de experiência"],["Continuar","Continue","Continuar"],["Prueba gratuita","Free trial","Teste gratuito"],["Activación del plan","Plan activation","Ativação do plano"],["Cambio de plan","Plan change","Mudança de plano"],["Cambio de complementos","Add-on change","Mudança de complementos"],["No renovar","Do not renew","Não renovar"],["Consulta","Inquiry","Consulta"],["Pendiente de revisión","Pending review","Pendente de revisão"],["Pago aprobado","Payment approved","Pagamento aprovado"],["Rechazada","Rejected","Rejeitada"],["Atendida","Resolved","Atendida"],["Retirada","Withdrawn","Retirada"],["El ingreso y la suscripción fueron registrados. Volvé a iniciar sesión si tu acceso estaba vencido.","The income and subscription have been recorded. Sign in again if your access had expired.","O recebimento e a assinatura foram registrados. Entre novamente se seu acesso estava vencido."],["Cargo por el período contratado.","Charge for the subscribed period.","Cobrança pelo período contratado."],["Ingresá con una cuenta de dueño de negocio.","Sign in with a business owner account.","Entre com uma conta de proprietário do negócio."],["No se pudo completar la solicitud.","Unable to complete the request.","Não foi possível concluir a solicitação."],["No se pudo continuar.","Unable to continue.","Não foi possível continuar."],["No pudimos leer el archivo.","We could not read the file.","Não conseguimos ler o arquivo."],["Seleccioná una imagen JPEG o PNG o un PDF de hasta 1,1 MB.","Select a JPEG or PNG image or a PDF up to 1.1 MB.","Selecione uma imagem JPEG ou PNG ou um PDF de até 1,1 MB."],["Dueño","Owner","Proprietário"],["Herramientas","Tools","Ferramentas"],["Contactar a soporte","Contact support","Contatar suporte"],["Guía de uso","User guide","Guia de uso"],["Agenda y ventas","Schedule and sales","Agenda e vendas"],["Órdenes de trabajo y ventas","Work orders and sales","Ordens de serviço e vendas"],["Finanzas","Finance","Finanças"],["Negocio y equipo","Business and team","Negócio e equipe"],["Cuenta y ayuda","Account and help","Conta e ajuda"],["Encargos y retiros","Orders and pickups","Encomendas e retiradas"],["Caja y cobros","Cash and collections","Caixa e cobranças"],["Movimientos (ingresos y gastos)","Transactions (income and expenses)","Movimentações (receitas e despesas)"],["Buscar apartados","Find sections","Buscar seções"],["Órdenes","Orders","Ordens"],["Encargos","Orders","Encomendas"],["Cobros","Collections","Cobranças"],["Alertas","Alerts","Alertas"],["Módulos","Modules","Módulos"],["Producir","Produce","Produzir"],["Caja y ventas","Cash and sales","Caixa e vendas"],["Carta y productos","Menu and products","Cardápio e produtos"],["Mesas y reservas","Tables and reservations","Mesas e reservas"],["Administrar negocio","Manage business","Administrar negócio"],["Esencial · tarea principal","Essential · main task","Essencial · tarefa principal"],["Intermedia · accesos y resumen","Intermediate · shortcuts and summary","Intermediária · atalhos e resumo"],["Completa · todas las herramientas","Complete · all tools","Completa · todas as ferramentas"],["Módulos del negocio","Business modules","Módulos do negócio"],["Accesos de uso diario","Daily shortcuts","Atalhos de uso diário"],["Menú del negocio","Business menu","Menu do negócio"],["Ver notificaciones","View notifications","Ver notificações"],["Ver","View","Ver"],["Equipo de trabajo","Work team","Equipe de trabalho"],["Comercial","Sales management","Comercial"],["Catálogo de precios","Price list","Catálogo de preços"],["Control y seguridad","Control and security","Controle e segurança"],["Soporte y comunicación","Support and communication","Suporte e comunicação"],["Preferencias y ayuda","Preferences and help","Preferências e ajuda"],["Centro legal","Legal center","Centro jurídico"],["Accesos de administración","Administration shortcuts","Atalhos de administração"],["Accesos rápidos","Quick shortcuts","Acessos rápidos"],["Nueva suscripción","New subscription","Nova assinatura"],["Nuevo negocio","New business","Novo negócio"],["Crear negocio","Create business","Criar negócio"],["Operación diaria","Daily operations","Operação diária"],["Pedidos y cocina","Orders and kitchen","Pedidos e cozinha"],["Restaurante / pizzería","Restaurant / pizzeria","Restaurante / pizzaria"],["Nuevo movimiento","New transaction","Nova movimentação"],["Abrir caja","Open cash register","Abrir caixa"],["Cerrar caja","Close cash register","Fechar caixa"],["Caja cerrada","Cash register closed","Caixa fechado"],["Caja abierta","Cash register open","Caixa aberto"],["Mi negocio hoy","My business today","Meu negócio hoje"],["Cambiar período del resumen","Change summary period","Alterar período do resumo"],["Resumen financiero del mes","Monthly financial summary","Resumo financeiro do mês"],["Resumen inteligente","Smart summary","Resumo inteligente"],["Personalizar inicio","Customize home","Personalizar início"],["Gráfico de ingresos y gastos","Income and expense chart","Gráfico de receitas e despesas"],["Últimos movimientos","Recent transactions","Últimas movimentações"],["Completar","Complete","Concluir"],["Elegí cómo querés trabajar. Tu licencia y permisos no cambian.","Choose how you want to work. Your license and permissions will not change.","Escolha como quer trabalhar. Sua licença e permissões não mudam."],["Podés cambiarlo en Mi cuenta.","You can change it in My account.","Você pode alterar em Minha conta."],["Simple — Solo lo esencial","Simple — Essentials only","Simples — Só o essencial"],["Intermedio — Más herramientas","Intermediate — More tools","Intermediário — Mais ferramentas"],["Completo — Todo lo habilitado","Complete — All enabled features","Completo — Tudo habilitado"],["Bienvenido a MATTSYSTEM","Welcome to MATTSYSTEM","Bem-vindo ao MATTSYSTEM"],["Omitir","Skip","Pular"],["Anterior","Previous","Anterior"],["Siguiente","Next","Próximo"],["Este recorrido explica las herramientas de tu cuenta. No crea registros ni modifica tus datos. Abrí el menú lateral para navegar.","This tour explains your account tools. It does not create records or modify your data. Open the side menu to navigate.","Este tour explica as ferramentas da sua conta. Não cria registros nem altera seus dados. Abra o menu lateral para navegar."],["Podés repetirlo desde Guía de uso. Este recorrido no registra operaciones.","You can repeat it from the User guide. This tour does not record transactions.","Você pode repeti-lo no Guia de uso. Este tour não registra operações."],["Ir a Inicio del negocio activo","Go to the active business home","Ir ao início do negócio ativo"],["Conectando con MATTSYSTEM...","Connecting to MATTSYSTEM...","Conectando ao MATTSYSTEM..."],["Verificando acceso...","Verifying access...","Verificando acesso..."],["Nuevo ingreso","New income","Nova receita"],["Nuevo gasto","New expense","Nova despesa"],["Desde","From","De"],["Hasta","To","Até"],["Limpiar","Clear","Limpar"],["Hoy","Today","Hoje"],["Últimos 7 días","Last 7 days","Últimos 7 dias"],["Este mes","This month","Este mês"],["Todo","All","Tudo"],["Recordar tipo y período","Remember type and period","Lembrar tipo e período"],["Quitar preferencia","Remove preference","Remover preferência"],["Fecha","Date","Data"],["Descripción","Description","Descrição"],["Categoría","Category","Categoria"],["Tipo","Type","Tipo"],["Método","Method","Método"],["Importe","Amount","Valor"],["Acciones","Actions","Ações"],["Exportar CSV","Export CSV","Exportar CSV"],["Disponibilidad","Availability","Disponibilidade"],["Configurar catálogo","Set up catalog","Configurar catálogo"],["Copiar enlace del catálogo","Copy catalog link","Copiar link do catálogo"],["Agregar al catálogo","Add to catalog","Adicionar ao catálogo"],["Nombre del producto *","Product name *","Nome do produto *"],["Categoría (opcional)","Category (optional)","Categoria (opcional)"],["Precio (Gs., opcional)","Price (Gs., optional)","Preço (Gs., opcional)"],["Descripción (opcional)","Description (optional)","Descrição (opcional)"],["Fotografía del producto (opcional)","Product photo (optional)","Foto do produto (opcional)"],["Quitar fotografía actual","Remove current photo","Remover foto atual"],["Cantidad disponible · Sucursal principal","Available quantity · Main branch","Quantidade disponível · Filial principal"],["Actualizar stock","Update stock","Atualizar estoque"],["Guardar producto","Save product","Salvar produto"],["Cancelar edición","Cancel editing","Cancelar edição"],["Cómo funciona","How it works","Como funciona"],["Productos del catálogo","Catalog products","Produtos do catálogo"],["Producto","Product","Produto"],["Precio","Price","Preço"],["Nueva nota","New note","Nova nota"],["N.º nota","Note no.","N.º nota"],["Cliente","Customer","Cliente"],["Total","Total","Total"],["Estado","Status","Status"],["Saldo","Balance","Saldo"],["Registrar pago","Record payment","Registrar pagamento"],["Agregar empleado","Add employee","Adicionar funcionário"],["Personal","Staff","Pessoal"],["Empleado","Employee","Funcionário"],["Cargo","Position","Cargo"],["Monto base","Base amount","Valor base"],["Frecuencia","Frequency","Frequência"],["Historial de pagos","Payment history","Histórico de pagamentos"],["Concepto","Concept","Conceito"],["Supervisores y empleados","Supervisors and employees","Supervisores e funcionários"],["Nombre completo","Full name","Nome completo"],["Correo de acceso","Login email","E-mail de acesso"],["Tipo de cuenta","Account type","Tipo de conta"],["Crear invitación","Create invitation","Criar convite"],["Empleados con acceso al sistema","Employees with system access","Funcionários com acesso ao sistema"],["Historial de bajas y reactivaciones","Deactivation and reactivation history","Histórico de desativações e reativações"],["Asistente de creación de negocios","Business creation assistant","Assistente de criação de negócios"],["Crear negocio con licencia","Create business with license","Criar negócio com licença"],["Ver negocios","View businesses","Ver negócios"],["Negocios registrados","Registered businesses","Negócios registrados"],["Solicitudes de módulos","Module requests","Solicitações de módulos"],["Cotizaciones","Quotes","Cotações"],["Limpiar filtros","Clear filters","Limpar filtros"],["Negocio","Business","Negócio"],["Versión","Version","Versão"],["Planes disponibles","Available plans","Planos disponíveis"],["Actualizar planes","Update plans","Atualizar planos"],["Guardar condiciones de licencias","Save license terms","Salvar condições de licenças"],["Registrar licencia","Register license","Registrar licença"],["Duración de licencia","License duration","Duração da licença"],["Cantidad de días","Number of days","Quantidade de dias"],["Observaciones","Notes","Observações"],["Habilitar catálogo online","Enable online catalog","Habilitar catálogo online"],["Guardar permiso","Save permission","Salvar permissão"],["Sistema o producto","System or product","Sistema ou produto"],["Importe del período (Gs.)","Period amount (Gs.)","Valor do período (Gs.)"],["Día de cobro","Payment day","Dia de cobrança"],["Límite de usuarios","User limit","Limite de usuários"],["Límite de dispositivos","Device limit","Limite de dispositivos"],["Vencimiento estimado","Estimated expiration","Vencimento estimado"],["Fecha de creación","Creation date","Data de criação"],["Referencia de contrato","Contract reference","Referência do contrato"],["Resumen de costos","Cost summary","Resumo de custos"],["Licencias registradas","Registered licenses","Licenças registradas"],["Vencimiento","Expiration","Vencimento"],["Monto","Amount","Valor"],["Pruebas gratuitas","Free trials","Testes gratuitos"],["Días restantes","Remaining days","Dias restantes"],["Cerrar apartado","Close section","Fechar seção"],["Modo de trabajo","Work mode","Modo de trabalho"],["Administrador","Administrator","Administrador"],["Mis notificaciones y dispositivo","My notifications and device","Minhas notificações e dispositivo"],["Apariencia","Appearance","Aparência"],["Buscar apartados y guía","Find sections and guide","Buscar seções e guia"],["Solicitudes y reembolsos","Requests and refunds","Solicitações e reembolsos"],["Reintentar","Try again","Tentar novamente"],["Confirmá tu contraseña actual","Confirm your current password","Confirme sua senha atual"],["Cerrar otras sesiones","Close other sessions","Encerrar outras sessões"],["Cancelar selección","Cancel selection","Cancelar seleção"],["Contraseña actual","Current password","Senha atual"],["Nueva contraseña","New password","Nova senha"],["Confirmar nueva contraseña","Confirm new password","Confirmar nova senha"],["Guardar contraseña","Save password","Salvar senha"],["Volver a Administración","Back to Administration","Voltar à Administração"],["Comprobá si hay novedades","Check for updates","Confira se há novidades"],["Nueva versión disponible","New version available","Nova versão disponível"],["Actualizar ahora","Update now","Atualizar agora"],["Comprobando…","Checking…","Verificando…"],["Consultando…","Checking…","Consultando…"],["Al día","Up to date","Atualizado"],["Sin conexión","Offline","Sem conexão"],["No se pudo comprobar. Reintentá.","Could not check. Try again.","Não foi possível verificar. Tente novamente."],["Hay una actualización de MATTSYSTEM. Guardá tus cambios antes de continuar.","A MATTSYSTEM update is available. Save your changes before continuing.","Há uma atualização do MATTSYSTEM. Salve suas alterações antes de continuar."],["Nueva versión de MATTSYSTEM disponible. Guardá tus cambios antes de actualizar.","A new MATTSYSTEM version is available. Save your changes before updating.","Nova versão do MATTSYSTEM disponível. Salve suas alterações antes de atualizar."],["Punto de venta","Point of sale","Ponto de venda"],["Tratamiento del efectivo","Cash handling","Tratamento do dinheiro"],["Caja actual","Current cash register","Caixa atual"],["Histórico sin caja","History without register","Histórico sem caixa"],["Ver movimientos de hoy","View today's transactions","Ver movimentações de hoje"],["Todavía no hay movimientos generales registrados hoy.","No general transactions have been recorded today.","Ainda não há movimentações gerais registradas hoje."],["Revisar el día y los métodos de pago","Review the day and payment methods","Revisar o dia e os métodos de pagamento"],["Elegí una tarea frecuente. Los demás módulos siguen en Gestión operativa.","Choose a frequent task. Other modules remain in Operations.","Escolha uma tarefa frequente. Os demais módulos ficam na Gestão operacional."],["Recibí pedidos, coordiná cocina y registrá cobros.","Receive orders, coordinate the kitchen and record payments.","Receba pedidos, coordene a cozinha e registre cobranças."],["Prepará los pedidos confirmados y marcalos como listos.","Prepare confirmed orders and mark them ready.","Prepare os pedidos confirmados e marque-os como prontos."],["Consultá los pedidos listos para reparto y registrá las entregas.","View orders ready for delivery and record deliveries.","Consulte os pedidos prontos para entrega e registre as entregas."],["MATTSYSTEM · GASTRONOMÍA","MATTSYSTEM · FOOD SERVICE","MATTSYSTEM · GASTRONOMIA"],["Mesas y cuentas","Tables and bills","Mesas e contas"],["Configurar salón","Set up dining room","Configurar salão"],["Pedidos de la web y del local. Confirmá, coordiná cocina y registrá el cobro sin cargar el pedido otra vez.","Online and in-store orders. Confirm, coordinate preparation and record payment without re-entering the order.","Pedidos da web e do local. Confirme, coordene a cozinha e registre o pagamento sem repetir o pedido."],["Actualizar pedidos","Refresh orders","Atualizar pedidos"],["Activar sonido","Enable sound","Ativar som"],["Abrir cocina","Open kitchen","Abrir cozinha"],["Nuevo pedido manual","New manual order","Novo pedido manual"],["Registrar un pedido del local, retiro o delivery","Record an in-store, pickup or delivery order","Registrar um pedido local, retirada ou entrega"],["Elegí la mesa y enviá el pedido a cocina","Choose the table and send the order to the kitchen","Escolha a mesa e envie o pedido à cozinha"],["Pedidos de hoy","Today's orders","Pedidos de hoje"],["Pedidos históricos","Past orders","Histórico de pedidos"],["Nuevos","New","Novos"],["Confirmados","Confirmed","Confirmados"],["En preparación","Preparing","Em preparação"],["Listos","Ready","Prontos"],["No hay pedidos activos.","No active orders.","Não há pedidos ativos."],["ORGANIZACIÓN DE PEDIDOS","ORDER ORGANIZATION","ORGANIZAÇÃO DE PEDIDOS"],["Áreas de preparación","Preparation areas","Áreas de preparação"],["Separá los alimentos, las bebidas y los artículos de entrega directa. Solo cocina recibe los platos que debe preparar.","Separate food, drinks and direct-delivery items. The kitchen only receives dishes it must prepare.","Separe alimentos, bebidas e itens de entrega direta. A cozinha recebe apenas os pratos que precisa preparar."],["Configurar áreas","Set up areas","Configurar áreas"],["Historial de pedidos","Order history","Histórico de pedidos"],["Todavía no hay pedidos registrados.","No orders recorded yet.","Ainda não há pedidos registrados."],["Modalidad del pedido","Order type","Modalidade do pedido"],["En el local","Dine in","No local"],["Retiro","Pickup","Retirada"],["Delivery","Delivery","Entrega"],["Mesa","Table","Mesa"],["Elegí una mesa","Choose a table","Escolha uma mesa"],["Sin mesa","No table","Sem mesa"],["Nombre del cliente","Customer name","Nome do cliente"],["Nombre de la cuenta","Account name","Nome da conta"],["La cuenta se crea al guardar el primer pedido.","The account is created when the first order is saved.","A conta é criada ao salvar o primeiro pedido."],["Imprimir pedido","Print order","Imprimir pedido"],["Ver cuenta","View account","Ver conta"],["Ej. Ana / Mesa 4","E.g. Ana / Table 4","Ex.: Ana / Mesa 4"],["Teléfono","Phone","Telefone"],["Dirección de entrega","Delivery address","Endereço de entrega"],["Latitud","Latitude","Latitude"],["Longitud","Longitude","Longitude"],["Costo de delivery (Gs.)","Delivery cost (Gs.)","Custo de entrega (Gs.)"],["Agregá productos para calcular el envío.","Add products to calculate delivery.","Adicione produtos para calcular a entrega."],["Ajustar costo manualmente","Adjust cost manually","Ajustar custo manualmente"],["Buscar platos o bebidas","Search dishes or drinks","Buscar pratos ou bebidas"],["Buscar productos","Search products","Buscar produtos"],["Todas las categorías","All categories","Todas as categorias"],["No hay productos que coincidan.","No matching products.","Não há produtos correspondentes."],["Detalle del pedido","Order details","Detalhes do pedido"],["Seleccioná un producto para comenzar.","Select a product to start.","Selecione um produto para começar."],["Pago, observaciones y descuento","Payment, notes and discount","Pagamento, observações e desconto"],["Indicaciones para cocina","Kitchen instructions","Instruções para a cozinha"],["Método de pago","Payment method","Método de pagamento"],["Medio de pago","Payment method","Meio de pagamento"],["A definir","To be determined","A definir"],["Efectivo","Cash","Dinheiro"],["Transferencia","Bank transfer","Transferência"],["Tarjeta","Card","Cartão"],["QR","QR","QR"],["Indicaciones para preparar","Preparation instructions","Instruções de preparo"],["Descuento (Gs.)","Discount (Gs.)","Desconto (Gs.)"],["Subtotal","Subtotal","Subtotal"],["Registrar pedido","Record order","Registrar pedido"],["Enviar a cocina","Send to kitchen","Enviar à cozinha"],["Los pedidos en el local o para retirar se confirman al registrarlos y pasan directamente a Cocina. Los pedidos de delivery siguen su flujo normal. El cobro se registra por separado.","Dine-in and pickup orders are confirmed when recorded and sent directly to the kitchen. Delivery orders follow the usual workflow. Payment is recorded separately.","Pedidos locais ou de retirada são confirmados no registro e vão direto à cozinha. Entregas seguem o fluxo normal. A cobrança é registrada separadamente."],["Pedidos para preparar","Orders to prepare","Pedidos para preparar"],["Solo los alimentos e indicaciones de los pedidos confirmados de esta sucursal.","Only food and instructions for confirmed orders at this branch.","Apenas os alimentos e instruções dos pedidos confirmados desta filial."],["Volver a pedidos","Back to orders","Voltar aos pedidos"],["Por preparar","To prepare","A preparar"],["Sin órdenes.","No orders.","Sem pedidos."],["Iniciar preparación","Start preparation","Iniciar preparo"],["Listo","Ready","Pronto"],["Preparar","Prepare","Preparar"],["Nombre","Name","Nome"],["Indicaciones:","Instructions:","Instruções:"],["Consumo en el local","Dine in","Consumo no local"],["Retiro en el local","Pickup at store","Retirada no local"],["Panel de repartos","Delivery dashboard","Painel de entregas"],["Pedidos gastronómicos listos para salir y entregas en camino. Las coordenadas exactas solo se muestran aquí.","Food orders ready to dispatch and deliveries in progress. Exact coordinates are only shown here.","Pedidos gastronômicos prontos para sair e entregas em andamento. Coordenadas exatas são exibidas apenas aqui."],["No hay pedidos listos para reparto en esta sucursal.","No orders ready for delivery at this branch.","Não há pedidos prontos para entrega nesta filial."],["Marcar entregado","Mark delivered","Marcar entregue"],["Tomar reparto","Take delivery","Assumir entrega"],["Abrir en Google Maps","Open in Google Maps","Abrir no Google Maps"],["Ver ubicación del cliente","View customer location","Ver localização do cliente"],["Confirmar y enviar a cocina","Confirm and send to kitchen","Confirmar e enviar à cozinha"],["Confirmar pedido","Confirm order","Confirmar pedido"],["Rechazar pedido","Reject order","Rejeitar pedido"],["Marcar listo en caja","Mark ready at cash register","Marcar pronto no caixa"],["Enviar a reparto","Send to delivery","Enviar para entrega"],["Pedido web","Online order","Pedido online"],["Pedido del local","In-store order","Pedido local"],["Cliente ocasional","Walk-in customer","Cliente ocasional"],["Ver teléfono del cliente","View customer phone","Ver telefone do cliente"],["Modalidad","Type","Modalidade"],["Gastos por sucursal","Expenses by branch","Despesas por filial"],["Gastos de esta sucursal","Expenses for this branch","Despesas desta filial"],["Cantidad de mesas","Number of tables","Quantidade de mesas"],["Personas por mesa","People per table","Pessoas por mesa"],["Minutos por reserva","Minutes per reservation","Minutos por reserva"],["Aceptar reservas automáticas en el catálogo","Accept automatic reservations in the catalog","Aceitar reservas automáticas no catálogo"],["Separar las áreas de preparación","Separate preparation areas","Separar as áreas de preparação"],["Solo afecta pedidos nuevos. Los artículos sin clasificar se envían a cocina para evitar omisiones. Caja prepara bebidas y entrega directa.","Only affects new orders. Unclassified items go to the kitchen to avoid omissions. Cash staff prepare drinks and direct deliveries.","Afeta apenas novos pedidos. Itens sem classificação vão para a cozinha para evitar omissões. O caixa prepara bebidas e entrega direta."],["Buscar producto","Search product","Buscar produto"],["Nombre o categoría","Name or category","Nome ou categoria"],["Sin asignar (cocina)","Unassigned (kitchen)","Não atribuído (cozinha)"],["Cocina / alimentos","Kitchen / food","Cozinha / alimentos"],["Bebidas","Drinks","Bebidas"],["Entrega directa","Direct handoff","Entrega direta"],["No hay productos activos.","No active products.","Não há produtos ativos."],["Guardar áreas","Save areas","Salvar áreas"],["Llegó","Arrived","Chegou"],["Liberar","Release","Liberar"],["Cobrar cuenta","Collect bill","Cobrar conta"],["Sin consumos","No items ordered","Sem consumo"],["Comprobante adjunto · pendiente de verificar","Receipt attached · pending verification","Comprovante anexado · pendente de verificação"],["Cobro registrado","Payment recorded","Recebimento registrado"],["Sin comprobante adjunto · cobro pendiente","No receipt attached · payment pending","Sem comprovante anexado · recebimento pendente"],["No disponible","Unavailable","Indisponível"],["Elegir opciones","Choose options","Escolher opções"],["+ Agregar","+ Add","+ Adicionar"],["Sonido activado","Sound enabled","Som ativado"],["Medio de cobro","Payment method","Meio de cobrança"],["Medio de cobro guardado","Payment method saved","Meio de cobrança salvo"],["Comprobantes / Adjuntar","Receipts / Attach","Comprovantes / Anexar"],["Opcional. Adjuntar no registra un cobro.","Optional. Attaching does not record a payment.","Opcional. Anexar não registra uma cobrança."],["Registrar cobro por transferencia","Record bank transfer payment","Registrar cobrança por transferência"],["Registrar cobro en efectivo","Record cash payment","Registrar recebimento em dinheiro"],["Registrar cobro","Record payment","Registrar recebimento"],["Tarjeta (integración pendiente)","Card (integration pending)","Cartão (integração pendente)"],["QR (integración pendiente)","QR (integration pending)","QR (integração pendente)"],["Este medio no está integrado. Elegí Efectivo o Transferencia para registrar un cobro.","This method is not integrated. Select Cash or Bank transfer to record a payment.","Este meio não está integrado. Escolha Dinheiro ou Transferência para registrar uma cobrança."],["Fecha contable","Accounting date","Data contábil"],["Importe Gs.","Amount Gs.","Valor Gs."],["Pago","Payment","Pagamento"],["Agregar gasto","Add expense","Adicionar despesa"],["Guardar gastos","Save expenses","Salvar despesas"],["Ver gastos de esta sucursal","View expenses for this branch","Ver despesas desta filial"],["Descartar comprobación pendiente","Discard pending check","Descartar verificação pendente"],["Cada gasto se guarda una sola vez en el historial de Caja y en Informes. Transferencia, tarjeta y QR no descuentan efectivo. Caja actual exige fecha de hoy en Paraguay y una caja abierta. Para gastos anteriores, elegí Histórico sin caja: conserva la fecha contable y no modifica cajas actuales ni cerradas.","Each expense is recorded once in Cash and Reports. Bank transfer, card and QR do not reduce cash. Current cash register requires today's date in Paraguay and an open register. For earlier expenses, choose History without register: it keeps the accounting date and does not modify current or closed registers.","Cada despesa é registrada uma única vez no histórico do Caixa e nos Relatórios. Transferência, cartão e QR não descontam dinheiro. Caixa atual exige a data de hoje no Paraguai e um caixa aberto. Para despesas anteriores, escolha Histórico sem caixa: mantém a data contábil e não altera caixas atuais nem fechados."],["Nuevo producto","New product","Novo produto"],["Nombre *","Name *","Nome *"],["Código SKU","SKU code","Código SKU"],["Unidad","Unit","Unidade"],["Precio de venta","Sale price","Preço de venda"],["Costo unitario","Unit cost","Custo unitário"],["Stock mínimo","Minimum stock","Estoque mínimo"],["Catálogo e inventario de productos","Product catalog and inventory","Catálogo e estoque de produtos"],["MÍNIMO","Minimum","Mínimo"],["ACCIÓN","Action","Ação"],["VENTA","Sale","Venda"],["COSTO","Cost","Custo"],["CANTIDAD","Quantity","Quantidade"],["REFERENCIA","Reference","Referência"],["NÚMERO","Number","Número"],["DOCUMENTO","Document","Documento"],["PROVEEDOR","Supplier","Fornecedor"],["Desactivar","Deactivate","Desativar"],["Porcentaje para ventas nuevas","Percentage for new sales","Percentual para novas vendas"],["Guardar porcentaje","Save percentage","Salvar percentual"],["Seleccionar producto","Select product","Selecionar produto"],["Precio unitario (Gs.)","Unit price (Gs.)","Preço unitário (Gs.)"],["Costo unitario (Gs.)","Unit cost (Gs.)","Custo unitário (Gs.)"],["Quitar artículo","Remove item","Remover item"],["Efectivo + transferencia","Cash + bank transfer","Dinheiro + transferência"],["Otro","Other","Outro"],["Otro medio","Other method","Outro meio"],["Efectivo (Gs.)","Cash (Gs.)","Dinheiro (Gs.)"],["Transferencia (Gs.)","Bank transfer (Gs.)","Transferência (Gs.)"],["Presupuestos pendientes","Pending quotes","Orçamentos pendentes"],["Sin cobro ni reserva de stock. Confirmá la aprobación del cliente antes de vender.","No payment or stock reservation. Confirm customer approval before selling.","Sem cobrança ou reserva de estoque. Confirme a aprovação do cliente antes de vender."],["Convertir en venta","Convert to sale","Converter em venda"],["Comisiones por vendedor","Salesperson commissions","Comissões por vendedor"],["Ventas de esta sucursal después de descuentos. El porcentaje se configura en Productos. Este informe no registra pagos.","Sales from this branch after discounts. Set the percentage in Products. This report does not record payments.","Vendas desta filial após descontos. Configure o percentual em Produtos. Este relatório não registra pagamentos."],["Consultar","View","Consultar"],["Anular","Void","Anular"],["Comprobantes","Receipts","Comprovantes"],["Registrar venta","Record sale","Registrar venda"],["Agregar otro producto","Add another product","Adicionar outro produto"],["Consumidor final / sin ficha","Final consumer / no record","Consumidor final / sem cadastro"],["Descuento total (Gs.)","Total discount (Gs.)","Desconto total (Gs.)"],["Guardar presupuesto","Save quote","Salvar orçamento"],["El costo unitario se guarda al momento de vender para calcular el margen histórico.","Unit cost is saved at the time of sale to calculate historical margin.","O custo unitário é salvo no momento da venda para calcular a margem histórica."],["Historial de ventas","Sales history","Histórico de vendas"],["Tu cuenta puede registrar ventas, pero no tiene permiso para consultar el historial.","Your account can record sales but cannot view their history.","Sua conta pode registrar vendas, mas não tem permissão para consultar o histórico."],["Sin stock","Out of stock","Sem estoque"],["Stock bajo","Low stock","Estoque baixo"],["En stock","In stock","Em estoque"],["Existencias por sucursal","Stock by branch","Estoque por filial"],["Cantidades reales según los movimientos registrados. Disponibilidad comercial no equivale a existencias.","Actual quantities based on recorded movements. Commercial availability does not equal stock on hand.","Quantidades reais conforme as movimentações registradas. Disponibilidade comercial não equivale ao estoque físico."],["Nombre o código","Name or code","Nome ou código"],["No se encontraron productos.","No products found.","Nenhum produto encontrado."],["Todavía no hay productos registrados en inventario.","No products have been recorded in inventory yet.","Ainda não há produtos cadastrados no estoque."],["Agregar producto en Disponibilidad","Add product in Availability","Adicionar produto em Disponibilidade"],["Registrar movimiento de stock","Record stock movement","Registrar movimentação de estoque"],["Entrada","Stock in","Entrada"],["Salida","Stock out","Saída"],["Pérdida de inventario","Inventory loss","Perda de estoque"],["Ajuste (nuevo stock)","Adjustment (new stock)","Ajuste (novo estoque)"],["Ajuste","Adjustment","Ajuste"],["Guardar movimiento","Save movement","Salvar movimentação"],["Historial de inventario","Inventory history","Histórico de estoque"],["Sin proveedor asociado","No supplier linked","Sem fornecedor associado"],["Registrar compra recibida","Record received purchase","Registrar compra recebida"],["N.º documento","Document no.","N.º documento"],["Registrar compra y sumar stock","Record purchase and add stock","Registrar compra e adicionar estoque"],["Historial de compras","Purchase history","Histórico de compras"],["No hay registros todavía.","No records yet.","Ainda não há registros."],["Solicitudes de suscripción","Subscription requests","Solicitações de assinatura"],["Datos de transferencia","Bank transfer details","Dados de transferência"],["Datos bancarios que verán los dueños","Bank details shown to business owners","Dados bancários exibidos aos proprietários"],["Banco, titular, cuenta o alias, instrucciones…","Bank, account holder, account or alias, instructions…","Banco, titular, conta ou chave, instruções…"],["Si dejás vacío este campo, no se podrán enviar nuevos comprobantes. Nunca ingreses contraseñas ni códigos bancarios.","If this field is empty, new receipts cannot be sent. Never enter passwords or bank codes.","Se este campo ficar vazio, não será possível enviar novos comprovantes. Nunca insira senhas nem códigos bancários."],["Guardar datos de transferencia","Save bank transfer details","Salvar dados de transferência"],["No hay solicitudes pendientes.","No pending requests.","Não há solicitações pendentes."],["Descargar comprobante","Download receipt","Baixar comprovante"],["Aprobar pago","Approve payment","Aprovar pagamento"],["Marcar atendida","Mark as resolved","Marcar como atendida"],["Rechazar","Reject","Rejeitar"],["Solo pendientes","Pending only","Somente pendentes"],["Ver historial","View history","Ver histórico"],["Consultando solicitudes…","Loading requests…","Consultando solicitações…"],["Datos de transferencia guardados.","Bank transfer details saved.","Dados de transferência salvos."],["Comprobante descargado. Verificá la operación en tu cuenta bancaria antes de aprobar.","Receipt downloaded. Verify the transaction in your bank account before approving.","Comprovante baixado. Verifique a operação na sua conta bancária antes de aprovar."],["Primero descargá el comprobante y verificá la transferencia.","First download the receipt and verify the transfer.","Primeiro baixe o comprovante e verifique a transferência."],["Pago aprobado. Se registró el ingreso y la suscripción.","Payment approved. Income and subscription recorded.","Pagamento aprovado. Receita e assinatura registradas."],["Respuesta guardada.","Response saved.","Resposta salva."],["La solicitud ya se había gestionado.","The request was already processed.","A solicitação já havia sido processada."],["Buenos días","Good morning","Bom dia"],["Buenas tardes","Good afternoon","Boa tarde"],["Buenas noches","Good evening","Boa noite"],["Buen día","Good morning","Bom dia"],["Sucursal activa","Active branch","Filial ativa"],["Plan Básico · Vista esencial","Basic plan · Essential view","Plano Básico · Visão essencial"],["Plan Profesional · Vista de gestión","Professional plan · Management view","Plano Profissional · Visão de gestão"],["Plan Empresa · Vista integral","Business plan · Full view","Plano Empresa · Visão completa"],["Completar identidad y contacto","Complete business identity and contact details","Completar identidade e contato"],["Configurar métodos de pago","Set up payment methods","Configurar formas de pagamento"],["Registrar el primer movimiento general","Record the first general transaction","Registrar a primeira movimentação geral"],["Registrar la primera nota","Record the first note","Registrar a primeira nota"],["Cargar un producto de disponibilidad","Add an available product","Cadastrar um produto disponível"],["Registrar un empleado","Record an employee","Cadastrar um funcionário"],["Configuración completada","Setup completed","Configuração concluída"],["Configurá tu negocio a tu ritmo.","Set up your business at your own pace.","Configure seu negócio no seu ritmo."],["Movimientos generales. Consultá ventas y gastos por sucursal en sus módulos.","General transactions. View branch sales and expenses in their own modules.","Movimentações gerais. Consulte vendas e despesas por filial nos módulos."],["Consultá tus movimientos generales. Los gastos y ventas por sucursal se consultan desde Gestión operativa.","View your general transactions. Branch expenses and sales are available in Operations.","Consulte suas movimentações gerais. As despesas e vendas por filial estão em Gestão operacional."],["¿Dónde operar hoy?","Where to work today?","Onde operar hoje?"],["Ingresos del mes","Monthly income","Receitas do mês"],["Gastos del mes","Monthly expenses","Despesas do mês"],["Balance general del mes","Monthly overall balance","Saldo geral do mês"],["Notas pendientes","Pending notes","Notas pendentes"],["Registrados","Recorded","Registrados"],["Por cobrar o pagar","To receive or pay","A receber ou pagar"],["Temporizador","Timer","Temporizador"],["Contar efectivo","Count cash","Contar dinheiro"],["Mes del resumen","Summary month","Mês do resumo"],["Seleccionar mes","Select month","Selecionar mês"],["Reembolsos","Refunds","Reembolsos"],["Registrá y consultá las notas emitidas a tus clientes.","Record and review notes issued to your customers.","Registre e consulte as notas emitidas aos seus clientes."],["TOTAL EMITIDO","Total issued","Total emitido"],["Notas registradas","Recorded notes","Notas registradas"],["TOTAL COBRADO","Total collected","Total recebido"],["Pagos recibidos","Payments received","Pagamentos recebidos"],["SALDO PENDIENTE","Outstanding balance","Saldo pendente"],["Importe por cobrar","Amount to collect","Valor a receber"],["Todos los estados","All statuses","Todos os status"],["Pendientes","Pending","Pendentes"],["Pago parcial","Partial payment","Pagamento parcial"],["Pagadas","Paid","Pagas"],["No hay notas emitidas para mostrar","No issued notes to display","Não há notas emitidas para exibir"],["Agregá una nota nueva o cambiá la búsqueda.","Add a new note or change your search.","Adicione uma nova nota ou altere a busca."],["Administrá los datos del personal y registrá sus pagos diarios o mensuales.","Manage staff records and record daily or monthly payments.","Gerencie os dados da equipe e registre pagamentos diários ou mensais."],["Empleados activos","Active employees","Funcionários ativos"],["Pagos registrados este mes","Payments recorded this month","Pagamentos registrados neste mês"],["Pagos históricos","Payment history","Histórico de pagamentos"],["Salario/jornal de referencia y estado de cada empleado.","Reference salary or daily wage and employee status.","Salário ou diária de referência e situação de cada funcionário."],["Cada pago se registra una sola vez como gasto en el control financiero.","Each payment is recorded once as a financial expense.","Cada pagamento é registrado uma única vez como despesa financeira."],["El Dueño crea las cuentas y asigna permisos específicos. Los supervisores no pueden administrar usuarios ni licencias.","The owner creates accounts and assigns specific permissions. Supervisors cannot manage users or licenses.","O proprietário cria as contas e atribui permissões específicas. Supervisores não podem administrar usuários nem licenças."],["Supervisor","Supervisor","Supervisor"],["Permisos iniciales","Initial permissions","Permissões iniciais"],["Los cambios de permisos revocan sus sesiones anteriores.","Permission changes revoke their previous sessions.","Alterações de permissões revogam as sessões anteriores."],["Cargando cuentas…","Loading accounts…","Carregando contas…"],["Registro de quién realizó cada acción, fecha, motivo y observaciones.","Record of who performed each action, date, reason and notes.","Registro de quem realizou cada ação, data, motivo e observações."],["Cargando historial…","Loading history…","Carregando histórico…"],["Se generará un enlace privado para que la persona elija su contraseña. Copialo y compartilo directamente; no se envía un correo automático. Vence en 48 horas. La invitación reserva un cupo hasta que des de baja la cuenta.","A private link will let the person choose a password. Copy and share it directly; no automatic email is sent. It expires in 48 hours. The invitation reserves a spot until the account is deactivated.","Será gerado um link privado para a pessoa escolher a senha. Copie e compartilhe diretamente; não há envio automático de e-mail. Expira em 48 horas. O convite reserva uma vaga até a desativação da conta."],["Personalizá el sistema de tu negocio.","Customize your business system.","Personalize o sistema do seu negócio."],["Datos del negocio","Business details","Dados do negócio"],["Categorías","Categories","Categorias"],["Métodos de pago","Payment methods","Formas de pagamento"],["Preferencias","Preferences","Preferências"],["Información que identifica a tu negocio.","Information that identifies your business.","Informações que identificam seu negócio."],["Identidad del negocio","Business identity","Identidade do negócio"],["Podés cargar el logo de tu negocio.","You can upload your business logo.","Você pode carregar o logotipo do seu negócio."],["Cambiar logo","Change logo","Alterar logotipo"],["Nombre comercial (opcional)","Trade name (optional)","Nome fantasia (opcional)"],["Color de identidad","Brand color","Cor da marca"],["Verde petróleo","Teal","Verde-petróleo"],["Azul marino","Navy blue","Azul-marinho"],["Violeta","Violet","Violeta"],["Cobre","Copper","Cobre"],["Grafito","Graphite","Grafite"],["Se aplica a la identidad del panel y a las notas internas impresas. No cambia el modo claro u oscuro.","Applies to panel branding and printed internal notes. It does not change light or dark mode.","Aplica-se à identidade do painel e às notas internas impressas. Não altera o modo claro ou escuro."],["Dirección","Address","Endereço"],["RUC","Tax ID","RUC"],["Responsable","Person in charge","Responsável"],["Vista previa","Preview","Prévia"],["Así se verá la información principal.","This is how the main information will appear.","Assim serão exibidas as informações principais."],["Categorías de ingresos","Income categories","Categorias de receitas"],["Clasificá el dinero que entra al negocio.","Categorize money coming into the business.","Classifique o dinheiro que entra no negócio."],["Categorías de gastos","Expense categories","Categorias de despesas"],["Organizá los costos y pagos del negocio.","Organize business costs and payments.","Organize os custos e pagamentos do negócio."],["Elegí cómo se registran los cobros y pagos.","Choose how receipts and payments are recorded.","Escolha como registrar recebimentos e pagamentos."],["Agregar método","Add method","Adicionar método"],["Preferencias generales","General preferences","Preferências gerais"],["Ajustá cómo se muestra la información.","Adjust how information is displayed.","Ajuste como as informações são exibidas."],["Moneda","Currency","Moeda"],["Moneda utilizada para mostrar importes.","Currency used to display amounts.","Moeda usada para exibir valores."],["Guaraníes (Gs.)","Paraguayan guaraníes (Gs.)","Guaranis paraguaios (Gs.)"],["Alertas de notas pendientes","Outstanding note alerts","Alertas de notas pendentes"],["Mostrar avisos cuando existan saldos pendientes.","Show alerts when balances are outstanding.","Exibir avisos quando houver saldos pendentes."],["Confirmar antes de eliminar","Confirm before deleting","Confirmar antes de excluir"],["Solicitar confirmación antes de borrar registros.","Request confirmation before deleting records.","Solicitar confirmação antes de excluir registros."],["Formato de fecha","Date format","Formato de data"],["Formato utilizado en las tablas.","Format used in tables.","Formato utilizado nas tabelas."],["Guardar preferencias","Save preferences","Salvar preferências"],["Restaurar datos de ejemplo","Restore sample data","Restaurar dados de exemplo"],["Preferencias de notificaciones","Notification preferences","Preferências de notificações"],["Elegí qué avisos querés recibir en esta cuenta.","Choose which alerts to receive on this account.","Escolha quais avisos receber nesta conta."],["Avisos generales del sistema","General system alerts","Avisos gerais do sistema"],["Avisos financieros","Financial alerts","Avisos financeiros"],["Respuestas de soporte","Support replies","Respostas do suporte"],["Avisos emergentes mientras MATTSYSTEM está abierto","Pop-up alerts while MATTSYSTEM is open","Avisos pop-up enquanto o MATTSYSTEM estiver aberto"],["Notificaciones en este dispositivo","Notifications on this device","Notificações neste dispositivo"],["Comprobando este dispositivo…","Checking this device…","Verificando este dispositivo…"],["Activar en este dispositivo","Enable on this device","Ativar neste dispositivo"],["Recibí alertas de vencimiento aunque MATTSYSTEM esté cerrado, si el navegador y el dispositivo admiten notificaciones push.","Receive due-date alerts even when MATTSYSTEM is closed, if the browser and device support push notifications.","Receba alertas de vencimento mesmo com o MATTSYSTEM fechado, se o navegador e dispositivo oferecerem notificações push."],["En iPhone y iPad se requiere iOS/iPadOS 16.4 o posterior y agregar MATTSYSTEM a la pantalla de inicio. También debés permitir las notificaciones del sistema.","iPhone and iPad require iOS/iPadOS 16.4 or later and MATTSYSTEM added to the home screen. You must also allow system notifications.","No iPhone e iPad, é necessário iOS/iPadOS 16.4 ou posterior e adicionar MATTSYSTEM à tela inicial. Permita também as notificações do sistema."],["DOCUMENTO COMERCIAL","Commercial document","Documento comercial"],["Usar último cliente","Use last customer","Usar último cliente"],["N.º de nota","Note no.","N.º da nota"],["Cliente / Proveedor","Customer / Supplier","Cliente / Fornecedor"],["Total (Gs.)","Total (Gs.)","Total (Gs.)"],["Concepto (opcional)","Description (optional)","Descrição (opcional)"],["Guardar nota","Save note","Salvar nota"],["COBRO DE NOTA","Note payment","Recebimento da nota"],["Ingresá el importe recibido para esta nota.","Enter the amount received for this note.","Informe o valor recebido para esta nota."],["Importe recibido (Gs.)","Amount received (Gs.)","Valor recebido (Gs.)"],["Fecha del pago","Payment date","Data do pagamento"],["Confirmar pago","Confirm payment","Confirmar pagamento"],["Asignar usuario","Assign user","Atribuir usuário"],["Quitar usuario","Remove user","Remover usuário"],["Registrar sucursal","Register branch","Registrar filial"],["Creá una sede adicional para organizar puntos de atención y asignar pedidos.","Create another location to organize service points and assign orders.","Crie uma unidade adicional para organizar pontos de atendimento e atribuir pedidos."],["Código *","Code *","Código *"],["Nombre de la sucursal *","Branch name *","Nome da filial *"],["Guardar sucursal","Save branch","Salvar filial"],["Sucursales registradas","Registered branches","Filiais registradas"],["Activas","Active","Ativas"],["Directorio de sucursales","Branch directory","Lista de filiais"],["La sucursal principal no se puede desactivar.","The main branch cannot be deactivated.","A filial principal não pode ser desativada."],["Sucursal","Branch","Filial"],["No hay sucursales registradas.","No branches registered.","Não há filiais registradas."],["Registrar cliente","Register customer","Registrar cliente"],["Guardar cliente","Save customer","Salvar cliente"],["Registrar proveedor","Register supplier","Registrar fornecedor"],["Guardar proveedor","Save supplier","Salvar fornecedor"],["Listado de clientes","Customer list","Lista de clientes"],["Listado de proveedores","Supplier list","Lista de fornecedores"],["Correo","Email","E-mail"],["Apellido","Last name","Sobrenome"],["Activo","Active","Ativo"],["Inactivo","Inactive","Inativo"],["Descargar CSV para Excel","Download CSV for Excel","Baixar CSV para Excel"],["Imprimir / guardar PDF","Print / save PDF","Imprimir / salvar PDF"],["Resultado mensual","Monthly result","Resultado mensal"],["Resultado neto","Net result","Resultado líquido"],["Otros ingresos","Other income","Outras receitas"],["Costo de ventas","Cost of sales","Custo das vendas"],["Apertura de caja para pedidos","Cash opening for orders","Abertura de caixa para pedidos"],["Modo de apertura","Opening mode","Modo de abertura"],["Automática al primer movimiento de efectivo","Automatic on first cash movement","Automática na primeira movimentação em dinheiro"],["Manual obligatoria","Manual required","Manual obrigatória"],["Guardar configuración","Save settings","Salvar configurações"],["Caja abierta automáticamente","Cash register opened automatically","Caixa aberto automaticamente"],["Corregir fondo inicial","Correct opening balance","Corrigir saldo inicial"],["Registrar movimiento de caja","Record cash movement","Registrar movimento de caixa"],["Ingreso","Income","Entrada"],["Egreso","Expense","Saída"],["Registrar movimiento","Record movement","Registrar movimento"],["Sesiones de caja","Cash sessions","Sessões de caixa"],["Movimientos recientes","Recent movements","Movimentações recentes"],["AVISOS DEL SISTEMA","SYSTEM ALERTS","AVISOS DO SISTEMA"],["Mensajes y avisos enviados por el administrador.","Messages and alerts sent by the administrator.","Mensagens e avisos enviados pelo administrador."],["Buscar por número de nota o cliente...","Search by note number or customer…","Buscar por número da nota ou cliente…"],["Buscar notas","Search notes","Buscar notas"],["Estado de la nota","Note status","Status da nota"],["DD/MM/AAAA (alternativo)","DD/MM/YYYY (alternative)","DD/MM/AAAA (alternativo)"],["MM/DD/AAAA","MM/DD/YYYY","MM/DD/AAAA"],["Resumen del negocio","Business overview","Resumo do negócio"],["Volver al inicio","Back to home","Voltar ao início"],["Actividad reciente","Recent activity","Atividade recente"],["Ventas y gastos","Sales and expenses","Vendas e despesas"],["Ingresos y gastos","Income and expenses","Receitas e despesas"],["Ventas registradas","Recorded sales","Vendas registradas"],["Sin actividad reciente disponible","No recent activity available","Sem atividade recente disponível"],["Actualizando indicadores…","Updating indicators…","Atualizando indicadores…"],["Algunos indicadores no están disponibles","Some indicators are unavailable","Alguns indicadores indisponíveis"],["Sin conexión · datos no actualizados","Offline · data not updated","Sem conexão · dados desatualizados"],["Cargando actividad…","Loading activity…","Carregando atividade…"],["Ver pedido","View order","Ver pedido"],["Revisar pedido","Review order","Revisar pedido"],["Agregar producto","Add product","Adicionar produto"],["Nombre (opcional)","Name (optional)","Nome (opcional)"],["Agregá productos.","Add products.","Adicione produtos."],["Pago y observaciones","Payment and notes","Pagamento e observações"],["Indicaciones (opcional)","Instructions (optional)","Instruções (opcional)"],["Volver a los productos","Back to products","Voltar aos produtos"],["Cerrar opciones","Close options","Fechar opções"],["Incluido","Included","Incluído"],["Ubicación GPS","GPS location","Localização GPS"],["Sin stock disponible","Out of stock","Sem estoque"],["Agregar ·","Add ·","Adicionar ·"],["Ej. sin cebolla","E.g. no onion","Ex.: sem cebola"],["Dispositivos e impresión","Devices and printing","Dispositivos e impressão"],["Escáner de productos","Product scanner","Leitor de produtos"],["Impresión térmica","Thermal printing","Impressão térmica"],["No habilitado","Not enabled","Não habilitado"],["Ticket de venta","Sales receipt","Recibo de venda"],["Comanda de pedidos","Order ticket","Comanda de pedidos"],["Ancho del papel (mm)","Paper width (mm)","Largura do papel (mm)"],["Margen (mm)","Margin (mm)","Margem (mm)"],["Plantilla","Template","Modelo"],["Detallada","Detailed","Detalhada"],["Compacta","Compact","Compacta"],["Comanda de cocina (sin importes)","Kitchen ticket (no prices)","Comanda de cozinha (sem valores)"],["Destino de impresión","Print destination","Destino de impressão"],["Caja / Cocina","Cash register / Kitchen","Caixa / Cozinha"],["Guardar formato","Save layout","Salvar formato"],["Imprimir prueba","Test print","Imprimir teste"],["Código de barras / SKU","Barcode / SKU","Código de barras / SKU"],["Probar lectura","Test scan","Testar leitura"],["Escaneá o ingresá el SKU","Scan or enter SKU","Escaneie ou digite o SKU"],["Conectá el lector USB/Bluetooth en modo teclado. Escaneá en el campo siguiente.","Connect a USB/Bluetooth reader in keyboard mode. Scan in the field below.","Conecte o leitor USB/Bluetooth em modo teclado. Escaneie no campo abaixo."],["No agrega productos ni registra ventas.","Does not add products or record sales.","Não adiciona produtos nem registra vendas."],["Seleccioná la impresora física y el papel al imprimir. El destino es una etiqueta.","Choose the physical printer and paper when printing. The destination is a label.","Selecione a impressora física e o papel ao imprimir. O destino é uma etiqueta."],["Complemento no habilitado para este negocio.","Add-on not enabled for this business.","Complemento não habilitado para este negócio."],["No pudimos cargar el escáner. Volvé a intentar.","Could not load the scanner. Try again.","Não foi possível carregar o leitor. Tente novamente."],["Formato no disponible.","Layout unavailable.","Formato indisponível."],["Cargando dispositivos…","Loading devices…","Carregando dispositivos…"],["Actualizar dispositivos","Refresh devices","Atualizar dispositivos"],["Lectura correcta","Scan successful","Leitura correta"],["Formato guardado.","Layout saved.","Formato salvo."],["Revisá las medidas y la plantilla.","Check the dimensions and template.","Confira as medidas e o modelo."],["Vista de prueba abierta. Usá Imprimir para seleccionar la impresora.","Test preview opened. Use Print to select the printer.","Prévia de teste aberta. Use Imprimir para selecionar a impressora."],["Permití las ventanas emergentes para imprimir.","Allow pop-ups to print.","Permita janelas pop-up para imprimir."],["Ingresá un código válido.","Enter a valid code.","Digite um código válido."],["Código no encontrado. Revisá el SKU del producto.","Code not found. Check the product SKU.","Código não encontrado. Confira o SKU do produto."],["Código duplicado. Corregí los SKU antes de escanear.","Duplicate code. Correct SKUs before scanning.","Código duplicado. Corrija os SKUs antes de escanear."],["Preferencia de este dispositivo. No cambia tus permisos.","This device preference does not change your permissions.","Preferência deste dispositivo. Não altera suas permissões."],["Claro","Light","Claro"],["Oscuro","Dark","Escuro"],["Automático","Automatic","Automático"],["Movimientos generales","General transactions","Movimentações gerais"],["Ver todo","View all","Ver tudo"],["Sin movimientos en este período","No transactions in this period","Sem movimentações neste período"],["Ver este mes","View this month","Ver este mês"],["Período","Period","Período"],["Origen del gráfico","Chart source","Origem do gráfico"],["Importes en guaraníes","Amounts in guaraníes","Valores em guaranis"],["Inicio esencial, herramientas en lista y detalles desplegables. No modifica permisos ni licencia.","Essential home, listed tools and expandable details. Permissions and subscription are unchanged.","Início essencial, ferramentas em lista e detalhes expansíveis. Não altera permissões nem assinatura."],["Elegir nivel de experiencia","Choose experience level","Escolher nível de experiência"],["Apariencia del sistema","System appearance","Aparência do sistema"],["Cargando indicadores…","Loading indicators…","Carregando indicadores…"],["Indicadores no disponibles","Indicators unavailable","Indicadores indisponíveis"],["¡Bienvenido,","Welcome,","Bem-vindo,"],["Personalizar","Customize","Personalizar"],["Usuarios totales","Total users","Total de usuários"],["Licencias activas","Active licenses","Licenças ativas"],["Módulos contratados","Subscribed modules","Módulos contratados"],["Estado del sistema","System status","Status do sistema"],["Ver panel de salud","View health dashboard","Ver painel de saúde"],["Gestionar copias de seguridad","Manage backups","Gerenciar backups"],["Versión publicada","Published version","Versão publicada"],["Ver detalles de la versión","View version details","Ver detalhes da versão"],["Registrar ingreso","Record income","Registrar receita"],["Agregar dinero recibido","Add money received","Adicionar valor recebido"],["Registrar gasto","Record expense","Registrar despesa"],["Agregar un pago realizado","Add a payment made","Adicionar pagamento realizado"],["Registrar venta o compra","Record sale or purchase","Registrar venda ou compra"],["Balance de MATTSYSTEM","MATTSYSTEM balance","Saldo do MATTSYSTEM"],["Pendiente","Pending","Pendente"],["Limpiar datos operativos","Clear operational data","Limpar dados operacionais"],["Restablecer todo el sistema","Reset the entire system","Redefinir todo o sistema"],["Eliminar todo menos el administrador","Delete everything except the administrator","Excluir tudo menos o administrador"],["Control general","General control","Controle geral"],["Suspender para todos","Suspend for everyone","Suspender para todos"],["Consumo y presupuesto","Usage and budget","Consumo e orçamento"],["Activar chat libre","Enable free chat","Ativar chat livre"],["Recomendaciones proactivas","Proactive recommendations","Recomendações proativas"],["Tu asistente","Your assistant","Seu assistente"],["Nueva consulta","New query","Nova consulta"],["Modo","Mode","Modo"],["Gestión de MATTSYSTEM","MATTSYSTEM management","Gestão do MATTSYSTEM"],["Chat libre (solo administrador)","Free chat (administrator only)","Chat livre (somente administrador)"],["Enviar","Send","Enviar"],["Temas más consultados","Most queried topics","Temas mais consultados"],["Accesos de gestión","Management shortcuts","Atalhos de gestão"],["Actividad de MATT AI","MATT AI activity","Atividade do MATT AI"],["Buscar por negocio o tema","Search by business or topic","Buscar por negócio ou tema"],["Negocio / cuenta","Business / account","Negócio / conta"],["Resumen general","Overall summary","Resumo geral"],["Áreas de trabajo","Work areas","Áreas de trabalho"],["Portal comercial","Sales portal","Portal comercial"],["Página pública y enlace de acceso","Public page and access link","Página pública e link de acesso"],["Copiar enlace","Copy link","Copiar link"],["Asistente, control y consumo","Assistant, control and usage","Assistente, controle e consumo"],["MATT AI · Control del asistente","MATT AI · Assistant control","MATT AI · Controle do assistente"],["Administrar MATT AI","Manage MATT AI","Gerenciar MATT AI"],["Preparación y calidad","Readiness and quality","Preparação e qualidade"],["Demostración, pruebas, respaldos y versiones","Demo, tests, backups and versions","Demonstração, testes, backups e versões"],["Demostración comercial","Sales demo","Demonstração comercial"],["Centro de pruebas","Testing center","Central de testes"],["Ejecutar comprobaciones","Run checks","Executar verificações"],["Centro de recuperación","Recovery center","Central de recuperação"],["Ir a respaldos","Go to backups","Ir para backups"],["Publicaciones inteligentes","Smart releases","Publicações inteligentes"],["Ir a Versión publicada","Go to published version","Ir para versão publicada"],["Costos y servicios","Costs and services","Custos e serviços"],["Gastos, renovaciones y balance de licencias","Expenses, renewals and license balance","Despesas, renovações e saldo de licenças"],["Registrar nuevo costo","Record new cost","Registrar novo custo"],["Hosting","Hosting","Hospedagem"],["Dominio","Domain","Domínio"],["Base de datos","Database","Banco de dados"],["Infraestructura","Infrastructure","Infraestrutura"],["Publicidad","Advertising","Publicidade"],["Otros","Other","Outros"],["Servicio / descripción","Service / description","Serviço / descrição"],["Importe (Gs.)","Amount (Gs.)","Valor (Gs.)"],["Único","One-time","Único"],["Próxima renovación","Next renewal","Próxima renovação"],["Registrar costo","Record cost","Registrar custo"],["Vencimientos y avisos","Expirations and alerts","Vencimentos e avisos"],["Próximos vencimientos y configuración","Upcoming expirations and settings","Próximos vencimentos e configuração"],["Desactivar avisos","Disable alerts","Desativar avisos"],["Anticipación (días antes, separados por comas)","Lead time (days before, comma-separated)","Antecedência (dias antes, separados por vírgulas)"],["Guardar anticipación","Save lead time","Salvar antecedência"],["Notas privadas","Private notes","Notas privadas"],["Anotaciones internas del administrador","Internal administrator notes","Anotações internas do administrador"],["Notas privadas del administrador","Administrator's private notes","Notas privadas do administrador"],["Título","Title","Título"],["Nota","Note","Nota"],["Pagos e ingresos","Payments and revenue","Pagamentos e receitas"],["Movimientos privados de MATTSYSTEM","MATTSYSTEM private transactions","Movimentações privadas do MATTSYSTEM"],["Pagos e ingresos de MATTSYSTEM","MATTSYSTEM payments and revenue","Pagamentos e receitas do MATTSYSTEM"],["Ingreso recibido","Income received","Receita recebida"],["Pago realizado","Payment made","Pagamento realizado"],["Monto (Gs.)","Amount (Gs.)","Valor (Gs.)"],["No especificado","Not specified","Não especificado"],["Giro","Money order","Giro"],["Actualizar estado","Refresh status","Atualizar status"],["Actividad y alertas","Activity and alerts","Atividade e alertas"],["Centro de seguridad","Security center","Central de segurança"],["Mantenimiento","Maintenance","Manutenção"],["Respaldos","Backups","Backups"],["Configuración general","General settings","Configuração geral"],["Activar","Enable","Ativar"],["Motivo del mantenimiento","Maintenance reason","Motivo da manutenção"],["Mantenimiento programado","Scheduled maintenance","Manutenção programada"],["Mejoras del sistema","System improvements","Melhorias do sistema"],["Actualización de versión","Version update","Atualização de versão"],["Otro motivo","Other reason","Outro motivo"],["Mensaje que verán los usuarios","Message shown to users","Mensagem exibida aos usuários"],["Programación del mantenimiento","Maintenance schedule","Programação da manutenção"],["Fecha y hora de inicio","Start date and time","Data e hora de início"],["Fecha y hora de finalización automática","Automatic end date and time","Data e hora de término automático"],["Desactivar y restablecer acceso","Disable and restore access","Desativar e restabelecer acesso"],["Nueva versión comercial","New commercial version","Nova versão comercial"],["Número de versión *","Version number *","Número da versão *"],["Título *","Title *","Título *"],["Resumen de cambios (opcional)","Change summary (optional)","Resumo das alterações (opcional)"],["Opciones del paquete","Package options","Opções do pacote"],["Paquete HTML (opcional)","HTML package (optional)","Pacote HTML (opcional)"],["Detalle adicional","Additional details","Detalhes adicionais"],["Publicar ahora y asignar a licencias mensuales y anuales","Publish now and assign to monthly and annual licenses","Publicar agora e atribuir às licenças mensais e anuais"],["Guardar borrador","Save draft","Salvar rascunho"],["Historial, negocios y mejoras","History, businesses and improvements","Histórico, negócios e melhorias"],["Todas las versiones","All versions","Todas as versões"],["Versión por negocio","Version by business","Versão por negócio"],["Versión para actualizar…","Version to update…","Versão para atualizar…"],["Seleccionar mensuales","Select monthly licenses","Selecionar mensalidades"],["Actualizar seleccionados","Update selected","Atualizar selecionados"],["Actualizar todos los mensuales","Update all monthly licenses","Atualizar todos os mensais"],["Mejoras de licencias permanentes","Permanent license improvements","Melhorias de licenças permanentes"],["Detalles técnicos y publicaciones de Vercel","Technical details and Vercel deployments","Detalhes técnicos e publicações da Vercel"],["Comprobación previa a publicar","Pre-publication check","Verificação antes de publicar"],["Desactivadas","Disabled","Desativadas"],["Requieren atención","Require attention","Requerem atenção"],["Sin licencia vigente","No valid license","Sem licença vigente"],["Vencen en 7 días","Expire within 7 days","Vencem em 7 dias"],["Sin usuario activo","No active user","Sem usuário ativo"],["1. Datos del cliente","1. Client details","1. Dados do cliente"],["Nombre del negocio / cliente *","Business / client name *","Nome do negócio / cliente *"],["2. Elegí la licencia","2. Choose the license","2. Escolha a licença"],["Actualizar catálogo","Refresh catalog","Atualizar catálogo"],["Tipo de licencia","License type","Tipo de licença"],["Empresarial","Enterprise","Empresarial"],["Modalidad de pago","Payment mode","Modalidade de pagamento"],["Permanente","Permanent","Permanente"],["Módulos disponibles en este plan","Modules available in this plan","Módulos disponíveis neste plano"],["3. Servicios adicionales","3. Additional services","3. Serviços adicionais"],["Otro servicio (opcional)","Other service (optional)","Outro serviço (opcional)"],["Costo único (Gs.)","One-time cost (Gs.)","Custo único (Gs.)"],["Costo mensual (Gs.)","Monthly cost (Gs.)","Custo mensal (Gs.)"],["4. Condiciones de la propuesta","4. Proposal terms","4. Condições da proposta"],["Validez (días)","Validity (days)","Validade (dias)"],["Forma de pago","Payment method","Forma de pagamento"],["Observaciones y condiciones particulares","Notes and special terms","Observações e condições particulares"],["Incluir aclaración: la licencia permanente no entrega código fuente ni transfiere propiedad intelectual.","Include clarification: permanent licensing does not provide source code or transfer intellectual property.","Incluir esclarecimento: a licença permanente não entrega o código-fonte nem transfere a propriedade intelectual."],["Crear cotización","Create quote","Criar orçamento"],["Limpiar formulario","Clear form","Limpar formulário"],["Descargar / imprimir PDF","Download / print PDF","Baixar / imprimir PDF"],["Compartir por WhatsApp","Share on WhatsApp","Compartilhar pelo WhatsApp"],["Resumen en tiempo real","Live summary","Resumo em tempo real"],["Disponibilidad de complementos","Add-on availability","Disponibilidade de complementos"],["1. Licencias mensuales, anuales y permanentes","1. Monthly, annual and permanent licenses","1. Licenças mensais, anuais e permanentes"],["Licencia base (Gs.)","Base license (Gs.)","Licença base (Gs.)"],["Configuración (Gs.)","Configuration (Gs.)","Configuração (Gs.)"],["Mensual (Gs.)","Monthly (Gs.)","Mensal (Gs.)"],["Descuento anual (%)","Annual discount (%)","Desconto anual (%)"],["Total anual calculado (Gs.)","Calculated annual total (Gs.)","Total anual calculado (Gs.)"],["Licencia permanente (Gs.)","Permanent license (Gs.)","Licença permanente (Gs.)"],["2. Módulos adicionales","2. Additional modules","2. Módulos adicionais"],["Módulo","Module","Módulo"],["Pago único (Gs.)","One-time payment (Gs.)","Pagamento único (Gs.)"],["3. Otros conceptos","3. Other items","3. Outros conceitos"],["Precio (Gs.)","Price (Gs.)","Preço (Gs.)"],["Disponible","Available","Disponível"],["Recargar","Reload","Recarregar"],["Guardar y aplicar precios","Save and apply prices","Salvar e aplicar preços"],["Historial de precios","Price history","Histórico de preços"],["Actualizar historial","Refresh history","Atualizar histórico"],["Nuevo prospecto","New prospect","Novo prospecto"],["Contacto *","Contact *","Contato *"],["Negocio / empresa","Business / company","Negócio / empresa"],["Origen","Source","Origem"],["Sin especificar","Not specified","Não especificado"],["Referido","Referral","Indicação"],["Redes sociales","Social media","Redes sociais"],["Contacto directo","Direct contact","Contato direto"],["Etapa","Stage","Etapa"],["Contactado","Contacted","Contatado"],["Reunión","Meeting","Reunião"],["Propuesta enviada","Proposal sent","Proposta enviada"],["Negociación","Negotiation","Negociação"],["Ganado","Won","Ganho"],["Perdido","Lost","Perdido"],["Cotización existente (opcional)","Existing quote (optional)","Orçamento existente (opcional)"],["Sin cotización","No quote","Sem orçamento"],["Plan de licencia","License plan","Plano de licença"],["Importe manual","Manual amount","Valor manual"],["Incluir configuración inicial del plan","Include initial plan setup","Incluir configuração inicial do plano"],["Módulos adicionales","Additional modules","Módulos adicionais"],["Valor estimado primer año (Gs.)","Estimated first-year value (Gs.)","Valor estimado do primeiro ano (Gs.)"],["Mensualidad estimada (Gs.)","Estimated monthly fee (Gs.)","Mensalidade estimada (Gs.)"],["Cierre estimado","Estimated close","Fechamento estimado"],["Próximo seguimiento","Next follow-up","Próximo acompanhamento"],["Notas y próximo paso","Notes and next step","Notas e próximo passo"],["Guardar prospecto","Save prospect","Salvar prospecto"],["Oportunidades","Opportunities","Oportunidades"],["Nuevo contrato","New contract","Novo contrato"],["Tipo de contrato *","Contract type *","Tipo de contrato *"],["Licencia mensual","Monthly license","Licença mensal"],["Licencia anual","Annual license","Licença anual"],["Licencia permanente","Permanent license","Licença permanente"],["Prestación de servicios","Service provision","Prestação de serviços"],["Desarrollo personalizado","Custom development","Desenvolvimento personalizado"],["Soporte y mantenimiento","Support and maintenance","Suporte e manutenção"],["Confidencialidad","Confidentiality","Confidencialidade"],["Contrato personalizado","Custom contract","Contrato personalizado"],["Cargar modelo editable","Load editable template","Carregar modelo editável"],["Título del contrato *","Contract title *","Título do contrato *"],["Fecha del documento *","Document date *","Data do documento *"],["Lugar de celebración","Place of execution","Local da celebração"],["Referencia de negocio, licencia o cotización","Business, license or quote reference","Referência do negócio, licença ou orçamento"],["Nombre o razón social *","Name or legal name *","Nome ou razão social *"],["RUC / documento de identidad","Tax ID / identity document","RUC / documento de identidade"],["Domicilio completo","Full address","Endereço completo"],["Contacto","Contact","Contato"],["Cliente / contraparte","Client / counterparty","Cliente / contraparte"],["Condiciones particulares","Special terms","Condições particulares"],["Objeto, plan, módulos, usuarios, dispositivos o servicios *","Scope, plan, modules, users, devices or services *","Objeto, plano, módulos, usuários, dispositivos ou serviços *"],["Importes en Gs., forma y fechas de pago (o sin costo)","Amounts in Gs., payment method and dates (or free of charge)","Valores em Gs., forma e datas de pagamento (ou sem custo)"],["Vigencia, renovación y finalización","Term, renewal and termination","Vigência, renovação e encerramento"],["Cláusulas y condiciones acordadas","Agreed clauses and terms","Cláusulas e condições acordadas"],["Duplicar","Duplicate","Duplicar"],["Registrar firma","Record signature","Registrar assinatura"],["Archivar borrador","Archive draft","Arquivar rascunho"],["Historial de contratos","Contract history","Histórico de contratos"],["Buscar contrato","Search contract","Buscar contrato"],["Configurar condiciones de los planes","Set plan terms","Configurar condições dos planos"],["Precios, límites y módulos","Prices, limits and modules","Preços, limites e módulos"],["Confirmo activar las condiciones comerciales indicadas en este formulario.","I confirm activation of the commercial terms in this form.","Confirmo ativar as condições comerciais indicadas neste formulário."],["Seleccionar negocio","Select business","Selecionar negócio"],["Básica","Basic","Básica"],["1 año","1 year","1 ano"],["2 años","2 years","2 anos"],["3 años","3 years","3 anos"],["4 años","4 years","4 anos"],["5 años","5 years","5 anos"],["Días personalizados","Custom days","Dias personalizados"],["Activa","Active","Ativa"],["Suspendida","Suspended","Suspensa"],["Contratar configuración inicial","Subscribe to initial setup","Contratar configuração inicial"],["Servicio opcional, independiente del tipo de licencia.","Optional service, independent of license type.","Serviço opcional, independente do tipo de licença."],["Nivel de configuración inicial","Initial setup level","Nível de configuração inicial"],["Elegí un nivel de configuración","Choose a setup level","Escolha um nível de configuração"],["Más opciones de la licencia","More license options","Mais opções da licença"],["Estado, límites, fechas y contrato","Status, limits, dates and contract","Status, limites, datas e contrato"],["Precio de licencia y altas de módulos (Gs.)","License and module activation price (Gs.)","Preço da licença e ativação de módulos (Gs.)"],["Suspendidas","Suspended","Suspensas"],["Canceladas","Canceled","Canceladas"],["Vencidas","Expired","Vencidas"],["Activar notificaciones","Enable notifications","Ativar notificações"],["Enviar prueba","Send test","Enviar teste"],["Mis avisos recibidos","My received alerts","Meus avisos recebidos"],["Enviar notificación","Send notification","Enviar notificação"],["Destinatarios","Recipients","Destinatários"],["Todas los negocios y sus usuarios","All businesses and their users","Todos os negócios e seus usuários"],["Mensaje","Message","Mensagem"],["Comunicados enviados","Sent announcements","Comunicados enviados"],["Canal de contacto","Contact channel","Canal de contato"],["Número de WhatsApp","WhatsApp number","Número do WhatsApp"],["Nombre del soporte","Support name","Nome do suporte"],["Mensaje inicial de WhatsApp","Initial WhatsApp message","Mensagem inicial do WhatsApp"],["Mostrar «Contactar a soporte» en el menú","Show “Contact support” in the menu","Mostrar “Contatar suporte” no menu"],["Desactivá esta opción para ocultar el contacto a todos los clientes.","Disable this option to hide contact from all clients.","Desative esta opção para ocultar o contato de todos os clientes."],["Bandeja de solicitudes","Request inbox","Caixa de solicitações"],["Papelera de recuperación","Recovery trash","Lixeira de recuperação"],["Usuarios del sistema","System users","Usuários do sistema"],["Agregar usuario","Add user","Adicionar usuário"],["USUARIO","USER","USUÁRIO"],["ROL","ROLE","FUNÇÃO"],["Crear integrante","Create team member","Criar integrante"],["Integrantes","Members","Integrantes"],["Autorizaciones","Approvals","Autorizações"],["Historial","History","Histórico"],["Roles y permisos","Roles and permissions","Funções e permissões"],["Acceso del equipo","Team access","Acesso da equipe"],["Invitación privada","Private invitation","Convite privado"],["Compartir","Share","Compartilhar"],["Revisar alertas","Review alerts","Revisar alertas"],["Ver sesiones","View sessions","Ver sessões"],["Crear respaldo","Create backup","Criar backup"],["Abrir panel de salud","Open health dashboard","Abrir painel de saúde"],["Accesos y sesiones","Access and sessions","Acessos e sessões"],["Accesos registrados (últimas 24 h)","Recorded access (last 24 h)","Acessos registrados (últimas 24 h)"],["Abrir","Open","Abrir"],["Controles de seguridad","Security controls","Controles de segurança"],["Revisar","Review","Revisar"],["Ver controles","View controls","Ver controles"],["Eventos recientes","Recent events","Eventos recentes"],["Ver eventos","View events","Ver eventos"],["Controles operativos","Operational controls","Controles operacionais"],["Ver servicios","View services","Ver serviços"],["Modo de mantenimiento","Maintenance mode","Modo de manutenção"],["Ventana programada","Scheduled window","Janela programada"],["Gestionar","Manage","Gerenciar"],["Programar","Schedule","Programar"],["Historial de verificaciones","Check history","Histórico de verificações"],["Ver respaldos","View backups","Ver backups"],["Restaurar","Restore","Restaurar"],["Ver auditoría completa","View full audit","Ver auditoria completa"],["Negocio para respaldar","Business to back up","Negócio para backup"],["Cargando negocios…","Loading businesses…","Carregando negócios…"],["Crear y descargar respaldo operativo","Create and download operational backup","Criar e baixar backup operacional"],["Sin verificar","Not verified","Não verificado"],["Protección contra ataques","Attack protection","Proteção contra ataques"],["Revisar accesos","Review access","Revisar acessos"],["Actividad sospechosa","Suspicious activity","Atividade suspeita"],["Ver actividad","View activity","Ver atividade"],["Sesiones y dispositivos","Sessions and devices","Sessões e dispositivos"],["Gestionar sesiones","Manage sessions","Gerenciar sessões"],["Protección de datos","Data protection","Proteção de dados"],["Respaldos seguros","Secure backups","Backups seguros"],["Administrar respaldos","Manage backups","Gerenciar backups"],["Seguridad de MATT AI","MATT AI security","Segurança do MATT AI"],["Control de MATT AI","MATT AI control","Controle do MATT AI"],["Auditoría de seguridad","Security audit","Auditoria de segurança"],["Consultar auditoría","View audit","Consultar auditoria"],["Exportar negocios","Export businesses","Exportar negócios"],["Exportar clientes","Export clients","Exportar clientes"],["Rendimiento por negocio","Performance by business","Rendimento por negócio"],["RESULTADO","RESULT","RESULTADO"],["CLIENTES*","CLIENTS*","CLIENTES*"],["ACCESO","ACCESS","ACESSO"],["Clientes registrados en notas","Clients recorded in notes","Clientes registrados em notas"],["TOTAL REGISTRADO","TOTAL RECORDED","TOTAL REGISTRADO"],["ÚLTIMA NOTA","LAST NOTE","ÚLTIMA NOTA"],["INTELIGENCIA ARTIFICIAL DE MATTSYSTEM","MATTSYSTEM ARTIFICIAL INTELLIGENCE","INTELIGÊNCIA ARTIFICIAL DO MATTSYSTEM"],["Asistente inteligente para consultar información, analizar datos y obtener ayuda de la plataforma.","Intelligent assistant for checking information, analyzing data and getting platform help.","Assistente inteligente para consultar informações, analisar dados e obter ajuda da plataforma."],["Consultas en lenguaje natural","Natural-language queries","Consultas em linguagem natural"],["Análisis y reportes","Analysis and reports","Análises e relatórios"],["Operaciones con autorización","Operations with authorization","Operações com autorização"],["Soporte y ayuda contextual","Support and contextual help","Suporte e ajuda contextual"],["Consultar información","Check information","Consultar informações"],["Revisar consumo","Review usage","Revisar consumo"],["Configuración de IA","AI settings","Configuração de IA"],["ANÁLISIS GENERAL DE MATTSYSTEM","MATTSYSTEM OVERALL ANALYSIS","ANÁLISE GERAL DO MATTSYSTEM"],["Visualizá y analizá el rendimiento, los movimientos financieros y la actividad de los negocios registrados.","View and analyze performance, financial transactions and the activity of registered businesses.","Visualize e analise o desempenho, as movimentações financeiras e a atividade dos negócios registrados."],["Histórico de todos los negocios · Importes en guaraníes","History of all businesses · Amounts in guaraníes","Histórico de todos os negócios · Valores em guaranis"],["Totales registrados","Recorded totals","Totais registrados"],["Comparación por negocio","Business comparison","Comparação por negócio"],["Indicadores operativos","Operational indicators","Indicadores operacionais"],["Exportación de informes","Report exports","Exportação de relatórios"],["Actualizar estadísticas","Refresh statistics","Atualizar estatísticas"],["Clientes registrados","Registered clients","Clientes registrados"],["GESTIÓN COLABORATIVA DE MATTSYSTEM","MATTSYSTEM TEAM MANAGEMENT","GESTÃO COLABORATIVA DO MATTSYSTEM"],["Administrá integrantes, roles, permisos, autorizaciones y actividad colaborativa.","Manage members, roles, permissions, approvals and team activity.","Gerencie integrantes, funções, permissões, autorizações e atividade da equipe."],["Permisos por módulo","Permissions by module","Permissões por módulo"],["Autorizaciones por acción","Approvals by action","Autorizações por ação"],["Control de accesos","Access control","Controle de acessos"],["Historial del equipo","Team history","Histórico da equipe"],["Agregar integrante","Add team member","Adicionar integrante"],["Revisar permisos","Review permissions","Revisar permissões"],["Aprobar solicitudes","Approve requests","Aprovar solicitações"],["PIPELINE COMERCIAL DE MATTSYSTEM","MATTSYSTEM SALES PIPELINE","PIPELINE COMERCIAL DO MATTSYSTEM"],["Gestioná prospectos, oportunidades, propuestas, negociaciones y cierres, con seguimiento comercial.","Manage prospects, opportunities, proposals, negotiations and closings with sales follow-up.","Gerencie prospectos, oportunidades, propostas, negociações e fechamentos com acompanhamento comercial."],["Embudo visual","Visual pipeline","Visualização do funil"],["Seguimiento de clientes","Client follow-up","Acompanhamento de clientes"],["Próximos seguimientos","Upcoming follow-ups","Próximos acompanhamentos"],["Proyección de ingresos","Revenue projection","Projeção de receitas"],["Registrar seguimiento","Record follow-up","Registrar acompanhamento"],["Generar cotización","Generate quote","Gerar orçamento"],["Crear contrato","Create contract","Criar contrato"],["Actualizar pipeline","Refresh pipeline","Atualizar pipeline"],["COTIZACIÓN Y LICENCIAS","QUOTING AND LICENSES","ORÇAMENTOS E LICENÇAS"],["Creá propuestas de planes, módulos y licencias con cálculo automático y resumen comercial.","Create proposals for plans, modules and licenses with automatic calculations and a sales summary.","Crie propostas de planos, módulos e licenças com cálculo automático e resumo comercial."],["Planes flexibles","Flexible plans","Planos flexíveis"],["Cálculo automático","Automatic calculation","Cálculo automático"],["Resumen comercial","Sales summary","Resumo comercial"],["Datos del cliente","Client details","Dados do cliente"],["Seleccionar plan","Select plan","Selecionar plano"],["Agregar módulos","Add modules","Adicionar módulos"],["Condiciones y descuentos","Terms and discounts","Condições e descontos"],["ATENCIÓN Y ASISTENCIA","SUPPORT AND ASSISTANCE","ATENDIMENTO E ASSISTÊNCIA"],["Gestioná las solicitudes de ayuda y brindá asistencia a los usuarios de MATTSYSTEM.","Manage help requests and support MATTSYSTEM users.","Gerencie solicitações de ajuda e preste assistência aos usuários do MATTSYSTEM."],["Bandeja centralizada","Centralized inbox","Caixa centralizada"],["Estados de solicitudes","Request statuses","Status das solicitações"],["Seguimiento de casos","Case follow-up","Acompanhamento de casos"],["Canal de atención","Support channel","Canal de atendimento"],["Responder solicitud","Reply to request","Responder solicitação"],["Actualizar solicitudes","Refresh requests","Atualizar solicitações"],["Papelera","Trash","Lixeira"],["CLOUD Y VERSIONES","CLOUD AND VERSIONS","NUVEM E VERSÕES"],["Consultá versiones, publicaciones y sincronización de la plataforma con Vercel.","Check versions, deployments and platform synchronization with Vercel.","Consulte versões, publicações e sincronização da plataforma com a Vercel."],["Versionado controlado","Controlled versioning","Versionamento controlado"],["Publicaciones verificables","Verifiable deployments","Publicações verificáveis"],["Sincronización de estado","Status synchronization","Sincronização de status"],["Historial técnico","Technical history","Histórico técnico"],["Comprobación previa","Pre-check","Verificação prévia"],["Actualizar estado de nube","Refresh cloud status","Atualizar status da nuvem"],["GESTIÓN DOCUMENTAL COMERCIAL","COMMERCIAL DOCUMENT MANAGEMENT","GESTÃO DOCUMENTAL COMERCIAL"],["Creá y gestioná contratos comerciales, condiciones, plantillas y registros de firma.","Create and manage sales contracts, terms, templates and signature records.","Crie e gerencie contratos comerciais, condições, modelos e registros de assinatura."],["Modelos editables","Editable templates","Modelos editáveis"],["Estados contractuales","Contract statuses","Estado dos contratos"],["Registro de firmas","Signature records","Registro de assinaturas"],["Documentación organizada","Organized documentation","Documentação organizada"],["Elegir plantilla","Choose template","Escolher modelo"],["Generar PDF","Generate PDF","Gerar PDF"],["PLANES Y PRECIOS","PLANS AND PRICES","PLANOS E PREÇOS"],["Administrá los planes, módulos, servicios y condiciones comerciales de MATTSYSTEM.","Manage MATTSYSTEM plans, modules, services and commercial terms.","Gerencie os planos, módulos, serviços e condições comerciais do MATTSYSTEM."],["Planes actualizables","Updatable plans","Planos atualizáveis"],["Módulos opcionales","Optional modules","Módulos opcionais"],["Servicios adicionales","Additional services","Serviços adicionais"],["Control comercial","Commercial control","Controle comercial"],["Editar precios","Edit prices","Editar preços"],["Configurar módulos","Configure modules","Configurar módulos"],["Otros conceptos","Other items","Outros conceitos"],["Recargar catálogo","Reload catalog","Recarregar catálogo"],
["Gestión operativa","Operational management","Gestão operacional"],
["Herramientas del negocio","Business tools","Ferramentas do negócio"],
["¡Buen día!","Good morning!","Bom dia!"],
["¿Qué necesitás hacer?","What do you need to do?","O que você precisa fazer?"],
["Abrir Caja por sucursal","Open cash register by branch","Abrir caixa por filial"],
["Imprimir resumen del día","Print daily summary","Imprimir resumo do dia"],
["Informe semanal o mensual","Weekly or monthly report","Relatório semanal ou mensal"],
["Mi inicio","My home","Meu início"],
["Ingresos vs. gastos","Income vs. expenses","Receitas vs. despesas"],
["Código de barras (opcional)","Barcode (optional)","Código de barras (opcional)"],
["Cámara","Camera","Câmera"],
["INFORMACIÓN DE TU SERVICIO","YOUR SERVICE INFORMATION","INFORMAÇÕES DO SEU SERVIÇO"],
["Consultá el plan de licencia asociado a tu negocio y las condiciones de tu servicio.","View your business license plan and service terms.","Consulte o plano de licença do seu negócio e as condições do serviço."],
["¿Querés activar tu licencia?","Want to activate your license?","Quer ativar sua licença?"],
["Solicitá la activación directamente desde aquí. El administrador recibirá una notificación.","Request activation here. The administrator will receive a notification.","Solicite a ativação aqui. O administrador receberá uma notificação."],
["Solicitar activación","Request activation","Solicitar ativação"],
["Verificar código de licencia","Verify license code","Verificar código de licença"],
["Ingresá el código que te entregó el administrador para consultar y actualizar los datos de tu licencia.","Enter the code provided by the administrator to view and update your license details.","Digite o código fornecido pelo administrador para consultar e atualizar os dados da licença."],
["Código de licencia","License code","Código de licença"],
["Ej.: MTS-XXXX-ABC123","E.g. MTS-XXXX-ABC123","Ex.: MTS-XXXX-ABC123"],
["Verificar código","Verify code","Verificar código"],
["Próximos pasos de tu suscripción","Next steps for your subscription","Próximos passos da assinatura"],
["Consultar renovación","Ask about renewal","Consultar renovação"],
["La solicitud no activa licencias ni genera cobros. Los pagos realizados deben confirmarse con el administrador.","The request does not activate licenses or create charges. Payments must be confirmed with the administrator.","A solicitação não ativa licenças nem gera cobranças. Os pagamentos devem ser confirmados com o administrador."],
["Proponer un nuevo módulo","Suggest a new module","Propor novo módulo"],
["Contanos qué herramienta necesitás. El equipo de MATTSYSTEM evaluará la viabilidad y, si es posible, preparará una cotización.","Tell us which tool you need. The MATTSYSTEM team will assess feasibility and prepare a quote if possible.","Conte-nos qual ferramenta você precisa. A equipe MATTSYSTEM avaliará a viabilidade e, se possível, preparará um orçamento."],
["¿Qué módulo o función necesitás?","Which module or feature do you need?","De qual módulo ou função você precisa?"],
["Ej. Gestión de turnos","E.g. Shift management","Ex.: Gestão de turnos"],
["Describí cómo debería funcionar y qué problema resolvería","Describe how it should work and which problem it would solve","Descreva como deve funcionar e qual problema resolveria"],
["Explicá qué necesitás, quiénes lo usarían y qué información debería manejar.","Explain what you need, who would use it, and what information it should handle.","Explique o que precisa, quem usaria e quais informações deve gerenciar."],
["Enviar propuesta al administrador","Send proposal to administrator","Enviar proposta ao administrador"],
["Enviá una solicitud al equipo de soporte y consultá el seguimiento de tus consultas.","Send a request to the support team and track your inquiries.","Envie uma solicitação à equipe de suporte e acompanhe suas consultas."],
["Enviar una solicitud","Send a request","Enviar uma solicitação"],
["Enviá una consulta identificada con el nombre de tu negocio y seguí las respuestas.","Send an inquiry with your business name and follow the replies.","Envie uma consulta identificada com o nome do negócio e acompanhe as respostas."],
["Asunto","Subject","Assunto"],
["¿En qué podemos ayudarte?","How can we help you?","Como podemos ajudar você?"],
["Seguimiento de solicitudes","Request tracking","Acompanhamento de solicitações"],
["Se muestran las últimas 100 solicitudes disponibles de tu negocio.","The latest 100 available requests for your business are shown.","São exibidas as últimas 100 solicitações disponíveis do seu negócio."],
["¿Preferís comunicarte por WhatsApp?","Prefer to contact us on WhatsApp?","Prefere entrar em contato pelo WhatsApp?"],
["También podés contactar directamente al equipo de soporte.","You can also contact the support team directly.","Você também pode entrar em contato diretamente com a equipe de suporte."],
["Contactar por WhatsApp","Contact via WhatsApp","Entrar em contato pelo WhatsApp"],
["CENTRO DE AYUDA","HELP CENTER","CENTRAL DE AJUDA"],
["Instrucciones para utilizar las herramientas habilitadas en tu negocio.","Instructions for using the tools enabled for your business.","Instruções para usar as ferramentas habilitadas no seu negócio."],
["Recorrido interactivo","Interactive tour","Tour interativo"],
["Aprendé a usar las herramientas habilitadas para tu cuenta, paso a paso.","Learn to use the tools enabled for your account, step by step.","Aprenda a usar as ferramentas habilitadas para sua conta, passo a passo."],
["Iniciar recorrido","Start tour","Iniciar tour"],
["1. Acceso, navegación y guardado","1. Access, navigation and saving","1. Acesso, navegação e salvamento"],
["Ingresá con el correo y la contraseña asignados a tu usuario. No compartas tus credenciales.","Sign in with the email and password assigned to your user account. Do not share your credentials.","Entre com o e-mail e a senha atribuídos ao seu usuário. Não compartilhe suas credenciais."],
["Usá el menú lateral para cambiar de sección. En teléfonos, abrí el menú con el botón de tres líneas.","Use the side menu to switch sections. On phones, open the menu with the three-line button.","Use o menu lateral para mudar de seção. No celular, abra o menu pelo botão de três linhas."],
["Los apartados disponibles dependen del plan del negocio y de tu rol. Si no ves una opción, puede que no esté habilitada o que no tengas permiso.","Available sections depend on the business plan and your role. An option you cannot see may be disabled or not permitted for you.","As seções disponíveis dependem do plano do negócio e da sua função. Se não vê uma opção, ela pode estar desabilitada ou você pode não ter permissão."],
["Al guardar, esperá el mensaje de confirmación y mantené la conexión a Internet. Si aparece un error, no repitas la operación hasta comprobar si el registro ya se guardó.","When saving, wait for confirmation and keep your internet connection. If an error appears, check whether the record was saved before repeating the operation.","Ao salvar, aguarde a confirmação e mantenha a conexão com a internet. Se aparecer um erro, verifique se o registro já foi salvo antes de repetir a operação."],
["Cerrá tu sesión al terminar, especialmente si utilizás un equipo compartido.","Sign out when finished, especially on a shared device.","Encerre sua sessão ao terminar, especialmente se usar um dispositivo compartilhado."],
["2. Dashboard: control del negocio","2. Dashboard: business overview","2. Painel: controle do negócio"],
["Seleccioná el mes para consultar el período que querés analizar.","Select the month for the period you want to analyze.","Selecione o mês para consultar o período que deseja analisar."],
["Revisá los totales de ingresos, gastos y diferencia para identificar cómo marcha el negocio.","Review income, expense and net totals to see how the business is doing.","Revise os totais de receitas, despesas e diferença para saber como o negócio está indo."],
["Consultá los movimientos recientes y los avisos de pendientes. Los importes dependen de los registros guardados en ese período.","Review recent transactions and pending alerts. Amounts depend on records saved in that period.","Consulte os movimentos recentes e os avisos de pendências. Os valores dependem dos registros salvos no período."],
["3. Movimientos: registrar ingresos y gastos","3. Transactions: record income and expenses","3. Movimentos: registrar receitas e despesas"],
["Elegí","Choose","Escolha"],
["cuando entre dinero o","when money comes in or","quando entrar dinheiro ou"],
["cuando se realice un pago.","when making a payment.","quando realizar um pagamento."],
["Completá descripción, categoría, importe, fecha y método de pago. Podés agregar una observación para dejar constancia.","Complete the description, category, amount, date and payment method. You can add a note for your records.","Preencha descrição, categoria, valor, data e método de pagamento. Você pode adicionar uma observação para registro."],
["Ingresá los importes como 100.000 o 100000. Verificá el valor antes de guardar.","Enter amounts as 100.000 or 100000. Check the value before saving.","Digite os valores como 100.000 ou 100000. Confira o valor antes de salvar."],
["Para localizar registros, usá la búsqueda por descripción, los filtros de tipo y categoría, y el rango de fechas.","To find records, search by description, use type and category filters, and select a date range.","Para localizar registros, use a busca por descrição, os filtros de tipo e categoria e o intervalo de datas."],
["restablece todos los filtros.","resets all filters.","redefine todos os filtros."],
["La carga de varios gastos permite preparar varias filas y registrarlas juntas. Revisá cada fila antes de confirmar; los registros se reflejan en los totales y reportes.","Bulk expense entry lets you prepare several rows and record them together. Review every row before confirming; entries appear in totals and reports.","O lançamento de várias despesas permite preparar várias linhas e registrá-las juntas. Revise cada linha antes de confirmar; os registros aparecem nos totais e relatórios."],
["Usá Exportar CSV para descargar los resultados que coincidan con los filtros actuales.","Use Export CSV to download results matching current filters.","Use Exportar CSV para baixar os resultados que correspondem aos filtros atuais."],
["4. Notas, ventas, clientes y proveedores","4. Notes, sales, customers and suppliers","4. Notas, vendas, clientes e fornecedores"],
["En Notas registrá documentos de venta o compra con número, contraparte, fecha, concepto e importe.","In Notes, record sales or purchase documents with number, counterparty, date, concept and amount.","Em Notas, registre documentos de venda ou compra com número, contraparte, data, conceito e valor."],
["Cuando una nota tenga pagos parciales, registrá cada cobro para mantener actualizado el saldo pendiente.","When a note has partial payments, record each payment to keep the outstanding balance up to date.","Quando uma nota tiver pagamentos parciais, registre cada recebimento para manter o saldo pendente atualizado."],
["Mantené los datos de clientes y proveedores actualizados cuando esos módulos estén habilitados.","Keep customer and supplier data up to date when those modules are enabled.","Mantenha os dados de clientes e fornecedores atualizados quando esses módulos estiverem habilitados."],
["Antes de anular o eliminar un registro, comprobá que corresponda: la eliminación puede afectar los totales y reportes.","Before cancelling or deleting a record, make sure it is correct: deletion may affect totals and reports.","Antes de cancelar ou excluir um registro, verifique se é o correto: a exclusão pode afetar totais e relatórios."],
["5. Gestión operativa y herramientas","5. Operations management and tools","5. Gestão operacional e ferramentas"],
["Gestión operativa reúne herramientas habilitadas para el negocio, como tareas, importación de datos, comprobantes y trabajo sin conexión.","Operational management brings together enabled business tools such as tasks, data imports, receipts and offline work.","A gestão operacional reúne ferramentas habilitadas para o negócio, como tarefas, importação de dados, comprovantes e trabalho offline."],
["Las tareas muestran responsable, fecha límite y estado. Actualizá el estado cuando avances o termines el trabajo.","Tasks show the assignee, deadline and status. Update the status as you progress or complete the work.","As tarefas mostram responsável, prazo e status. Atualize o status conforme avançar ou concluir o trabalho."],
["La importación agrega registros; no reemplaza automáticamente la información existente. Revisá la vista previa y el tipo de datos antes de importar.","Importing adds records; it does not automatically replace existing information. Review the preview and data type before importing.","A importação adiciona registros; não substitui automaticamente as informações existentes. Revise a prévia e o tipo de dados antes de importar."],
["La carga de varios gastos pertenece a Movimientos. No depende de que el negocio esté en período de prueba.","Bulk expense entry belongs to Transactions. It does not depend on the business being in a trial period.","O lançamento de várias despesas pertence a Movimentos. Não depende de o negócio estar no período de teste."],
["Los módulos adicionales aparecen únicamente cuando el plan y los permisos permiten utilizarlos.","Additional modules appear only when the plan and permissions allow their use.","Os módulos adicionais aparecem apenas quando o plano e as permissões permitem seu uso."],
["6. Configuración del negocio y roles","6. Business settings and roles","6. Configuração do negócio e funções"],
["actualiza los datos y la configuración del negocio, invita a empleados y supervisores y asigna sus permisos.","updates business data and settings, invites employees and supervisors, and assigns their permissions.","atualiza os dados e a configuração do negócio, convida funcionários e supervisores e atribui suas permissões."],
["coordina operaciones con los permisos asignados y puede solicitar una baja al Dueño; no crea cuentas ni modifica permisos o licencias.","coordinates operations with assigned permissions and may request deactivation from the Owner; cannot create accounts or change permissions or licenses.","coordena operações com as permissões atribuídas e pode solicitar uma desativação ao Proprietário; não cria contas nem altera permissões ou licenças."],
["solo ven los módulos y acciones que el Dueño les habilitó. Los cambios de permisos cierran las sesiones anteriores.","only see modules and actions enabled by the Owner. Permission changes close previous sessions.","veem apenas os módulos e ações habilitados pelo Proprietário. Alterações de permissão encerram as sessões anteriores."],
["Las invitaciones se comparten mediante un enlace privado de 48 horas. Cada persona elige su contraseña. La cuenta pendiente reserva un cupo hasta que el Dueño la dé de baja.","Invitations are shared through a private 48-hour link. Each person chooses their password. A pending account reserves a seat until the Owner deactivates it.","Os convites são compartilhados por um link privado de 48 horas. Cada pessoa escolhe sua senha. A conta pendente reserva uma vaga até o Proprietário desativá-la."],
["Si un empleado o supervisor olvida su contraseña, el Dueño genera un enlace de recuperación desde Empleados. El administrador de Plataforma puede recuperar el acceso del Dueño desde Usuarios y permisos. Estos enlaces vencen en una hora y se usan una sola vez.","If an employee or supervisor forgets a password, the Owner generates a recovery link from Employees. The platform administrator can recover Owner access from Users and permissions. These links expire in one hour and can be used only once.","Se um funcionário ou supervisor esquecer a senha, o Proprietário gera um link de recuperação em Funcionários. O administrador da Plataforma pode recuperar o acesso do Proprietário em Usuários e permissões. Esses links expiram em uma hora e são usados apenas uma vez."],
["7. Licencia, notificaciones y soporte","7. License, notifications and support","7. Licença, notificações e suporte"],
["En Info consultá el plan, la vigencia, las fechas y los módulos incluidos. Si necesitás renovar o cambiar condiciones, contactá al administrador principal.","In My subscription, view the plan, validity, dates and included modules. For renewal or changes to terms, contact the main administrator.","Em Minha assinatura, consulte o plano, a validade, as datas e os módulos incluídos. Para renovar ou alterar condições, contate o administrador principal."],
["En Notificaciones revisá avisos y respuestas. Actualizá la lista si esperás una respuesta nueva.","In Notifications, review alerts and replies. Refresh the list if you are waiting for a new reply.","Em Notificações, revise avisos e respostas. Atualize a lista se estiver esperando uma nova resposta."],
["En Contactar a soporte escribí un asunto claro, describí el problema e incluí el nombre del apartado y los pasos que realizaste. No envíes contraseñas ni datos sensibles.","In Contact support, enter a clear subject, describe the problem and include the section name and steps you took. Do not send passwords or sensitive data.","Em Contatar suporte, escreva um assunto claro, descreva o problema e inclua o nome da seção e os passos realizados. Não envie senhas nem dados sensíveis."],
["En la lista de solicitudes podés consultar el estado y las respuestas del equipo. Usá Actualizar para volver a cargar el seguimiento.","In the request list, you can view status and replies from the team. Use Refresh to reload tracking.","Na lista de solicitações, você pode consultar o status e as respostas da equipe. Use Atualizar para recarregar o acompanhamento."],
["Si el acceso falla, anotá el mensaje exacto, la fecha y el dispositivo utilizado antes de informar a soporte.","If access fails, note the exact message, date and device used before reporting to support.","Se o acesso falhar, anote a mensagem exata, a data e o dispositivo usado antes de informar o suporte."],
["Compartir catálogo","Share catalog","Compartilhar catálogo"],
["Pagos y solicitudes","Payments and requests","Pagamentos e solicitações"],
["Enviá comprobantes, solicitá cambios o consultá el estado de tu suscripción.","Send receipts, request changes or check your subscription status.","Envie comprovantes, solicite alterações ou consulte o status da sua assinatura."],
["Por revisar","Needs attention","A revisar"],["Pedidos con más de 24 h","Orders older than 24 h","Pedidos há mais de 24 h"],["Cierres con diferencia (30 días)","Cash discrepancies (30 days)","Diferenças de caixa (30 dias)"],["Arqueos pendientes","Pending cash counts","Conferências pendentes"],["Productos sin stock","Out of stock products","Produtos sem estoque"],["Productos con stock bajo","Low-stock products","Produtos com estoque baixo"],["Estado de stock","Stock status","Estado do estoque"],["Sin stock o bajo","Out of stock or low","Sem estoque ou baixo"],["Más de 24 h · Revisar","Over 24 h · Review","Mais de 24 h · Revisar"],["Pedidos activos","Active orders","Pedidos ativos"],["Todos","All","Todos"],["Sin pedidos en este estado.","No orders in this status.","Nenhum pedido neste estado."]],dict=new Map(rows.map(row=>[row[0].toLocaleLowerCase('es'),row]));
// Owner forms: translate labels, not data. A select whose options lack value
// attributes submits its text; pin the existing (Spanish) values only in the
// three static controls that intentionally use human-readable canonical values.
const adminImplicitOptions='#platformExpenseCategory option:not([value]),#adminFinanceMethod option:not([value]),#pipelineSource option:not([value])';
const adminOptionSelector=[
 '#maiMode option[value]','#platformExpenseCategory option[value]','#platformExpenseRecurrence option[value]','#adminFinanceType option[value]','#adminFinanceMethod option[value]',
 '#maintenanceReason option[value]','#versionBulkRelease option[value=""]','#businessStatusFilter option[value]','#quoteLicensePlan option[value]','#quotePaymentType option[value]',
 '#pipelineSource option[value]','#pipelineStage option[value]','#pipelineQuote option[value=""]','#pipelineEstimatePlan option[value=""]','#pipelineEstimateMode option[value]',
 '#contract-category option[value]','#licenseBusiness option[value=""]','#licensePlan option[value]','#licenseDurationType option[value]','#licenseStatus option[value]','#licenseConfigurationTier option[value]',
 '#msLicenseStatusFilter option[value]','#adminNotificationTarget option[value="all"]','#adminBackupBusiness option[value=""]'
].join(',');
const adminTextTargets='h1,h2,h3,h4,form label,form legend,form button,thead th,button[id],button[data-admin-go],button[data-admin-focus],button[data-open-movement],button[data-open-quick-note],button[data-export-table],button[data-page-link],.nine-hero-copy,.nine-hero-checks,.nine-action,.nine-heading-actions button,.nine-metric span,.nine-summary-line>span,details.ac-area>summary,.page-heading .page-subtitle,.panel-heading>div>p';
const adminDataFields='#msHomeName,.msbd-title,tbody,[data-ms-admin-user-value]';
const initial=new WeakMap(),attrInitial=new WeakMap();let language='es',pending=false,applying=false,everLocalized=false;
try{const saved=localStorage.getItem('mattsystem.language');if(langs.includes(saved))language=saved;else if(saved==='gn')localStorage.setItem('mattsystem.language','es');}catch{}
const translate=text=>{const s=String(text),trim=s.trim(),row=dict.get(trim.toLocaleLowerCase('es'));if(language==='es')return s;if(row)return s.replace(trim,row[langs.indexOf(language)]);const idx=langs.indexOf(language),label=value=>dict.get(value.toLocaleLowerCase('es'))?.[idx]||value;const homeChart=trim.match(/^(Ventas|Gastos|Ingresos) · (\d{4}-\d{2}-\d{2}(?: – \d{4}-\d{2}-\d{2})?: Gs\. .+)$/);if(homeChart)return s.replace(trim,label(homeChart[1])+' · '+homeChart[2]);const device=trim.match(/^(Lectura correcta|Sucursal):\s*(.+)$/);if(device)return s.replace(trim,label(device[1])+': '+device[2]);const table=trim.match(/^Mesa (\d{1,3})$/);if(table)return s.replace(trim,label('Mesa')+' '+table[1]);const greeting=trim.match(/^¡(Buenos días|Buenas tardes|Buenas noches|Buen día)(,\s*[^!\n]+)?!$/);if(greeting)return s.replace(trim,(language==='en'||language==='pt'?'':'¡')+label(greeting[1])+(greeting[2]||'')+'!');const branch=trim.match(/^Sucursal activa:\s*(.+)$/);if(branch)return s.replace(trim,label('Sucursal activa')+': '+branch[1]);const progress=trim.match(/^(\d+) de (\d+) pasos completados$/);if(progress){const [_,done,total]=progress;return s.replace(trim,language==='en'?`${done} of ${total} steps completed`:`${done} de ${total} etapas concluídas`)}const tier=trim.match(/^(Básica|Profesional|Empresarial) — (Gs\. [\d.]+)$/);if(tier)return s.replace(trim,label(tier[1])+' — '+tier[2]);const step=trim.match(/^([✓○])\s+(.+)$/);if(step&&dict.has(step[2].toLocaleLowerCase('es')))return s.replace(trim,step[1]+' '+label(step[2]));const shown=trim.match(/^Mostrando (\d+) notas?$/);if(shown){const n=shown[1];return s.replace(trim,language==='en'?`Showing ${n} ${n==='1'?'note':'notes'}`:`Exibindo ${n} ${n==='1'?'nota':'notas'}`);} const trial=trim.match(/^Prueba gratuita · (Plan .+)$/);if(trial)return s.replace(trim,label('Prueba gratuita')+' · '+label(trial[1]));const time=trim.match(/^Al día · (\d{1,2}:\d{2})$/);if(time)return s.replace(trim,dict.get('al día')[langs.indexOf(language)]+' · '+time[1]);return s;};
const guideArticles={El:{en:'The',pt:'O'},Los:{en:'The',pt:'Os'}};
function updateText(root){const adminScope=arguments[1]===true;const walker=document.createTreeWalker(root,NodeFilter.SHOW_TEXT);let node;while(node=walker.nextNode()){const value=node.nodeValue;if(node.parentElement?.closest('#msHomeName,.msbd-title,[data-ms-admin-user-value]'))continue;if(adminScope&&(!node.parentElement?.closest(adminTextTargets+','+adminOptionSelector)||node.parentElement?.closest(adminDataFields)))continue;if(!value.trim()||node.parentElement?.closest('script,style,textarea,input,[contenteditable=true]')||(node.parentElement?.closest('select')&&!node.parentElement?.matches('[data-device-print-kind] select option,[data-employee-interface-version] option,[data-employee-interface-profile] option,#msHomePeriod option,#msHomeChartSource option,#msInventoryStockFilter option,#msWorkModeSelect option,#accountMenuPanel [data-mattsystem-appearance] option,#msExperienceWelcomeChoice option[value],#msExperienceLevel option[value],[data-pos-form] select[name="paymentMethod"] option[value],[data-erp-form="room_collect"] select[name="method"] option[value],[data-catalog-payment] option[value],[data-preparation-product] option[value],[data-pos-category] option[value=""],[data-seat-label] option[value],[data-erp-form="sales"] select[name="paymentMethod"] option[value],[data-erp-form="inventory"] select[name="movementType"] option[value],[data-erp-form="sales"] select[name="productId"] option[value=""],[data-erp-form="inventory"] select[name="productId"] option[value=""],[data-erp-form="purchases"] select[name="productId"] option[value=""],[data-erp-form="sales"] select[name="customerId"] option[value=""],[data-erp-form="purchases"] select[name="supplierId"] option[value=""],#msInvoiceStatusFilter option[value],#readinessBrandColor option[value],#prefDateFormat option[value],#businessEmployeeRole option[value],[data-erp-form="cash-opening-policy"] select[name="automatic"] option[value]')&&!node.parentElement?.matches(adminOptionSelector)))continue;const old=initial.get(node);const source=old&&old.last===value?old.source:value;const guideArticle=node.parentElement?.closest('#page-guia-uso')&&guideArticles[source.trim()]?.[language];const next=guideArticle?source.replace(source.trim(),guideArticle):translate(source);if(value!==next)node.nodeValue=next;initial.set(node,{source,last:next});}}
function attr(el,key){const value=el.getAttribute(key);if(value===null)return;let cache=attrInitial.get(el)||{},old=cache[key];const source=old&&old.last===value?old.source:value,next=translate(source);if(next!==value)el.setAttribute(key,next);cache[key]={source,last:next};attrInitial.set(el,cache);}
function select(id){const e=document.createElement('select');e.id=id;e.setAttribute('aria-label','Idioma / Language');for(const [code,name]of Object.entries(names))e.add(new Option(name,code));e.value=language;e.addEventListener('change',()=>{language=langs.includes(e.value)?e.value:'es';e.value=language;try{localStorage.setItem('mattsystem.language',language)}catch{}apply();});return e}
function apply(){if(applying)return;applying=true;let localized=false;try{
document.documentElement.lang=language==='es'?'es-PY':language;const month=document.getElementById('monthFilter');if(month)month.lang=document.documentElement.lang;
const login=document.querySelector('#loginForm'),heading=login?.previousElementSibling;
if(heading?.classList.contains('auth-heading')&&!heading.querySelector('#msLoginLanguage')){const e=select('msLoginLanguage');e.style.cssText='float:none;max-width:112px;font:600 11px/1.2 system-ui;padding:3px 5px;border:1px solid var(--access-border,#ddd);background:var(--access-soft,#f4f4fa);color:var(--access-text,#24223e);border-radius:7px;position:relative;z-index:1';heading.prepend(e);}
const account=document.getElementById('accountMenuPanel');if(account&&!account.querySelector('#msAccountLanguage')){const label=document.createElement('label');label.className='mattsystem-appearance';const span=document.createElement('span');span.textContent='Idioma';label.append(span,select('msAccountLanguage'));const settings=account.querySelector('#msAccountSettingsBody'),theme=account.querySelector('[data-mattsystem-appearance]')?.closest('label');if(settings&&theme)theme.after(label);else{const before=account.querySelector('#msCheckUpdate');if(before)before.before(label);else account.append(label);}}
for(const e of document.querySelectorAll('#msLoginLanguage,#msAccountLanguage'))if(e.value!==language)e.value=language;
// Spanish is the canonical source. Do not scan the full DOM on each update unless a translation has been applied.
if(language==='es'&&!everLocalized)return;
everLocalized=true;localized=true;
const selectors=["#breadcrumbCurrent","#msHomeHero .ms-home-hero-body>p","#msHomeHero .ms-home-cash","#msHomeOverview h2","#msHomeControl h3","#msHomeControl button>span","#msInventoryProducts label[for=msInventoryStockFilter]","#msInventoryStockFilter option","#msInventoryProducts .ms-stock-badge","[data-cashier-delayed=true] .text-warning","#msHomeOverview .ms-home-metric>span","#msHomeOverview .ms-home-empty","#msHomePeriod option","#msHomeChart","#msHomeLaunch h2","#msHomePrimaryActions button>span","#msHomeLaunch button>span","#msHomeBack>span","#msClientHomeActivity h2","#msClientHomeActivity .ms-home-section-head button","#msClientHomeActivity .ms-home-empty","#msClientHomeActivity .ms-home-status","#accountMenuPanel .account-identity-copy>small","#accountMenuPanel .account-section-toggle>span","#accountMenuPanel .account-action>span","#msWorkModeSetting>span","#msWorkModeSelect option","#msWorkModeHint","#msExperienceSetting>span","#accountMenuPanel .mattsystem-appearance>span","#accountMenuPanel [data-mattsystem-appearance] option","#logoutTopButton>span","#page-dispositivos","[data-employee-interface-settings]","#msExperienceLevelHint","#productsTableBody .availability-manual-label","#productsTableBody .availability-label","#productStatusFilter option","#dashboardGreeting","#page-dashboard .page-heading .page-subtitle","#msClientPlanLabel","#msDashboardExperienceLabel","#readinessBusinessIdentity>div>div>small","#msV1Context>span:first-of-type","#msDailyIndustry","#msOnboardingHint","#readinessOnboardingSteps>div>span","#readinessOnboardingSteps button","#page-dashboard .summary-label","#page-dashboard .summary-foot .trend","#page-dashboard .summary-foot>span:not(.trend)","#page-dashboard [data-shift-bar]>section>div:first-child>strong","#page-dashboard [data-shift-action]","#erpContent [data-shift-bar]>section>div:first-child>strong","#erpContent [data-shift-action]",".page-footer .legal-links a",".page-footer .legal-links button",'.auth-heading h1','.auth-heading p','.auth-heading>span','#authGate .ms-v1-intro h2','#authGate .ms-v1-intro header small','#authGate .ms-v1-intro>p','#authGate .ms-v1-features span','#authGate .ms-v1-steps h3','#authGate .ms-v1-steps li','#authGate .ms-v1-intro footer span','#authGate .auth-legal-links a','#authGate .auth-legal-links button','#authGate .auth-commercial-link a','#authGate .auth-footnote','#authGate .ms-login-caps','#msLoginInstall span','#loginForm label','.auth-submit-label','#loginForgotAccess','#msLoginSubscription','#msCreateBusiness','#accountMenuPanel .account-menu-heading','#accountMenuPanel .account-group-label','#accountMenuPanel .account-action>span','#msV1DrawerNav h2','#msV1DrawerNav button>span:not(.v1-nav-count)','#msV1Dock button>span','#msV1DrawerFooter button>span','#msV1DrawerFooter .v1-interface-label','#msAdminV1Dock button>span','body.platform-admin #sidebar .nav-menu a','body.platform-admin #sidebar .nav-menu button','body.platform-admin #sidebar .nav-menu .admin-nav-section-heading','.page-view.active>.page-heading h1','.page-view.active .page-heading h2','.page-view.active .page-heading button','.page-view.active .page-heading a','#msSubscriptionPortalLink','#accountMenuToggle','#msV1DrawerFooter button','#msV1DrawerFooter .v1-version-hint','#msV1Context .v1-context-version','#msClientDaily h3','#msClientDailyActions button strong','#msOnboardingDetails summary','#msOnboardingDetails button','#page-dashboard summary','#msExperienceWelcome h2','#msExperienceWelcome p','#msExperienceWelcome label','#msExperienceWelcome button','#msExperienceWelcomeChoice option[value]','#msExperienceLevel option[value]','#msFirstLoginTour','#adminQuickActionsMount .section-title h3',"#msBuildStatus","#mattsystemPwaBannerText","#mattsystemPwaBannerAction","#msEasyTodayTitle","#msEasyTodayOpen","#msExperienceDailyDescription","#msClientDailyHelp","#msV1DrawerFooter .v1-version-hint","#page-movimientos h1","#page-movimientos h2","#page-movimientos h3","#page-movimientos h4","#page-movimientos form label","#page-movimientos form legend","#page-movimientos form button","#page-movimientos thead th","#page-movimientos summary","#page-productos h1","#page-productos h2","#page-productos h3","#page-productos h4","#page-productos form label","#page-productos form legend","#page-productos form button","#page-productos thead th","#page-productos summary","#page-notas h1","#page-notas h2","#page-notas h3","#page-notas h4","#page-notas form label","#page-notas form legend","#page-notas form button","#page-notas thead th","#page-notas summary","#page-empleados h1","#page-empleados h2","#page-empleados h3","#page-empleados h4","#page-empleados form label","#page-empleados form legend","#page-empleados form button","#page-empleados thead th","#page-empleados summary","#page-admin-panaderias h1","#page-admin-panaderias h2","#page-admin-panaderias h3","#page-admin-panaderias h4","#page-admin-panaderias form label","#page-admin-panaderias form legend","#page-admin-panaderias form button","#page-admin-panaderias thead th","#page-admin-panaderias summary","#page-admin-licencias h1","#page-admin-licencias h2","#page-admin-licencias h3","#page-admin-licencias h4","#page-admin-licencias form label","#page-admin-licencias form legend","#page-admin-licencias form button","#page-admin-licencias thead th","#page-admin-licencias summary","#licensedModulePanel h1","#licensedModulePanel h2","#licensedModulePanel h3","#licensedModulePanel h4","#licensedModulePanel form label","#licensedModulePanel form legend","#licensedModulePanel form button","#licensedModulePanel thead th","#licensedModulePanel summary","#page-erp .page-heading h1","#page-erp .page-subtitle","#erpContent > article > h3","#erpContent > article > details > summary",".ms-cashier-toolbar button",".ms-cashier-metric span",".ms-cashier-list-head h3",".ms-cashier-list-head button span",".ms-cashier-filter span",".ms-cashier-empty",".ms-cashier-notice",".ms-cashier-card-head .badge",".ms-cashier-card-head small",".ms-cashier-detail>summary>span:first-child",".ms-cashier-cost>span",".ms-cashier-total>span",".ms-cashier-payment-meta>span",".ms-cashier-payment-meta>strong",".ms-cashier-customer>span",".ms-cashier-kitchen-state",".ms-cashier-bar>strong","[data-kitchen-board] > div:first-child","[data-kitchen-board] > .alert","[data-kitchen-board] section > div > div:first-child","[data-kitchen-board] section > div > p","[data-kitchen-board] [data-kitchen-order]","[data-kitchen-board] .ms-kitchen-order > small","[data-kitchen-board] .ms-kitchen-order > div.mt-2 > small","#deliveryDispatchBoard > .panel-heading","#deliveryDispatchBoard > p","#deliveryDispatchBoard > .alert","#deliveryDispatchBoard [data-dispatch-order]","#deliveryDispatchBoard a.btn","[data-pos-panel] summary","[data-pos-form] label","[data-pos-account-hint]","[data-print-order]","[data-gastro-detail]","[data-pos-mode]","[data-pos-empty]","[data-pos-form] section > h4","[data-pos-cart-empty]","[data-pos-form] section > div.d-flex > span","[data-pos-submit]","[data-pos-form] section > p","[data-pos-product] > small","[data-pos-product] .ms-pos-product-bottom > small","[data-pos-category-chip=\"\"]","[data-pos-show-cart-label]","[data-pos-review] h4","[data-pos-back]","[data-pos-review-footer] .ms-pos-grand-total > span","[data-pos-review-footer] .ms-pos-subtotal > span","[data-pos-order-mode]","[data-pos-form] .ms-pos-more > summary","#msPosOptionsDialog .ms-pos-options-qty > strong","#msPosOptionsDialog label:not(.ms-pos-option-row)","#msPosOptionsDialog [data-pos-option-status]","#msPosOptionsDialog [data-pos-option-add]","[data-pos-delivery-quote]","[data-preparation-panel] > div:first-child","[data-preparation-body] label","[data-preparation-body] > div > p","[data-preparation-action]","[data-preparation-status]",".ms-history-heading",".ms-history-list > p","[data-cashier-card] > div:first-child .badge","[data-cashier-card] > div:first-child small","[data-cashier-card] > div.mt-2 > small","[data-cashier-card] > div.mt-3 > small","[data-cashier-card] > div.mt-3 > strong.small","[data-cashier-card] summary","[data-cashier-card] button[data-cashier-order]","[data-cashier-card] a.btn","[data-order-payment-box] label","[data-order-proof-panel] button","[data-order-proof-panel] small","[data-order-payment-status]","[data-catalog-collect]","[data-erp-form=\"room_settings\"] label","[data-erp-form=\"room_settings\"] button","[data-erp-form=\"room_booking\"] button","[data-erp-form=\"room_collect\"] button","#bulkExpensePanel h2","#bulkExpensePanel > p.text-muted","#bulkExpensePanel thead th","#bulkExpensePanel form label","#bulkExpensePanel form button","#bulkExpensePanel > div > button","#msExperienceWelcomeChoice option[value]","#msExperienceLevel option[value]","[data-pos-form] select[name=\"paymentMethod\"] option[value]","[data-erp-form=\"room_collect\"] select[name=\"method\"] option[value]","[data-catalog-payment] option[value]","[data-preparation-product] option[value]","[data-pos-category] option[value=\"\"]","[data-seat-label] option[value]","[data-erp-form=\"products\"] label","[data-erp-form=\"products\"] button","[data-erp-form=\"commission-rate\"] label","[data-erp-form=\"commission-rate\"] button","[data-erp-form=\"sales\"] label","[data-erp-form=\"sales\"] button","[data-erp-form=\"inventory\"] label","[data-erp-form=\"inventory\"] button","[data-erp-form=\"purchases\"] label","[data-erp-form=\"purchases\"] button","[data-erp-form=\"commission-report\"] label","[data-erp-form=\"commission-report\"] button","[data-erp-form=\"sales\"] select[name=\"paymentMethod\"] option[value]","[data-erp-form=\"inventory\"] select[name=\"movementType\"] option[value]","[data-erp-form=\"sales\"] select[name=\"productId\"] option[value=\"\"]","[data-erp-form=\"inventory\"] select[name=\"productId\"] option[value=\"\"]","[data-erp-form=\"purchases\"] select[name=\"productId\"] option[value=\"\"]","[data-erp-form=\"sales\"] select[name=\"customerId\"] option[value=\"\"]","[data-erp-form=\"purchases\"] select[name=\"supplierId\"] option[value=\"\"]","#erpContent thead th","#erpContent .table-responsive + p.text-muted","#erpContent .ms-experience-details > summary","#erpContent .ms-experience-details > article > h3","#erpContent [data-erp-delete=\"products\"]","#erpContent [data-erp-cancel-sale]","#erpContent [data-erp-cancel-purchase]","#erpContent [data-ms-print-sale]","#erpContent [data-proof-module=\"sales\"]","#msInventoryProducts h3","#msInventoryProducts > p","#msInventoryProducts label","#msInventoryProducts button","#msInventoryProducts .ms-inventory-summary small","#msInventoryProducts .ms-stock-badge","#msSubscriptionRequests summary","#msSubscriptionRequests button","#msSubscriptionRequests form > p","#msSubscriptionRequests > p[role=\"status\"]","#msSubscriptionRequests > div:last-child > p","#erpContent [data-ms-erp-label]","#page-notificaciones .page-heading .page-subtitle","#page-configuracion .settings-tab","#page-configuracion .page-heading .page-subtitle","#page-configuracion .panel-heading h3","#page-configuracion .panel-heading p","#page-configuracion .panel-heading button","#businessForm label","#businessForm .business-logo-row strong","#businessForm .business-logo-row p","#businessForm small.text-muted","#businessForm button[type=submit]","#preferencesForm .preference-row strong","#preferencesForm .preference-row p","#preferencesForm .preference-static","#preferencesForm button","#notificationPreferencesForm>label","#notificationPreferencesForm .preference-row strong","#notificationPreferencesForm .preference-row p","#notificationPreferencesForm>p","#notificationPreferencesForm button","#devicePushStatus","#page-empleados .page-heading .page-subtitle","#page-empleados .summary-label","#page-empleados .panel-heading p","#businessEmployeeCreateForm>p","#businessEmployeeCreateForm>div>strong","#supervisorEmployeeAccounts>div>small","#supervisorEmployeeAccounts>div>p","#page-notas .page-heading .page-subtitle","#page-notas .invoice-summary-card small","#page-notas .invoice-summary-card span:not(.invoice-summary-icon)","#invoicesEmpty strong","#invoicesEmpty span","#invoiceResultCount","#invoiceModal .modal-title","#invoiceModal .modal-kicker","#invoiceForm label","#invoiceForm button","#invoicePaymentModal .modal-title","#invoicePaymentModal .modal-kicker","#invoicePaymentForm label","#invoicePaymentForm button","#paymentInvoiceInfo span","#simpleModal .modal-title","#simpleForm label","#simpleForm .modal-footer button","#movementModal .modal-title","#movementForm label","#movementForm .modal-footer button","#appToast button","#erpContent [data-ms-branch-summary] small","#erpContent table[data-ms-records=branches] button","#erpContent table[data-ms-records=contacts] button","#erpContent [data-erp-form=branches] label","#erpContent [data-erp-form=branches] button","#erpContent [data-erp-form=customers] label","#erpContent [data-erp-form=customers] button","#erpContent [data-erp-form=suppliers] label","#erpContent [data-erp-form=suppliers] button","#erpContent [data-erp-form=cash] label","#erpContent [data-erp-form=cash] button","#erpContent [data-erp-form=cash-opening-policy] label","#erpContent [data-erp-form=cash-opening-policy] button","#erpContent #erpExportCsv","#erpContent #erpPrintReport","#erpContent .panel-heading p","#erpContent article.settings-card>p.text-muted","#erpContent article.settings-card>div>div>h3","#erpContent table[data-ms-records=contacts] td:nth-child(5)","#msInvoiceStatusFilter option[value]","#readinessBrandColor option[value]","#prefDateFormat option[value]","#businessEmployeeRole option[value]","[data-erp-form=\"cash-opening-policy\"] select[name=\"automatic\"] option[value]"];
for(const el of document.querySelectorAll(selectors.join(',')))updateText(el);
// Localize only static client support, subscription and guide copy. Never traverse ticket contents, license details or legal consent.
const clientHelpTargets=["#page-modulos .page-heading","#page-dashboard #msCommercialCash","#page-dashboard #msCommercialPrintDay","#page-dashboard #msCommercialReport>summary","#page-dashboard .page-heading h3","#msClientDaily h3","#msDashboardFavorites .panel-heading h3","#page-dashboard .chart-panel .panel-heading h3","#msAvailabilityCodeCamera","#page-productos .page-heading .ms-experience-details>summary","#msSubscriptionPortalCard>h3","#msSubscriptionPortalCard>p","#page-info .page-heading","#licenseActivationPanel h3","#licenseActivationPanel p","#requestLicenseActivation","#licenseCodePanel .panel-heading","#verifyLicenseCodeButton","#msCommercialSubscription .panel-heading h3","#msCommercialRenew","#msCommercialSubscription>small","#customModuleRequestPanel .panel-heading","#customModuleRequestForm label","#customModuleRequestForm button","#page-contacto-soporte .page-heading","#clientSupportCenter>.panel-heading","#clientSupportTicketForm>label","#clientSupportTicketForm>button","#clientSupportCenter>.mt-3>h3","#clientSupportCenter>.mt-3>p.small","#page-contacto-soporte>.settings-card>.panel-heading","#supportWhatsappContactButton","#page-guia-uso>.page-heading","#page-guia-uso>article"];
for(const el of document.querySelectorAll(clientHelpTargets.join(',')))updateText(el);
for(const el of document.querySelectorAll('#licenseCodeInput,#customModuleName,#customModuleDetails')){attr(el,'placeholder');attr(el,'aria-label');}

// The member/client or a business opened in support mode must not inherit
// owner-only text handling. Only actual active admin workspace pages are read.
for(const page of document.querySelectorAll('body.platform-admin:not(.admin-support-mode) .page-view.active')){
 if(!/^page-admin-|^page-administracion$|^page-reportes-globales$/.test(page.id))continue;
 for(const option of page.querySelectorAll(adminImplicitOptions))option.value=option.value;
 updateText(page,true);
 for(const el of page.querySelectorAll('input[placeholder],textarea[placeholder],button[aria-label],button[title],select[aria-label]')){
  if(el.closest(adminDataFields))continue;
  attr(el,'placeholder');attr(el,'aria-label');attr(el,'title');
 }
}
for(const e of document.querySelectorAll('#page-dispositivos [placeholder],#productsTableBody [aria-label],#authGate [aria-label],#authGate [title],#authPassword,#authEmail,#menuToggle,#msV1DrawerHeader button,#msHomePrimaryActions button,#msHomeLaunch button,#msHomeBack,#msHomePeriod,#msHomeChartSource,#msHomeOverview button,#msHomeChart [aria-label],#msHomeChart [title],#msHomeChart button,#msClientHomeActivity .ms-home-section-head button,#msWorkModeSelect,#msExperienceLevel,#accountMenuPanel [data-mattsystem-appearance],#accountMenuPanel [aria-label],#msV1DrawerNav button,#msV1Dock button,#msAdminV1Dock button,#accountMenuToggle,#msV1Home,#msV1Bell,#msV1DrawerNav,#msV1Dock,#msAdminV1Dock,#sidebar,#msV1Attention,#msV1DrawerFooter button,#mattsystemPwaBanner button,[data-pos-form] [aria-label],[data-pos-form] [placeholder],#msPosOptionsDialog [aria-label],#msPosOptionsDialog [placeholder],[data-preparation-search],[data-catalog-payment],[data-erp-form="room_collect"] select,#msInventorySearch,#msSubscriptionInstructions,#erpContent [data-erp-remove-row],#monthFilter,#page-configuracion button[aria-label],#page-notas [aria-label],#page-notas input[placeholder],#page-empleados [aria-label],#invoiceModal button[aria-label],#invoicePaymentModal button[aria-label],#simpleModal button[aria-label],#appToast button[aria-label]')){attr(e,'placeholder');attr(e,'aria-label');attr(e,'title');}
}catch{}finally{applying=false;if(localized)window.dispatchEvent(new Event("mattsystem:localized"));window.MattsystemStartup?.check();}}
function schedule(){if(!pending){pending=true;requestAnimationFrame(()=>{pending=false;apply()});}}
new MutationObserver(schedule).observe(document.body,{childList:true,subtree:true,attributes:true,attributeFilter:['aria-label','title']});
for(const ev of ['panaderia:authenticated','panaderia:logout','panaderia:pagenavigate','pageshow'])window.addEventListener(ev,schedule);schedule();
})();

// Experimental client-only flat design. Existing routes, data, permissions and event handlers stay authoritative.
// The account menu, authentication, public catalog and platform administration are intentionally excluded.
(function () {
 'use strict';
 const scope='html body[data-ms-client-session][data-ms-v1-shell][data-ms-v1-shell][data-ms-v1-shell][data-ms-v1-shell][data-ms-v1-shell][data-ms-v1-shell][data-ms-v1-shell][data-ms-v1-shell]:not(.platform-admin):not(.auth-locked):not(.admin-support-mode)';
 const content=scope+' .page-content';
 const p=content+' :is(.page-view:not([data-admin-reference]),#licensedModuleContent,#erpContent)';
 const home=content+' #page-dashboard.active';
 const cashier=':is(html body [data-gastro-cashier].ms-cashier-board,'+p+' [data-gastro-cashier].ms-cashier-board)';
 const css=document.createElement('style');css.id='ms-client-flat-preview';
 css.textContent=`
 ${content}{background:var(--v1-paper)!important}
 ${p}{color:var(--v1-ink);min-width:0}
 ${content} .page-view:not([data-admin-reference]).active{gap:11px!important}
 ${p} :is(.panel,.settings-card,.table-panel,.invoices-panel,.licensed-module-panel,.chart-panel,.recent-panel){border:0!important;border-bottom:1px solid var(--v1-line)!important;border-radius:0!important;box-shadow:none!important;background:transparent!important;background-image:none!important;padding:10px 0!important;margin-block:0!important;min-width:0}
 ${p} :is(.panel-heading,.table-heading,.section-heading,.invoice-toolbar,.filter-bar){padding:5px 0!important;margin:0 0 7px!important;border:0!important;border-bottom:1px solid var(--v1-line)!important;border-radius:0!important;box-shadow:none!important;background:transparent!important}
 ${p} .page-heading{padding:2px 0 8px!important;margin:0!important;border:0!important;border-bottom:1px solid var(--v1-line)!important;background:transparent!important;box-shadow:none!important;border-radius:0!important;min-height:0!important}
 ${p} .page-heading h1{font-size:clamp(21px,5vw,27px)!important;line-height:1.17!important;letter-spacing:-.025em!important;margin:0 0 4px!important;color:var(--v1-ink)!important}
 ${p} .page-heading .eyebrow{display:none!important}
 ${p} .page-heading .page-subtitle{font-size:12px!important;line-height:1.35!important;margin:4px 0 0!important;color:var(--v1-muted)!important}
 ${p} :is(.heading-actions,.form-actions){gap:7px!important}
 ${p} :is(.btn,.icon-action){border-radius:6px!important;box-shadow:none!important}
 ${p} :is(.btn,.icon-action):focus-visible,${p} summary:focus-visible{outline:2px solid var(--v1-purple)!important;outline-offset:2px}
 ${p} :is(.form-control,.form-select,.filter-select,.search-field){border-radius:5px!important;box-shadow:none!important;min-width:0;max-width:100%}
 ${p} :is(.summary-grid,.invoice-summary-grid,.ms-easy-grid,.ms-enhanced-grid,.ms-inventory-summary,.ms-catalog-metrics){gap:0!important;background:transparent!important;border:0!important;border-block:1px solid var(--v1-line)!important;box-shadow:none!important;margin:6px 0!important;border-radius:0!important}
 ${p} :is(.summary-card,.invoice-summary-card,.ms-easy-grid>*,.ms-enhanced-grid>*,.ms-inventory-summary>div,.ms-catalog-metric){border:0!important;border-inline-end:1px solid var(--v1-line)!important;border-bottom:1px solid var(--v1-line)!important;background:transparent!important;background-image:none!important;border-radius:0!important;box-shadow:none!important;padding:10px 9px!important;min-height:0!important;min-width:0!important}
 ${p} :is(.summary-card,.invoice-summary-card):last-child{border-inline-end:0!important}
 ${p} :is(.summary-card,.invoice-summary-card):before,${p} :is(.summary-card,.invoice-summary-card):after{display:none!important;content:none!important}
 ${p} :is(.summary-card-top,.invoice-summary-icon){display:none!important}
 ${p} :is(.summary-label,.invoice-summary-card small){font-size:11px!important;line-height:1.25!important;margin:0 0 5px!important;color:var(--v1-muted)!important}
 ${p} :is(.summary-card h2,.invoice-summary-card strong,.ms-inventory-summary strong){font-size:clamp(13px,3.6vw,22px)!important;line-height:1.25!important;overflow-wrap:anywhere!important;white-space:normal!important;margin:0!important;color:var(--v1-ink)!important;font-variant-numeric:tabular-nums}
 ${p} .summary-foot{font-size:10px!important;line-height:1.25!important;margin-top:5px!important}
 ${p} :is(.table-responsive,.table-panel .table-responsive){margin:0!important;max-width:100%!important;border-radius:0!important;border:0!important;overflow-x:auto!important;box-shadow:none!important}
 ${p} :is(.table,.data-table,.invoice-table,.recent-table){--bs-table-bg:transparent!important;--bs-table-striped-bg:transparent!important;border-collapse:collapse!important;border-spacing:0!important}
 ${p} :is(.table,.data-table,.invoice-table,.recent-table) thead th{font-size:10px!important;line-height:1.2!important;padding:8px 6px!important;background:var(--v1-bg)!important;color:var(--v1-muted)!important;white-space:normal!important;box-shadow:none!important}
 ${p} :is(.table,.data-table,.invoice-table,.recent-table) tbody td{font-size:12px!important;padding:8px 6px!important;border-bottom:1px solid var(--v1-line)!important;vertical-align:middle!important;background:transparent!important;box-shadow:none!important}
 ${p} .table-bottom{padding:8px 0!important;border:0!important;background:transparent!important;box-shadow:none!important;font-size:11px!important}
 ${p} .ms-experience-details:not(.ms-experience-expanded)>summary,${home} #msClientPeriodFilter>summary{border:0!important;border-bottom:1px solid var(--v1-line)!important;border-radius:0!important;background:transparent!important;padding:10px 0!important;min-height:41px!important;color:var(--v1-ink)!important}
 ${home} #readinessBusinessIdentity{border:0!important;padding:0!important;margin:0!important;background:transparent!important;box-shadow:none!important}
 ${home} #readinessBusinessIdentity :is(.ms-store-icon,small){display:none!important}
 ${home} #readinessBusinessTitle{font-size:clamp(22px,5.8vw,31px)!important;line-height:1.16!important;letter-spacing:-.03em!important;color:var(--v1-ink)!important}
 ${home}>.page-heading:has(#dashboardGreeting){border:0!important;border-bottom:1px solid var(--v1-line)!important;border-radius:0!important;padding:0 0 10px!important;background:transparent!important;box-shadow:none!important;color:var(--v1-ink)!important;gap:7px!important}
 ${home}>.page-heading:has(#dashboardGreeting) :is(h1,#dashboardGreeting){color:var(--v1-purple)!important;-webkit-text-fill-color:currentColor!important;font-size:clamp(19px,4.9vw,25px)!important;line-height:1.2!important}
 ${home}>.page-heading:has(#dashboardGreeting) :is(.ms-client-plan-label,.ms-experience-mode-label,.page-subtitle){color:var(--v1-muted)!important;-webkit-text-fill-color:currentColor!important;font-size:11px!important}
 ${home}>.page-heading:has(#dashboardGreeting) .btn-bakery{background:#5942af!important;color:white!important;border-color:#5942af!important}
 ${home} #msV1Context{background:transparent!important;border-bottom:1px solid var(--v1-line)!important;border-radius:0!important;padding:6px 0!important;box-shadow:none!important}
 ${home}>.ms-experience-details:has(>#msEasyToday){order:-54!important}
 ${home} #msClientDaily{padding:8px 0!important;background:transparent!important}
 ${home} #msClientDailyActions{gap:0!important}
 ${home} #msClientDailyActions .ms-daily-action:not([hidden]){background:transparent!important;color:var(--v1-ink)!important;border:0!important;border-bottom:1px solid var(--v1-line)!important;border-radius:0!important;box-shadow:none!important;padding:7px 0!important;min-height:43px!important}
 ${home} #msClientDailyActions .ms-daily-action :is(strong,small){color:var(--v1-ink)!important}
 ${home} #msClientDailyActions .ms-daily-action>svg{color:var(--v1-purple)!important}
 ${home} #msClientDailyActions .ms-daily-action:first-child:not([hidden]){border-inline-start:3px solid var(--v1-purple)!important;padding-inline-start:8px!important}
 ${home} #msOnboardingDetails>summary{padding:8px 0!important}
 ${home} :is(#msSmartSummary,#msEasyToday,.chart-panel,.recent-panel){background:transparent!important}

  /* Compact, non-collapsible customer home. The detail view keeps the live original widgets. */
  ${scope}[data-ms-v1-shell][data-ms-v1-shell] #page-dashboard[data-ms-home-view=launch]>:is(.ms-experience-details,.summary-grid,.content-grid,#msClientPeriodFilter,#msClientDaily,#msEasyToday,#msSmartSummary,#msDashboardFavorites,#readinessOnboarding,[data-shift-bar]){display:none!important}
  ${scope}[data-ms-v1-shell][data-ms-v1-shell] #page-dashboard[data-ms-home-view=launch]>.page-heading :is(.page-subtitle,.ms-home-labels,[data-open-movement],.heading-icon){display:none!important}
  ${scope}[data-ms-v1-shell][data-ms-v1-shell] #page-dashboard[data-ms-home-view] #msClientDaily{display:none!important}
  ${scope}[data-ms-v1-shell][data-ms-v1-shell] #page-dashboard[data-ms-home-view=launch] #msHomeLaunch{display:block!important;order:-53!important;margin:0!important;padding:6px 0 2px!important}
  ${scope}[data-ms-v1-shell][data-ms-v1-shell] #msHomeLaunch h2{font:750 14px/1.3 system-ui!important;color:var(--v1-ink)!important;margin:0 0 10px!important}
  ${scope}[data-ms-v1-shell][data-ms-v1-shell] #msHomeLaunch .ms-home-launch-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}
  ${scope}[data-ms-v1-shell][data-ms-v1-shell] #msHomeLaunch button{display:flex!important;align-items:center;justify-content:flex-start;text-align:left;gap:9px!important;min-height:58px!important;padding:10px!important;border-radius:10px!important;border:1px solid var(--v1-line)!important;background:var(--v1-paper)!important;color:var(--v1-ink)!important;box-shadow:none!important;font:650 13px/1.25 system-ui!important;white-space:normal!important;min-width:0;overflow-wrap:anywhere}
  ${scope}[data-ms-v1-shell][data-ms-v1-shell] #msHomeLaunch button .v1-icon{color:var(--v1-purple);width:21px;height:21px;flex:none}
  ${scope}[data-ms-v1-shell][data-ms-v1-shell] #msHomeLaunch button:first-child{background:#5942af!important;color:white!important;border-color:#5942af!important}
  ${scope}[data-ms-v1-shell][data-ms-v1-shell] #msHomeLaunch button:first-child .v1-icon{color:#f5d88b}
  ${scope}[data-ms-v1-shell][data-ms-v1-shell] #msHomeLaunch button[data-ms-home-summary]{grid-column:1/-1;background:var(--v1-soft)!important;color:var(--v1-purple)!important;border-color:transparent!important;min-height:44px!important}
  ${scope}[data-ms-v1-shell][data-ms-v1-shell] #msHomeLaunch button:focus-visible,${scope} #msHomeBack:focus-visible{outline:2px solid var(--v1-purple);outline-offset:2px}
  ${scope}[data-ms-v1-shell][data-ms-v1-shell] #page-dashboard[data-ms-home-view=summary] #msHomeBack{display:flex!important;order:-61!important;align-items:center;gap:8px;width:max-content;min-height:44px;background:transparent!important;color:var(--v1-purple)!important;border:0!important;font-weight:750}
  ${scope}[data-ms-v1-shell][data-ms-v1-shell] #page-dashboard[data-ms-home-view=summary] details.ms-experience-details>summary,${scope}[data-ms-v1-shell][data-ms-v1-shell] #page-dashboard[data-ms-home-view=summary] #msClientPeriodFilter>summary{display:none!important}
  ${scope}[data-ms-v1-shell][data-ms-v1-shell] #page-dashboard[data-ms-home-view=summary] details[open]>summary{pointer-events:none;list-style:none;cursor:default}
  ${scope}[data-ms-v1-shell][data-ms-v1-shell] #page-dashboard[data-ms-home-view=summary] details[open]>summary::marker{content:none}
  @media(min-width:700px){${scope}[data-ms-v1-shell][data-ms-v1-shell] #msHomeLaunch .ms-home-launch-grid{grid-template-columns:repeat(3,minmax(0,1fr))}}
  @media(min-width:1100px){${scope}[data-ms-v1-shell][data-ms-v1-shell] #msHomeLaunch .ms-home-launch-grid{grid-template-columns:repeat(4,minmax(0,1fr))}}

 /* Approved daily dashboard: continuous sections, brand hero, weekly bars, compact buttons. */
 ${scope} #page-dashboard[data-ms-home-view=launch].active{gap:0!important;align-items:stretch!important}
 ${scope} #page-dashboard[data-ms-home-view=launch]>:is(#readinessBusinessIdentity,.page-heading,#msV1Context){display:none!important}
 ${scope} #page-dashboard[data-ms-home-view=launch]>#msHomeHero{display:flex!important;order:-60!important;gap:12px;align-items:center;padding:15px 13px;margin:0 0 10px!important;min-width:0;border-radius:12px;background:linear-gradient(125deg,#242049,#6333a9)!important;color:white;box-shadow:none}
 ${scope} #msHomeHero .ms-home-hero-icon{width:48px;align-self:stretch;display:grid;place-items:center;border-inline-end:1px solid #ffffff55;padding-inline-end:12px;flex:none}
 ${scope} #msHomeHero .ms-home-hero-icon svg{width:33px;height:33px;color:#f6d67f}
 ${scope} #msHomeHero .ms-home-hero-body{flex:1;min-width:0}
 ${scope} #msHomeHero h2{font:800 clamp(17px,4.5vw,25px)/1.18 system-ui!important;letter-spacing:-.02em;color:#fff!important;margin:0 0 5px!important;overflow-wrap:anywhere}
 ${scope} #msHomeHero p{font:600 clamp(14px,3.5vw,19px)/1.25 system-ui!important;color:#fff!important;margin:0 0 6px!important}
 ${scope} #msHomeHero .ms-home-hero-meta{display:flex;gap:5px 7px;flex-wrap:wrap;align-items:center;font:650 11px/1.3 system-ui;color:#f6d67f}
 ${scope} #msHomeHero .ms-home-cash:not([hidden]){border-radius:20px;background:#4a435f;padding:3px 8px;color:white;white-space:normal}
 ${scope} #msHomeHero .ms-home-cash.is-open{background:#127e65}
 ${scope} #msHomeHero .ms-home-cash.is-closed{background:#8b3b4a}
 ${scope} #page-dashboard[data-ms-home-view=launch]>:is(#msHomeOverview,#msHomeChart,#msClientHomeActivity):not([hidden]){display:block!important;background:transparent!important;border:0!important;border-bottom:1px solid var(--v1-line)!important;padding:12px 2px!important;min-width:0;margin:0!important}
 ${scope} #page-dashboard[data-ms-home-view=launch]>#msHomeOverview{order:-55!important}
 ${scope} #page-dashboard[data-ms-home-view=launch]>#msHomeChart{order:-54!important}
 ${scope} #page-dashboard[data-ms-home-view=launch]>#msHomeLaunch{order:-53!important;padding:12px 0!important;border-bottom:1px solid var(--v1-line)!important}
 ${scope} #page-dashboard[data-ms-home-view=launch]>#msClientHomeActivity{order:-52!important}
 ${scope} #page-dashboard[data-ms-home-view=launch] .ms-home-section-head{display:flex;align-items:center;justify-content:space-between;gap:6px;margin:0 0 10px;min-width:0}
 ${scope} #page-dashboard[data-ms-home-view=launch] :is(.ms-home-section-head h2,#msHomeLaunch h2){font:800 clamp(16px,4.1vw,21px)/1.2 system-ui!important;color:var(--v1-ink)!important;letter-spacing:-.025em;margin:0!important}
 ${scope} #page-dashboard[data-ms-home-view=launch] #msHomeLaunch h2{margin-bottom:9px!important}
 ${scope} #msHomePeriod{font:650 12px/1.2 system-ui;background:var(--v1-soft);border:0;color:var(--v1-ink);border-radius:8px;min-height:35px;width:auto;max-width:50%;padding:6px 8px}
 ${scope} #msHomeOverview .ms-home-metrics{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:0}
 ${scope} #msHomeOverview .ms-home-metric{display:flex;flex-direction:column;text-align:left;justify-content:center;gap:3px;background:transparent!important;border:0!important;border-bottom:1px solid var(--v1-line)!important;padding:8px 8px 10px!important;min-width:0;min-height:59px;color:var(--v1-ink)!important;border-radius:0!important;box-shadow:none}
 ${scope} #msHomeOverview .ms-home-metric:nth-child(odd){border-inline-end:1px solid var(--v1-line)!important}
 ${scope} #msHomeOverview .ms-home-metric span{font:500 12px/1.2 system-ui;color:var(--v1-muted)!important;overflow-wrap:anywhere}
 ${scope} #msHomeOverview .ms-home-metric strong{font:800 clamp(15px,4.6vw,23px)/1.15 system-ui!important;color:var(--v1-ink)!important;overflow-wrap:anywhere;font-variant-numeric:tabular-nums}
 ${scope} #msHomeChart .ms-home-period-label{background:#f5d980;color:#30264a;font:650 11px/1.25 system-ui;border-radius:16px;padding:4px 8px;text-align:center}
 ${scope} #msHomeChart .ms-home-chart-body{height:124px;display:flex;gap:6px;padding:2px 0 0;min-width:0}
 ${scope} #msHomeChart .ms-home-axis{flex:none;width:38px;height:104px;display:flex;flex-direction:column;justify-content:space-between;text-align:right;color:var(--v1-muted);font:500 9px/1 system-ui}
 ${scope} #msHomeChart .ms-home-plot{display:grid;grid-template-columns:repeat(var(--ms-chart-columns,7),minmax(0,1fr));flex:1;gap:0;min-width:0}
 ${scope} #msHomeChart .ms-home-bar-group{min-width:0;display:grid;grid-template-rows:104px 18px;text-align:center}
 ${scope} #msHomeChart .ms-home-bars{display:flex;justify-content:center;align-items:flex-end;gap:3px;border-bottom:1px solid var(--v1-muted);background:repeating-linear-gradient(to top,transparent 0,transparent calc(25% - 1px),var(--v1-line) calc(25% - 1px),var(--v1-line) 25%)}
 ${scope} #msHomeChart .ms-home-bar{width:34%;max-width:38px;min-width:2px;background:#8d6ae4;border-radius:3px 3px 0 0}
 ${scope} #msHomeChart .ms-home-bar.expense{background:#17a995}
 ${scope} #msHomeChart .ms-home-day{font:500 9px/18px system-ui;color:var(--v1-muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
 ${scope} #msHomeChart .ms-home-chart-legend{display:flex;justify-content:center;gap:17px;font:500 11px/1.2 system-ui;color:var(--v1-ink);padding-top:7px}
 ${scope} #msHomeChart .ms-home-chart-legend span{display:flex;gap:5px;align-items:center}
 ${scope} #msHomeChart .ms-home-chart-legend i{width:10px;height:10px;border-radius:2px;background:#8d6ae4}
 ${scope} #msHomeChart .ms-home-chart-legend i.expense{background:#17a995}
 ${scope} #page-dashboard[data-ms-home-view=launch] #msHomeLaunch .ms-home-launch-grid{grid-template-columns:repeat(3,minmax(0,1fr))!important;gap:7px}
 ${scope} #page-dashboard[data-ms-home-view=launch] #msHomeLaunch button{flex-direction:column!important;align-items:center!important;justify-content:center!important;text-align:center!important;gap:5px!important;min-height:64px!important;padding:7px 3px!important;border:0!important;background:var(--v1-soft)!important;color:var(--v1-ink)!important;font:700 11px/1.22 system-ui!important}
 ${scope} #page-dashboard[data-ms-home-view=launch] #msHomeLaunch button .v1-icon{color:var(--v1-purple)!important;width:23px;height:23px}
 ${scope} #page-dashboard[data-ms-home-view=launch] #msHomeLaunch button[data-ms-home-summary]{min-height:37px!important;flex-direction:row!important;background:transparent!important;color:var(--v1-purple)!important}
 ${scope} #msClientHomeActivity .ms-home-section-head button{min-height:34px;border:0;background:transparent;color:var(--v1-purple);font:750 12px/1.2 system-ui;white-space:nowrap}
 ${scope} #msClientHomeActivity .ms-home-activity-row{display:grid;grid-template-columns:32px minmax(0,1fr) minmax(0,auto) max-content;align-items:center;gap:6px;min-width:0;padding:8px 0;border-bottom:1px solid var(--v1-line)}
 ${scope} #msClientHomeActivity .ms-home-activity-icon{width:32px;height:32px;border-radius:8px;background:var(--v1-soft);display:grid;place-items:center;color:var(--v1-purple)}
 ${scope} #msClientHomeActivity .ms-home-activity-label{min-width:0;display:flex;flex-direction:column;gap:3px}
 ${scope} #msClientHomeActivity .ms-home-activity-label strong{font:700 11px/1.2 system-ui;overflow-wrap:anywhere;color:var(--v1-ink)}
 ${scope} #msClientHomeActivity .ms-home-activity-label small{font:500 9px/1.2 system-ui;color:var(--v1-muted)}
 ${scope} #msClientHomeActivity .ms-home-status{max-width:90px;text-align:center;font:650 9px/1.2 system-ui;color:var(--v1-ink);background:var(--v1-soft);border-radius:14px;padding:4px 6px}
 ${scope} #msClientHomeActivity .ms-home-status.good{background:#d6efdf;color:#165c37}
 ${scope} #msClientHomeActivity .ms-home-status.wait{background:#fae6ad;color:#654700}
 ${scope} #msClientHomeActivity .ms-home-activity-amount{font:750 11px/1.2 system-ui;color:var(--v1-ink);text-align:right;white-space:nowrap}
 ${scope} .ms-home-empty{grid-column:1/-1;font:500 11px/1.3 system-ui;color:var(--v1-muted);margin:7px 0 0!important}
 @media(min-width:800px){${scope} #page-dashboard[data-ms-home-view=launch] #msHomeLaunch .ms-home-launch-grid{grid-template-columns:repeat(6,minmax(0,1fr))!important}${scope} #msHomeChart .ms-home-chart-body{height:180px}${scope} #msHomeChart .ms-home-axis{height:160px}${scope} #msHomeChart .ms-home-bar-group{grid-template-rows:160px 18px}}
 @media(max-width:350px){${scope} #msHomeHero .ms-home-hero-icon{width:38px;padding-inline-end:7px}${scope} #msClientHomeActivity .ms-home-status{grid-column:2;grid-row:2;justify-self:start}${scope} #msClientHomeActivity .ms-home-activity-amount{grid-column:3;grid-row:1}}

 /* Final mobile proportions from the approved mockup. The bell already carries unread counts. */
 ${scope} .page-content:has(#page-dashboard[data-ms-home-view=launch].active){padding-inline:10px!important}
 ${scope} #page-dashboard[data-ms-home-view=launch]>#msV1Attention{display:none!important}
 ${scope} #page-dashboard[data-ms-home-view=launch]>#msHomeHero{padding:12px 10px!important;margin-bottom:5px!important}
 ${scope} #page-dashboard[data-ms-home-view=launch]>:is(#msHomeOverview,#msHomeChart,#msClientHomeActivity):not([hidden]){padding:9px 2px!important}
 ${scope} #page-dashboard[data-ms-home-view=launch] .ms-home-section-head{margin-bottom:6px!important}
 ${scope} #page-dashboard[data-ms-home-view=launch] #msHomePeriod{width:110px!important;min-height:32px!important;padding:4px 6px!important;flex:none}
 ${scope} #msHomeOverview .ms-home-metric{align-items:flex-start!important;text-align:left!important;padding:5px 8px 7px!important;min-height:50px!important}
 ${scope} #page-dashboard[data-ms-home-view=launch]>#msHomeLaunch{padding:9px 0!important;position:relative}
 ${scope} #page-dashboard[data-ms-home-view=launch] #msHomeLaunch h2{padding-inline-end:100px!important}
 ${scope} #page-dashboard[data-ms-home-view=launch] #msHomeLaunch button[data-ms-home-summary]{position:absolute!important;inset-inline-end:0;top:5px;width:auto!important;min-height:29px!important;font:700 10px/1.2 system-ui!important;padding:4px 0!important}
 ${scope} #page-dashboard[data-ms-home-view=launch] #msHomeLaunch button[data-ms-home-summary] .v1-icon{width:15px;height:15px}
 @media(max-width:799px){${scope} #msHomeChart .ms-home-chart-body{height:108px}${scope} #msHomeChart .ms-home-axis{height:88px}${scope} #msHomeChart .ms-home-bar-group{grid-template-rows:88px 18px}}
 /* Availability: summary and search stay in view. The native editor and help are foldable, not removed. */
 ${p} .ms-flat-disclosure{display:block;margin:0!important;padding:0!important;border:0!important;min-width:0}
 ${p} .ms-flat-disclosure>summary{cursor:pointer;list-style:none;min-height:43px;display:flex;align-items:center;justify-content:space-between;color:var(--v1-purple);border-bottom:1px solid var(--v1-line);padding:9px 2px;font-weight:700;font-size:13px}
 ${p} .ms-flat-disclosure>summary::-webkit-details-marker{display:none}
 ${p} .ms-flat-disclosure>summary:after{content:'+';font-size:20px;line-height:1}
 ${p} .ms-flat-disclosure[open]>summary:after{content:'−'}
 ${p} .ms-flat-disclosure>article{padding:10px 0!important;height:auto!important}
 ${p} .ms-availability-photo-card{border-radius:0!important;background:transparent!important;box-shadow:none!important}
 ${p} #productForm>.col-12{min-width:0}
 ${p} #productsTableBody .availability-label{font-size:11px!important;font-weight:700!important;white-space:normal!important}
 ${p} #productsTableBody .availability-toggle{display:flex!important;align-items:center;gap:8px;min-height:44px;cursor:pointer;width:max-content;max-width:100%;white-space:normal}
 ${p} #productsTableBody .availability-toggle input{appearance:none!important;display:inline-block!important;flex:none;width:40px!important;height:24px!important;margin:0!important;border-radius:20px!important;border:1px solid #75758b!important;background:#747487 radial-gradient(circle at 11px center,#fff 0 8px,transparent 9px)!important;cursor:pointer}
 ${p} #productsTableBody .availability-toggle input:checked{background:#19816d radial-gradient(circle at 28px center,#fff 0 8px,transparent 9px)!important;border-color:#19816d!important}
 ${p} #productsTableBody .availability-toggle input:disabled{opacity:.55;cursor:not-allowed}
 ${p} #productsTableBody .availability-toggle input:focus-visible{outline:2px solid var(--v1-purple);outline-offset:3px}
 ${p} #productsTableBody .availability-manual-label{color:var(--v1-muted);font-size:12px;font-weight:700}

 ${p} #productsTableBody .product-meta{font-size:10px!important;line-height:1.2}
 /* Directory, stock and menu are rows; order/kitchen are tickets with clear dividers. */
 ${p} :is(.licensed-module-card,.ms-inventory-item,.ms-cashier-card,.ms-kitchen-order,.ms-order-history-row,.ms-history-panel,[data-dispatch-order],.ms-carta-card,.ms-catalog-summary,.ms-catalog-checklist,.ms-catalog-tip,.ms-pos-panel){box-shadow:none!important;border:0!important;border-bottom:1px solid var(--v1-line)!important;border-radius:0!important;background:transparent!important;background-image:none!important;color:var(--v1-ink)!important;margin-block:0!important}
 ${p} :is(.ms-cashier-card,.ms-kitchen-order,[data-dispatch-order]){padding:12px 0!important;min-height:0!important;height:auto!important}
 ${p} :is(.ms-inventory-item,.ms-order-history-row){padding:9px 0!important;gap:10px!important}
 ${p} .ms-inventory-list{display:block!important;gap:0!important}
 ${p} .ms-carta-grid{display:block!important;gap:0!important}
 ${p} .ms-carta-card{display:grid!important;grid-template-columns:minmax(0,1fr) auto;gap:4px 12px!important;padding:12px 0!important}
 ${p} .ms-carta-card>img:not([hidden]){grid-column:1/-1;width:100%!important;max-width:150px!important;max-height:90px;object-fit:cover;border-radius:3px!important}
 ${p} .ms-carta-card>h3{font-size:15px!important;margin:0!important;grid-column:1}
 ${p} .ms-carta-card>.ms-carta-price{grid-column:2;grid-row:auto;color:var(--v1-purple)!important;text-align:end;font-size:14px!important}
 ${p} .ms-carta-card>:is(.ms-carta-category,.ms-carta-description,.ms-carta-sizes,.ms-carta-availability){grid-column:1/-1;margin:0!important}
 ${p} .ms-carta-group-title{border-bottom:2px solid var(--v1-line)!important;background:transparent!important;box-shadow:none!important;border-radius:0!important;padding:9px 0!important}
 ${p} .ms-catalog-overview{background:transparent!important;border:0!important;box-shadow:none!important;border-radius:0!important}
 ${p} [data-catalog-pane]>.border.rounded{border:0!important;border-bottom:1px solid var(--v1-line)!important;border-radius:0!important;box-shadow:none!important;padding:8px 0!important}
 ${p} [data-shift-bar]>section{border-radius:0!important;border:0!important;border-block:1px solid var(--v1-line)!important;box-shadow:none!important;background:transparent!important;padding:9px 0!important}
 ${p} [data-gastro-cashier]>.row.g-2>.col-6>.border{background:transparent!important;border:0!important;border-inline-end:1px solid var(--v1-line)!important;border-radius:0!important;padding:9px 0!important;box-shadow:none!important}


 /* Stock, contacts and finance: a table on desktop, compact labeled rows on phones. */
 ${p} table[data-ms-records] td{font-variant-numeric:tabular-nums}
 ${p} table[data-ms-records="reports"] td:last-child,${p} table[data-ms-records="purchases"] td:nth-child(4),${p} table[data-ms-records="movements"] td:nth-child(6),${p} table[data-ms-records="expenses"] td:last-child,${p} table[data-ms-records="cash-movements"] td:last-child{font-weight:750!important;color:var(--v1-ink)!important}
 ${p} #msInventoryProducts .ms-inventory-summary>div{padding:8px 7px!important;border-bottom:0!important}
 ${p} #msInventoryProducts .ms-inventory-summary>div:last-child{border-inline-end:0!important}
 ${p} #msInventoryProducts .ms-inventory-item>div:first-child{min-width:0;overflow-wrap:anywhere}
 ${p} #msInventoryProducts .ms-stock-value{font-size:17px!important;font-variant-numeric:tabular-nums;min-width:76px;text-align:end}
 ${p} #msInventoryProducts .ms-stock-badge{font-size:11px!important;white-space:normal;line-height:1.3}
 ${p} :is(form[data-erp-form="inventory"],form[data-erp-form="purchases"],form[data-erp-form="customers"],form[data-erp-form="suppliers"],form[data-erp-form="cash"],#movementForm) :is(.form-control,.form-select){min-height:44px!important;font-size:16px!important}
 ${p} :is(form[data-erp-form="inventory"],form[data-erp-form="purchases"],form[data-erp-form="customers"],form[data-erp-form="suppliers"],form[data-erp-form="cash"],#movementForm) .form-label{font-size:13px!important;font-weight:650!important;margin-bottom:4px!important;color:var(--v1-ink)!important}
 ${p} :is(form[data-erp-form="inventory"],form[data-erp-form="purchases"],form[data-erp-form="customers"],form[data-erp-form="suppliers"],form[data-erp-form="cash"],#movementForm) button[type="submit"]{min-height:44px!important;white-space:normal!important}
 @media(max-width:600px){
  ${p} .table-responsive:has(table[data-ms-records]){overflow-x:visible!important;min-width:0!important}
  ${p} table[data-ms-records]{display:block!important;width:100%!important;min-width:0!important;max-width:100%!important}
  ${p} table[data-ms-records] thead{position:absolute!important;width:1px!important;height:1px!important;overflow:hidden!important;clip-path:inset(50%)!important}
  ${p} table[data-ms-records] tbody{display:block!important}
  ${p} table[data-ms-records] tbody tr{display:grid!important;grid-template-columns:repeat(2,minmax(0,1fr));gap:7px 12px;border-bottom:1px solid var(--v1-line)!important;padding:10px 0!important;max-width:100%!important;background:transparent!important}
  ${p} table[data-ms-records] tbody td{display:block!important;min-width:0!important;padding:0!important;border:0!important;white-space:normal!important;overflow-wrap:anywhere!important;font-size:13px!important;line-height:1.35!important;text-align:start!important;background:transparent!important;box-shadow:none!important;color:var(--v1-ink)!important}
  ${p} table[data-ms-records] td[data-ms-label]:not([data-ms-label=""])::before{content:attr(data-ms-label);display:block;font-size:10px!important;font-weight:600!important;color:var(--v1-muted)!important;line-height:1.3;margin-bottom:2px;white-space:normal}
  ${p} table[data-ms-records] td:first-child,${p} table[data-ms-records] td[colspan],${p} table[data-ms-records="contacts"] td:nth-child(4),${p} table[data-ms-records="movements"] td:nth-child(2),${p} table[data-ms-records] td:has(.table-actions){grid-column:1/-1}
  ${p} table[data-ms-records="contacts"] td:first-child,${p} table[data-ms-records="purchases"] td:first-child,${p} table[data-ms-records="reports"] td:first-child{font-size:15px!important;font-weight:750!important}
  ${p} table[data-ms-records] td .btn,${p} table[data-ms-records] td .icon-action{min-height:40px!important;max-width:100%;white-space:normal!important}
  ${p} .erp-purchase-item{display:grid!important;grid-template-columns:minmax(0,1fr) minmax(0,1fr) auto;gap:8px!important;margin-inline:0!important;padding-block:8px;border-bottom:1px solid var(--v1-line)}
  ${p} .erp-purchase-item>div{width:auto!important;max-width:100%;min-width:0;padding:0!important;margin:0!important}
  ${p} .erp-purchase-item>div:first-child{grid-column:1/-1}
  ${p} .erp-purchase-item>div:last-child .btn{min-height:44px!important;min-width:40px!important}
 }



 ${content}>#msClientOfflineNotice:not([hidden]){position:sticky;top:0;z-index:8;padding:8px 10px;margin:0 0 8px;border-inline-start:4px solid #d0a14a;background:var(--v1-soft);color:var(--v1-ink);font-size:12px;font-weight:650;line-height:1.35;overflow-wrap:anywhere}
 ${content}>#msClientOfflineNotice[hidden]{display:none!important}
 /* Client feedback stays readable above the fixed navigation; the existing five-second timer is unchanged. */
 ${scope} .toast-container{padding:0!important;max-width:min(420px,calc(100vw - 24px))!important}
 ${scope} #appToast{background:var(--v1-paper)!important;border:1px solid var(--v1-line)!important;border-inline-start:4px solid var(--v1-purple)!important;border-radius:8px!important;box-shadow:0 4px 18px rgba(20,20,45,.15)!important;max-width:100%!important}
 ${scope} #appToast .toast-body{color:var(--v1-ink)!important;font-size:14px!important;line-height:1.4!important;padding:9px 10px!important;gap:7px!important;align-items:center!important}
 ${scope} #appToast .toast-body>i{color:var(--v1-purple)!important;flex:none}
 ${scope} #toastMessage{min-width:0;overflow-wrap:anywhere}
 ${scope} #appToast .btn-close{flex:none;min-width:34px!important;min-height:34px!important;padding:0!important;background-size:12px!important}
 ${p} :is(.btn,.icon-action) i{flex:none;line-height:1}
 ${p} :is(.btn,.icon-action) :is(svg,i){vertical-align:middle}
 ${p} .table-actions{flex-wrap:wrap!important}
 ${scope} :is(#invoiceModal,#invoicePaymentModal,#movementModal,#simpleModal) .modal-title{font-size:clamp(19px,5vw,24px)!important;line-height:1.2!important}
 ${scope} :is(#invoiceModal,#invoicePaymentModal,#movementModal,#simpleModal) .modal-content{border-radius:10px!important;max-width:100%!important}
 ${scope} :is(#invoiceModal,#invoicePaymentModal,#movementModal,#simpleModal) .modal-footer{gap:7px!important;flex-wrap:wrap!important}
 @media(max-width:600px){
  ${scope} .toast-container{right:12px!important;left:12px!important;width:auto!important;bottom:calc(max(var(--ms-bottom,0px),64px + env(safe-area-inset-bottom)) + 8px)!important}
  ${scope}[data-ms-v1-keyboard] .toast-container{bottom:calc(var(--ms-bottom,0px) + 8px)!important}
  ${scope} #appToast{width:100%!important}
  ${scope} :is(#invoiceModal,#invoicePaymentModal,#movementModal,#simpleModal) .modal-dialog{margin-inline:10px!important}
  ${scope} :is(#invoiceModal,#invoicePaymentModal,#movementModal,#simpleModal) .modal-body{padding:12px!important}
 }
 /* Personnel, documents, branch management and settings use the same private workspace. */
 ${p} :is(table[data-ms-records="employees"] td:nth-child(3),table[data-ms-records="employee-payments"] td:nth-child(5),table[data-ms-records="invoices"] td:nth-child(4),table[data-ms-records="invoices"] td:nth-child(6)){font-weight:750!important;font-variant-numeric:tabular-nums;color:var(--v1-ink)!important}
 ${p} table[data-ms-records] :is(tr,td)[hidden],${p} table[data-ms-records] :is(tr,td).d-none{display:none!important}
 ${p} [data-ms-branch-summary]{gap:0!important;display:grid!important;grid-template-columns:repeat(3,minmax(0,1fr));margin-inline:0!important;border-block:1px solid var(--v1-line)}
 ${p} [data-ms-branch-summary]>div{width:auto!important;min-width:0;max-width:none!important;padding:0 8px!important;margin:0!important;border-inline-end:1px solid var(--v1-line)}
 ${p} [data-ms-branch-summary]>div:last-child{border-inline-end:0}
 ${p} [data-ms-branch-summary] article{border:0!important;padding:8px 0!important}
 ${p} [data-ms-branch-summary] h3{font-size:clamp(14px,3.8vw,20px)!important;overflow-wrap:anywhere}
 ${p} [data-ms-room] form[data-erp-form="room_booking"]{border:0!important;border-bottom:1px solid var(--v1-line)!important;border-radius:0!important;background:transparent!important;padding:9px 0!important;margin:0!important}
 ${p} [data-ms-room] form[data-erp-form="room_booking"]>div{min-width:0;overflow-wrap:anywhere}
 ${p} [data-ms-room] form[data-erp-form="room_booking"] button{min-height:44px!important}
 ${p} [data-ms-room-tables]>div{background:transparent!important;border:0!important;border-bottom:1px solid var(--v1-line)!important;border-radius:0!important;padding:9px 4px!important}
 ${p} [data-ms-room-tables]>div>strong{color:var(--v1-purple)!important}
 ${p} :is(#businessForm,#preferencesForm,#notificationPreferencesForm,#businessEmployeeCreateForm,form[data-erp-form="branches"],form[data-erp-form="room_settings"],form[data-erp-form="room_collect"]) :is(.form-control,.form-select){min-height:44px!important;font-size:16px!important;max-width:100%!important}
 ${p} :is(#businessForm,#businessEmployeeCreateForm,form[data-erp-form="branches"],form[data-erp-form="room_settings"]) .form-label{color:var(--v1-ink)!important;font-size:13px!important;font-weight:650!important}
 ${p} :is(#businessForm,#preferencesForm,#notificationPreferencesForm,#businessEmployeeCreateForm,form[data-erp-form="branches"],form[data-erp-form="room_settings"],form[data-erp-form="room_collect"]) button[type="submit"]{min-height:44px!important;white-space:normal!important}
 ${scope} :is(#invoiceForm,#invoicePaymentForm,#movementForm,#simpleForm) :is(.form-control,.form-select){font-size:16px!important;min-height:44px!important;max-width:100%!important}
 ${scope} :is(#invoiceForm,#invoicePaymentForm,#movementForm,#simpleForm) .modal-footer .btn{min-height:44px!important;white-space:normal!important}
 ${p} #page-configuracion .settings-tabs{border:0!important;background:transparent!important;box-shadow:none!important;border-bottom:1px solid var(--v1-line)!important;padding:0 0 5px!important;border-radius:0!important}
 ${p} #page-configuracion .settings-tab{min-height:44px!important;white-space:normal!important;line-height:1.25!important;border-radius:5px!important;box-shadow:none!important}
 ${p} #page-configuracion .preference-row{border:0!important;border-bottom:1px solid var(--v1-line)!important;border-radius:0!important;background:transparent!important;padding:9px 0!important;margin:0!important;gap:10px!important}
 ${p} #page-configuracion .preference-row>div:first-child{min-width:0;overflow-wrap:anywhere}
 ${p} #notificationPreferencesForm>label{min-height:40px;border-bottom:1px solid var(--v1-line);padding:6px 0}
 ${p} #notificationsList>article{border-radius:0!important;border:0!important;border-bottom:1px solid var(--v1-line)!important;background:transparent!important;box-shadow:none!important;margin:0!important;padding:10px 0!important;min-width:0;overflow-wrap:anywhere}
 ${p} #notificationsList{gap:0!important}
 @media(max-width:600px){
  ${p} table:is([data-ms-records="branches"],[data-ms-records="employees"],[data-ms-records="employee-payments"],[data-ms-records="invoices"]) tbody td:last-child{grid-column:1/-1}
  ${p} table:is([data-ms-records="branches"],[data-ms-records="employees"],[data-ms-records="employee-payments"],[data-ms-records="invoices"]) tbody td:last-child>div{flex-wrap:wrap!important;max-width:100%!important}
  ${p} table:is([data-ms-records="branches"],[data-ms-records="employees"],[data-ms-records="invoices"]) tbody td:first-child{font-size:15px!important;font-weight:750!important}
  ${p} table[data-ms-records="invoices"] tbody td:nth-child(2),${p} table[data-ms-records="branches"] tbody td:nth-child(2){grid-column:1/-1}
  ${p} #page-configuracion .settings-tabs{display:grid!important;grid-template-columns:repeat(2,minmax(0,1fr));gap:5px!important}
  ${p} #page-configuracion .settings-tab{min-width:0!important;max-width:100%!important;font-size:12px!important;padding:7px 5px!important}
  ${p} #page-configuracion .settings-grid{grid-template-columns:minmax(0,1fr)!important}
  ${p} #page-configuracion .preference-row{flex-wrap:wrap!important}
  ${p} #page-configuracion .preference-row>select{width:100%!important;max-width:100%!important}
  ${p} [data-ms-room-tables]{grid-template-columns:repeat(2,minmax(0,1fr))!important;gap:6px!important}
  ${p} [data-ms-room] form[data-erp-form="room_booking"]>div{flex-basis:100%}
  ${p} [data-ms-room] form[data-erp-form="room_booking"] button{flex:1 1 auto;white-space:normal!important}
  ${p} #businessEmployeeCreatePermissions>[class*="col-"]{min-width:0;overflow-wrap:anywhere}
 }
 /* Operational views use clear rows, stage separators and readable primary controls. */
 ${p} :is([data-kitchen-board],[data-gastro-cashier])>div:first-child{padding:5px 0 12px!important;border-bottom:1px solid var(--v1-line)!important;margin-bottom:10px!important}
 ${p} :is([data-kitchen-board],[data-gastro-cashier])>div:first-child>div:first-child>small:first-child{display:none!important}
 ${p} :is([data-kitchen-board],[data-gastro-cashier])>div:first-child h3{font-size:clamp(19px,4.6vw,24px)!important;font-weight:750!important;color:var(--v1-ink)!important;line-height:1.2!important}
 ${p} :is([data-kitchen-board],[data-gastro-cashier])>div:first-child .btn{min-height:40px!important;font-size:12px!important}
 ${p} [data-kitchen-board]> .row>section>.border{background:transparent!important;border:0!important;border-radius:0!important;padding:0!important;height:auto!important;min-width:0}
 ${p} [data-kitchen-board]> .row>section>.border>div:first-child{padding:9px 8px!important;background:var(--v1-soft)!important;border-inline-start:3px solid var(--v1-purple);border-radius:5px!important;margin:0 0 4px!important}
 ${p} [data-kitchen-board]> .row>section:nth-child(2)>.border>div:first-child{border-inline-start-color:#c58a26}
 ${p} [data-kitchen-board]> .row>section:nth-child(3)>.border>div:first-child{border-inline-start-color:#20836c}
 ${p} [data-kitchen-board]> .row>section>.border h4{font-weight:750!important;font-size:14px!important;color:var(--v1-ink)!important}
 ${p} .ms-kitchen-order>div:first-child>strong{font-size:17px!important;color:var(--v1-purple)!important}
 ${p} .ms-kitchen-order ul li{font-size:15px!important;line-height:1.4!important;padding-block:6px!important;border-color:var(--v1-line)!important;overflow-wrap:anywhere}
 ${p} .ms-kitchen-order>p.border{border:0!important;border-inline-start:3px solid #c58a26!important;border-radius:4px!important;background:var(--v1-bg)!important;color:var(--v1-ink)!important}
 ${p} .ms-kitchen-order [data-kitchen-order]{min-height:46px!important;font-weight:750!important;font-size:14px!important}
 ${p} [data-gastro-cashier]>.row.g-2{border-block:1px solid var(--v1-line)!important;padding-block:4px!important;margin-bottom:8px!important}
 ${p} [data-gastro-cashier]>.row.g-2>.col-6>.border :is(.fs-3,.fs-4){font-size:clamp(18px,5vw,26px)!important;line-height:1.2!important;font-variant-numeric:tabular-nums;color:var(--v1-ink)!important}
 ${p} [data-gastro-cashier]>.row.g-2>.col-6>.border small{font-size:11px!important;color:var(--v1-muted)!important}
 ${p} .ms-cashier-card>div:first-child>div>strong{font-size:16px!important;color:var(--v1-purple)!important;line-height:1.25!important;overflow-wrap:anywhere}
 ${p} .ms-cashier-card>div:first-child .badge{font-size:11px!important;white-space:normal!important;line-height:1.3!important}
 ${p} .ms-cashier-card>div.mt-3:not(.ms-cashier-actions){margin-top:8px!important}
 ${p} .ms-cashier-card ul li{padding-block:6px!important;border-color:var(--v1-line)!important}
 ${p} .ms-cashier-card ul li>span{min-width:0;overflow-wrap:anywhere}
 ${p} .ms-cashier-card .ms-cashier-total{background:var(--v1-soft)!important;color:var(--v1-ink)!important;border-radius:5px!important;padding:8px 10px!important;font-size:16px!important;font-weight:750!important;gap:8px!important;font-variant-numeric:tabular-nums}
 ${p} .ms-cashier-actions .btn{min-height:44px!important;white-space:normal!important;flex:1 1 auto;font-weight:650!important}
 ${p} .ms-history-detail{background:var(--v1-bg)!important;color:var(--v1-ink)!important;border-radius:4px!important;min-width:0}
 ${p} .ms-history-total{color:var(--v1-purple)!important;font-variant-numeric:tabular-nums}
 ${p} .ms-pos-panel details[open] form{border:0!important;border-bottom:1px solid var(--v1-line)!important;padding:10px 0!important;border-radius:0!important}
 @media(max-width:600px){
  ${p} [data-kitchen-board]>.row>section{margin-bottom:12px!important}
  ${p} [data-gastro-cashier]>.row.g-3{margin-inline:0!important;row-gap:0!important}
  ${p} [data-gastro-cashier]>.row.g-3>[class*="col-"]{padding-inline:0!important}
  ${p} [data-gastro-cashier]>.row.g-2:has(>.col-md-3)>.col-md-3{flex:0 0 50%!important;width:50%!important}
  ${p} .ms-history-detail{grid-template-columns:minmax(0,1fr)!important;padding:9px 6px!important}
 }
 ${p} :is(.ms-pos-step,.ms-pos-product,.ms-pos-line){box-shadow:none!important}
 ${p} .ms-pos-primary{border-radius:9px!important;box-shadow:none!important}
 ${scope} .page-content :is(.page-view:not(#page-dashboard):not(#page-account),#licensedModuleContent,#erpContent) .page-heading,${scope} #licensedModulePanel .licensed-module-panel-heading{background:#35295c!important;background-image:none!important;color:#fff!important;border:0!important;border-radius:9px!important;padding:12px 14px!important;box-shadow:none!important}
 ${scope} .page-content :is(.page-view:not(#page-dashboard):not(#page-account),#licensedModuleContent,#erpContent) .page-heading :is(h1,h2,h3,.heading-page-icon),${scope} #licensedModulePanel .licensed-module-panel-heading :is(h1,h2,h3,#licensedModuleTitle){color:#fff!important;-webkit-text-fill-color:#fff!important;background:none!important}
 ${scope} .page-content :is(.page-view:not(#page-dashboard):not(#page-account),#licensedModuleContent,#erpContent) .page-heading :is(.page-subtitle,.eyebrow),${scope} #licensedModulePanel #licensedModuleDescription{color:#e8e0fc!important;-webkit-text-fill-color:#e8e0fc!important}
 ${scope} .page-content .page-view:not(#page-dashboard):not(#page-account) .page-heading .page-subtitle{display:none!important}
 ${scope} .page-content .page-view:not(#page-guia-uso) .ms-easy-help,${scope} .page-content .ms-flat-disclosure[data-ms-flat-disclosure='1']{display:none!important}
 ${scope} .page-content [data-gastro-cashier]>div:first-child>div:first-child:not(:has(button,a,input,select)){display:none!important}
 ${scope} .page-content .ms-pos-panel details[data-pos-panel]>summary.ms-pos-primary{display:flex!important;align-items:center!important;gap:10px!important;list-style:none!important;min-height:50px!important;padding:9px 12px!important;background:#5942af!important;border:0!important;border-radius:9px!important;color:#fff!important;box-shadow:none!important;margin:0!important}
 ${scope} .page-content [data-waiter-workspace] .ms-pos-panel details[data-pos-panel][open]>summary.ms-pos-primary{display:none!important}
 ${scope} .page-content .ms-pos-panel details[data-pos-panel]>summary.ms-pos-primary:after,${scope} .page-content .ms-pos-panel details[data-pos-panel]>summary.ms-pos-primary::-webkit-details-marker{display:none!important;content:none!important}
 ${scope} .page-content .ms-pos-panel details[data-pos-panel]>summary.ms-pos-primary strong{font-size:16px!important;line-height:1.2!important;color:#fff!important;-webkit-text-fill-color:#fff!important}
 ${scope} .page-content .ms-pos-primary small{display:none!important}
 ${scope} .page-content .ms-pos-primary .ms-pos-primary-icon{width:30px!important;height:30px!important;min-width:30px!important;color:#fff!important;background:#ffffff20!important;border-radius:7px!important}
 ${scope} .page-content .ms-pos-primary .ms-pos-chevron{margin-left:auto!important;color:#fff!important}
 /* Financial Home card: data and empty states use the same contained flow. */
 ${scope} #page-dashboard[data-ms-home-view=launch]>#msHomeChart:not([hidden]){display:grid!important;grid-template-columns:minmax(0,1fr);gap:9px!important;padding:13px 12px!important;margin:6px 0!important;background:var(--v1-paper)!important;border:1px solid var(--v1-line)!important;border-radius:14px!important;box-sizing:border-box;overflow:hidden}
 ${scope} #page-dashboard[data-ms-home-view=launch]>#msHomeChart>.ms-home-section-head{position:static!important;inset:auto!important;display:flex!important;flex-wrap:wrap;align-items:center;gap:6px;margin:0!important}
 ${scope} #msHomeChart .ms-home-period-label{background:var(--v1-soft);color:var(--v1-muted);font-size:11px}
 ${scope} #msHomeChart #msHomeChartSource:not([hidden]){display:block;width:100%;max-width:240px;margin:0;min-height:44px;border:1px solid var(--v1-line);border-radius:9px;background:var(--v1-paper);color:var(--v1-ink);padding:6px 9px;font-size:13px}
 ${scope} #msHomeChart :is(.ms-home-chart-body,.ms-home-chart-legend,.ms-home-zero-note,.ms-home-chart-empty){position:static!important;inset:auto!important;min-width:0;float:none!important;transform:none!important;box-sizing:border-box}
 ${scope} #msHomeChart[data-chart-state=data] .ms-home-chart-body{height:auto!important;display:grid!important;grid-template-columns:42px minmax(0,1fr);gap:6px;padding:5px 0 0;--ms-plot-height:112px}
 ${scope} #msHomeChart .ms-home-axis{width:auto;height:var(--ms-plot-height,112px);font-size:10px;justify-content:space-between;align-self:start}
 ${scope} #msHomeChart .ms-home-plot{width:100%;min-width:0;gap:0}
 ${scope} #msHomeChart .ms-home-bar-group{grid-template-rows:var(--ms-plot-height,112px) 22px}
 ${scope} #msHomeChart .ms-home-bars{gap:4px;min-width:0;padding-inline:2px;background:repeating-linear-gradient(to top,transparent 0,transparent calc(25% - 1px),var(--v1-line) calc(25% - 1px),var(--v1-line) 25%);border-bottom:1px solid var(--v1-line)}
 ${scope} #msHomeChart .ms-home-bar{width:34%;max-width:49px;min-width:0;border-radius:5px 5px 0 0;background:#8866d7}
 ${scope} #msHomeChart .ms-home-bar.expense{background:#1ca795}
 ${scope} #msHomeChart .ms-home-bar.is-zero{visibility:hidden}
 ${scope} #msHomeChart .ms-home-day{font-size:10px;line-height:22px}
 ${scope} #msHomeChart .ms-home-chart-legend:not([hidden]){display:grid!important;grid-template-columns:repeat(auto-fit,minmax(min(110px,100%),1fr));gap:8px;border-top:1px solid var(--v1-line);padding-top:9px}
 ${scope} #msHomeChart .ms-home-chart-legend[hidden]{display:none!important}
 ${scope} #msHomeChart .ms-home-legend-item{display:grid;grid-template-columns:8px minmax(0,1fr);gap:4px 6px;align-items:center;min-width:0}
 ${scope} #msHomeChart .ms-home-legend-item i{width:8px;height:8px;border-radius:3px;background:#8866d7}
 ${scope} #msHomeChart .ms-home-legend-item i.expense{background:#1ca795}
 ${scope} #msHomeChart .ms-home-legend-item span{font-size:11px;color:var(--v1-muted);display:block;overflow-wrap:anywhere}
 ${scope} #msHomeChart .ms-home-legend-item strong{grid-column:2;font-size:13px;color:var(--v1-ink);font-variant-numeric:tabular-nums;overflow-wrap:anywhere}
 ${scope} #msHomeChart:not([data-chart-state=data]) .ms-home-chart-body{height:auto!important;display:block!important;min-height:0;padding:0}
 ${scope} #msHomeChart :is(.ms-home-zero-note,.ms-home-chart-empty){display:flex!important;flex-direction:column;align-items:center;justify-content:center;gap:7px;margin:0!important;padding:13px 8px!important;background:var(--v1-soft);border-radius:10px;text-align:center;color:var(--v1-muted);font:600 12px/1.4 system-ui}
 ${scope} #msHomeChart .ms-home-empty-icon{display:grid;place-items:center;width:33px;height:33px;color:var(--v1-purple)}
 ${scope} #msHomeChart .ms-home-empty-icon .v1-icon{width:26px;height:26px}
 ${scope} #msHomeChart .ms-home-zero-note button{position:static!important;inset:auto!important;min-height:44px;padding:5px 13px;border:1px solid var(--v1-line);border-radius:9px;color:var(--v1-purple);background:var(--v1-paper);font:700 12px/1.2 system-ui}
 @media(min-width:800px){${scope} #msHomeChart[data-chart-state=data] .ms-home-chart-body{--ms-plot-height:162px}}
 ${scope}[data-ms-experience=simple] #msHomeLaunch .ms-home-launch-grid{grid-template-columns:repeat(2,minmax(0,1fr))!important}
 ${scope}[data-ms-experience=simple] #msHomeLaunch button:not([data-ms-home-summary]){min-height:48px!important;flex-direction:row!important;gap:9px!important;justify-content:flex-start!important;padding:8px 10px!important;text-align:start!important}
 ${scope}[data-ms-experience=complete] #msHomeLaunch button:not([data-ms-home-summary]){min-height:72px!important}
 ${scope}[data-ms-experience=simple] .page-content .page-view:not(#page-guia-uso) .panel-heading>div>p:not([role]):not([id]){display:none!important}
 ${scope} .page-content [data-catalog-draft-banner]:not(:has(button,a,input,select)) p{display:none!important}
 ${scope} .page-content :is(.ms-catalog-head,.ms-catalog-workspace) .ms-catalog-industry{font-size:11px!important;line-height:1.25!important}

 ${p} :is(.settings-grid,.content-grid){gap:10px!important}
 ${p} :is(.settings-side-card,.business-preview-card){border-radius:0!important;box-shadow:none!important}
 @media(max-width:600px){
  ${content}{padding-inline:12px!important}
  ${p} .page-heading{gap:5px!important}
  ${p} .summary-grid.three-cards,${p} .invoice-summary-grid{grid-template-columns:repeat(3,minmax(0,1fr))!important}
  ${p} .summary-grid:not(.three-cards){grid-template-columns:repeat(2,minmax(0,1fr))!important}
  ${p} .invoice-summary-card{display:block!important;padding:7px 5px!important}
  ${p} .invoice-summary-card span:not(.invoice-summary-icon){font-size:10px!important;line-height:1.2!important}
  ${p} :is(.summary-card,.invoice-summary-card){padding:7px 5px!important}
  ${p} :is(.summary-card h2,.invoice-summary-card strong){font-size:clamp(12px,3.6vw,16px)!important}
  ${home}>.page-heading:has(#dashboardGreeting)>.btn.btn-bakery:not([hidden]){min-height:39px!important;padding:7px 10px!important}
  ${p} :is(.filter-bar,.invoice-toolbar){gap:6px!important}
  ${p} .table-actions{gap:5px!important}
  ${p} .table-actions .icon-action{min-width:36px!important;min-height:36px!important}
  ${p} table:has(#productsTableBody){min-width:0!important;width:100%!important;display:block!important}
  ${p} table:has(#productsTableBody) thead{position:absolute!important;width:1px!important;height:1px!important;overflow:hidden!important;clip-path:inset(50%)!important}
  ${p} #productsTableBody{display:block!important}
  ${p} #productsTableBody tr{display:grid!important;grid-template-columns:minmax(0,1fr) minmax(0,1fr) auto;gap:3px 6px;border-bottom:1px solid var(--v1-line);padding:8px 0!important}
  ${p} #productsTableBody td{min-width:0!important;padding:3px 0!important;border:0!important;white-space:normal!important;overflow-wrap:anywhere!important;font-size:11px!important}
  ${p} #productsTableBody td:first-child{grid-column:1/3;font-size:14px!important;font-weight:700!important}
  ${p} #productsTableBody td:nth-child(2){grid-column:1;grid-row:2}
  ${p} #productsTableBody td:nth-child(3){grid-column:2;grid-row:2;color:var(--v1-purple)!important;font-weight:700!important}
  ${p} #productsTableBody td:nth-child(4){grid-column:1/3;grid-row:3}
  ${p} #productsTableBody td:nth-child(5){grid-column:3;grid-row:1/4;align-self:center}
  ${p} #productsTableBody td:nth-child(5) .table-actions{display:flex!important;flex-direction:column!important}
  ${p} :is([data-kitchen-board],[data-gastro-cashier])>.row.g-2{margin-inline:0!important;gap:0!important}
  ${p} :is([data-kitchen-board],[data-gastro-cashier])>.row.g-2>[class*="col-"]{padding-inline:0!important}
 }

 /* Final workspace visual rhythm: preserve navigation, data, status colors and disclosures.
    The navy header carries identity; violet indicates action; gold is a small accent. */
 ${scope}{--ms-refine-radius:10px;--ms-refine-gap:10px;--ms-refine-control:8px}
 ${scope} #page-dashboard[data-ms-home-view=launch]>#msHomeHero{background:#302952!important;background-image:none!important;border:1px solid #51456f!important;border-inline-start:3px solid #e9c16a!important;border-radius:var(--ms-refine-radius)!important;padding:12px 11px!important}
 ${scope} #msHomeHero .ms-home-hero-icon{border-inline-end-color:#ffffff30}
 ${scope} #msHomeHero h2{font-weight:750!important;line-height:1.2!important}
 ${scope} #msHomeHero p{font-weight:500!important;color:#f1edf9!important}
 ${scope}[data-ms-v1-shell][data-ms-v1-shell] #page-dashboard[data-ms-home-view=launch]>#msHomePrimaryActions:not([hidden]){display:grid!important;grid-template-columns:repeat(2,minmax(0,1fr));gap:7px;order:-59!important;margin:3px 0 6px!important;min-width:0}
 ${scope} #msHomePrimaryActions button{display:flex;align-items:center;justify-content:center;gap:8px;min-width:0;height:auto!important;min-height:48px!important;padding:8px 10px;border:1px solid var(--v1-line);border-radius:10px;background:var(--v1-paper);color:var(--v1-ink);font:700 13px/1.25 system-ui;text-align:center;cursor:pointer}
 ${scope} #msHomePrimaryActions button span{min-width:0;overflow-wrap:anywhere}
 ${scope} #msHomePrimaryActions .v1-icon{flex:none;width:22px;height:22px;color:var(--v1-purple)}
 ${scope} #msHomePrimaryActions button[data-ms-home-primary=true]{grid-column:1/-1;min-height:52px!important;background:#edc576;border-color:#edc576;color:#261d38;font-size:16px;font-weight:800}
 ${scope} #msHomePrimaryActions button[data-ms-home-primary=true] .v1-icon{color:#261d38}
 ${scope} #msHomePrimaryActions button:focus-visible{outline:2px solid var(--v1-purple);outline-offset:2px}
 ${scope} #msHomePrimaryActions button:nth-child(2):last-child{grid-column:1/-1}
 ${scope} #page-dashboard[data-ms-home-view=summary]>#msHomePrimaryActions,${scope} #msHomePrimaryActions[hidden]{display:none!important}
 ${scope}[data-ms-v1-shell][data-ms-v1-shell] #page-dashboard[data-ms-home-view=launch] #msHomeLaunch button:not([data-ms-home-summary]){background:var(--v1-paper)!important;border:1px solid var(--v1-line)!important;color:var(--v1-ink)!important}
 ${scope}[data-ms-v1-shell][data-ms-v1-shell] #page-dashboard[data-ms-home-view=launch] #msHomeLaunch button:not([data-ms-home-summary]) .v1-icon{color:var(--v1-purple)!important}

 ${scope} #page-dashboard[data-ms-home-view=launch]>#msHomeOverview:not([hidden]){border-bottom:0!important;padding:10px 1px!important}
 ${scope} #msHomeOverview .ms-home-metrics{gap:1px!important;background:var(--v1-line);border:1px solid var(--v1-line);border-radius:var(--ms-refine-radius);overflow:hidden}
 ${scope} #msHomeOverview .ms-home-metric{background:var(--v1-paper)!important;border:0!important;min-height:53px!important;padding:8px 10px!important}
 ${scope} #msHomeOverview .ms-home-metric:nth-child(n){border:0!important}
 ${scope} #msHomeOverview .ms-home-metric strong{font-weight:750!important;font-variant-numeric:tabular-nums!important;letter-spacing:-.02em}
 ${scope} #msHomeOverview .ms-home-metric span{font-size:12px!important;line-height:1.3!important}
 ${scope} #msHomeOverview .ms-home-metrics>.ms-home-empty{grid-column:1/-1;background:var(--v1-paper);margin:0!important;padding:7px 10px!important;font-size:12px}
 ${scope} #page-dashboard #msHomeOverview .ms-home-metrics{gap:7px!important;background:transparent!important;border:0!important;overflow:visible}
 ${scope} #page-dashboard #msHomeOverview .ms-home-metrics .ms-home-metric{display:grid!important;grid-template-columns:25px minmax(0,1fr);grid-template-rows:auto auto;align-content:center;align-items:center!important;gap:4px 7px!important;border:1px solid var(--v1-line)!important;border-radius:10px!important;min-height:68px!important;padding:9px 8px!important}
 ${scope} #msHomeOverview .ms-home-metric .v1-icon{grid-row:1/3;grid-column:1;width:23px;height:23px;color:var(--v1-purple);align-self:center}
 ${scope} #msHomeOverview .ms-home-metric>span,${scope} #msHomeOverview .ms-home-metric>strong{grid-column:2}
 ${scope} #msHomeOverview .ms-home-metric>strong{font-size:clamp(16px,4.5vw,24px)!important}
 ${scope} #msHomeOverview .ms-home-empty{border:1px solid var(--v1-line);border-radius:9px;color:var(--v1-muted)}
 @media(max-width:350px){${scope} #page-dashboard #msHomeOverview .ms-home-metrics .ms-home-metric{grid-template-columns:minmax(0,1fr);gap:4px!important}${scope} #msHomeOverview .ms-home-metric .v1-icon{display:none}${scope} #msHomeOverview .ms-home-metric>span,${scope} #msHomeOverview .ms-home-metric>strong{grid-column:1}}

 ${scope} #msHomePeriod{border:1px solid var(--v1-line)!important;background:var(--v1-paper)!important;border-radius:var(--ms-refine-control)!important}
 ${scope} #page-dashboard[data-ms-home-view=launch]>#msHomeChart:not([hidden]){border-radius:var(--ms-refine-radius)!important;gap:8px!important;padding:12px 10px!important}
 ${scope} #msHomeChart :is(.ms-home-zero-note,.ms-home-chart-empty){background:var(--v1-bg);border:1px solid var(--v1-line);border-radius:var(--ms-refine-control)}
 ${scope} #msHomeChart .ms-home-bar{background:#8866d7;border-radius:3px 3px 0 0}
 ${scope} #msHomeChart .ms-home-bar.expense{background:#168b79}
 ${scope} #msHomeChart .ms-home-legend-item i.expense{background:#168b79}
 ${scope} #msHomeChart .ms-home-period-label{background:var(--v1-bg);border:1px solid var(--v1-line)}
 ${scope} #msHomeChart .ms-home-chart-legend:not([hidden]){gap:7px;padding-top:8px}
 ${scope} #msHomeLaunch button:not([data-ms-home-summary]){border-radius:var(--ms-refine-radius)!important;box-shadow:none!important}
 ${scope} #msHomeLaunch button:not([data-ms-home-summary]):focus-visible,${scope} #msHomeOverview button:focus-visible{outline:2px solid var(--v1-purple)!important;outline-offset:-2px}
 ${scope} #msClientHomeActivity .ms-home-activity-row{padding-block:9px!important}
 ${scope} .page-content :is(.page-view:not(#page-dashboard):not(#page-account),#licensedModuleContent,#erpContent) .page-heading,${scope} #licensedModulePanel .licensed-module-panel-heading{background:#302952!important;border-inline-start:3px solid #e9c16a!important;border-radius:var(--ms-refine-radius)!important;box-shadow:none!important}

 ${scope} .page-content #page-productos.page-view .page-heading .ms-experience-details:not(.ms-experience-expanded)>summary{color:#f6f0ff!important;-webkit-text-fill-color:#f6f0ff!important;background:#403666!important;border:1px solid #786a99!important;border-radius:var(--ms-refine-control)!important;padding:8px 12px!important;min-height:44px!important;line-height:1.3!important;font-weight:650!important}
 ${scope} .page-content #page-productos.page-view .page-heading .ms-experience-details:not(.ms-experience-expanded)>summary:focus-visible{outline:2px solid #e9c16a!important;outline-offset:2px}
 /* Mobile final pass: keep heading actions intrinsic instead of inheriting legacy vertical flex sizing. */
 @media(max-width:600px){
  ${scope}[data-ms-v1-shell][data-ms-v1-shell] .page-content #page-productos#page-productos.active>.page-heading{display:grid!important;grid-template-columns:minmax(0,1fr)!important;grid-auto-rows:auto!important;align-content:start!important;align-items:start!important;justify-content:stretch!important;height:auto!important;min-height:0!important;gap:8px!important}
  ${scope}[data-ms-v1-shell][data-ms-v1-shell] .page-content #page-productos#page-productos.active>.page-heading>div{width:100%!important;min-width:0!important;min-height:0!important;height:auto!important;flex:none!important;margin:0!important;align-self:start!important}
  ${scope}[data-ms-v1-shell][data-ms-v1-shell] .page-content #page-productos#page-productos.active>.page-heading>.heading-actions{display:grid!important;grid-template-columns:minmax(0,1fr)!important;grid-auto-rows:auto!important;gap:6px!important;align-content:start!important}
  ${scope}[data-ms-v1-shell][data-ms-v1-shell] .page-content #page-productos#page-productos.active>.page-heading>.heading-actions>.ms-experience-details{width:100%!important;height:auto!important;min-height:0!important;flex:none!important;margin:0!important}
  ${scope}[data-ms-v1-shell][data-ms-v1-shell] .page-content #page-productos#page-productos.active>.page-heading>.heading-actions>.ms-experience-details>summary{height:auto!important;flex:none!important}
 }
 /* The licensed workspace already has a title. Keep the optional request as a neutral action, not a second branded heading. */
 ${scope}[data-ms-v1-shell][data-ms-v1-shell] .page-content #licensedModuleContent#licensedModuleContent>.page-heading:has(#erpRequestModuleButton:not([hidden])){display:flex!important;flex-flow:row wrap!important;align-items:center!important;align-content:start!important;justify-content:flex-start!important;gap:6px!important;background:transparent!important;border:0!important;border-radius:0!important;padding:0!important;margin:0 0 8px!important;height:auto!important;min-height:0!important}
 ${scope}[data-ms-v1-shell][data-ms-v1-shell] .page-content #licensedModuleContent#licensedModuleContent>.page-heading:has(#erpRequestModuleButton:not([hidden]))>div:nth-child(2){flex:none!important;min-width:0!important;min-height:0!important;height:auto!important;margin:0!important}
 ${scope}[data-ms-v1-shell][data-ms-v1-shell] .page-content #licensedModuleContent #erpRequestModuleButton:not([hidden]){min-height:44px!important;max-width:100%;white-space:normal!important;background:var(--v1-paper)!important;color:var(--v1-purple)!important;border:1px solid var(--v1-line)!important}
 ${p} :is(.panel-heading,.table-heading,.section-heading) :is(h2,h3),${p} :is(.panel,.settings-card)>h3{font-size:clamp(15px,3.8vw,18px)!important;font-weight:700!important;line-height:1.3!important;letter-spacing:-.012em}
 ${p} :is(.btn,.icon-action):not(.rounded-circle){border-radius:var(--ms-refine-control)!important}
 ${p} :is(.form-control,.form-select,.filter-select,.search-field){border-radius:var(--ms-refine-control)!important;box-shadow:none!important}
 ${p} :is(.form-label,.date-field>span){font-weight:650!important;line-height:1.3}
 ${p} :is(.filter-bar,.invoice-toolbar){row-gap:7px!important;column-gap:8px!important;padding-block:8px!important}
 ${p} :is(.ms-experience-details,.ms-flat-disclosure,.ms-sale-options)>summary{border-radius:var(--ms-refine-control)!important;font-weight:650!important}
 ${p} :is(.summary-card h2,.invoice-summary-card strong,.ms-inventory-summary strong,.ms-history-total,.ms-stock-value,[data-sale-total],.ms-pos-grand-total){font-variant-numeric:tabular-nums;letter-spacing:-.015em}
 ${p} :is(.ms-order-history-row,.ms-kitchen-order,.ms-cashier-card,[data-dispatch-order]){border-bottom:1px solid var(--v1-line)!important;box-shadow:none!important}
 ${p} :is(.ms-history-detail,.ms-cashier-total,.ms-pos-grand-total){border-radius:var(--ms-refine-control)!important}
 ${p} :is(.ms-catalog-tab,.settings-tab,.invoice-tab){border-radius:var(--ms-refine-control)!important;box-shadow:none!important}
 ${p} :is(.ms-pos-product,.ms-sale-line){text-align:start;box-shadow:none!important}
 ${p} :is(.ms-pos-product-name,.ms-sale-product-name){font-weight:700!important;line-height:1.3!important}
 ${p} .ms-pos-product-bottom strong{font-weight:750!important;font-variant-numeric:tabular-nums}
 ${p} :is(.ms-sale-items-heading,.ms-pos-review-heading){border-bottom:1px solid var(--v1-line);padding-bottom:7px}
 ${p} :is(.ms-pos-payment,.ms-sale-payment){border-radius:var(--ms-refine-radius)!important;box-shadow:none!important}
 ${p} :is(.ms-sale-submit,.ms-pos-main-action){min-height:46px!important;font-weight:750!important;border-radius:var(--ms-refine-control)!important}
 ${p} :is(.ms-inventory-item,.ms-order-history-row)>div:first-child{min-width:0}
 ${p} :is(.empty-state,.ms-history-detail){box-shadow:none!important}
 ${p} .empty-state{padding:18px 12px!important;min-height:0!important}
 ${p} .empty-state strong{font-size:14px!important}
 ${p} .empty-state span{font-size:12px!important;line-height:1.4}
 /* Consistent section framing in native non-sales pages; the ERP and licensed Sales workspaces are deliberately excluded. */
 ${scope} .page-content :is(#page-movimientos,#page-notas,#page-productos,#page-empleados,#page-configuracion,#page-notificaciones,#page-info,#page-dispositivos,#page-guia-uso,#page-contacto-soporte,#page-fidelidad).active>.page-heading{border:1px solid #51456f!important;border-inline-start:3px solid #e9c16a!important;gap:10px!important}
 ${scope} .page-content :is(#page-movimientos,#page-notas,#page-productos,#page-empleados,#page-configuracion,#page-notificaciones,#page-info,#page-dispositivos,#page-guia-uso,#page-contacto-soporte,#page-fidelidad).active .panel-heading{gap:8px!important;align-items:center}
 ${scope} .page-content :is(#page-movimientos,#page-notas,#page-productos,#page-empleados,#page-configuracion,#page-notificaciones,#page-info,#page-dispositivos,#page-guia-uso,#page-contacto-soporte,#page-fidelidad).active .panel-heading>div:first-child{min-width:0;overflow-wrap:anywhere}
 ${scope} .page-content :is(#page-movimientos,#page-notas,#page-productos,#page-empleados,#page-configuracion,#page-notificaciones,#page-info,#page-dispositivos,#page-guia-uso,#page-contacto-soporte,#page-fidelidad).active .panel-heading :is(.btn,.icon-action){min-height:44px!important}
 ${scope}[data-ms-experience=complete] #msHomeOverview .ms-home-metric{min-height:60px!important}
 ${scope}[data-ms-experience=simple] #msHomeOverview .ms-home-metric{min-height:49px!important;padding:7px 9px!important}
 ${scope}[data-ms-experience=simple] #msHomeLaunch button:not([data-ms-home-summary]){min-height:48px!important}
 @media(min-width:1000px){
  ${scope}[data-ms-experience=complete] #msHomeOverview .ms-home-metrics{grid-template-columns:repeat(3,minmax(0,1fr))}
 }
 @media(max-width:600px){
  ${scope} #msHomeHero .ms-home-hero-meta{font-size:11px}
  ${p} :is(.filter-bar,.invoice-toolbar) :is(.form-select,button){min-height:44px!important}
  ${p} :is(.filter-bar,.invoice-toolbar) :is(.form-select,input[type=search]){font-size:16px!important}
  ${p} .ms-history-detail{padding:9px!important}
 }
 /* Order cashier: responsive, independent visual sections. Existing form and payment handlers remain untouched. */
 ${cashier}{--cashier-paper:var(--v1-paper,var(--bs-body-bg,#fff));--cashier-soft:var(--v1-soft,var(--bs-tertiary-bg,#f1edf8));--cashier-ink:var(--v1-ink,var(--bs-body-color,#24243b));--cashier-muted:var(--v1-muted,var(--bs-secondary-color,#5f6175));--cashier-line:var(--v1-line,var(--bs-border-color,#ddd9e8));--cashier-accent:var(--v1-purple,#5942af);display:grid!important;grid-template-columns:minmax(0,1fr)!important;gap:13px!important;min-width:0!important;padding:8px 0 16px!important;color:var(--cashier-ink);border-bottom:1px solid var(--cashier-line)!important}
 ${cashier} [hidden]{display:none!important}
 ${cashier} :is(section,nav,header,div,article){min-width:0;max-width:100%;box-sizing:border-box}
 ${cashier} [data-cashier-pos-slot]:empty{display:none!important}
 ${cashier} [data-cashier-pos-slot]>.ms-pos-panel{margin:0!important;padding:0!important;border:0!important}
 ${cashier} .ms-cashier-toolbar{display:grid!important;grid-template-columns:repeat(auto-fit,minmax(min(100%,122px),1fr));gap:8px!important;margin:0!important;padding:0!important}
 ${cashier} .ms-cashier-toolbar .btn{display:flex!important;align-items:center;justify-content:center;gap:6px;min-height:44px!important;min-width:0!important;width:100%!important;padding:7px 8px!important;white-space:normal!important;line-height:1.25;font-size:13px!important;font-weight:650!important;margin:0!important;overflow-wrap:anywhere}
 ${cashier} .ms-cashier-toolbar .btn[aria-pressed=true]{background:var(--cashier-soft)!important;border-color:var(--cashier-accent)!important;color:var(--cashier-ink)!important}
 ${cashier} .ms-cashier-metrics{display:grid!important;grid-template-columns:repeat(2,minmax(0,1fr));gap:9px;padding:0!important;margin:0!important;border:0!important}
 ${cashier} .ms-cashier-metric{display:grid;grid-template-columns:25px minmax(0,1fr);align-items:center;gap:9px;border:1px solid var(--cashier-line)!important;background:var(--cashier-paper)!important;padding:10px 9px!important;min-width:0;border-radius:12px!important}
 ${cashier} .ms-cashier-metric i{font-size:21px;color:var(--cashier-accent);line-height:1}
 ${cashier} .ms-cashier-metric span,${cashier} .ms-cashier-metric strong{display:block;overflow-wrap:anywhere;line-height:1.25}
 ${cashier} .ms-cashier-metric span{font-size:12px;font-weight:600;color:var(--cashier-muted)}
 ${cashier} .ms-cashier-metric strong{font-size:clamp(20px,5vw,27px);font-weight:750;font-variant-numeric:tabular-nums;margin-top:3px;color:var(--cashier-ink)}
 ${cashier} .ms-cashier-orders{display:grid;grid-template-columns:minmax(0,1fr);gap:10px;border:0!important;margin:0!important;padding:0!important}
 ${cashier} .ms-cashier-list-head{display:flex!important;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap}
 ${cashier} .ms-cashier-list-head h3{font-size:18px!important;line-height:1.25!important;font-weight:750!important;margin:0!important;color:var(--cashier-ink)!important}
 ${cashier} .ms-cashier-list-head .btn{display:inline-flex;align-items:center;gap:7px;border-radius:8px!important;min-height:44px!important;padding:7px 11px!important;white-space:normal!important;margin:0!important;font-weight:650;font-size:13px!important}
 ${cashier} .ms-cashier-filters{display:grid!important;grid-template-columns:repeat(auto-fit,minmax(min(100%,120px),1fr));gap:8px!important;margin:0!important;padding:0!important}
 ${cashier} .ms-cashier-filter{display:flex!important;align-items:center;justify-content:space-between;gap:6px;min-width:0!important;min-height:48px!important;border:1px solid var(--cashier-line)!important;border-inline-start:3px solid #8a6cdb!important;border-radius:9px!important;background:var(--cashier-paper)!important;color:var(--cashier-ink)!important;text-align:start;padding:8px 9px!important;white-space:normal!important;font-size:12px!important;line-height:1.2;font-weight:650}
 ${cashier} .ms-cashier-filter span{min-width:0;overflow-wrap:anywhere}
 ${cashier} .ms-cashier-filter strong{font-size:19px;line-height:1.2;font-variant-numeric:tabular-nums}
 ${cashier} .ms-cashier-filter[data-cashier-filter=confirmed]{border-inline-start-color:#8c91ab!important}
 ${cashier} .ms-cashier-filter[data-cashier-filter=preparing]{border-inline-start-color:#c58a26!important}
 ${cashier} .ms-cashier-filter[data-cashier-filter=ready]{border-inline-start-color:#21836d!important}
 ${cashier} [data-cashier-filter][aria-pressed=true]{border-color:#5942af!important;background:#5942af!important;color:#fff!important}
 ${cashier} [data-cashier-filter]:focus-visible,${cashier} summary:focus-visible{outline:2px solid var(--cashier-accent);outline-offset:3px}
 ${cashier} .ms-cashier-list{display:grid!important;grid-template-columns:repeat(auto-fit,minmax(min(100%,340px),1fr))!important;align-items:start;gap:12px!important;min-width:0}
 ${cashier} .ms-cashier-card{display:flex!important;flex-direction:column;gap:11px!important;padding:13px!important;margin:0!important;min-width:0!important;height:auto!important;border:1px solid var(--cashier-line)!important;border-radius:13px!important;background:var(--cashier-paper)!important;color:var(--cashier-ink)!important;box-shadow:none!important;overflow-wrap:anywhere}
 ${cashier} .ms-cashier-card-head{display:flex!important;align-items:flex-start;justify-content:space-between;flex-wrap:wrap;gap:7px 10px;padding:0!important;margin:0!important}
 ${cashier} .ms-cashier-card-head>div{flex:1 1 120px;min-width:0}
 ${cashier} .ms-cashier-card-head strong{display:block;font-size:17px!important;line-height:1.25;font-weight:750;color:var(--cashier-accent)!important;overflow-wrap:anywhere}
 ${cashier} .ms-cashier-card-head small{display:block;color:var(--cashier-muted);margin-top:3px;font-size:12px}
 ${cashier} .ms-cashier-card-head .badge{font-size:11px!important;line-height:1.3;white-space:normal!important;flex:0 1 auto;max-width:100%;padding:5px 8px}
 ${cashier} .ms-cashier-customer{display:flex!important;align-items:baseline;justify-content:space-between;gap:5px 10px;flex-wrap:wrap;line-height:1.35}
 ${cashier} .ms-cashier-customer strong{font-size:14px;color:var(--cashier-ink);overflow-wrap:anywhere}
 ${cashier} .ms-cashier-customer span{font-size:12px;color:var(--cashier-muted);overflow-wrap:anywhere}
 ${cashier} .ms-cashier-total{display:flex!important;justify-content:space-between;align-items:center;gap:6px 12px;flex-wrap:wrap;padding:10px 12px!important;min-width:0;margin:0!important;border:none!important;background:var(--cashier-soft)!important;color:var(--cashier-ink)!important;border-radius:9px!important;font-size:14px!important;line-height:1.25;font-variant-numeric:tabular-nums}
 ${cashier} .ms-cashier-total strong{font-size:clamp(18px,4.5vw,23px)!important;font-weight:800;overflow-wrap:anywhere;text-align:end;margin-inline-start:auto}
 ${cashier} .ms-cashier-payment-meta{display:flex!important;align-items:baseline;justify-content:space-between;flex-wrap:wrap;gap:4px 8px;font-size:12px;line-height:1.4;color:var(--cashier-muted)}
 ${cashier} .ms-cashier-detail{border:1px solid var(--cashier-line)!important;background:var(--cashier-paper)!important;border-radius:9px!important;margin:0!important;padding:0!important;min-width:0}
 ${cashier} .ms-cashier-detail>summary{display:flex!important;align-items:center;gap:8px;min-height:44px!important;list-style:none;cursor:pointer;padding:8px 10px!important;margin:0!important;line-height:1.25;font-size:13px;font-weight:700;color:var(--cashier-ink)!important;white-space:normal!important}
 ${cashier} .ms-cashier-detail>summary::-webkit-details-marker{display:none}
 ${cashier} .ms-cashier-detail>summary:after{content:none!important;display:none!important}
 ${cashier} .ms-cashier-detail>summary>span:first-child{flex:1;min-width:0;overflow-wrap:anywhere}
 ${cashier} .ms-cashier-detail-count{font-variant-numeric:tabular-nums;background:var(--cashier-soft);padding:3px 8px;border-radius:999px}
 ${cashier} .ms-cashier-detail[open]>summary>i{transform:rotate(180deg)}
 ${cashier} .ms-cashier-detail-body{display:grid;gap:9px;padding:9px 10px!important;border-top:1px solid var(--cashier-line);min-width:0}
 ${cashier} .ms-cashier-items{list-style:none;padding:0;margin:0;min-width:0}
 ${cashier} .ms-cashier-items>li{display:grid!important;grid-template-columns:minmax(0,1fr) minmax(0,max-content);align-items:start;gap:6px 10px;padding:7px 0!important;border-bottom:1px solid var(--cashier-line);line-height:1.35;font-size:13px}
 ${cashier} .ms-cashier-items>li>span{white-space:pre-line;overflow-wrap:anywhere;min-width:0}
 ${cashier} .ms-cashier-items>li>strong{font-size:13px;max-width:100%;overflow-wrap:anywhere;text-align:end;font-variant-numeric:tabular-nums;white-space:normal!important}
 ${cashier} .ms-cashier-cost{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,max-content);gap:5px 8px;color:var(--cashier-muted);font-size:12px;font-variant-numeric:tabular-nums}
 ${cashier} .ms-cashier-cost>strong{color:var(--cashier-ink);text-align:end;overflow-wrap:anywhere}
 ${cashier} .ms-cashier-address,${cashier} .ms-cashier-kitchen-state{margin:0!important;font-size:12px;line-height:1.4;white-space:pre-line;overflow-wrap:anywhere;color:var(--cashier-muted)}
 ${cashier} .ms-cashier-bar{padding:8px;border-radius:7px;background:var(--cashier-soft);font-size:12px}
 ${cashier} .ms-cashier-bar ul{padding-inline-start:16px;margin:4px 0 0}
 ${cashier} .ms-cashier-phone{font-size:12px;line-height:1.4}
 ${cashier} .ms-cashier-phone summary{cursor:pointer;min-height:30px;display:flex;align-items:center;color:var(--cashier-accent);white-space:normal}
 ${cashier} .ms-cashier-payments{min-width:0;display:grid;gap:8px;border:0!important;margin:0!important;padding:0!important}
 ${cashier} [data-order-payment-box]{display:grid!important;gap:9px!important;background:var(--cashier-paper)!important;border:1px solid var(--cashier-line)!important;border-radius:9px!important;margin:0!important;padding:10px!important;min-width:0}
 ${cashier} [data-order-payment-box] label{display:block!important;width:100%!important;margin:0!important;font-size:13px!important}
 ${cashier} [data-order-payment-box] select{min-height:44px!important;width:100%!important;min-width:0;font-size:16px!important;margin-top:5px}
 ${cashier} [data-order-proof-panel]{display:grid;gap:5px}
 ${cashier} [data-order-payment-box] small{font-size:12px;line-height:1.4;color:var(--cashier-muted)!important}
 ${cashier} [data-order-payment-box] small:empty{display:none!important}
 ${cashier} .ms-cashier-actions{display:grid!important;grid-template-columns:minmax(0,1fr);gap:8px!important;padding:0!important;margin:0!important}
 ${cashier} .ms-cashier-card .btn{min-height:44px!important;min-width:0!important;max-width:100%!important;width:100%!important;white-space:normal!important;overflow-wrap:anywhere;line-height:1.3;font-size:13px!important;font-weight:650!important;padding:8px 10px!important;margin:0!important;border-radius:8px!important}
 ${cashier} .ms-cashier-card [data-catalog-collect]{background:#16745e!important;border-color:#16745e!important;color:#fff!important;font-weight:750!important}
 ${cashier} .ms-cashier-card [data-catalog-collect]:disabled{opacity:.55!important}
 ${cashier} .ms-cashier-empty{background:var(--cashier-soft);border-radius:9px;padding:15px!important;font-size:13px;color:var(--cashier-muted);text-align:center;margin:0!important}
 ${cashier} .ms-cashier-notice{font-size:12px;line-height:1.4;color:var(--cashier-muted);margin:0!important}
 ${cashier} .ms-cashier-notice:empty{display:none!important}
 ${cashier} [data-cashier-card][hidden],${cashier} [data-cashier-empty][hidden],${cashier} [data-cashier-filter-empty][hidden]{display:none!important}
 ${p} [data-gastro-cashier]~:is([data-gastro-board],[data-ms-room],.ms-history-panel){padding:13px 10px!important;border:1px solid var(--v1-line)!important;border-radius:11px!important;margin:12px 0!important;background:var(--v1-paper)!important}
 ${p} [data-gastro-cashier]~[data-ms-room] form[data-erp-form=room_booking]{display:flex!important;gap:8px!important;padding:10px!important;border:1px solid var(--v1-line)!important;border-radius:9px!important}
 ${p} [data-gastro-cashier]~[data-ms-room] form[data-erp-form=room_booking]>div{flex-basis:100%;overflow-wrap:anywhere;min-width:0}
 ${p} [data-gastro-cashier]~[data-ms-room] form[data-erp-form=room_booking] button{flex:1 1 110px;min-height:44px!important;white-space:normal!important}
 ${p} [data-gastro-cashier]~[data-ms-room] [data-ms-room-tables]{gap:9px!important}
 @media(max-width:350px){${cashier} .ms-cashier-metric{grid-template-columns:1fr;gap:4px}${cashier} .ms-cashier-metric i{display:none}${cashier} .ms-cashier-filters{grid-template-columns:repeat(2,minmax(0,1fr))}${cashier} .ms-cashier-items>li{grid-template-columns:minmax(0,1fr)}${cashier} .ms-cashier-items>li>strong{text-align:start}}
 @media(prefers-reduced-motion:reduce){
  ${p} :is(.btn,.icon-action,.ms-pos-product,.ms-carta-card),${scope} #msHomeLaunch button{transition:none!important}
 }
 `;
 document.head.append(css);
 const wrappers=new Map();
 const translations={es:['Agregar producto','Cómo funciona'],en:['Add product','How it works'],pt:['Adicionar produto','Como funciona']};
 function enabled(){const u=window.PanaderiaAuth?.user;return !!(u&&!u.isPlatformAdmin&&!u.is_platform_admin&&document.body.matches('[data-ms-client-session][data-ms-v1-shell]:not(.platform-admin):not(.auth-locked):not(.admin-support-mode)'));}
 function unwrap(){for(const [el,wrap] of wrappers){if(el.parentNode===wrap)wrap.replaceWith(el);else wrap.remove();}wrappers.clear();}
 function fold(el,kind){
  if(!el)return;
  let wrap=wrappers.get(el);
  if(!wrap||el.parentNode!==wrap){wrap?.remove();wrap=document.createElement('details');wrap.className='ms-flat-disclosure';wrap.dataset.msFlatDisclosure=String(kind);const summary=document.createElement('summary');wrap.append(summary);el.before(wrap);wrap.append(el);wrappers.set(el,wrap);}
  const lang=(document.documentElement.lang||'es').split('-')[0],label=(translations[lang]||translations.es)[kind];
  if(wrap.firstElementChild.textContent!==label)wrap.firstElementChild.textContent=label;
  return wrap;
 }
 function syncCompactRecords(){
  for(const [id,kind] of [['movementsTableBody','movements'],['employeesTableBody','employees'],['employeePaymentsTableBody','employee-payments'],['invoicesTableBody','invoices']]){
   const table=document.getElementById(id)?.closest('table');
   if(table&&table.dataset.msRecords!==kind)table.dataset.msRecords=kind;
  }
  for(const table of document.querySelectorAll('.page-content table[data-ms-records]')){
   const headers=Array.from(table.tHead?.rows[0]?.cells||[],cell=>cell.textContent.trim());
   for(const row of Array.from(table.tBodies).flatMap(body=>Array.from(body.rows))){
    Array.from(row.cells).forEach((cell,index)=>{
     const label=cell.colSpan===1?(headers[index]||''):'';
     if(cell.dataset.msLabel!==label)cell.dataset.msLabel=label;
    });
   }
  }
 }
 function syncOfflineNotice(){
  let notice=document.getElementById('msClientOfflineNotice');
  const show=enabled()&&navigator.onLine===false;
  if(!show){if(notice&&!notice.hidden)notice.hidden=true;return;}
  const area=document.querySelector('.page-content');if(!area)return;
  if(!notice){notice=document.createElement('aside');notice.id='msClientOfflineNotice';notice.setAttribute('role','status');notice.setAttribute('aria-live','polite');area.prepend(notice);}
  const texts={es:'Sin conexión. Conservá los formularios abiertos. Solo las operaciones compatibles pueden quedar pendientes de sincronizar.',en:'Offline. Keep forms open. Only supported operations can be queued for synchronization.',pt:'Sem conexão. Mantenha os formulários abertos. Apenas operações compatíveis podem ficar pendentes de sincronização.'};
  const lang=(document.documentElement.lang||'es').split('-')[0],text=texts[lang]||texts.es;
  if(notice.textContent!==text)notice.textContent=text;
  if(notice.hidden)notice.hidden=false;
 }
 function sync(){
  syncOfflineNotice();
  if(!enabled()){unwrap();return;}
  syncCompactRecords();
  for(const tip of document.querySelectorAll('.page-content .page-view:not(#page-guia-uso)>.ms-easy-help'))tip.remove();
  const guide=document.getElementById('page-guia-uso');
  if(guide&&!guide.querySelector('#msGuideDashboardPeriods')){
   const help=document.createElement('article');help.id='msGuideDashboardPeriods';help.className='panel settings-card mb-3';
   const heading=document.createElement('h3');heading.textContent='Inicio y versiones de interfaz';
   const list=document.createElement('ul');for(const copy of ['Elegí Hoy, Últimos 7 días o Este mes. El gráfico usa el mismo período que los indicadores.','Ventas y gastos corresponde a la operación por sucursal. Movimientos generales muestra los ingresos y gastos registrados en el libro general, sin sumarlos dos veces.','Versión 1: completa. Versión 2: intermedia. Versión 3: esencial. Todas conservan las herramientas autorizadas en el menú.','En Pedidos, tocá Nuevo pedido para elegir productos, tipo de entrega y confirmar. En Disponibilidad, usá el interruptor para controlar la oferta manualmente.']){const li=document.createElement('li');li.textContent=copy;list.append(li);}help.append(heading,list);guide.append(help);
  }
  if(guide&&!guide.querySelector('#msGuideDailyOperations')){
   const help=document.createElement('article');help.id='msGuideDailyOperations';help.className='panel settings-card mb-3';
   const heading=document.createElement('h3');heading.textContent='Ventas, pedidos y catálogo';help.append(heading);
   const topics=[
    ['Caja y ventas',['Abrí la caja si tu negocio trabaja con sesiones de caja. En Nueva venta, buscá el producto, agregalo y ajustá la cantidad con + o −.','Dejá Consumidor final si no necesitás identificar al cliente; podés agregar su nombre cuando corresponda. Verificá el total y el método de pago antes de registrar.','Consultá el historial para confirmar que la venta se registró. Si hubo un error de conexión, revisá el historial antes de volver a cobrar.']],
    ['Pedidos y cocina',['En Nuevo pedido, elegí En el local, Retiro o Delivery según las opciones disponibles. Agregá productos y revisá el total.','Si un producto requiere preparación, el pedido pasa a Cocina. Si ninguno la requiere, confirmá el pedido sin enviarlo a preparar.','Para revertir un pedido cobrado individualmente, necesitás los permisos correspondientes. Indicá el motivo, verificá la devolución al cliente y elegí si los productos vuelven al stock. Una transferencia se devuelve por separado; MATTSYSTEM no mueve dinero.']],
    ['Catálogo online y pizzas',['En Mi catálogo online, configurá los productos, las fotos, los horarios y las modalidades de entrega. Revisá la vista pública antes de compartir el enlace.','El cliente toca el producto para abrir su detalle, elegir las opciones disponibles y agregarlo al carrito. Si una pizza tiene extras configurados, puede seleccionarlos junto con tamaño, sabores y borde.','El carrito conserva temporalmente los productos en el dispositivo. Los datos de contacto y entrega se completan antes de confirmar el pedido.']],
    ['Escáner e impresión térmica',['Estos complementos deben estar habilitados para tu negocio. En Disponibilidad, guardá el código de barras del producto. En Caja o Pedidos podés usar el lector, la cámara o buscar el producto manualmente.','En Dispositivos podés comprobar el lector y configurar la impresión térmica si tenés permiso. Revisá la vista previa del ticket y seleccioná la impresora física y el papel en el diálogo de impresión.']]
   ];
   for(const [title,steps] of topics){
    const detail=document.createElement('details');detail.className='border rounded-3 p-2 mb-2';
    const summary=document.createElement('summary');summary.textContent=title;summary.style.cursor='pointer';summary.style.fontWeight='650';summary.style.minHeight='28px';const list=document.createElement('ol');list.className='mt-2 mb-1';
    for(const step of steps){const li=document.createElement('li');li.textContent=step;list.append(li);}
    detail.append(summary,list);help.append(detail);
   }
   guide.append(help);
  }
  const form=document.getElementById('productForm');const panel=form?.closest('.panel');
  if(!panel||!panel.closest('#page-productos,#licensedModuleContent'))return;
  for(const [el,wrap] of wrappers){if(!el.isConnected||!wrap.isConnected){wrappers.delete(el);wrap.remove();}}
 const other=panel.closest('.row')?.querySelector('.availability-help-list')?.closest('.panel');
  fold(panel,0);fold(other,1);
 }
 let queued=false;
 function schedule(){if(!queued){queued=true;requestAnimationFrame(()=>{queued=false;sync();});}}
 // Open the original form before its existing edit listener scrolls to it.
 document.addEventListener('click',event=>{if(!enabled()||!event.target.closest('[data-edit-product]'))return;const panel=document.getElementById('productForm')?.closest('.panel');const detail=fold(panel,0);if(detail)detail.open=true;},true);
 for(const ev of ['panaderia:authenticated','panaderia:logout','panaderia:pagenavigate','pageshow','mattsystem:localized','online','offline'])window.addEventListener(ev,schedule);
 new MutationObserver(schedule).observe(document.body,{childList:true,subtree:true});
 new MutationObserver(schedule).observe(document.body,{attributes:true,attributeFilter:['data-ms-v1-shell','data-ms-client-session','class']});
 new MutationObserver(schedule).observe(document.documentElement,{attributes:true,attributeFilter:['lang']});
 schedule();
})();

// Business settings: presentation and tab accessibility only. Existing forms, permissions and save handlers remain intact.
(function(){
 'use strict';
 const page=document.getElementById('page-configuracion');
 const account=document.getElementById('msAccountSettingsBody');
 if(!page&&!account)return;
 if(document.getElementById('ms-settings-workspace'))return;
 const S='#page-configuracion#page-configuracion.ms-settings-workspace';
 const A='#accountMenuPanel #msAccountSettingsBody';
 const css=document.createElement('style');css.id='ms-settings-workspace';
 css.textContent=`
 ${S},${A}{
  --settings-surface:var(--ms-ui-surface,var(--v1-paper,#fff));
  --settings-ink:var(--ms-ui-ink,var(--v1-ink,#19283e));
  --settings-muted:var(--ms-ui-muted,var(--v1-muted,#59677a));
  --settings-line:var(--ms-ui-border,var(--v1-line,#dce3ed));
  --settings-accent:var(--ms-ui-accent,var(--v1-purple,#6946ac));
  --settings-soft:var(--ms-ui-accent-soft,var(--v1-soft,#eee9f8));
 }
 ${S}{container-type:inline-size;min-width:0}
 ${S}.active:not([hidden]){gap:12px!important}
 ${S}>.page-heading{margin-bottom:0!important}
 ${S}>.settings-tabs{display:grid!important;grid-template-columns:repeat(2,minmax(0,1fr))!important;gap:6px!important;padding:6px!important;margin:0!important;overflow:visible!important;width:100%;border:1px solid var(--settings-line)!important;border-radius:12px!important;background:var(--settings-surface)!important;box-shadow:none!important}
 ${S} .settings-tab{justify-content:flex-start!important;min-width:0!important;max-width:100%!important;min-height:46px!important;padding:8px 9px!important;gap:7px!important;font-size:13px!important;line-height:1.25!important;white-space:normal!important;overflow-wrap:anywhere;border:1px solid transparent!important;border-radius:8px!important;background:transparent!important;color:var(--settings-ink)!important;box-shadow:none!important;text-align:left!important}
 ${S} .settings-tab>i{flex:0 0 auto;font-size:17px;line-height:1}
 ${S} .settings-tab.active{border-color:var(--settings-accent)!important;background:var(--settings-soft)!important;color:var(--settings-ink)!important;font-weight:750}
 ${S} .settings-tab.active>i{color:var(--settings-accent)!important}
 ${S} .settings-tab:hover:not(.active){background:var(--settings-soft)!important}
 ${S} :is(.settings-tab,button,select,input):focus-visible{outline:2px solid var(--settings-accent)!important;outline-offset:2px}
 ${S}>.settings-panel{margin-top:0!important;min-width:0;width:100%;animation:none!important}
 ${S}>.settings-panel:not(.active),${S} [hidden][hidden],${A} [hidden][hidden]{display:none!important}
 ${S} .settings-grid,${S} #settings-preferences.active:not([hidden]){display:grid!important;grid-template-columns:minmax(0,1fr)!important;gap:12px!important;align-items:start}
 ${S} :is(.settings-card,.settings-side-card){min-width:0!important;max-width:none!important;margin:0!important;padding:14px!important;border:1px solid var(--settings-line)!important;border-radius:12px!important;background:var(--settings-surface)!important;background-image:none!important;color:var(--settings-ink)!important;box-shadow:none!important}
 ${S} .panel-heading{display:flex!important;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px!important;margin:0 0 13px!important}
 ${S} .panel-heading>div{flex:1 1 130px;min-width:0}
 ${S} :is(.panel-heading h3,#msAutomationSettings>h3){font-size:16px!important;font-weight:750!important;line-height:1.3!important;color:var(--settings-ink)!important;margin:0 0 3px!important;overflow-wrap:anywhere}
 ${S} :is(.panel-heading p,.business-logo-row p,.preference-row p,.text-muted){font-size:12px!important;line-height:1.45!important;color:var(--settings-muted)!important}
 ${S} .panel-heading p{margin:0!important}
 ${S} .panel-heading-icon{width:36px;height:36px;flex:0 0 36px;border-radius:9px;background:var(--settings-soft)!important;color:var(--settings-accent)!important}
 ${S} #businessForm>.row{display:grid!important;grid-template-columns:minmax(0,1fr);gap:12px!important;margin:0!important}
 ${S} #businessForm>.row>div{width:auto!important;max-width:100%!important;min-width:0;padding:0!important;margin:0!important}
 ${S} .settings-form .form-label,${S} #msAutomationSettings .form-label{display:block;font-size:13px!important;line-height:1.3!important;font-weight:650!important;color:var(--settings-ink)!important;margin:0 0 5px!important}
 ${S} :is(.form-control,.form-select){width:100%;max-width:100%!important;min-width:0!important;min-height:44px!important;box-sizing:border-box;font-size:16px!important;border-color:var(--settings-line)!important;border-radius:8px!important;color:var(--settings-ink)!important;background-color:var(--settings-surface)!important}
 ${S} .form-control::placeholder{color:var(--settings-muted);opacity:.85}
 ${S} .business-logo-row{display:flex!important;align-items:center;gap:12px!important;padding:11px!important;margin:0 0 14px!important;min-width:0;border:1px solid var(--settings-line)!important;border-radius:10px!important;background:var(--settings-soft)!important}
 ${S} .business-logo-row>div:last-child{min-width:0;flex:1}
 ${S} .business-logo-row strong{font-size:14px!important;color:var(--settings-ink)!important}
 ${S} .business-logo-row p{margin:3px 0 7px!important}
 ${S} .business-logo-preview{width:60px!important;height:60px!important;border:1px solid var(--settings-line)!important;border-radius:12px!important;background:var(--settings-surface)!important;color:var(--settings-accent)!important;overflow:hidden}
 ${S} .business-logo-preview img{border-radius:0!important}
 ${S} .business-preview-card{display:grid;gap:8px;padding:16px!important;text-align:left!important;background:var(--settings-soft)!important;border:1px solid var(--settings-line)!important;border-radius:10px!important;overflow-wrap:anywhere}
 ${S} .business-preview-card .preview-bread{display:grid!important;place-items:center;justify-content:center!important;margin:0 0 4px!important;width:48px;height:48px;border-radius:10px;background:var(--settings-surface)!important;font-size:24px!important;color:var(--settings-accent)!important}
 ${S} .business-preview-card h3{font-family:inherit!important;font-size:17px!important;color:var(--settings-ink)!important;margin:0!important}
 ${S} .business-preview-card p,${S} .business-preview-card div:not(.preview-bread){font-size:13px!important;line-height:1.4!important;margin:0!important;color:var(--settings-muted)!important;justify-content:flex-start!important}
 ${S} .business-preview-card div i{color:var(--settings-accent)!important}
 ${S} .info-note{margin-top:10px!important;font-size:12px!important;line-height:1.45;background:var(--settings-surface)!important;border:1px solid var(--settings-line);color:var(--settings-muted)!important}
 ${S} .info-note i{color:var(--settings-accent)!important}
 ${S} .form-actions{display:flex!important;flex-wrap:wrap;justify-content:flex-end!important;gap:8px!important;margin:14px 0 0!important;padding-top:12px;border-top:1px solid var(--settings-line)}
 ${S} :is(.btn,.upload-button){min-height:44px!important;font-size:13px!important;white-space:normal!important;line-height:1.3!important;max-width:100%;overflow-wrap:anywhere}
 ${S} .form-actions .btn{flex:1 1 145px}
 ${S} :is(.category-list,.payment-methods-list){display:grid!important;grid-template-columns:minmax(0,1fr);gap:6px!important}
 ${S} :is(.category-item,.payment-method-item){display:flex!important;gap:9px!important;min-width:0;padding:5px 8px 5px 10px!important;min-height:52px;border-radius:8px!important;border:1px solid var(--settings-line)!important;background:var(--settings-surface)!important}
 ${S} :is(.category-item,.payment-method-item) span{font-size:14px!important;font-weight:600!important;color:var(--settings-ink)!important;min-width:0;overflow-wrap:anywhere}
 ${S} .payment-method-item>i{color:var(--settings-accent)!important}
 ${S} .mini-delete{flex:0 0 44px;width:44px!important;height:44px!important;min-width:44px!important;min-height:44px!important;border:0!important;background:transparent!important;color:var(--settings-muted)!important}
 ${S} .mini-delete:hover{color:#c14141!important;background:var(--settings-soft)!important}
 /* Use content-sized grid tracks: a flex-basis in the legacy mobile column layout became a vertical height. */
 ${S} .preference-row{display:grid!important;grid-template-columns:minmax(0,1fr) auto;grid-auto-rows:auto;gap:8px 12px!important;align-items:center!important;justify-items:stretch!important;justify-content:stretch!important;padding:12px 0!important;border-bottom:1px solid var(--settings-line)!important}
 ${S} .preference-row>div:first-child{min-width:0;min-height:0!important;height:auto!important;text-align:left!important;align-self:center}
 ${S} .preference-row:has(>.preference-select),${S} .preference-row:has(>#devicePushToggle){grid-template-columns:minmax(0,1fr)}
 ${S} .preference-row>div:first-child>*{overflow-wrap:anywhere}
 ${S} .preference-row strong{font-size:14px!important;color:var(--settings-ink)!important}
 ${S} .preference-row p{margin:4px 0 0!important}
 ${S} .preference-select{width:100%!important;max-width:100%!important;min-width:0!important;height:44px!important;min-height:44px!important;max-height:44px!important;box-sizing:border-box}
 ${S} .preference-static{font-size:13px!important;color:var(--settings-muted);height:auto!important;min-height:0!important;max-height:none!important;text-align:left!important;justify-self:start}
 ${S} .form-switch{margin:0!important;height:44px!important;min-height:44px;min-width:48px;display:flex;align-items:center;justify-content:flex-end;padding:0!important;justify-self:end}
 ${S} .form-switch .form-check-input{float:none;margin:0!important;width:42px!important;height:24px!important}
 ${S} input[type=checkbox]{accent-color:var(--settings-accent)}
 ${S} .form-check-input:checked{background-color:var(--settings-accent)!important;border-color:var(--settings-accent)!important}
 ${S} #notificationPreferencesForm>label,${S} #msAutomationSettings form>label.form-check{display:flex!important;align-items:center!important;gap:9px!important;min-height:44px;padding:7px 8px!important;margin:0!important;color:var(--settings-ink)!important;font-size:13px!important;line-height:1.35!important;border-bottom:1px solid var(--settings-line)}
 ${S} #notificationPreferencesForm>label>input,${S} #msAutomationSettings form>label.form-check>input{flex:0 0 18px;width:18px!important;height:18px!important;min-width:18px!important;float:none;margin:0!important}
 ${S} #notificationPreferencesForm>.btn{margin-top:10px;max-width:100%}
 ${S} #devicePushToggle{flex:0 1 auto}
 ${S} #msAutomationSettings>p{margin:0 0 10px!important}
 ${S} #msAutomationSettings form>.btn{margin-top:6px}
 ${A}:not([hidden]){display:grid;gap:5px;padding:5px 6px;border:1px solid var(--settings-line);border-radius:10px;background:var(--settings-surface);min-width:0}
 ${A}>:is(.mattsystem-appearance,.ms-experience-setting,.account-action){margin:0!important;min-height:44px!important;padding:7px 8px!important;border-radius:7px;gap:8px!important;min-width:0;color:var(--settings-ink)!important}
 ${A}>:is(.mattsystem-appearance,.ms-experience-setting):not([hidden]){display:grid!important;grid-template-columns:minmax(0,1fr)!important;grid-auto-rows:auto;align-items:center;justify-items:stretch;justify-content:stretch!important;min-height:0!important;height:auto!important;text-align:left!important}
 ${A} label>span{min-width:0;height:auto!important;min-height:0!important;justify-content:flex-start!important;overflow-wrap:anywhere;font-size:13px}
 ${A} label>select{width:100%!important;height:44px!important;min-height:44px!important;max-height:44px!important;min-width:0;max-width:100%!important;box-sizing:border-box;font-size:14px!important;border-radius:7px;color:var(--settings-ink)!important;border-color:var(--settings-line)!important;background-color:var(--settings-surface)!important}
 ${A}>p{margin:0 0 4px!important;line-height:1.4!important}
 ${A} #msBuildStatus{padding:4px 8px 8px!important;overflow-wrap:anywhere;color:var(--settings-muted)!important}
 @container (min-width:520px){
  ${S}>.settings-tabs{grid-template-columns:repeat(4,minmax(0,1fr))!important}
  ${S} .settings-tab{justify-content:center!important;text-align:center!important}
  ${S} #businessForm>.row{grid-template-columns:repeat(2,minmax(0,1fr))}
  ${S} #businessForm>.row>div:has(#readinessBrandColor),${S} #businessForm>.row>div:has(#businessAddress){grid-column:1/-1}
  ${S} .form-actions .btn{flex:0 1 auto}
  ${S} .payment-methods-list{grid-template-columns:repeat(2,minmax(0,1fr))}
  ${S} .preference-row:has(>.preference-select){grid-template-columns:minmax(0,1fr) minmax(0,190px)}
  ${S} .preference-static{justify-self:end;text-align:right!important}
 }
 @container (min-width:760px){
  ${S} #settings-business .settings-grid{grid-template-columns:minmax(0,1.55fr) minmax(0,1fr)!important}
  ${S} #settings-categories .settings-grid,${S} #settings-preferences.active:not([hidden]){grid-template-columns:repeat(2,minmax(0,1fr))!important}
  ${S} #msAutomationSettings{grid-column:1/-1}
  ${S} :is(.settings-card,.settings-side-card){padding:18px!important}
 }
 @media(max-width:360px){
  ${S} .settings-tab{font-size:12px!important;padding:7px 6px!important}
  ${S} .settings-card,${S} .settings-side-card{padding:11px!important}
  ${S} .business-logo-preview{width:48px!important;height:48px!important}
 }
 `;
 document.head.append(css);
 if(!page)return;
 page.classList.add('ms-settings-workspace');
 const tabs=[...page.querySelectorAll('.settings-tabs > [data-settings-tab]')];
 const panels=[...page.querySelectorAll(':scope > [data-settings-panel]')];
 const preferences=page.querySelector('#settings-preferences'),automation=page.querySelector('#msAutomationSettings');
 // Move the existing node (not a copy) so its owner-only visibility and listeners are retained.
 if(preferences&&automation?.parentElement===preferences)preferences.append(automation);
 function select(tab){
  if(!tabs.includes(tab))return;
  for(const item of tabs){
   const active=item===tab;
   item.classList.toggle('active',active);
   item.setAttribute('aria-selected',String(active));
   item.tabIndex=active?0:-1;
  }
  for(const panel of panels)panel.classList.toggle('active',panel.dataset.settingsPanel===tab.dataset.settingsTab);
 }
 for(const tab of tabs){
  const panel=panels.find(item=>item.dataset.settingsPanel===tab.dataset.settingsTab);
  if(!panel)continue;
  tab.id=tab.id||'ms-settings-tab-'+tab.dataset.settingsTab;
  tab.setAttribute('role','tab');tab.setAttribute('aria-controls',panel.id);
  panel.setAttribute('role','tabpanel');panel.setAttribute('aria-labelledby',tab.id);
  tab.addEventListener('click',()=>select(tab));
  tab.addEventListener('keydown',event=>{
   let index=tabs.indexOf(tab);
   if(event.key==='ArrowRight'||event.key==='ArrowDown')index=(index+1)%tabs.length;
   else if(event.key==='ArrowLeft'||event.key==='ArrowUp')index=(index+tabs.length-1)%tabs.length;
   else if(event.key==='Home')index=0;
   else if(event.key==='End')index=tabs.length-1;
   else return;
   event.preventDefault();tabs[index].click();tabs[index].focus();
  });
 }
 select(tabs.find(tab=>tab.classList.contains('active'))||tabs[0]);
})();

// BEGIN ACCOUNT_PROFILE_BUSINESS
// A session response may have no businessName. Read the existing tenant-scoped
// business identity on demand; do not guess from cached DOM, storage or another tenant.
(function(){
 'use strict';
 const dialog=document.getElementById('accountDetailsDialog'),profile=document.getElementById('accountProfileView'),field=document.getElementById('accountProfileBusiness');
 if(!dialog||!profile||!field||dialog.dataset.msBusinessIdentityReady)return;
 dialog.dataset.msBusinessIdentityReady='true';
 const labels={es:{loading:'Consultando negocio…',unavailable:'No se pudo consultar el negocio',unassigned:'Sin negocio asignado'},en:{loading:'Checking business…',unavailable:'Could not retrieve business',unassigned:'No business assigned'},pt:{loading:'Consultando negócio…',unavailable:'Não foi possível consultar o negócio',unassigned:'Nenhum negócio atribuído'}};
 const label=key=>(labels[(document.documentElement.lang||'es').split('-')[0]]||labels.es)[key];
 const visible=()=>dialog.open&&!profile.hidden;
 let epoch=0;
 const businessId=user=>String(user?.businessId||user?.business_id||'');
 async function resolve(){
  const request=++epoch,auth=window.PanaderiaAuth,user=auth?.user;
  if(!visible()||!user)return;
  if(user.isPlatformAdmin===true||user.is_platform_admin===true)return;
  if(typeof user.businessName==='string'&&user.businessName.trim())return;
  const id=businessId(user),scope=auth.selectedBusinessId||'';
  const endpoint=user.role==='employee'?'/api/business/employee-data':['admin','supervisor'].includes(user.role)?'/api/data':null;
  if(!id){field.textContent=label('unassigned');return;}
  if(!endpoint||user.license?.valid!==true||typeof auth.api!=='function'||(scope&&String(scope)!==id)){field.textContent=label('unavailable');return;}
  const current=()=>request===epoch&&visible()&&window.PanaderiaAuth===auth&&auth.user===user&&businessId(user)===id&&(auth.selectedBusinessId||'')===scope;
  field.textContent=label('loading');
  try{
   const response=await auth.api(endpoint,{method:'GET'});
   if(!current())return;
   const business=response?.data?.business;
   const name=typeof business?.name==='string'?business.name.trim():'';
   field.textContent=String(business?.id||'')===id&&name?name:label('unavailable');
  }catch(_){if(current())field.textContent=label('unavailable');}
 }
 new MutationObserver(resolve).observe(dialog,{attributes:true,attributeFilter:['open']});
 // Session transitions invalidate requests and remove any identity shown by the previous session.
 for(const event of ['panaderia:authenticated','panaderia:logout'])window.addEventListener(event,()=>{
  ++epoch;
  if(visible()){field.textContent='';dialog.close();}
 });
})();
// END ACCOUNT_PROFILE_BUSINESS
