// Run only inside the dedicated compose frontend container.
import assert from "node:assert/strict";
const base = "http://backend:8080";
const issuer = "soalku-demo-local";
const accounts = [
  {
    nama: "Guru Demo SoalKu", email: "guru.demo@example.test",
    password: "SoalKuDemoGuruLocal26!", role: "MENTOR", portal: "GURU",
    profil: { identitas: "999999999999999999", jenjang: "SMP", mapel: "Matematika", guruMapel: true, mapelAjar: "Matematika" },
  },
  {
    nama: "Siswa Demo SoalKu", email: "siswa.demo@example.test",
    password: "SoalKuDemoSiswaLocal26!", role: "SISWA", portal: "SMP", jenjangSiswa: "SMP",
    profil: { identitas: "9999999999", jenjang: "SMP", kelas: "Kelas 8 SMP", kontak: "siswa.demo@example.test" },
  },
];
async function request(path, { method = "GET", payload, token } = {}) {
  return fetch(base + path, {
    method, redirect: "error",
    headers: { ...(payload && { "Content-Type": "application/json" }), ...(token && { Authorization: "Bearer " + token }) },
    ...(payload && { body: JSON.stringify(payload) }),
    signal: AbortSignal.timeout(15000),
  });
}
async function ensureAccount({ portal, ...account }) {
  let login = await request("/api/auth/login", { method: "POST", payload: { email: account.email, password: account.password, portal } });
  if (login.status === 401) {
    const create = await request("/api/auth/register", { method: "POST", payload: account });
    // If changed or already registered, stop rather than taking over that account.
    assert.equal(create.status, 201, "Demo registration failed; account may already exist with changed credentials");
    login = await request("/api/auth/login", { method: "POST", payload: { email: account.email, password: account.password, portal } });
  }
  assert.equal(login.status, 200, "Demo login failed");
  const { accessToken } = await login.json();
  const claims = JSON.parse(Buffer.from(accessToken.split(".")[1], "base64url"));
  assert.equal(claims.iss, issuer, "Unexpected signing environment");
  assert.equal(claims.role, account.role);
  const me = await request("/api/auth/me", { token: accessToken });
  assert.equal(me.status, 200);
  const user = await me.json();
  assert.equal(user.email, account.email);
  assert.equal(user.role, account.role);
  assert.equal(user.profil.jenjang, "SMP");
  return accessToken;
}
const health = await request("/actuator/health");
assert.equal(health.status, 200);
assert.equal((await health.json()).status, "UP");
const mentor = await ensureAccount(accounts[0]);
const student = await ensureAccount(accounts[1]);
const review = await request("/api/mentor/soal", { token: mentor });
assert.equal(review.status, 200);
assert.equal((await review.json()).totalElements, 0, "Demo review queue should be empty before importing content");
assert.equal((await request("/api/mentor/soal", { token: student })).status, 403);
assert.equal((await request("/api/mentor/soal")).status, 401);
console.log("PASS: both local demo accounts authenticated; issuer and role separation checked; demo review queue empty.");
