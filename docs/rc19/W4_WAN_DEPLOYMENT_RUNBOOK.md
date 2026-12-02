# RC19 W4 Delta C — WAN & CGNAT Deployment + Verification Runbook (`#189`)

> **Status**: Application code + reference templates + health telemetry + WAN harness are prepared. **External VPS/DNS/coturn deployment has NOT been executed yet (`actual_wan_verified: false`, `HOLD_NO_GO`).**

---

## 1. Required Topology & DNS

- Web Origin (`MEDIA_APP_ORIGIN`, `MEDIA_JWT_ISSUER`): `https://ops5729.top`
- Media WHIP/WHEP Origin (`MEDIA_PUBLIC_HLS_ORIGIN`): `https://media.ops5729.top` (distinct from web origin)
- TURN/TURNS Relay Origin (`MEDIA_TURN_URLS`): `turn.ops5729.top` (`turns:turn.ops5729.top:5349?transport=tcp,turn:turn.ops5729.top:3478?transport=tcp,turn:turn.ops5729.top:3478?transport=udp`)

---

## 2. Firewall & Port Matrix

| Service | Protocol / Port | Source | Purpose |
| --- | --- | --- | --- |
| Nginx TLS | TCP `443` | Public Internet | HTTPS WHIP/WHEP proxy -> `127.0.0.1:8889` |
| MediaMTX ICE | UDP + TCP `8189` | Public Internet | Direct ICE/STUN media packets |
| coturn TURN | UDP + TCP `3478` | Public Internet | STUN + TURN relay over UDP/TCP |
| coturn TURNS | TCP `5349` | Public Internet | TLS-wrapped TURN over TCP 5349 (CGNAT / restricted Wi-Fi) |
| coturn Relay Range | UDP `49152-65535` | Public Internet | Relayed RTP media ports |
| MediaMTX Internals | Loopback only (`127.0.0.1:8889`, `127.0.0.1:8888`) | Host only | Never expose RTSP/RTMP/API/metrics externally |

---

## 3. Configuration Templates

- Nginx TLS WHIP/WHEP Proxy: [`nginx-webrtc-whip-whep.conf.example`](file:///home/antigravity/anhkienk4-max/live-app-main/infra/media-poc/nginx-webrtc-whip-whep.conf.example)
- MediaMTX Gateway: [`mediamtx-webrtc-whip.example.yml`](file:///home/antigravity/anhkienk4-max/live-app-main/infra/media-poc/mediamtx-webrtc-whip.example.yml)
- coturn REST HMAC Server: [`coturn-turnserver.conf.example`](file:///home/antigravity/anhkienk4-max/live-app-main/infra/media-poc/coturn-turnserver.conf.example)

---

## 4. Server Environment Variables (Production Runtime Only)

```bash
MEDIA_VIEWER_ENABLED=true
MEDIA_APP_ORIGIN=https://ops5729.top
MEDIA_JWT_ISSUER=https://ops5729.top
MEDIA_PUBLIC_HLS_ORIGIN=https://media.ops5729.top
MEDIA_JWT_KID=<prod-es256-kid>
MEDIA_JWT_ES256_PRIVATE_KEY_PEM=<server-only-pem>
MEDIA_TURN_URLS=turns:turn.ops5729.top:5349?transport=tcp,turn:turn.ops5729.top:3478?transport=tcp
MEDIA_TURN_SHARED_SECRET=<server-only-64hex-secret>
MEDIA_DEV_EPHEMERAL_KEY_ENABLED=false
```

> **Security**: Never set `NEXT_PUBLIC_MEDIA_TURN_SHARED_SECRET` or put credentials in `NEXT_PUBLIC_MEDIA_ICE_SERVERS`. Server code in `lib/server/mediaViewerKey.ts` enforces this fail-closed rule.

---

## 5. Verification Commands (Executed Before Promoting `#189`)

1. **Authenticated Server Readiness Telemetry**:
   ```bash
   curl -fsS -H "Cookie: <admin-session>" https://ops5729.top/api/media/health | jq .
   ```
   Require `media_signing_ready: true`, `turn_configured: true`, `turn_tls_configured: true`, `wan_ready_for_validation: true`.
2. **Preflight Config & CORS Check**:
   ```bash
   WAN_APP_ORIGIN=https://ops5729.top \
   WAN_MEDIA_ORIGIN=https://media.ops5729.top \
   node scripts/verify-deltac-wan-acceptance.mjs --check-readiness-only
   ```
3. **Forced TURN Relay & Cross-Network Acceptance** (run across 2 physically distinct networks — e.g. office Fiber publisher + 4G/LTE cellular or `WAN_VIEWER_PROXY_URL` viewer):
   ```bash
   WAN_APP_ORIGIN=https://ops5729.top \
   WAN_MEDIA_ORIGIN=https://media.ops5729.top \
   WAN_ADMIN_EMAIL=<admin> WAN_ADMIN_PASSWORD=<pass> \
   WAN_LEADER_EMAIL=<leader> WAN_LEADER_PASSWORD=<pass> \
   WAN_SHIFT_ID=<shift-id> \
   WAN_DISTINCT_NETWORK_CONFIRMED=true \
   node scripts/verify-deltac-wan-acceptance.mjs --turn-only
   ```
4. Confirm active viewer revocation (`L13`) stops revoked viewer RTP delta to `0` while second authorized viewer continues receiving live video.
