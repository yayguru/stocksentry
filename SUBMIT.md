# StockSentry: Base Stocks Maxxing submission pack

Track: **Agentic Stock Finance** ($21,000 Base pool; partners listed on the track: Base, Bankr, BaseStonk).
Sources: https://www.base.org/stocksmaxxing , https://www.base.org/stocksmaxxing/rules , form https://docs.google.com/forms/d/1zotYvkeAtDjR2MKk3qNxyNIAfJ_IPQtzTtjNhOAF8js/viewform (all read 27 Nov 2026).

## Deadlines (watch the earlier one)
- Rules and FAQ: submissions by **12 Dec 2026 23:59 UTC** = **13 Dec 00:59 Madrid**.
- The linked Google Form's conditions box says "**Ends December 5, 2026, 11:59pm EST**" = **6 Dec 05:59 Madrid**. The two dates don't match. Fill the form before 6 Dec to be safe.
- The rules ask for the X post link in the form, but this form has no field for one. Put the X post URL in "Product or demo URL" and in "Why should we select you". If Base publishes a separate final-submission form, send the same link there.

## Eligibility check
- 18+, not in an OFAC-sanctioned country, not a Base/Coinbase employee: Spain is fine.
- "Projects that enable trading for U.S. users are not eligible": StockSentry is read-only and enables no trading.
- Prize: USDC on Base, after identity check and W-8BEN (or local equivalent) within 7 days of being notified.

## Step 1: X post (required by the rules, from OPDE's own account)
Attach `media-stocksentry-demo.mp4` (or a Loom of it). Draft:

> Tokenized stocks on Base trade 24/7. Their oracles don't.
>
> I built StockSentry, an agent that tells apps and other agents whether a tokenized stock is safe to price *right now*:
> · Chainlink heartbeat measured in open market hours
> · API vs onchain NAV, supply, multiplier
> · scheduled corporate actions, B20 pauses
> · AP mint/burn flows, pre-listing radar
>
> Read-only. MCP endpoint for agents.
> https://stocksentry.merjkerm.workers.dev
> https://github.com/yayguru/stocksentry
>
> @buildonbase #StocksMaxxing

## Step 2: form fields (copy-paste)
| Field | Answer |
|---|---|
| Project name | StockSentry |
| Full name | *(OPDE)* |
| Email address | *(OPDE)* |
| X Handle | *(OPDE: the account that publishes the post)* |
| Describe your project in 1-2 sentences | StockSentry is an autonomous agent that watches every Coinbase tokenized stock on Base and tells apps and other agents whether a stock is safe to price right now, cross-checking the Coinbase API against Chainlink NAV feeds and the B20 contracts with a market-hours-aware heartbeat. It also tracks Authorized-Participant creation and redemption flows and corporate actions, and serves everything through a dashboard, REST, webhooks and an MCP endpoint. Read-only, no trading. |
| Current stage | Live product |
| Does your project have a token? | No |
| Entry type | Build New - you want to launch a new tokenized stock product on Base. A token is optional. |
| Intended Base track | Agentic Stock Finance |
| Launch partners | Bankr |
| What support is most valuable for you? | An intro to Bankr and to lending/perps teams listing tokenized stocks, so they can call StockSentry's price_safety tool before pricing or liquidating. Feedback from the Base team on which extra checks (registry pause flag, venue prices) matter most. |
| Product or demo URL | https://stocksentry.merjkerm.workers.dev (code: https://github.com/yayguru/stocksentry, X post: *paste link*) |
| Why should we select you? | The Base docs say "never settle or liquidate against a frozen feed", but every app has to rebuild that guard alone. StockSentry does it once, live, for all 435 listed tokenized stocks, and any agent can call it over MCP. On day one, on live data, it found that 125 of 138 minted tokens have no Chainlink NAV feed, spotted COINc with a B20 contract and a live feed but zero supply and no API listing, and caught the API lagging the chain on supply during GOOGLc redemptions. It's open source, has 22 tests, and its LLM brief is thrown out if it contains any number not in the data. Built entirely during the season. X post: *paste link* |
| May we share your contact... with partners? | Yes |
| You have read the Official Rules | Yes |
| You agree to the following conditions | Yes, I have and read and accepted the above conditions |

## What was built during the Quest (rules 6.2)
Everything. First commit 27 Nov 2026, no earlier code. Open-source parts: Node built-ins, esbuild/wrangler (build), @noble/hashes (tests only).

## Assets
- Demo video: `media-stocksentry-demo.mp4` in this folder (local only, not in git). Real production dashboard, VO, captions.
- Live: https://stocksentry.merjkerm.workers.dev · MCP `/mcp` · `/api/health` · `/feed.xml`
- Repo: https://github.com/yayguru/stocksentry

## Optional, build-in-public award ($6k, community vote)
Post progress on X tagging @buildonbase through the season (for example, the daily brief from `/api/brief`).
