import test from 'node:test';
import assert from 'node:assert/strict';
import {createBackendReadiness} from '../src/react/services/backendReadiness.ts';

const ready=()=>Response.json({code:'UNAUTHORIZED'},{status:401});
test('cold backend retries safe GET probe and shares one in-flight warmup with login',async()=>{
  const calls=[];
  const wait=createBackendReadiness({sleep:async()=>{},fetcher:async(url,init)=>{
    calls.push([url,init]);return calls.length===1?Response.json({code:'BACKEND_UNAVAILABLE'},{status:504}):ready();
  }});
  await Promise.all([wait(),wait(),wait()]);
  assert.equal(calls.length,2);
  for(const [url,init] of calls){assert.equal(url,'/api/auth/me');assert.equal(init.method,'GET');assert.equal(init.credentials,'omit');}
});
test('unavailable backend has bounded retries and allows a later attempt',async()=>{
  let attempts=0;
  const wait=createBackendReadiness({sleep:async()=>{},fetcher:async()=>{attempts++;return attempts<=2?new Response('',{status:503}):ready();}});
  await assert.rejects(wait(),/server/i);
  assert.equal(attempts,2);
  await wait();assert.equal(attempts,3);
});
test('successful readiness is short-lived, never masks a later cold start',async()=>{
  let now=10000,calls=0;
  const wait=createBackendReadiness({now:()=>now,fetcher:async()=>{calls++;return ready();},sleep:async()=>{}});
  await wait();await wait();assert.equal(calls,1);
  now+=21000;await wait();assert.equal(calls,2);
});

test('JSON from an unrelated gateway is not proof of backend readiness',async()=>{
  const wait=createBackendReadiness({sleep:async()=>{},fetcher:async()=>Response.json({code:'OTHER_AUTH'},{status:401})});
  await assert.rejects(wait(),/server/i);
});

test('login sends credentials exactly once after a cold-server GET retry',async()=>{
  const previousFetch=globalThis.fetch,previousStorage=globalThis.localStorage;
  const storage=new Map(),requests=[];
  globalThis.localStorage={getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)};
  globalThis.fetch=async(url,init)=>{
    requests.push([url,init.method]);
    if(String(url).endsWith('/auth/me'))return requests.length===1?new Response('',{status:504}):ready();
    return Response.json({accessToken:'fixture-token',tokenType:'Bearer',expiresIn:900});
  };
  try{
    const {authApi}=await import('../src/react/services/authApi.ts');
    const result=await authApi.login({email:'fixture@example.test',password:'fixture-only',portal:'SMA'});
    assert.equal(result.accessToken,'fixture-token');
    assert.deepEqual(requests,[['/api/auth/me','GET'],['/api/auth/me','GET'],['/api/auth/login','POST']]);
  }finally{
    globalThis.fetch=previousFetch;
    if(previousStorage===undefined)delete globalThis.localStorage;else globalThis.localStorage=previousStorage;
  }
});
