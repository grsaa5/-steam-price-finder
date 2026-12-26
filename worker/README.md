# Steam price API

Initial deployment probe. GET /health checks deployment; GET /api/game?id=620&region=SA requests regional Steam pricing. Repeat with region=US. Prices are returned in Steam's integer units. Null price means unavailable or unpriced; check the free flag separately. Automated tests use mocked upstream responses, not live prices.

Run `node --test worker/index.test.mjs` before release.
