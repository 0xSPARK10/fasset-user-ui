import React, { useEffect, useMemo, useRef, useState } from "react";
import {
    Stepper,
    Title,
    Text,
    Divider,
    lighten
} from "@mantine/core";
import { modals } from "@mantine/modals";
import {
    IconCheck,
    IconCircleCheck,
    IconFilePlus,
} from "@tabler/icons-react";
import { useTranslation } from "react-i18next";
import MintWaitingModal from "@/components/modals/MintWaitingModal";
import LedgerConfirmTransactionCard from "@/components/cards/LedgerConfirmTransactionCard";
import WalletConnectOpenWalletCard from "@/components/cards/WalletConnectOpenWalletCard";
import XamanOpenWalletCard from "@/components/cards/XamanOpenWalletCard";
import FireblocksPaymentCard from "@/components/cards/FireblocksPaymentCard";
import { IFAssetCoin } from "@/types";
import { Fees } from "@/core/fees";
import { IAlertMessage } from "@/components/elements/FormAlert";
import { getWalletId, WALLET } from "@/constants";
import { useSignTransaction } from "@/hooks/useContracts";
import { showErrorNotification } from "@/hooks/useNotifications";
import { useDirectMintingInfo, useRequestMinting } from "@/api/minting";
import { XRP_NAMESPACE } from "@/config/networks";
import { createLogger } from "@/utils/debug";
import { useNativeBalance, useUnderlyingBalance } from "@/api/balance";
import { useWeb3 } from "@/hooks/useWeb3";
import { isMobile } from "react-device-detect";
import MintLimitReachedModal from "../modals/MintLimitReachedModal";
import { useModalGuard } from "@/hooks/useModalGuard";
import FAssetButton from "@/components/elements/FAssetButton";

const log = createLogger('MINT');

const FINISHED_MODAL = "finished_modal";
const STEP_WALLET_PAYMENT = 0;
const STEP_WALLET_COMPLETED = 1;
const DIRECT_MINTING_EX_PREFIX = "4642505266410021"; // type = DIRECT_MINTING_EX

interface IConfirmStepper {
    opened: boolean;
    fAssetCoin: IFAssetCoin;
    formValues: any;
    onError: (alert?: IAlertMessage) => void;
    onClose: (isWaitingMintModalActive: boolean) => void;
    // Bridge page wording: no "open your wallet app" sentence, the step says where the XRP goes
    isBridgePage?: boolean;
}

// Tag mode sends the tag the user typed; address mode sends the address's registered tag, if any.
function getMintTag(formValues: { destinationMode?: string; destinationTag?: string; addressTag?: string }): string {
    return (formValues.destinationMode === "tag" ? formValues.destinationTag : formValues.addressTag) ?? "";
}

function encodeDirectMintingMemo(recipient: string, executor: string) {
    const normalize = (addr: string) => (addr ?? "").toLowerCase().replace(/^0x/, "");
    const r = normalize(recipient);
    const e = normalize(executor);
    // Both must be 20-byte (40 hex char) EVM addresses; fail loudly rather than
    // emit a malformed (too-short) memo if the executor is missing.
    if (r.length !== 40 || e.length !== 40) {
        throw new Error("Invalid recipient or executor address for direct minting memo");
    }
    // DIRECT_MINTING_EX memo: prefix(8B) + recipient(20B) + executor(20B) = 48 bytes, no padding.
    return `0x${DIRECT_MINTING_EX_PREFIX}${r}${e}`.toUpperCase();
}

