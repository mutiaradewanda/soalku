# Password recovery via Resend

V21 adds verified-email ownership and expiring, hashed verification tokens. Existing accounts start unverified; outstanding legacy reset tokens are revoked.

## Production activation (owner only)

1. In [Resend](https://resend.com/domains), add a domain/subdomain that the SoalKu owner controls. Add its DNS records at the domain's DNS provider and wait for the verified status. A `vercel.app` subdomain is not an owner-controlled DNS domain. If no domain exists, Resend's sandbox sender can be used only to test delivery to the Resend account owner, not for general recovery.
2. Under [API Keys](https://resend.com/api-keys), create a **Sending access** key restricted to the verified domain if possible. Never share or commit it. Disable click tracking on recovery links so reset fragments are not rewritten.
3. Open the SoalKu backend service in Render > Environment. Keep all existing environment variables. Set `PASSWORD_RESET_RESEND_API_KEY` to the sending-only secret and `PASSWORD_RESET_FROM` to e.g. `SoalKu <reset@your-verified-domain.example>` (replace with an actual verified domain).
4. Set `PASSWORD_RESET_ENABLED=true` only when a real sender is verified. Save/redeploy the backend yourself. Do not add the secret to Vercel or any `VITE_` variable. Verify `https://soalku26.vercel.app/api/auth/password-reset/status` returns `{"enabled":true}`.
5. With an isolated test account registered using an email inbox you control, sign in, open Profil akun → Email pemulihan, request and enter the 15-minute code, then open https://soalku26.vercel.app/reset-password, request a link, check delivery, set a new password, test old and new login, and repeat the original link to verify rejection. Ensure the mail is not blocked by spam filtering. The link expires in 15 minutes. Don't use a real student's account for smoke tests.
6. If the provider is unavailable, disable `PASSWORD_RESET_ENABLED` and retain the old login/password-change workflow. Fake NISN/NIP-based addresses cannot recover via email. Legacy accounts must complete the same authenticated verification flow before recovery is possible; no retroactive verification. Do not map NISN/NIP to arbitrary addresses.

Mail dispatch is asynchronous, bounded and rate-limited. Replies deliberately do not reveal whether an email belongs to a registered user. Failed sends invalidate their token; only token hashes are stored. Reset consumes one token and increments the account version, rejecting older access and refresh sessions. CI uses a mocked mailer; no real email is sent by automated tests.
