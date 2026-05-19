# COTURN Test Notes

Local COTURN config:

```txt
coturn/turnserver.conf
```

Container:

```txt
vibecall-coturn
```

Published ports verified:

```txt
3478 TCP
3478 UDP
10000-10100 UDP
```

Backend RTC config endpoint verified:

```powershell
Invoke-RestMethod -Uri http://localhost:5000/api/rtc/config
```

Expected TURN entry:

```json
{
  "urls": "turn:127.0.0.1:3478",
  "username": "testuser",
  "credential": "testpassword"
}
```

Allocation test command:

```powershell
docker exec vibecall-coturn sh -lc "turnutils_uclient -v -u testuser -w testpassword -Y alloc -m 1 -n 1 127.0.0.1"
```

Verified successful output included:

```txt
allocate sent
allocate response received
success
Received relay addr: 127.0.0.1:10054
refresh success: lifetime=0
```

This confirms the TURN server accepts credentials and can allocate a relay address.

## Browser Relay Test

To force the app to use TURN when needed, set backend `.env`:

```env
ICE_TRANSPORT_POLICY=relay
```

Restart backend:

```powershell
cd backend
npm run dev
```

Start a call and inspect:

```txt
chrome://webrtc-internals
```

Expected selected candidate type:

```txt
relay
```

Restore normal mode after testing:

```env
ICE_TRANSPORT_POLICY=all
```

## LAN Or Flutter Testing

For a phone or Flutter app on the same Wi-Fi, do not use `127.0.0.1` in `TURN_URL`. Use the laptop LAN IP:

```env
TURN_URL=turn:192.168.1.8:3478
```

Then restart backend. Clients should always fetch TURN details from:

```txt
GET /api/rtc/config
```
