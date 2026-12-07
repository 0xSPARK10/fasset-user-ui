import { useEffect, useRef } from "react";
import { WALLET } from "@/constants";
import { useConnectedCoin } from "@/store/coin";
import { ethers, JsonRpcSigner } from "ethers";
import { BRIDGE_COINS, BRIDGE_GAS_COIN, COINS } from "@/config/coin";
import { ICoin } from "@/types";
import i18next from "i18next";

export interface IMetaMaskConnector {
    connect: () => Promise<boolean>;
    disconnect: () => Promise<void>;
    getSigner: (token?: ICoin) => Promise<JsonRpcSigner>;
    request: ({ chainId, method, params }: { chainId: string, method: string, params: any }) => Promise<any>;
}

export default function MetaMaskConnector(): IMetaMaskConnector {
    const { addConnectedCoin, localConnectedCoins, removeConnectedCoin, updateConnectedCoin } = useConnectedCoin();
    const mainToken = COINS.find(coin => !coin.isFAssetCoin && !coin.isStableCoin && coin.enabled && coin.isMainToken);

    useEffect(() => {
        if (localConnectedCoins.length === 0) return;
        const isConnected = localConnectedCoins.filter(coin => coin.connectedWallet === WALLET.META_MASK).length > 0;
        if (!isConnected) return;

        //@ts-ignore
        const ethereum = window.ethereum;
        // MetaMask lists the selected account first; the array is empty when the wallet is locked
        // or the site is disconnected in MetaMask — the app keeps its connection then
        const onAccountsChanged = (accounts: string[]) => {
            if (accounts.length === 0) return;
            const selectedAddress = ethers.getAddress(accounts[0]);
            localConnectedCoins
                .filter(coin => coin.connectedWallet === WALLET.META_MASK)
                .forEach(connectedCoin => {
                    const address = connectedCoin.address;
                    if (!address || address === selectedAddress) return;
                    // updateConnectedCoin replaces every coin with this address, another wallet's too
                    const isSharedWithOtherWallet = localConnectedCoins.some(coin =>
                        coin.address === address && coin.connectedWallet !== WALLET.META_MASK
                    );
                    if (isSharedWithOtherWallet) return;
                    updateConnectedCoin(address, { ...connectedCoin, address: selectedAddress });
                });
        };
        ethereum.on('accountsChanged', onAccountsChanged);
        return () => ethereum.removeListener('accountsChanged', onAccountsChanged);
    }, [localConnectedCoins]);

    const getAccounts = async() => {
        //@ts-ignore
        const ethereum = window.ethereum;

        await ethereum.request({
            method: "wallet_addEthereumChain",
            params: [{
                chainId: `0x${Number(mainToken?.network?.chainId!).toString(16)}`,
                rpcUrls: [mainToken?.network?.rpcUrl],
                chainName: mainToken?.network?.name,
                nativeCurrency: {
                    name: mainToken?.nativeName,
                    symbol: mainToken?.type,
                    decimals: 18
                }
            }]
        });
        if (ethereum.providers && ethereum.providers.length > 1) {
            const provider = ethereum.providers.find((provider: { isMetaMask: boolean; }) => provider.isMetaMask);
            return await provider.request({
                method: "eth_requestAccounts",
            });
        }

        if (ethereum.isMetaMask) {
            return await ethereum.request({
                method: "eth_requestAccounts",
            });
        }

        return [];
    }

    // A second click while MetaMask's popup is open joins the running connect instead of
    // sending another request, which MetaMask rejects as "already pending"
    const pendingConnect = useRef<Promise<boolean> | null>(null);

    const connect = (): Promise<boolean> => {
        if (!pendingConnect.current) {
            pendingConnect.current = connectOnce().finally(() => {
                pendingConnect.current = null;
            });
        }
        return pendingConnect.current;
    }

    const connectOnce = async() => {
        //@ts-ignore
        const ethereum = window.ethereum;
        if (!ethereum) {
            window.open('https://metamask.io');
            return false;
        }

        try {
            const accounts = await getAccounts();
            if (accounts.length > 0 && mainToken && mainToken.enabled) {
                addConnectedCoin({
                    type: mainToken.type,
                    address: ethers.getAddress(accounts[0]),
                    connectedWallet: WALLET.META_MASK
                });

                return true;
            }
        } catch (error: any) {
            throw error;
        }

        return false;
    }

    const disconnect = async() => {
        localConnectedCoins
            .filter(coin => coin.connectedWallet === WALLET.META_MASK)
            .forEach(coin => removeConnectedCoin(coin.address!));
    }

    const getSigner = async(token?: ICoin) => {
        if (!token) {
            token = mainToken!;
        }
        // Bridge coins are FAsset OFTs (FXRP), so their `type`/`nativeName` is not
        // suitable as `nativeCurrency` for wallet_addEthereumChain — swap them for the
        // gas coin of the same chain (HYPE or ETH).
        if (BRIDGE_COINS.includes(token)) {
            const gasCoin = Object.values(BRIDGE_GAS_COIN).find(
                coin => coin.network.chainId === token?.network?.chainId
            );
            token = gasCoin ?? token;
        }

        //@ts-ignore
        const ethereum = window.ethereum;
        const targetChainId = `0x${Number(token?.network?.chainId).toString(16)}`;

        try {
            await ethereum.request({
                method: "wallet_switchEthereumChain",
                params: [{ chainId: targetChainId }]
            });
        } catch (error: any) {
            // 4902 = Unrecognized chain (MetaMask mobile wraps it in a -32603). Any other error
            // (rejected, a request already pending) must stop here — signing on the previous chain
            // fails later with a misleading error.
            const isUnrecognizedChain = error?.code === 4902 || error?.data?.originalError?.code === 4902;
            if (!isUnrecognizedChain) {
                // Already on the target chain (e.g. the switch call is unsupported or another one is
                // pending) — nothing to switch, sign as before
                const currentChainId: string = await ethereum.request({ method: 'eth_chainId' });
                if (currentChainId.toLowerCase() !== targetChainId) throw error;
            } else await ethereum.request({
                method: "wallet_addEthereumChain",
                params: [{
                    chainId: targetChainId,
                    rpcUrls: [token?.network?.rpcUrl],
                    chainName: token?.network?.name,
                    nativeCurrency: {
                        name: token?.nativeName,
                        symbol: token?.type,
                        decimals: 18
                    }
                }]
            });
        }

        // MetaMask can resolve without switching (e.g. the added chain was not switched to)
        const chainId: string = await ethereum.request({ method: 'eth_chainId' });
        if (chainId.toLowerCase() !== targetChainId) {
            throw new Error(i18next.t('errors.wallet_switch_network_label', { network: token?.network?.name }));
        }

        //@ts-ignore
        const provider = new ethers.BrowserProvider(window?.ethereum);
        return provider.getSigner();
    }

    const request = async({ chainId, method, params }: { chainId: string, method: string, params: any }) => {
        throw new Error("Unsupported")
    }

    return {
        connect: connect,
        disconnect: disconnect,
        getSigner: getSigner,
        request: request
    }
}
