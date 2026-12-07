---
id: wallet-metamask-connect-network-switch
title: Wallet — MetaMask connect survives a double click and a missing network
scenario_group: wallet_connect
tags: [dev-proposal, p2, trigger-ui]
# Dev proposal from the FAsset User UI repo (docs/qa-scenarios/) — wallets, domain,
# requires and verifies are left for QA; the values to verify are the "Verify:" items
# under Expected Results.
---

# Wallet — MetaMask connect survives a double click and a missing network

## Context
Connecting MetaMask adds the app's network (Coston2 on testnet) with `wallet_addEthereumChain`
and then asks for the account. Two regressions to guard:
- A second click while MetaMask's popup is open sent another request, which MetaMask rejected with
  "Request of type 'wallet_addEthereumChain' already pending". It now waits for the open request.
- The order matters: since MetaMask 13.55 a network that a **connected** site adds is permitted
  with no accounts, and every transaction on it fails with 4100. Adding the network before the
  account is granted keeps transactions on the app's network working when MetaMask did not have it.

## Preconditions
- MetaMask with a test account and some C2FLR; the site is not connected
  (MetaMask → site icon → Disconnect).
- Case A: the app's network is in MetaMask. Case B: it is removed
  (Settings → Networks → Coston2 → Delete).

## Steps
1. Navigate to the base URL
1. Click **Connect Wallet** and click **MetaMask** twice in quick succession.
1. Approve the MetaMask popups (network, then account).
1. Send a transaction on the app's network (e.g. reserve a minting tag, or bridge Coston2 → another chain) and reject it in MetaMask.
1. Repeat steps 1–4 for case B.

## Expected Results
- [ ] Step 2: one set of popups opens; no "already pending" error is shown and the wallet connects once.
- [ ] Case B: the "Add network" popup opens first, then the account popup.
- [ ] Step 4, both cases: the MetaMask transaction confirmation opens (no "Your wallet has not authorized this account on this network …" error).
- [ ] The header shows the truncated connected address.
- [ ] Verify: wallet requests in order = `wallet_addEthereumChain`, `eth_requestAccounts` (requests logged by the harness on `window.ethereum.request`).

## Edge Cases
- A MetaMask request for the site still open in another tab: the second tab's connect shows "A request is already waiting in your wallet. Open your wallet, approve or reject it, then try again."
- Does NOT test switching the account inside MetaMask — `wallet-metamask-account-switch`.
- Does NOT test networks added before signing on other chains — `wallet-metamask-transaction-errors`.

## Domain References
- App (this repo): `docs/DEV_SPEC.md` (Supported Wallets → MetaMask connect and network), `docs/CHANGELOG.md`
