# Resume District Classic — secure-media review

This self-contained review page implements the approved V2 curriculum, 17 lesson videos and 16 supporting illustrations. It is deliberately separate from the existing preview and live Resume District.

- `classic.html`: isolated interactive review; uses the existing same-origin Level Up session only to request signed, allowlisted media links from the deployed Supabase Edge Function.
- Private media is served from R2 via 15-minute GET links; source files and R2 credentials are never committed.
- Learning state uses `lu-resume-classic-r2-isolated-preview-v1` only; no database writes, points or progression synchronization, or live Resume Builder actions.
- A video is optional and never affects points. The two résumé-document demonstrations use the actual example document instead of a decorative photo.
- Media fetches happen per lesson, links are cached in memory and renewed on retry or near-expiry playback. Text and activities remain available if media or sign-in are unavailable.
- Run `node --test tests/classic-media.test.mjs` to test the client contract with mocked responses (not live R2 availability).

Live signed-in QA is required before connecting this to the production module.
