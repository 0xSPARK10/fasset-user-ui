---
id: wallet-metamask-account-switch
title: Wallet — Switching the account in MetaMask updates the connected address
scenario_group: wallet_connect
tags: [dev-proposal, p2, trigger-ui]
# Dev proposal from the FAsset User UI repo (docs/qa-scenarios/) — wallets, domain,
# requires and verifies are left for QA; the values to verify are the "Verify:" items
# under Expected Results.
---

# Wallet — Switching the account in MetaMask updates the connected address

## Context
When the user selects another account in MetaMask, the app moves its MetaMask connection to that
account. Before, the handler read the wrong entry of MetaMask's account list, threw
"invalid address (argument="address", value=null …)" in the console and kept the old account —
the header showed one address while MetaMask signed with another. Regression: the console error,
or the header keeping the old address.

## Preconditions
- MetaMask with two accounts (Account 1, Account 2), both connected to the site
  (MetaMask → site icon → Edit accounts → tick both).

## Steps
1. Navigate to the base URL
1. Connect wallet using steps from `connect-wallet.md` — MetaMask with Account 1.
1. Note the address in the header.
1. In MetaMask select Account 2.
1. Open `/bridge` and check the connected address; open the browser console.
1. Lock MetaMask, then unlock it.

## Expected Results
- [ ] Step 4: the header address changes to Account 2 without a page reload.
- [ ] Step 5: balances and the bridge form use Account 2.
- [ ] No "invalid address" error in the console at any step.
- [ ] Step 6: locking MetaMask does not clear or change the connected address.
- [ ] Verify: the header address = MetaMask's selected account (`eth_accounts[0]` in the console).

## Edge Cases
- Selecting an account that is not connected to the site: MetaMask does not report it to the site, so the app keeps the previous account.
- Does NOT test the network popup on connect — `wallet-metamask-connect-network-switch`.

## Domain References
- App (this repo): `docs/DEV_SPEC.md` (Supported Wallets → MetaMask network switching), `docs/CHANGELOG.md`
