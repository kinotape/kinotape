# Kinotape

Read every Pons launch frame by frame.

Kinotape reads every launch on Pons straight from Robinhood Chain, then gives the read to an AI agent that trades only inside rules you sign.

## What it does

- **The board** — the newest Pons launches, the ones closest to graduation and the most traded, read every 15 seconds. Each frame carries the facts: curve progress, first-10-second buys, what the dev bought and holds now, top 10 share and holders, creator tax and where it goes, the dev's record.
- **X-ray** — paste any Pons contract address; the launch is read from the chain's own transfer logs. No wallet needed.
- **Replay** — a launch's first five minutes, trade by trade, in fifteen seconds. Dev buys and sells labelled.
- **Live tape** — every trade as it lands, refreshed every five seconds; buys of 0.25 ETH or more flagged, the dev wallet marked.
- **Watchlist** — alerts at 70% and 90% of the curve, at graduation, on a dev drop, a big buy or a burst. Saved in your browser.
- **Desk** — box office (volume ranking), the Regulars (first-minute wallets across recent graduated launches), wallet X-ray, P&L poster.
- **Your agent** — its own wallet on Robinhood Chain. The key is made in your browser and sealed with your passphrase (PBKDF2, 600,000 rounds, then AES-GCM); it is never sent to a server. It trades only inside a daily cap, a cap per move and an allow-list you sign. Every move and every refusal is a receipt signed by the agent's key, checkable at `/verify`.

Numbers only. Kinotape never labels a token good or bad.

## Links

- Website: https://kinotape.xyz
- The only CA is published at the top of the website, in the pinned post on X and in the Telegram channel. We never DM first.

## License

Source published as it is, for reading and checking.
