import test from 'node:test';
import assert from 'node:assert/strict';
import { authApi } from '../src/react/services/authApi.ts';

test('avatar upload and delete go to the authenticated self-only API', async () => {
  const original = globalThis.fetch;
  const dataUrl = 'data:image/jpeg;base64,fixture';
  const calls = [];
  globalThis.fetch = async (url, init) => {
    calls.push({url: String(url), method: init.method, body: init.body, authorization: init.headers.get('authorization')});
    return init.method === 'DELETE' ? new Response(null, {status: 204}) : Response.json({avatarDataUrl: dataUrl});
  };
  try {
    assert.deepEqual(await authApi.saveAvatar(dataUrl, 'fixture-token'), {avatarDataUrl: dataUrl});
    await authApi.deleteAvatar('fixture-token');
    assert.equal(calls.length, 2);
    assert.ok(calls.every(call => call.url.endsWith('/api/auth/me/avatar') && call.authorization === 'Bearer fixture-token'));
    assert.deepEqual(JSON.parse(calls[0].body), {dataUrl});
    assert.equal(calls[0].method, 'PUT');
    assert.equal(calls[1].method, 'DELETE');
  } finally { globalThis.fetch = original; }
});

test('failed avatar mutations reject rather than reporting a local save', async () => {
  const original = globalThis.fetch;
  globalThis.fetch = async () => Response.json({code:'INVALID_AVATAR',message:'Foto tidak valid.'}, {status:400});
  try {
    await assert.rejects(authApi.saveAvatar('bad', 'fixture-token'), error => error.status === 400);
    await assert.rejects(authApi.deleteAvatar('fixture-token'), error => error.status === 400);
  } finally { globalThis.fetch = original; }
});

test('legacy import asks the server to insert without replacing an existing photo', async () => {
  const original=globalThis.fetch;
  globalThis.fetch=async (url,init) => {
    assert.deepEqual(JSON.parse(init.body), {dataUrl:'data:image/jpeg;base64,fixture',legacyImport:true});
    return Response.json({code:'AVATAR_ALREADY_EXISTS',message:'Foto akun sudah tersedia.'},{status:409});
  };
  try { await assert.rejects(authApi.saveAvatar('data:image/jpeg;base64,fixture','fixture-token',true), error => error.status===409); }
  finally { globalThis.fetch=original; }
});

test('profile writes stay serialized across page remounts and old sessions cannot publish late results', async () => {
  const {createProfileMutationGuard}=await import('../src/react/services/profileMutationGuard.ts');
  const {setToken,clearToken}=await import('../src/react/services/apiClient.ts');
  const previousStorage=globalThis.localStorage;
  const data=new Map();
  globalThis.localStorage={getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k)};
  const token=(sub,sid)=>["header",Buffer.from(JSON.stringify({sub,sid,role:"SISWA",ver:0})).toString("base64url"),"sig"].join(".");
  const first=token("1","session-1"),second=token("2","session-2");
  const mutate=createProfileMutationGuard();
  let resolveOld;
  try {
    setToken(first);
    const old=mutate(first,()=>new Promise(resolve=>{resolveOld=resolve;}));
    await assert.rejects(mutate(first,async()=>null), /masih diproses/);
    setToken(second);
    assert.equal(await mutate(second,async()=> "new-photo"),"new-photo");
    resolveOld("old-photo");
    await assert.rejects(old,/Akun telah berubah/);
    await assert.rejects(mutate(second,async()=>{throw Error("offline");}),/offline/);
    assert.equal(await mutate(second,async()=> "retry"),"retry");
  } finally {
    clearToken();
    if(previousStorage===undefined)delete globalThis.localStorage;
    else globalThis.localStorage=previousStorage;
  }
});
