import test from 'node:test';
import assert from 'node:assert/strict';
import gateway from '../api/soalku-gateway.mjs';

// Gateway must deliver the same-origin HttpOnly cookie on login/refresh/logout only.
test('gateway transports only the refresh cookie and required anti-CSRF header', async () => {
  const oldFetch=globalThis.fetch, oldBase=process.env.VITE_API_BASE_URL;
  process.env.VITE_API_BASE_URL='https://backend.example.test';
  const calls=[];
  globalThis.fetch=async (url, init)=>{
    calls.push({url:String(url),headers:init.headers});
    return Response.json({accessToken:'fixture'},{headers:{'set-cookie':'soalku_refresh=fixture; Path=/api/auth; HttpOnly; Secure; SameSite=Strict'}});
  };
  try {
    const refresh=await gateway.fetch(new Request('https://soalku26.vercel.app/api/auth/refresh',{method:'POST',headers:{cookie:'other=private; soalku_refresh=fixture','x-requested-with':'SoalKu','x-soalku-session':'fixture-sid','origin':'https://soalku26.vercel.app'}}));
    assert.equal(refresh.status,200);
    assert.equal(calls[0].headers.get('cookie'),'soalku_refresh=fixture');
    assert.equal(calls[0].headers.get('x-requested-with'),'SoalKu');assert.equal(calls[0].headers.get('x-soalku-session'),'fixture-sid');
    assert.match(refresh.headers.get('set-cookie')??'',/HttpOnly; Secure; SameSite=Strict/);
    const ordinary=await gateway.fetch(new Request('https://soalku26.vercel.app/api/auth/me',{headers:{cookie:'soalku_refresh=fixture'}}));
    assert.equal(calls[1].headers.get('cookie'),null);
    assert.equal(ordinary.headers.get('set-cookie'),null);
  } finally {globalThis.fetch=oldFetch; if(oldBase===undefined)delete process.env.VITE_API_BASE_URL; else process.env.VITE_API_BASE_URL=oldBase;}
});

test('gateway denies cross-site session mutations before contacting backend', async()=>{
  const oldFetch=globalThis.fetch,oldBase=process.env.VITE_API_BASE_URL;
  process.env.VITE_API_BASE_URL='https://backend.example.test';let sent=0;
  globalThis.fetch=async()=>{sent++;return Response.json({});};
  try {
    const response=await gateway.fetch(new Request('https://soalku26.vercel.app/api/auth/refresh',{method:'POST',headers:{origin:'https://unrelated.example.test','x-requested-with':'SoalKu',cookie:'soalku_refresh=fixture'}}));
    assert.equal(response.status,403);assert.equal(sent,0);
  } finally{globalThis.fetch=oldFetch;if(oldBase===undefined)delete process.env.VITE_API_BASE_URL;else process.env.VITE_API_BASE_URL=oldBase;}
});

const jwt=(sid,exp,jti="first",sub="7")=>["header",Buffer.from(JSON.stringify({sid,sub,role:"SISWA",ver:0,exp,jti})).toString('base64url'),"sig"].join('.');
function storage(){const data=new Map();return {getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k)};}
const sess='9df9627e-5464-4814-8fca-1ca7ba917afb';

test('expired CBT access renews once for parallel requests without changing session',async()=>{
  globalThis.localStorage=storage();const original=globalThis.fetch;
  const api=await import('../src/react/services/apiClient.ts');
  const old=jwt(sess,Math.floor(Date.now()/1000)-1),next=jwt(sess,Math.floor(Date.now()/1000)+900,'next');
  api.setToken(old);let renewals=0;const seen=[];
  globalThis.fetch=async(url,init)=>{
    if(String(url).endsWith('/auth/refresh')){renewals++;assert.equal(init.headers.get('authorization'),null);assert.equal(init.headers.get('x-requested-with'),'SoalKu');assert.equal(init.headers.get('x-soalku-session'),sess);return Response.json({accessToken:next,expiresIn:900});}
    seen.push(init.headers.get('authorization'));
    return init.headers.get('authorization')===`Bearer ${next}` ? new Response(null,{status:204}) : Response.json({code:'UNAUTHORIZED'},{status:401});
  };
  try {
    await Promise.all([api.apiFetch('/api/latihan/cbt/a/jawaban/1',{method:'PUT',body:'{}'}),api.apiFetch('/api/latihan/cbt/a/jawaban/2',{method:'PUT',body:'{}'})]);
    assert.equal(renewals,1);assert.equal(api.getToken(),next);assert.ok(seen.every(v=>v===`Bearer ${next}`));
  } finally{globalThis.fetch=original;api.clearToken();delete globalThis.localStorage;}
});

test('network failure during refresh keeps the signed-in session for retry',async()=>{
  globalThis.localStorage=storage();const original=globalThis.fetch;const api=await import('../src/react/services/apiClient.ts');
  const old=jwt(sess,Math.floor(Date.now()/1000)-1);api.setToken(old);
  globalThis.fetch=async()=>{throw new TypeError('offline');};
  try{await assert.rejects(api.apiFetch('/api/latihan/cbt/aktif'));assert.equal(api.getToken(),old);}
  finally{globalThis.fetch=original;api.clearToken();delete globalThis.localStorage;}
});

