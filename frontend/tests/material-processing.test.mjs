import test from 'node:test';
import assert from 'node:assert/strict';
import { storeDocumentDraft, processStoredDocument, isPendingDocument, normalizeMaterialQuestions } from '../src/react/services/materialProcessing.ts';
import { readStoredDocument } from '../src/react/services/materialSource.ts';

const source={id:'12345678-1234-1234-1234-123456789012',name:'materi.pdf',size:4};
const file=new File(['test'],source.name,{type:'application/pdf'});
const draft={id:101,judul:'materi',tingkat:'SMA',bab:'Belum diproses',mataPelajaran:'Belum ditentukan',deskripsi:'Berkas tersimpan',akurasi:0,status:'DIEKSTRAK',sourceFile:source,namaFileAsli:source.name,tanggalUpload:'28 Des 2026',poinKunci:[],bagianMateri:[]};
const generated={...draft,id:202,status:'DIGENERATE',judul:'Aljabar',bagianMateri:[{id:203,materiId:202,judulBagian:'Persamaan',teksRingkasan:'Materi',urutan:1,status:'DIGENERATE',generatedSoal:[{id:20301,bagianMateriId:203,pertanyaan:'2+2?',opsi:[{label:'A',teks:'4',isBenar:true},{label:'B',teks:'5',isBenar:false}],kunciJawaban:'A',tingkatKesulitan:'MUDAH'}]}]};
test('PDF is durably saved before any AI request',async()=>{
  const calls=[];
  const result=await storeDocumentDraft(file,'SMA','INDONESIA',{
    upload:async(id,f)=>{calls.push('upload');assert.equal(f,file);return source;},
    save:async m=>{calls.push('save');assert.equal(m.status,'DIEKSTRAK');assert.deepEqual(m.bagianMateri,[]);return m;},
    checkSession:()=>{}
  });
  assert.deepEqual(calls,['upload','save']);
  assert.equal(result.sourceFile.id,source.id);assert.equal(result.bahasaPengantar,'INDONESIA');assert.ok(isPendingDocument(result));
});
test('AI timeout leaves persisted draft untouched; retry completes the same module from original bytes',async()=>{
  let stored={...draft},writes=0,reads=0;
  const deps={current:async()=>stored, read:async()=>{reads++;return file;}, checkSession:()=>{},
    save:async m=>{writes++;stored=m;return m;}};
  await assert.rejects(processStoredDocument(draft,{...deps,generate:async()=>{throw Error('AI 504');}}),/AI 504/);
  assert.equal(writes,0);assert.equal(stored.status,'DIEKSTRAK');
  const result=await processStoredDocument(draft,{...deps,generate:async(f)=>{assert.equal(f,file);return generated;}});
  assert.equal(reads,2);assert.equal(writes,1);assert.equal(result.id,draft.id);
  assert.equal(result.bagianMateri[0].materiId,draft.id);assert.deepEqual(result.sourceFile,source);assert.equal(result.status,'DIGENERATE');
});
test('a deleted module or switched account cannot be recreated by a late AI result',async()=>{
  let current=draft,writes=0;
  const deps={current:async()=>current,read:async()=>file,checkSession:()=>{},save:async m=>{writes++;return m;}};
  await assert.rejects(processStoredDocument(draft,{...deps,generate:async()=>{current=undefined;return generated;}}),/tidak ditemukan/i);
  assert.equal(writes,0);
  current=draft;let switched=false;
  await assert.rejects(processStoredDocument(draft,{...deps,checkSession:()=>{if(switched)throw Error('Akun berubah');},generate:async()=>{switched=true;return generated;}}),/Akun berubah/);
  assert.equal(writes,0);
});
test('an already completed module is not regenerated or overwritten',async()=>{
  const ready={...generated,id:draft.id};
  const result=await processStoredDocument(draft,{current:async()=>ready,read:async()=>{throw Error('unexpected read');},generate:async()=>{throw Error('unexpected AI');},save:async()=>{throw Error('unexpected save');},checkSession:()=>{}});
  assert.equal(result,ready);
});
test('signed original download checks bytes and uses no session credentials',async()=>{
  const url='https://fixture.supabase.co/storage/v1/object/sign/materi-private/workspace/1/101/12345678-1234-1234-1234-123456789012/original.pdf?token=test';
  const result=await readStoredDocument(source,async()=>({url}),()=>{},async(target,options)=>{
    assert.equal(String(target),url);assert.equal(options.credentials,'omit');assert.equal(options.referrerPolicy,'no-referrer');
    return new Response('test');
  });
  assert.equal(result.name,source.name);assert.equal(await result.text(),'test');
  await assert.rejects(readStoredDocument(source,async()=>({url}),()=>{},async()=>new Response('bad')),/ukuran/i);
});

test('a signed link for another source is rejected before making a network request',async()=>{
  const wrong='https://fixture.supabase.co/storage/v1/object/sign/materi-private/workspace/1/101/00000000-0000-0000-0000-000000000000/original.pdf?token=test';
  await assert.rejects(readStoredDocument(source,async()=>({url:wrong}),()=>{},async()=>{throw Error('unexpected network request');}),/identitas/i);
});
test('simultaneous draft uploads use distinct safe integer IDs even within one millisecond',async()=>{
  const ids=[];
  const deps={upload:async(id)=>{ids.push(id);return source;},save:async m=>m,checkSession:()=>{}};
  const old=Date.now;
  try {Date.now=()=>1798458733637;await Promise.all(Array.from({length:50},()=>storeDocumentDraft(file,'SMA','INDONESIA',deps)));}
  finally{Date.now=old;}
  assert.equal(new Set(ids).size,50);assert.ok(ids.every(id=>Number.isSafeInteger(id)&&id>0));
});

test('duplicate AI questions in the same section do not crash or duplicate the saved module',()=>{
  const section=generated.bagianMateri[0],q=section.generatedSoal[0];
  const result=normalizeMaterialQuestions({...generated,bagianMateri:[{...section,generatedSoal:[q,q]}]});
  assert.equal(result.bagianMateri[0].generatedSoal.length,1);
});
