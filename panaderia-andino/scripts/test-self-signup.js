'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {config,route}=require('../lib/self-signup');
const env={MS_SELF_SIGNUP_ENABLED:'true',MS_SIGNUP_PUBLIC_URL:'https://example.invalid',MS_SIGNUP_RESEND_API_KEY:'test',MS_SIGNUP_FROM:'test@example.invalid'};
test('registration explicitly enabled, HTTPS fixed origin, email configuration required',()=>{
 assert.equal(config({}),null);assert.equal(config({...env,MS_SELF_SIGNUP_ENABLED:'false'}),null);
 assert.equal(config({...env,MS_SIGNUP_PUBLIC_URL:'http://example.invalid'}),null);
 assert.equal(config({...env,MS_SIGNUP_PUBLIC_URL:'https://example.invalid/other'}),null);
 assert.equal(config({...env,MS_SIGNUP_RESEND_API_KEY:''}),null);
 assert.equal(config(env).url,'https://example.invalid');
});
test('cross-origin requests are refused before touching database',async()=>{
 const result=await route('/api/auth/signup/start',{method:'POST'},{},{sameOrigin:()=>false,send:(r,status,data)=>({status,data}),db:()=>{throw Error('DB called')}});
 assert.equal(result.status,403);
});
