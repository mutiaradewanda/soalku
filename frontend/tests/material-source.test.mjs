import test from 'node:test';
import assert from 'node:assert/strict';
import { uploadSourceFile,validateDownloadUrl,isStoredDocument } from '../src/react/services/materialSource.ts';
const id='12345678-1234-1234-1234-123456789012';
const url=`https://exampleproject.supabase.co/storage/v1/object/upload/sign/materi-private/workspace/1/2/${id}/original.pdf?token=test`;

test('PDF and DOCX send untouched bytes directly using only the signed token',async()=>{
  for(const [name,type] of [['lesson.pdf','application/pdf'],['lesson.docx','application/vnd.openxmlformats-officedocument.wordprocessingml.document']]){
    const bytes=new Uint8Array([1,2,3]);
    const file=new File([bytes],name);
    const reservation=async meta=>{
      assert.deepEqual(meta,{name,size:3,sha256:'039058c6f2c0cb492c533b0a4d14ef77cc0f78abccced5287d84a1a2011cfb81'});
      return {id,uploadUrl:url};
    };
    const result=await uploadSourceFile(file,reservation,()=>{},async(target,options)=>{
      assert.equal(String(target),url);assert.equal(options.method,'PUT');
      assert.equal(options.credentials,'omit');assert.equal(options.headers.Authorization,undefined);
      assert.equal(options.headers['Content-Type'],type);
      assert.deepEqual(new Uint8Array(await options.body.arrayBuffer()),bytes);
      return Response.json({Key:'private-object'});
    });
    assert.deepEqual(result,{id,name,size:3});
  }
});
test('failed or malicious upload cannot return file metadata', async()=>{
  const file=new File(['test'],'x.pdf');
  assert.equal(isStoredDocument(file),true);assert.equal(isStoredDocument(new File(['test'],'x.txt')),false);
  await assert.rejects(uploadSourceFile(file,async()=>({id,uploadUrl:url}),()=>{},async()=>new Response('',{status:503})),/gagal/);
  await assert.rejects(uploadSourceFile(file,async()=>({id,uploadUrl:'https://evil.example/upload?token=a'}),()=>{},async()=>{throw Error('must not fetch')}),/tidak valid/);
});
test('session switch aborts before storage write',async()=>{
  let switched=false;
  await assert.rejects(uploadSourceFile(new File(['pdf'],'x.pdf'),async()=>{switched=true;return {id,uploadUrl:url}},
    ()=>{if(switched)throw Error('Akun berubah')},async()=>{throw Error('must not fetch')}),/Akun berubah/);
});
test('download only accepts private HTTPS signed URLs',()=>{
  assert.equal(validateDownloadUrl('https://exampleproject.supabase.co/storage/v1/object/sign/materi-private/file?token=abc'),'https://exampleproject.supabase.co/storage/v1/object/sign/materi-private/file?token=abc');
  assert.throws(()=>validateDownloadUrl('https://exampleproject.supabase.co/storage/v1/object/public/materi-private/file?token=abc'));
  assert.throws(()=>validateDownloadUrl('https://evil.example/storage/v1/object/sign/materi-private/file?token=abc'));
});

test('direct storage upload supports 10 MiB and rejects files above the limit before reserving',async()=>{
  const file=new File([new Uint8Array(10*1024*1024)],'large.pdf');
  const result=await uploadSourceFile(file,async meta=>{assert.equal(meta.size,10485760);return {id,uploadUrl:url};},()=>{},async(target,init)=>{
    assert.equal(init.body.size,10485760);assert.equal(String(target),url);return new Response('',{status:200});
  });
  assert.equal(result.size,10485760);
  await assert.rejects(uploadSourceFile(new File([new Uint8Array(10485761)],'large.pdf'),async()=>{throw Error('must not reserve');},()=>{}),/10 MB/);
});
