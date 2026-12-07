---
id: mint-fireblocks-register-tag
title: Mint — Register a Minting Tag from the Mint form with Fireblocks
scenario_group: mint
tags: [dev-proposal, p2, trigger-ui]
networks: [flare]
# Dev proposal from the FAsset User UI repo (docs/qa-scenarios/) — wallets, domain,
# requires and verifies are left for QA; the values to verify are the "Verify:" items
# under Expected Results.
---

# Mint — Register a Minting Tag from the Mint form with Fireblocks

## Context
Fireblocks pays XRP with a destination tag but cannot add a memo, so a direct mint with Fireblocks works only with a minting tag. With Fireblocks and a Flare wallet connected, the Mint form's destination row has no "Edit": the mint always goes to the connected Flare wallet through its tag. When that wallet has no tag, the row shows a "Register tag" button, with an error notice above the row. The button opens the tag reservation; once the tag is reserved the form fills it in and unlocks "Next", without a visit to My Tags. Other wallets do not see the button.

## Preconditions
- Flare mainnet. Fireblocks has no Coston2 asset; on testnet the Flare side must be another wallet (e.g. MetaMask on Coston2) and the button reserves the tag with that wallet.
- A Fireblocks workspace with an Editor API user, a vault holding `FLR` (reservation fee + gas) and `XRP`, and Transfer + Contract call policy rules whose signer is a person with the Fireblocks mobile app.
- The vault's Flare address has **no** minting tag (a fresh vault, or transfer its tags away on My Tags).
- No other wallet connected in the browser.

## Steps
1. Navigate to the base URL
1. Connect wallet using steps from `connect-wallet.md`, choosing Fireblocks with Flare ticked.
1. Open Mint and enter an amount.
1. Click "Register tag" in the destination row, then "Next" in the "Reserve a Minting Tag" modal.
1. Approve the transaction in the Fireblocks mobile app, then close the modal with "Done".
1. Click "Next" in the Mint form and finish the mint (approve the XRP payment in the Fireblocks mobile app).

## Expected Results
- [ ] Step 3: "Fireblocks pays only with a minting tag. Register one for this address to continue." shows above the destination row, "Minting Tag" shows "--", "Register tag" stands at the end of the row and there is no "Edit"; "Next" is disabled.
- [ ] Step 5: "Tag #N reserved successfully!"; after "Done" "Minting Tag" shows N, the button and the notice are gone (still no "Edit") and "Next" is enabled.
- [ ] Step 6: the XRP payment carries destination tag N and the FXRP arrives at the vault's Flare address.
- [ ] Verify: the tag's owner and minting recipient are the vault's Flare address (`MintingTagManager`, `MintingTagReserved` event of the reservation tx).
- [ ] Verify: vault FXRP after = before + minted amount (Flare explorer, the vault's address).

## Edge Cases
- Closing the modal with X after the success step also fills in the tag (same result as "Done").
- Rejecting the reservation in the Fireblocks mobile app → the modal shows an error, the button stays, "Next" stays disabled.
- Fireblocks connected without a Flare wallet (testnet, or Flare unticked) → the usual destination row with "Edit", no "Register tag"; in address mode the notice "Fireblocks can only pay with a minting tag. Register a tag for this address or switch to tag mode." shows.
- MetaMask, Ledger, WalletConnect, Xaman → the usual destination row with "Edit", as before.
- Does NOT test reservation from My Tags — see `tags/tags-reserve-with-fireblocks.md`.

## Domain References
- App (this repo): `docs/DEV_SPEC.md` (Fireblocks Specifics), `docs/BUSINESS_RULES.md` (Fireblocks), `docs/CHANGELOG.md`