export default function ConfirmStepper({
    opened,
    fAssetCoin,
    formValues,
    onError,
    onClose,
    isBridgePage = false,
}: IConfirmStepper) {
    const [currentStep, setCurrentStep] = useState<number>(STEP_WALLET_PAYMENT);
    const [isMintWaitingModalActive, setIsMintWaitingModalActive] = useState<boolean>(false);
    const [delayTimestamp, setDelayTimestamp] = useState<number | null>(null);
    const [signedTransactionTxHash, setSignedTransactionTxHash] = useState<string>();
    const [transferredAssetAmount, setTransferredAssetAmount] = useState<number>();
    const [isLoading, setIsLoading] = useState<boolean>(false);
    const isMintRequestActive = useRef<boolean>(false);

    const { t } = useTranslation();
    const { mainToken } = useWeb3();
    const { run } = useModalGuard(opened);

    const nativeBalances = useNativeBalance(mainToken?.address ?? "", false);
    const underlyingBalance = useUnderlyingBalance(fAssetCoin.address!, fAssetCoin.type, false);
    const signTransaction = useSignTransaction(fAssetCoin.address!);
    const isFireblocks = fAssetCoin.connectedWallet === WALLET.FIREBLOCKS;
    // Fireblocks needs the core vault address up front to check its whitelist
    const directMintingInfo = useDirectMintingInfo(fAssetCoin.type, isFireblocks);
    const requestMinting = useRequestMinting();

    const fireblocksTag = getMintTag(formValues ?? {});
    const fireblocksTarget = directMintingInfo.data?.paymentAddress && fireblocksTag
        ? { address: directMintingInfo.data.paymentAddress, tag: Number(fireblocksTag) }
        : undefined;

    const paymentAmount = useMemo(() => {
        if (!formValues?.amount || !directMintingInfo.data) return "";

        return Fees.mintPaymentRaw(
            Number(formValues.amount),
            fAssetCoin.contractDecimals ?? 6,
            directMintingInfo.data.mintingFeeBIPS,
            directMintingInfo.data.minimumMintingFeeUBA,
            directMintingInfo.data.fassetsExecutorFee,
        );
    }, [directMintingInfo.data, fAssetCoin.contractDecimals, formValues?.amount]);

    useEffect(() => {
        if (
            fAssetCoin.connectedWallet === WALLET.LEDGER ||
            isFireblocks ||
            (fAssetCoin.connectedWallet === WALLET.XAMAN && isMobile)
        ) {
            return;
        }

        void submitDirectMintPayment();
    }, []); // eslint-disable-line react-hooks/exhaustive-deps

    const handleFinish = async (txId: string) => {
        setCurrentStep(STEP_WALLET_COMPLETED);
        setSignedTransactionTxHash(txId);

        await run(async (assertOpen) => {
            await new Promise(resolve => setTimeout(resolve, 1000));
            assertOpen();
            setIsMintWaitingModalActive(true);
            onClose(true);
        });
    };

    const submitDirectMintPayment = async () => {
        if (isMintRequestActive.current) return;

        try {
            isMintRequestActive.current = true;
            setIsLoading(true);
            setTransferredAssetAmount(Number(formValues.amount));

            const directMintingResponse =
                directMintingInfo.data ?? (await directMintingInfo.refetch()).data;

            if (!directMintingResponse?.paymentAddress) {
                throw new Error(t("errors.try_reconnecting_label"));
            }

            const isTagMode = formValues.destinationMode === "tag";
            const tagToSend = getMintTag(formValues);
            const useTag = !!tagToSend;
            const paymentReference = !useTag && formValues.destinationAddress
                ? encodeDirectMintingMemo(
                    formValues.destinationAddress,
                    directMintingResponse.executorAddress,
                  )
                : undefined;

            log.log('tag resolution:', {
                mode: isTagMode ? 'tag-mode (user entered)' : (tagToSend ? 'address-mode (auto addressTag)' : 'address-mode (memo fallback)'),
                tagToSend: tagToSend || '(none)',
                useTag,
                paymentReference: paymentReference ?? '(none)',
            });
            log.log('submitDirectMintPayment params:', {
                network: fAssetCoin.network.namespace,
                destination: directMintingResponse.paymentAddress,
                amount: paymentAmount,
                paymentReference,
                destinationTag: useTag ? tagToSend : undefined,
                userAddress: fAssetCoin.address,
                isTagMode,
                formAmount: formValues.amount,
            });

            const signTransactionResponse = await signTransaction.mutateAsync({
                network: fAssetCoin.network,
                destination: directMintingResponse.paymentAddress,
                amount: paymentAmount,
                paymentReference: paymentReference,
                destinationTag: useTag ? tagToSend : undefined,
                userAddress: fAssetCoin.address!,
            });
            log.log('signTransaction raw response:', JSON.stringify(signTransactionResponse, null, 2));

            const txId = fAssetCoin.network.namespace === XRP_NAMESPACE
                ? signTransactionResponse?.tx_json?.hash
                : signTransactionResponse.txid;
            log.log('extracted txId:', txId, '| namespace:', fAssetCoin.network.namespace);

            const walletRegistrationPayload = {
                userUnderlyingAddress: fAssetCoin.address!,
                userAddress: mainToken?.address!,
                underlyingWalletId: getWalletId(fAssetCoin.connectedWallet),
                nativeWalletId: getWalletId(mainToken?.connectedWallet),
            };
            log.log('wallet registration request:', walletRegistrationPayload);
            try {
                await requestMinting.mutateAsync(walletRegistrationPayload);
                log.log('wallet registration succeeded');
            } catch (registrationError) {
                log.log('wallet registration failed (non-fatal):', registrationError);
            }

            await handleFinish(txId);

        } catch (error: any) {
            if (error.code === 4001) {
                onError({ msg: t("notifications.request_rejected_by_user_label") });
            } else if (error.cause === "ledger") {
                showErrorNotification(error.message);
            } else if (typeof error?.message === "string" && error.message.startsWith("fireblocks.")) {
                onError({ msg: t(error.message) });
            } else {
                onError({ msg: error?.response?.data?.message ?? error.message });
            }
        } finally {
            isMintRequestActive.current = false;
            setIsLoading(false);
        }
    };

    const onCloseMintWaitingModal = (isCompleted: boolean) => {
        setIsMintWaitingModalActive(false);
        onClose(false);
        nativeBalances.refetch();
        underlyingBalance.refetch();

        if (isCompleted) {
            modals.open({
                modalId: FINISHED_MODAL,
                size: 500,
                title: t("mint_modal.title", { coinName: fAssetCoin.type }),
                children: (
                    <div className="px-7">
                        <Text
                            className="text-24"
                            fw={300}
                            c="var(--flr-black)"
                        >
                            {t("mint_modal.finished_modal.title")}
                        </Text>
                        <div className="flex items-center mt-5">
                            <IconCircleCheck
                                color="var(--mantine-color-black)"
                                className="mr-3"
                                size={40}
                            />
                            <Text
                                className="text-16"
                                fw={400}
                                c="var(--flr-black)"
                            >
                                {t("mint_modal.finished_modal.description_label")}
                            </Text>
                        </div>
                        <Divider
                            className="my-8"
                            styles={{
                                root: {
                                    marginLeft: "-2.7rem",
                                    marginRight: "-2.7rem"
                                }
                            }}
                        />
                        <FAssetButton
                            onClick={() => { modals.close(FINISHED_MODAL); }}
                            fullWidth
                            className="hover:text-white mb-5"
                        >
                            {t("mint_modal.return_to_home_button")}
                        </FAssetButton>
                    </div>
                ),
                centered: true
            });
        }
    };

    return (
        <div>
            <Title
                className="text-24"
                fw={300}
                c="var(--flr-black)"
            >
                 {t(isBridgePage ? "bridge_modal.confirm_step_title" : "mint_modal.confirm_step_title")}
            </Title>
            {/* Fireblocks is approved in the workspace, not a wallet app; its card says so */}
            {!isBridgePage && !isFireblocks &&
                <Text
                    className="my-5 text-16"
                    fw={400}
                    c="var(--flr-black)"
                >
                    {t("mint_modal.confirm_step_description")}
                </Text>
            }
            <Stepper
                className={isBridgePage ? "mt-5" : undefined}
                active={currentStep}
                iconSize={32}
                size="sm"
                orientation="vertical"
                classNames={{
                    stepDescription: "max-w-[300px]"
                }}
            >
                <Stepper.Step
                    label={
                        <Text
                            className="text-14"
                            fw={500}
                            c="var(--flr-black)"
                        >
                            {t("mint_modal.title", { coinName: fAssetCoin.type })}
                        </Text>
                    }
                    description={
                        <Text
                            className="text-12"
                            fw={400}
                            c={lighten("var(--flr-gray)", 0.378)}
                        >
                            {isBridgePage
                                ? t("bridge_modal.mint_step_description", { tokenName: fAssetCoin.nativeName, fAsset: fAssetCoin.type })
                                : t("mint_modal.confirm_deposit_label", { tokenName: fAssetCoin.nativeName })
                            }
                        </Text>
                    }
                    icon={
                        <IconFilePlus size={16} />
                    }
                    completedIcon={
                        <IconCheck
                            size={16}
                            color="var(--flr-black)"
                        />
                    }
                    loading={currentStep === STEP_WALLET_PAYMENT}
                />
            </Stepper>
            {currentStep === STEP_WALLET_PAYMENT && fAssetCoin?.connectedWallet === WALLET.LEDGER &&
                <>
                    <Divider
                        className="my-8"
                        classNames={{
                            root: "mx-[-1rem] sm:mx-[-2.7rem]"
                        }}
                    />
                    <LedgerConfirmTransactionCard
                        appName={fAssetCoin?.network?.ledgerApp!}
                        onClick={submitDirectMintPayment}
                        isLoading={isLoading}
                        isDisabled={isLoading}
                    />
                </>
            }
            {currentStep === STEP_WALLET_PAYMENT && fAssetCoin?.connectedWallet === WALLET.WALLET_CONNECT &&
                <>
                    <Divider
                        className="my-8"
                        classNames={{
                            root: "mx-[-1rem] sm:mx-[-2.7rem]"
                        }}
                    />
                    <WalletConnectOpenWalletCard />
                </>
            }
            {currentStep === STEP_WALLET_PAYMENT && isFireblocks &&
                <FireblocksPaymentCard
                    target={fireblocksTarget}
                    isTargetError={directMintingInfo.isError}
                    onPay={submitDirectMintPayment}
                    isPaying={isLoading}
                />
            }
            {currentStep === STEP_WALLET_PAYMENT && fAssetCoin?.connectedWallet === WALLET.XAMAN &&
                <XamanOpenWalletCard
                    onClick={submitDirectMintPayment}
                    confirmButton={isMobile}
                    isLoading={isLoading}
                />
            }
            <MintWaitingModal
                opened={isMintWaitingModalActive}
                onClose={(isCompleted) => onCloseMintWaitingModal(isCompleted)}
                onDelayed={(timestamp) => { setIsMintWaitingModalActive(false); setDelayTimestamp(timestamp); }}
                txHash={isMintWaitingModalActive ? signedTransactionTxHash! : ""}
                transferredAssetAmount={isMintWaitingModalActive ? transferredAssetAmount! : 0}
                fAssetCoin={fAssetCoin}
            />
            <MintLimitReachedModal
                opened={delayTimestamp !== null}
                onClose={() => {
                    setDelayTimestamp(null);
                    onClose(false);
                }}
                resumedTimestamp={delayTimestamp ?? 0}
            />
        </div>
    );
}
