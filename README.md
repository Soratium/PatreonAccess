# Local-only WACZ replay viewer

This branch contains the viewer source only. It does not contain recordings, links to individual creators, credentials, or deployment settings.

Use Node.js 20 or newer. Obtain the stock `ui.js` and `sw.js` files from the official Webrecorder `replaywebpage` npm package, version 2.5.8 (`npm pack replaywebpage@2.5.8`, then extract the two files from the package root into a folder). The viewer loads those local copies. It does not fetch the player or missing archive resources on startup.

```text
node offline-replay.cjs "/path/to/archive.wacz" "/path/to/player-assets" "https://example.com/" -
```

Open `http://127.0.0.1:48179/` on the same computer. Supply a URL and, optionally, a 14-digit UTC timestamp from your own archive. The `-` stands for no timestamp. If the port is in use, set `OFFLINE_REPLAY_PORT`.

For a compatible, locally owned or authorized archive, append `--offline-age-dialog` after the timestamp (or `-`) to opt in to the local confirmation adapter. The recorded page remains obscured until you select the explicit local adult confirmation. Declining leaves it obscured. The adapter only recognizes the matching archived dialog code, does not submit verification to any site, and does not preserve approval across a page reload. Unsupported builds keep stock replay behavior.

The archive is served read-only. This is a desktop loopback tool, not a public hosting solution or an access-control mechanism for archive files. Do not expose this server to the network.

