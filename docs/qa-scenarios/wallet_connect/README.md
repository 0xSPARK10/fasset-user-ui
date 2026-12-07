# Wallet connect scenarios — index

One folder = one `scenario_group` (QA convention); scenarios are grouped by id prefix.

## MetaMask

| Scenario | What | Priority | Trigger | Networks |
|---|---|---|---|---|
| [`wallet-metamask-connect-network-switch`](wallet-metamask-connect-network-switch.md) | Double click connects once; transactions work after the app added its network | P2 | ui | all |
| [`wallet-metamask-account-switch`](wallet-metamask-account-switch.md) | Account switched in MetaMask updates the app | P2 | ui | all |
| [`wallet-metamask-transaction-errors`](wallet-metamask-transaction-errors.md) | 4100 (site not authorized on an added network) and -32002 (already pending) messages | P2 | ui, harness | all |

Note for QA: MetaMask 13.55+ has a bug (metamask-extension#47773) — a network that a connected
site adds is permitted with no accounts, so transactions on it fail with 4100 until the site is
reconnected. Pin the MetaMask version in the test profile and expect this on remote chains the
profile does not have.
