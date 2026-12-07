import React, { useState } from "react";
import { Box, Divider, Group, Stack, Text, Title, UnstyledButton } from "@mantine/core";
import { modals } from "@mantine/modals";
import { useElementSize } from "@mantine/hooks";
import { useTranslation } from "react-i18next";
import { useRouter } from "next/router";
import { useQueryClient } from "@tanstack/react-query";
import SelectNetworkModal from "@/components/modals/SelectNetworkModal";
import AlreadyConnectedModal from "@/components/modals/AlreadyConnectedModal";
import FireblocksConnectModal from "@/components/modals/FireblocksConnectModal";
import { IWallet } from "@/config/connectors";
import { useConnectWalletModal } from "@/hooks/useWeb3Modal";
import { useWeb3 } from "@/hooks/useWeb3";
import { notifications } from "@mantine/notifications";
import { INetwork } from "@/types";
import { COINS } from "@/config/coin";
import { WALLET } from "@/constants";
import { getEvmAssetId } from "@/core/fireblocks";
import { isWalletRequestPending } from "@/utils";
import classes from "@/styles/components/elements/SelectWalletButton.module.scss";
import FAssetButton from "@/components/elements/FAssetButton";

interface ISelectWalletButton {
    wallet: IWallet;
    disabled?: boolean;
    selectNetwork?: boolean;
}

const CONNECT_FLR_MODAL = 'connect_flr_modal';

