import test from 'node:test';
import assert from 'node:assert/strict';
import { emailVerificationStatusText } from '../src/react/services/emailVerificationStatus.ts';

test('email verification distinguishes pending, failed, disabled, unverified and verified states', () => {
  assert.match(emailVerificationStatusText(null,false), /Memeriksa/);
  assert.match(emailVerificationStatusText(null,true), /gagal dimuat/);
  assert.match(emailVerificationStatusText({enabled:false,verified:false},false), /belum tersedia/);
  assert.match(emailVerificationStatusText({enabled:true,verified:false},false), /mengaktifkan pemulihan/);
  assert.match(emailVerificationStatusText({enabled:true,verified:true},false), /telah diverifikasi/);
});
