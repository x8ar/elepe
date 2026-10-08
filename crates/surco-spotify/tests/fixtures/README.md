# Spotify API fixtures

- `no_active_device.json` and `premium_required.json` follow the error
  envelope documented in the Spotify Web API reference
  (`{"error": {"status", "message", "reason"}}`).
- `quota_exceeded.provisional.json` is **provisional**. The real
  `QUOTA_EXCEEDED` signal has not been captured from a live account yet, so
  its shape (status code, `reason` value) is modelled on the documented error
  envelope. Replace it with a recorded response once one is available. The
  client detects the quota signal from the error body, never from the status
  code alone.
