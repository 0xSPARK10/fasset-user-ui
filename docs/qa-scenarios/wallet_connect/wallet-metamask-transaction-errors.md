---
id: wallet-metamask-transaction-errors
title: Wallet — MetaMask refusing a transaction shows what to do
scenario_group: wallet_connect
tags: [dev-proposal, p2, trigger-ui, trigger-harness]
# Dev proposal from the FAsset User UI repo (docs/qa-scenarios/) — wallets, domain,
# requires and verifies are left for QA; the values to verify are the "Verify:" items
# under Expected Results.
---

# Wallet — MetaMask refusing a transaction shows what to do

## Context
Two MetaMask refusals used to end in "Could not coalesce error - Try reconnecting your wallet."
or a raw wallet error:
- **4100, site not authorized on the network** — MetaMask 13.55+ bug (metamask-extension#47773):
  a network the connected site adds is permitted with no accounts. Gas estimation still works;
  `eth_sendTransaction` fails. Disconnecting the site in MetaMask and connecting again fixes it.
- **-32002, request already pending** — a request of the same type still waits in MetaMask.

Bridge, mint, redeem and pool actions now show a message that says what to do. The spam-filter
4100 ("Request blocked due to spam filter.") keeps its own message.

## Preconditions
- MetaMask connected; a route that signs on Coston2 or another EVM chain (e.g. HyperEVM testnet → Coston2).
- Case A, real wallet (reproduced on testnet): with the site connected, delete the source
  network in MetaMask (Settings → Networks → HyperEVM Testnet → Delete). The app adds it back
  before signing (`wallet_switchEthereumChain` 4902 → `wallet_addEthereumChain`), gas estimation
  passes, and `eth_sendTransaction` fails with 4100 — MetaMask drops the site's account permission
  for a deleted network and does not restore it when the site adds the network again.
- Case A, harness: wrap `window.ethereum.request` so `eth_sendTransaction` rejects with
  `{ code: 4100, message: "The requested account and/or method has not been authorized by the user." }`.
- Case B, harness: the same wrapper rejecting with
  `{ code: -32002, message: "Request of type 'wallet_switchEthereumChain' already pending" }`.

## Steps
1. Navigate to the base URL
1. Connect wallet using steps from `connect-wallet.md` — MetaMask.
1. Case A: delete HyperEVM Testnet in MetaMask (or install the case A harness).
1. Open `/bridge`, pick HyperEVM → Flare, fill a valid amount and click **Bridge**; approve the "Add network" popup.
1. Repeat steps 3–4 with the harness for case B.
1. Case A recovery: in MetaMask disconnect the site, connect again and repeat step 4.

## Expected Results
- [ ] Case A: the error reads "Your wallet has not authorized this account on this network. Disconnect this site in your wallet (in MetaMask: Connected sites), connect again and try again."
- [ ] Case B: the error reads "A request is already waiting in your wallet. Open your wallet, approve or reject it, then try again."
- [ ] Neither case shows "Could not coalesce error".
- [ ] A 4100 with "spam filter" in the message still reads "Your wallet blocked the request after several rejections. Wait a minute or reload the page, then try again."
- [ ] Step 6: the transfer opens the MetaMask confirmation.
- [ ] Verify: no transaction from the account on the source chain for cases A and B (explorer of the source chain).

## Edge Cases
- Does NOT test the network popup on connect — `wallet-metamask-connect-network-switch`.

## Domain References
- App (this repo): `docs/DEV_SPEC.md` (Error handling → `handleErrors`), `docs/CHANGELOG.md`
