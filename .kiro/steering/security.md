# Security
- Never trust a browser-supplied cafe id: `loadCafe` checks an active membership.
- Secrets only in env; never in frontend code or logs. Production rejects default secrets.
- Store hashes of passwords, refresh tokens, invite/reset tokens, OTPs and redemption codes.
- Rate limit auth, OTP, claim and redemption routes.
- Audit: payments, refunds, cancellations, redemptions, staff and settings changes, admin actions.