export default function SelectWalletButton({ wallet, disabled = false, selectNetwork = false }: ISelectWalletButton) {
    const [isSelectNetworkModalActive, setIsSelectNetworkModalActive] = useState<boolean>(false);
    const [isAlreadyConnectedModalActive, setIsAlreadyConnectedModalActive] = useState<boolean>(false);
    const [isFireblocksModalActive, setIsFireblocksModalActive] = useState<boolean>(false);
    const {
        connect,
        connectedWallets,
        disconnect,
        connectedCoins,
        walletConnectConnector,
        mainToken,
        getConnectedCoin
    } = useWeb3();
    const { t } = useTranslation();
    const { closeConnectWalletModal, openConnectWalletModal } = useConnectWalletModal();
    const router = useRouter();
    const queryClient = useQueryClient();
    const buttonSize = useElementSize();

    const isActive = connectedWallets.includes(wallet.id);
    const walletConnectedCoins = connectedCoins.filter(coin => coin.connectedWallet === wallet.id &&
        coin?.nativeIcon !== undefined &&
        coin?.supportedWallets?.includes(wallet.id));

    const availableOptions = COINS
        .filter(coin => coin?.supportedWallets?.includes(wallet.id) && coin.enabled)

    const isConnectedToAllNetworks = availableOptions.filter(coin => connectedCoins.map(coin => coin.type).includes(coin.type)).length === availableOptions.length;

    const openConnectFlrModal = () => {
        modals.open({
            modalId: CONNECT_FLR_MODAL,
            zIndex: 3000,
            size: 500,
            title: t('connect_flr_modal.title'),
            children: (
                <div className="px-0 sm:px-7">
                    <Title
                        order={3}
                        fw={300}
                        className="mb-3"
                    >
                        {t('connect_flr_modal.subtitle')}
                    </Title>
                    <Text fw={300}>{t('connect_flr_modal.description_label', { wallet: wallet.name })}</Text>
                    <Divider
                        className="my-8"
                        classNames={{
                            root: 'mx-[-1rem] sm:mx-[-2.7rem]'
                        }}
                    />
                    <FAssetButton
                        onClick={() => {
                            modals.closeAll();
                            openConnectWalletModal();
                        }}
                        fullWidth
                        className="hover:text-white mb-5"
                    >
                        {t('connect_flr_modal.confirm_button')}
                    </FAssetButton>
                </div>
            ),
            onClose: () => {
                modals.closeAll();
                openConnectWalletModal();
            }
        });
    }
    
    const onClick = async() => {
        try {
            if (!isActive) {
                if (isConnectedToAllNetworks) {
                    closeConnectWalletModal();
                    setIsAlreadyConnectedModalActive(true);
                    return;
                }
                if (selectNetwork) {
                    closeConnectWalletModal(false);
                    setIsSelectNetworkModalActive(true);
                    return;
                }
                // Fireblocks connects the Flare side itself where Fireblocks has the network's asset
                const isFlareFromFireblocks = wallet.id === WALLET.FIREBLOCKS && !!mainToken && getEvmAssetId(mainToken.type) !== undefined;
                if ((wallet.id === WALLET.XAMAN || wallet.id === WALLET.FIREBLOCKS) && !isFlareFromFireblocks) {
                    const isConnectedToFlr = mainToken ? getConnectedCoin(mainToken.type) !== undefined : false;
                    if (!isConnectedToFlr) {
                        closeConnectWalletModal();
                        openConnectFlrModal();
                        return;
                    }
                }
                if (wallet.id === WALLET.FIREBLOCKS) {
                    closeConnectWalletModal(false);
                    setIsFireblocksModalActive(true);
                    return;
                }

                await connect(wallet.id, []);
                queryClient.clear();
                await queryClient.invalidateQueries();
                closeConnectWalletModal();
            } else {
                await disconnect(wallet.id, false);
            }
        } catch (error: any) {
            notifications.show({
                title: t('select_wallet_button.error_title'),
                color: 'red',
                message: getConnectErrorMessage(error)
            });
            walletConnectConnector.web3Modal?.closeModal();
            closeConnectWalletModal();
        }
    }

    const getConnectErrorMessage = (error: unknown): string => {
        if (typeof error !== 'object' || error === null) return String(error);
        if ('code' in error && error.code === 4001) return t('select_wallet_button.user_rejected_request_label');
        // e.g. MetaMask's popup for this site is still open in another tab
        if (isWalletRequestPending(error)) return t('errors.wallet_request_pending_label');
        if ('name' in error && typeof error.name === 'string') return error.name;
        return 'message' in error ? String(error.message) : '';
    }

    const onCloseSelectNetworkModal = async (networks: INetwork[], isConnected: boolean) => {
        setIsSelectNetworkModalActive(false);
        if (networks.length === 0) {
            if (isConnected && wallet.id === WALLET.LEDGER && router.pathname === '/connect') {
                return;
            }

            if (isConnected && router.pathname !== '/') {
                return;
            }

            openConnectWalletModal();
            return;
        }

        try {
            await connect(wallet.id, networks);
            const connectedOnlyToFlrNetwork = networks.length === 1 && mainToken?.network?.namespace === networks[0].namespace && mainToken?.network?.chainId === networks[0].chainId;
            if (connectedOnlyToFlrNetwork) {
                openConnectWalletModal();
            }
        } catch (error: any) {
            notifications.show({
                title: t('select_wallet_button.error_title'),
                color: 'red',
                message: error.code === 4001 ? t('select_wallet_button.user_rejected_request_label') : error.name
            });
            walletConnectConnector.web3Modal?.closeModal();
            closeConnectWalletModal();
        }
    }

    const onCloseFireblocksModal = async (isConnected: boolean) => {
        setIsFireblocksModalActive(false);
        if (!isConnected) {
            openConnectWalletModal();
            return;
        }
        queryClient.clear();
        await queryClient.invalidateQueries();
    }

    const onCloseAlreadyConnectedModal = () => {
        setIsAlreadyConnectedModalActive(false);
        openConnectWalletModal();
    }

    return (
        <>
            <UnstyledButton disabled={disabled}>
                <Box
                    ref={buttonSize.ref}
                    pr="14px"
                    pl="30px"
                    p={9}
                    style={(theme) => ({
                        cursor: disabled ? 'not-allowed' : 'pointer',
                        color: isActive ? '#ffffff' : '#242425',
                    })}
                    className={`${wallet.id === WALLET.LEDGER ? classes.ledger : ''} ${classes.button} ${isActive ? classes.isActive : ''}`}
                    onClick={onClick}
                >
                    <Group
                        justify="space-between"
                        wrap="nowrap"
                    >
                        <Stack gap={0} className="whitespace-nowrap overflow-hidden">
                            <Text
                                fw={700}
                                c="var(--flr-black)"
                                className="truncate"
                            >
                                {wallet.name}
                            </Text>
                            <Text
                                c="var(--flr-black)"
                                className="truncate text-12"
                                fw={500}
                            >
                                {isActive
                                    ? t('select_wallet_button.disconnect_label')
                                    : t('select_wallet_button.connect_label')
                                }
                            </Text>
                        </Stack>
                        <div className="flex items-center">
                            {walletConnectedCoins.map((coin, index) => (
                                coin?.nativeIcon
                                    ? <div key={index}>
                                        {coin?.nativeIcon({
                                            width: '25',
                                            height: '25',
                                            className: 'ml-1',
                                            style: {
                                                border: '1.5px solid #fff',
                                                borderRadius: '100%',
                                                backgroundColor: '#fff',
                                                zIndex: 100
                                            }
                                        })}
                                    </div>
                                    : ''
                            ))}
                            <wallet.icon
                                height={'45px'}
                                width={'45px'}
                                className={`${wallet.id === WALLET.LEDGER && isActive ? classes.ledgerIcon : ''} ml-2.5 mr-1`}
                            />
                        </div>
                    </Group>
                </Box>
            </UnstyledButton>
            {selectNetwork &&
                <SelectNetworkModal
                    opened={isSelectNetworkModalActive}
                    onClose={onCloseSelectNetworkModal}
                    wallet={wallet}
                />
            }
            {wallet.id === WALLET.FIREBLOCKS &&
                <FireblocksConnectModal
                    opened={isFireblocksModalActive}
                    onClose={onCloseFireblocksModal}
                />
            }
            <AlreadyConnectedModal
                opened={isAlreadyConnectedModalActive}
                onClose={onCloseAlreadyConnectedModal}
            />
        </>
    );
}