test('failed renewal cannot overwrite a newer signed-in account',async()=>{
  globalThis.localStorage=storage();const original=globalThis.fetch;const api=await import('../src/react/services/apiClient.ts');
  const old=jwt(sess,Math.floor(Date.now()/1000)-1),next=jwt(sess,Math.floor(Date.now()/1000)+900,'next'),other=jwt('19ad31a0-a616-4f50-9481-48f057f68711',Math.floor(Date.now()/1000)+900,'other','8');
  api.setToken(old);let complete;const started=new Promise(resolve=>{globalThis.fetch=async()=>{resolve();return new Promise(r=>{complete=r;});};});
  try {const call=api.apiFetch('/api/latihan/cbt/aktif');const rejected=assert.rejects(call);await started;api.setToken(other);complete(Response.json({accessToken:next,expiresIn:900}));await rejected;assert.equal(api.getToken(),other);}
  finally{globalThis.fetch=original;api.clearToken();delete globalThis.localStorage;}
});

test('CBT draft sync continues across access-token rotation',async()=>{
  globalThis.localStorage=storage();const original=globalThis.fetch;
  const api=await import('../src/react/services/apiClient.ts');
  const cbt=await import('../src/react/services/timedCbtApi.ts');
  const old=jwt(sess,Math.floor(Date.now()/1000)+900),next=jwt(sess,Math.floor(Date.now()/1000)+900,'next');
  const session={ownerId:'7',syncId:'cbt-session-rotation-fixture'};
  api.setToken(old);cbt.queueDraft(session,1,{selectedOpsiIndex:2});cbt.queueDraft(session,2,{isRaguRagu:true});
  const saved=[];
  globalThis.fetch=async(url,init)=>{
    if(String(url).endsWith('/auth/refresh'))return Response.json({accessToken:next,expiresIn:900});
    if(init.headers.get('authorization')===`Bearer ${old}`)return Response.json({code:'UNAUTHORIZED'},{status:401});
    assert.equal(init.headers.get('authorization'),`Bearer ${next}`);
    saved.push([String(url).split('/').at(-1),JSON.parse(init.body)]);return new Response(null,{status:204});
  };
  try{await cbt.flushDrafts(session);assert.deepEqual(saved,[['1',{selectedOpsiIndex:2}],['2',{isRaguRagu:true}]]);assert.deepEqual(cbt.pendingAnswers(session),{});assert.equal(api.getToken(),next);}
  finally{globalThis.fetch=original;cbt.clearDrafts(session);api.clearToken();delete globalThis.localStorage;}
});

test('logout invalidates login even while a refresh response is in flight',async()=>{
  globalThis.localStorage=storage();const original=globalThis.fetch;
  const api=await import('../src/react/services/apiClient.ts');const {authApi}=await import('../src/react/services/authApi.ts');
  const old=jwt(sess,Math.floor(Date.now()/1000)-1),next=jwt(sess,Math.floor(Date.now()/1000)+900,'next');
  api.setToken(old);let complete,logoutCalls=0;
  const started=new Promise(resolve=>{globalThis.fetch=async(url,init)=>{
    if(String(url).endsWith('/auth/refresh')){resolve();return new Promise(r=>{complete=r;});}
    assert.ok(String(url).endsWith('/auth/logout'));assert.equal(init.headers.get('x-soalku-session'),sess);logoutCalls++;return new Response(null,{status:204});
  };});
  try{const request=api.apiFetch('/api/latihan/cbt/aktif');const rejected=assert.rejects(request);await started;const logout=authApi.logout();assert.equal(api.getToken(),null);complete(Response.json({accessToken:next,expiresIn:900}));await rejected;await logout;assert.equal(logoutCalls,1);assert.equal(api.getToken(),null);assert.equal(localStorage.getItem('soalku_logout_pending'),null);}
  finally{globalThis.fetch=original;api.clearToken();delete globalThis.localStorage;}
});

test('authenticated request rejects a successful response from a replaced account',async()=>{
  globalThis.localStorage=storage();const original=globalThis.fetch;const api=await import('../src/react/services/apiClient.ts');
  const old=jwt(sess,Math.floor(Date.now()/1000)+900),other=jwt('19ad31a0-a616-4f50-9481-48f057f68711',Math.floor(Date.now()/1000)+900,'other','8');
  api.setToken(old);let complete;const started=new Promise(resolve=>{globalThis.fetch=async()=>{resolve();return new Promise(r=>{complete=r;});};});
  try{const request=api.apiFetch('/api/mentor/ujian-privat');const rejected=assert.rejects(request,e=>e.code==='SESSION_CHANGED');await started;api.setToken(other);complete(Response.json([{judul:'private'}]));await rejected;}
  finally{globalThis.fetch=original;api.clearToken();delete globalThis.localStorage;}
});
