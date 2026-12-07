// EIP-1193 "unauthorized". MetaMask answers it from its spam filter and also when the site's
// permission no longer covers the account on the current network.
const WALLET_UNAUTHORIZED_CODE = 4100;
// MetaMask: a request of the same type (e.g. wallet_addEthereumChain) still waits in the wallet
const WALLET_REQUEST_PENDING_CODE = -32002;
const SPAM_FILTER_MESSAGE = /spam filter/i;

const isRecord = (value: unknown): value is Record<string, unknown> =>
    typeof value === "object" && value !== null;

// ethers wraps the wallet error as UNKNOWN_ERROR and keeps it in `error.error` (or
// `error.info.error`); other providers throw the wallet error as is.
const getWalletErrors = (error: unknown): Record<string, unknown>[] => {
    if (!isRecord(error)) return [];
    const info = error.info;
    return [error, error.error, isRecord(info) ? info.error : undefined].filter(isRecord);
};

const isSpamFilter = (walletError: Record<string, unknown>): boolean =>
    typeof walletError.message === "string" && SPAM_FILTER_MESSAGE.test(walletError.message);

// MetaMask's spam filter blocks a site after several rejected requests in a row
// ("Request blocked due to spam filter.")
export const isWalletRequestBlocked = (error: unknown): boolean => {
    return getWalletErrors(error).some(walletError =>
        walletError.code === WALLET_UNAUTHORIZED_CODE && isSpamFilter(walletError)
    );
};

// The site's permission has no account on this network — MetaMask 13.55+ grants a network a
// connected site adds without accounts (metamask-extension#47773). Reconnecting the site fixes it.
export const isWalletAccountUnauthorized = (error: unknown): boolean => {
    return getWalletErrors(error).some(walletError =>
        walletError.code === WALLET_UNAUTHORIZED_CODE && !isSpamFilter(walletError)
    );
};

export const isWalletRequestPending = (error: unknown): boolean => {
    return getWalletErrors(error).some(walletError => walletError.code === WALLET_REQUEST_PENDING_CODE);
};
