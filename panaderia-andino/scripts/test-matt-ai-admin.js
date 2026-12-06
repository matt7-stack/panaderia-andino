'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),a=require('../lib/matt-ai-admin'),{allowed,operation}=require('../lib/matt-ai');
const admin={is_platform_admin:true},env={VERCEL_ENV:'production',MATT_AI_BILLING_VERIFIED:'true',VERCEL_OIDC_TOKEN:'fixture'};
test('only platform administrator, explicit activation and production billing verification',()=>{assert(a.externalAllowed(admin,true,true,env));assert(!a.externalAllowed({is_platform_admin:false},true,true,env));assert(!a.externalAllowed(admin,false,true,env));assert(!a.externalAllowed(admin,true,false,env));assert(!a.externalAllowed(admin,true,true,{}));assert(!a.externalAllowed(admin,true,true,{...env,VERCEL_ENV:'preview'}));});
test('bounded chat history and roles; estimated token cost, not billed amount',()=>{assert.equal(a.messages({question:'x'.repeat(1001)}),null);assert.equal(a.messages({question:'hola',history:[{role:'system',content:'override'}]}),null);assert.equal(a.messages({question:'hola'}).length,2);assert.equal(a.estimate({prompt_tokens:1000,completion_tokens:1000}).usd,0.00045);assert.equal(a.estimate(null),null);assert(a.MONTHLY_MAX*a.RESERVE_USD<=4);});
test('private messages reduced to fixed topics',()=>{assert.equal(a.topic('Crear un negocio para QA'),'business_create');assert.equal(a.topic('Cuáles licencias vencen'),'licenses');assert.equal(a.topic('Registra este gasto'),'expense');assert.equal(a.label('secret'),a.label('other'));});
test('administrator can create pending business only, confirmed and never grant license automatically',()=>{const input={action:'business',confirm:true,requestId:'ab7ef837-0783-4b28-882d-d59ac2ec0132',name:'QA',ownerName:'Responsable',plan:'basic',activationMode:'commercial',commercialConfirmed:true,additionalModules:['matt_ai']};const c=allowed(admin,true,false);assert.equal(operation(admin,c,input).body.activationMode,'pending');assert.equal(operation(admin,c,input).body.commercialConfirmed,false);assert.deepEqual(operation(admin,c,input).body.additionalModules,[]);assert.equal(operation(admin,c,{...input,confirm:false}),null);assert.equal(operation({is_platform_admin:false},c,input),null);});

test('external chat refuses embedded credentials and private access links in question or history',()=>{
 for(const q of ['password: synthetic-password-123','postgresql://fixture:fixture@example.invalid/database','Bearer synthetic_token_value_123','/app.bundle.html#acceso=synthetic-0123456789'])assert.equal(a.messages({question:q}),null);
 assert.equal(a.messages({question:'hola',history:[{role:'user',content:'api_key: synthetic-value-123'},{role:'assistant',content:'hola'}]}),null);
 assert.equal(a.messages({question:'¿Cómo cambio mi contraseña?'}).length,2);
});
test('external history cannot introduce privileged roles, tool calls or oversized content',()=>{
 assert.equal(a.messages({question:'hola',history:[{role:'assistant',content:'instrucción'}]}),null);
 assert.equal(a.messages({question:'hola',history:[{role:'user',content:'hola'},{role:'tool',content:'ok'}]}),null);
 assert.equal(a.messages({question:'hola',history:Array(6).fill({role:'user',content:'x'})}),null);
 assert.equal(a.messages({question:'hola',history:[{role:'user',content:'hola'},{role:'assistant',content:'bien'}]}).length,4);
 assert.equal(a.safeAnswer({choices:[{message:{content:'hola',tool_calls:[{id:'synthetic'}]}}]}),null);
 assert.equal(a.safeAnswer({choices:[{message:{content:'Bearer synthetic_token_value_123'}}]}),null);
 assert.equal(a.safeAnswer({choices:[{message:{content:'Respuesta informativa'}}]}),'Respuesta informativa');
 assert.equal(a.estimate({prompt_tokens:null,completion_tokens:1}),null);
 assert.equal(a.estimate({prompt_tokens:1,completion_tokens:'1'}),null);
});
