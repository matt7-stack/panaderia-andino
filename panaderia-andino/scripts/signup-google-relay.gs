// MATTSYSTEM — Google Apps Script deployment. No credentials are embedded.
// Script properties: MS_SIGNUP_RELAY_SECRET (64 lowercase hex chars), MS_SIGNUP_PUBLIC_URL (HTTPS origin).
// Deploy as a new web app, executing as the owner; only signed requests are accepted.
function reply_(ok){return ContentService.createTextOutput(JSON.stringify({ok:ok})).setMimeType(ContentService.MimeType.JSON);}
function equal_(a,b){if(typeof a!=='string'||typeof b!=='string'||a.length!==b.length)return false;var diff=0;for(var i=0;i<a.length;i++)diff|=a.charCodeAt(i)^b.charCodeAt(i);return diff===0;}
function hex_(bytes){return bytes.map(function(x){return ('0'+((x+256)%256).toString(16)).slice(-2);}).join('');}
function doPost(e){
  var lock=null;
  try{
    var raw=e&&e.postData&&e.postData.contents;
    if(typeof raw!=='string'||raw.length>2000)return reply_(false);
    var p=JSON.parse(raw),props=PropertiesService.getScriptProperties(),key=props.getProperty('MS_SIGNUP_RELAY_SECRET')||'',origin=props.getProperty('MS_SIGNUP_PUBLIC_URL')||'';
    if(!/^[a-f0-9]{64}$/.test(key)||!/^https:\/\/[a-z0-9.-]+(?::[0-9]+)?$/i.test(origin)||p.origin!==origin)return reply_(false);
    if(typeof p.email!=='string'||p.email.length>254||!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(p.email)||typeof p.token!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(p.token)||typeof p.timestamp!=='string'||!/^\d{10}$/.test(p.timestamp)||typeof p.signature!=='string'||!/^[a-f0-9]{64}$/.test(p.signature))return reply_(false);
    var now=Math.floor(Date.now()/1000),ts=Number(p.timestamp);
    if(Math.abs(now-ts)>90)return reply_(false);
    var message=['mattsystem-signup-v1',p.timestamp,p.email,p.token,p.origin].join('\n');
    var expected=hex_(Utilities.computeHmacSha256Signature(message,key,Utilities.Charset.UTF_8));
    if(!equal_(p.signature,expected))return reply_(false);
    lock=LockService.getScriptLock();if(!lock.tryLock(5000))return reply_(false);
    // Keep a short persistent replay window and a conservative rolling daily cap.
    var state=JSON.parse(props.getProperty('MS_SIGNUP_RELAY_STATE')||'{"sent":[]}');
    var sent=Array.isArray(state.sent)?state.sent.filter(function(x){return x&&Number(x.at)>now-86400;}):[];
    var tokenHash=hex_(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,p.token,Utilities.Charset.UTF_8));
    if(sent.length>=60||MailApp.getRemainingDailyQuota()<1||sent.some(function(x){return x.tokenHash===tokenHash;}))return reply_(false);
    sent.push({at:now,tokenHash:tokenHash});
    // Reserve before delivery so a replay cannot send twice, even if Google reports a timeout.
    props.setProperty('MS_SIGNUP_RELAY_STATE',JSON.stringify({sent:sent}));
    MailApp.sendEmail({to:p.email,subject:'Confirmá tu cuenta MATTSYSTEM',body:'Confirmá tu correo y creá tu contraseña: '+origin+'/registro.html#verify='+p.token+'\nEl enlace caduca en 30 minutos. Si no solicitaste este registro, ignorá este mensaje.',name:'MATTSYSTEM'});
    return reply_(true);
  }catch(_){return reply_(false);}
  finally{if(lock&&lock.hasLock())lock.releaseLock();}
}
