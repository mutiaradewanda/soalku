export default {
  fetch() {
    return Response.json(
      {
        code: "API_NOT_CONFIGURED",
        message: "Layanan akun dan CBT belum terhubung ke server SoalKu.",
      },
      {
        status: 503,
        headers: { "Cache-Control": "no-store" },
      },
    );
  },
};
