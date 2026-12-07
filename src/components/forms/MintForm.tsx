import React, {
	useEffect,
	useState,
	forwardRef,
	useImperativeHandle,
	useRef,
} from "react";
import {
	Divider,
	LoadingOverlay,
	Text,
	FocusTrap,
} from "@mantine/core";
import MintDestinationEditor from "@/components/forms/MintDestinationEditor";
import FireblocksMintDestination from "@/components/mint/FireblocksMintDestination";
import CryptoJS from "crypto-js";
import { useForm, UseFormReturnType } from "@mantine/form";
import { yupResolver } from "mantine-form-yup-resolver";
import * as yup from "yup";
import {
	useDebouncedCallback,
	useDebouncedValue,
	useElementSize,
	useMediaQuery,
} from "@mantine/hooks";
import { useTranslation } from "react-i18next";
import { toNumber, isZeroAddress, isValidEvmAddress } from "@/utils";
import { createLogger } from "@/utils/debug";

const log = createLogger('MINT:FORM');
import { Fees, formatInputAmount, formatFeeAmount } from "@/core/fees";
import { XamanFee } from "@/core/mint";
import { IFAssetCoin } from "@/types";
import FormAlert, { IAlertMessage } from "@/components/elements/FormAlert";
import AmountInput from "@/components/elements/AmountInput";
import FeeBreakdown from "@/components/elements/FeeBreakdown";
import { useMintFees } from "@/hooks/fees/useMintFees";
import { useWeb3 } from "@/hooks/useWeb3";
import { useUnderlyingBalance } from "@/api/balance";
import { useFassetPrice } from "@/api/user";
import { WALLET } from "@/constants";
import { useDirectMintingInfo, useMintingRecipient, useMintingCapInfo } from "@/api/minting";
import { useUserTags } from "@/api/tags";

interface IMintForm {
	isFormDisabled?: (status: boolean) => void;
	fAssetCoin: IFAssetCoin;
	refreshBalance: () => void;
	setHighMintingFee: (fee: number | undefined, transfer?: number) => void;
	onError: (alert?: IAlertMessage) => void;
	/** Fires on every amount edit, so the parent can expire alerts tied to a previous attempt. */
	onAmountChange?: () => void;
}

export type FormRef = {
	form: () => UseFormReturnType<any>;
};

const MINTING_FEE_LIMIT = 2;

const MintForm = forwardRef<FormRef, IMintForm>(
	(
		{
			isFormDisabled,
			fAssetCoin,
			refreshBalance,
			setHighMintingFee,
			onError,
			onAmountChange,
		}: IMintForm,
		ref,
	) => {
		const [transfer, setTransfer] = useState<number>();
		const [isLoading, setIsLoading] = useState<boolean>(false);
		const [isDisabled, setIsDisabled] = useState<boolean>(true);
		const [destinationMode, setDestinationMode] = useState<"address" | "tag">(
			"address",
		);
		const hasRun = useRef(false);
		const hasXamanInsufficientFunds = useRef(false);
		const hasMinAmountError = useRef(false);
		const hasMintCapError = useRef(false);
		const hasBalanceError = useRef(false);
		const skipTagLookup = useRef(false);
		const [tagForLookup, setTagForLookup] = useState("");

		const { walletConnectConnector, getConnectedCoin, mainToken } = useWeb3();
		const addressForTagLookup = mainToken?.address ?? "";
		const transferLabelSize = useElementSize();
		const { t } = useTranslation();
		const isMobile = useMediaQuery("(max-width: 640px)");

		const mintingData = useDirectMintingInfo(fAssetCoin.type);
		const mintingCapInfo = useMintingCapInfo(fAssetCoin.type);
		const fAssetPrice = useFassetPrice(fAssetCoin.type, fAssetCoin.connectedWallet === WALLET.XAMAN);

		const connectedCoin = getConnectedCoin(fAssetCoin.type);
		const underlyingBalance = useUnderlyingBalance(
			connectedCoin &&
				connectedCoin.connectedWallet === WALLET.LEDGER &&
				connectedCoin.xpub !== undefined
				? CryptoJS.AES.decrypt(
						connectedCoin.xpub!,
						process.env.XPUB_SECRET!,
					).toString(CryptoJS.enc.Utf8)
				: fAssetCoin?.address!,
			fAssetCoin.type,
			fAssetCoin?.address !== undefined,
			connectedCoin &&
				connectedCoin.connectedWallet === WALLET.LEDGER &&
				connectedCoin.xpub !== undefined,
		);

		const schema = yup.object().shape({
			amount: yup
				.number()
				.required(
					t("validation.messages.required", {
						field: t("mint_modal.form.input_label"),
					}),
				)
				.min(1),
			destinationAddress: yup.string().when("destinationMode", {
				is: "address",
				then: (s) =>
					s
						.required(
							t("validation.messages.required", {
								field: t("mint_modal.form.destination_address_label"),
							}),
						)
						.test(
							"is-valid-address",
							t("validation.messages.invalid_address"),
							(value) => isValidEvmAddress(value),
						),
				otherwise: (s) => s.optional(),
			}),
		});

		const form = useForm({
			mode: "controlled",
			initialValues: {
				amount: undefined,
				destinationAddress: mainToken?.address ?? "",
				destinationTag: "",
				resolvedAddress: "",
				addressTag: "",
				destinationMode: "address" as "address" | "tag",
			},
			validate: yupResolver(schema),
			onValuesChange: (values: any) => {
				if (values?.amount?.length === 0) {
					form.setFieldValue("amount", undefined);
				}
			},
		});

		const [debouncedTag] = useDebouncedValue(tagForLookup, 1000);
		const hasValidTransfer =
			typeof transfer === "number" && !Number.isNaN(transfer);

		const recipientQuery = useMintingRecipient(
			fAssetCoin.type,
			debouncedTag,
			debouncedTag.length > 0,
		);

		const tagsByAddressQuery = useUserTags(
			fAssetCoin.type,
			addressForTagLookup,
			addressForTagLookup.length > 0 && isValidEvmAddress(addressForTagLookup),
		);

		const hasValidAmount = () => {
			const amount = form.getValues().amount;
			return typeof amount === "number" && !Number.isNaN(amount) && amount >= minMintingAmount;
		};

		// Single source of truth for the Next button disabled state.
		// Overrides let callers pass freshly-set form values that may not yet be readable via form.getValues().
		// Fireblocks XRP transfers carry a destination tag but no memo, so address mode
		// works only when the address has a registered tag.
		const isFireblocksWithoutTag = (mode: "address" | "tag" | undefined): boolean =>
			fAssetCoin.connectedWallet === WALLET.FIREBLOCKS && mode === "address" && !form.getValues().addressTag;

		// Without a Flare wallet (Fireblocks on testnet) there is no own tag to register, so the generic editor stays
		const hasFireblocksDestination = fAssetCoin.connectedWallet === WALLET.FIREBLOCKS && addressForTagLookup !== "";

		const computeIsDisabled = (overrides: {
			destinationAddress?: string;
			resolvedAddress?: string;
			destinationMode?: "address" | "tag";
		} = {}): boolean => {
			if (hasMintCapError.current) return true;
			if (hasBalanceError.current) return true;
			if (hasXamanInsufficientFunds.current) return true;
			if (!hasValidAmount()) return true;

			const values = form.getValues() as {
				destinationMode?: "address" | "tag";
				destinationAddress?: string;
				resolvedAddress?: string;
			};
			const mode = overrides.destinationMode ?? values.destinationMode;
			if (mode === "address") {
				const addr = overrides.destinationAddress ?? values.destinationAddress;
				if (!isValidEvmAddress(addr)) return true;
				if (isFireblocksWithoutTag(mode)) return true;
			} else {
				const resolvedAddress = overrides.resolvedAddress ?? values.resolvedAddress;
				if (!resolvedAddress) return true;
			}
			return false;
		};

		// Syncs resolvedAddress form field with API result after tag lookup.
		// setFieldValue("resolvedAddress", "") is only called when value is non-empty
		// to avoid Mantine clearing the field error as a side effect.
		useEffect(() => {
			if (destinationMode !== "tag" || !debouncedTag) return;

			if (recipientQuery.data?.recipient && !isZeroAddress(recipientQuery.data.recipient)) {
				form.setFieldValue("resolvedAddress", recipientQuery.data.recipient);
				form.clearFieldError("resolvedAddress");
				if (isFormDisabled)
					isFormDisabled(
						computeIsDisabled({
							destinationMode: "tag",
							resolvedAddress: recipientQuery.data.recipient,
						}),
					);
			} else if (!recipientQuery.isFetching) {
				if (form.getValues().resolvedAddress) {
					form.setFieldValue("resolvedAddress", "");
				}
				form.setFieldError(
					"resolvedAddress",
					t("mint_modal.form.tag_no_address_error_label"),
				);
				if (isFormDisabled) isFormDisabled(true);
			}
		}, [recipientQuery.data, recipientQuery.isFetching, debouncedTag, destinationMode]); // eslint-disable-line react-hooks/exhaustive-deps

		// Syncs addressTag form field with the first registered tag found for the destination address.
		// Used to auto-display the tag in address mode (read-only).
		useEffect(() => {
			if (!addressForTagLookup) return;
			const filteredTags = tagsByAddressQuery.data?.filter((tag) => tag.mintingRecipient === addressForTagLookup)
			form.setFieldValue("addressTag", filteredTags?.[0]?.tagId ?? "");
		}, [tagsByAddressQuery.data, addressForTagLookup]); // eslint-disable-line react-hooks/exhaustive-deps

		// Disable Next button while tag is being fetched for the entered address.
		useEffect(() => {
			if (!isFormDisabled) return;
			if (tagsByAddressQuery.isFetching) {
				isFormDisabled(true);
			} else if (destinationMode === "address") {
				const addr = form.getValues().destinationAddress as string | undefined;
				isFormDisabled(
					computeIsDisabled({
						destinationMode: "address",
						destinationAddress: addr,
					}),
				);
			}
		}, [tagsByAddressQuery.isFetching]); // eslint-disable-line react-hooks/exhaustive-deps

		form.watch("destinationTag", ({ value }) => {
			if (skipTagLookup.current) {
				skipTagLookup.current = false;
				return;
			}
			setTagForLookup(value as string);
			form.setFieldValue("resolvedAddress", "");
			form.clearFieldError("resolvedAddress");
			if (isFormDisabled) isFormDisabled(true);
		});

		const handleTagSelect = (tagId: string, mintingRecipient: string) => {
			skipTagLookup.current = true;
			form.setFieldValue("destinationTag", tagId);
			form.setFieldValue("resolvedAddress", mintingRecipient);
			form.clearFieldError("resolvedAddress");
			if (isFormDisabled)
				isFormDisabled(
					computeIsDisabled({
						destinationMode: "tag",
						resolvedAddress: mintingRecipient,
					}),
				);
		};

		form.watch("destinationMode", ({ value }) => {
			const mode = value as "address" | "tag";
			setDestinationMode(mode);
			if (isFormDisabled) isFormDisabled(computeIsDisabled({ destinationMode: mode }));
		});

		form.watch("destinationAddress", ({ value }) => {
			if (form.getValues().destinationMode !== "address") return;
			if (value !== (mainToken?.address ?? "")) {
				form.setFieldValue("addressTag", "");
			}
			if (isFormDisabled)
				isFormDisabled(
					computeIsDisabled({
						destinationMode: "address",
						destinationAddress: value as string,
					}),
				);
		});

		const mintingFeeBips = Number(mintingData.data?.mintingFeeBIPS ?? 0);
		const feeRate = mintingFeeBips / 10000;
		const minimumMintingFee =
			Number(mintingData.data?.minimumMintingFeeUBA ?? 0) / 10 ** 6;
		// TODO: use API value once backend returns minMintingAmount
		// const minMintingAmount =
		// 	Number(mintingData.data?.minMintingAmount ?? 0) / 10 ** 6;
		const minMintingAmount = 10;
		const executorFee =
			Number(mintingData.data?.fassetsExecutorFee ?? 0) / 10 ** 6;

		// Fee model:
		//   systemFee    = max(totalSend × feeRate, minimumMintingFee)
		//   totalSend    = transfer + systemFee + executorFee
		//
		// Solving for systemFee when percentage case applies (systemFee = totalSend × feeRate):
		//   totalSend = transfer + totalSend × feeRate + executorFee
		//   totalSend × (1 − feeRate) = transfer + executorFee
		//   totalSend = (transfer + executorFee) / (1 − feeRate)
		//   systemFee = totalSend − transfer − executorFee
		//             = (transfer + executorFee) × feeRate / (1 − feeRate)
		//
		// effectiveMax: largest transfer that fits in availableToSpend = rawBalance − minWalletBalance − executorFee
		//   percentage case: transfer = (availableToSpend + executorFee) × (1 − feeRate) − executorFee
		//   flat-fee  case:  transfer = availableToSpend − minimumMintingFee
		//   threshold between cases: transfer where percentage fee = minimumMintingFee
		//     → transfer_threshold = minimumMintingFee / feeRate (before fee correction)
		//
		// required = minMintingAmount + minFee + executorFee + minWalletBalance
		//   minFee  = max((minMintingAmount + executorFee) × feeRate / (1 − feeRate), minimumMintingFee)
		const mintingFee = hasValidTransfer
			? Fees.mintingFee(transfer, executorFee, mintingFeeBips, minimumMintingFee)
			: undefined;
		const totalFees =
			hasValidTransfer && mintingFee !== undefined
				? mintingFee + executorFee
				: undefined;
		const feeItems = useMintFees({
			fAssetCoin,
			totalFees,
			isLoading: mintingData.isPending,
		});
		const totalSend =
			hasValidTransfer && mintingFee !== undefined
				? transfer + mintingFee + executorFee
				: undefined;
		const mintFeePercentage =
			mintingFee !== undefined && hasValidTransfer && transfer !== 0
				? (mintingFee / transfer) * 100
				: 0;
		const isMintingFeeHigh = mintFeePercentage > MINTING_FEE_LIMIT;

		const rawBalance = toNumber(underlyingBalance.data?.balance ?? "0");
		const minFee = Fees.mintingFee(minMintingAmount, executorFee, mintingFeeBips, minimumMintingFee);
		const required =
			minMintingAmount +
			minFee +
			executorFee +
			fAssetCoin.minWalletBalance;
		// Xaman adds its own fee on top of the payment — Max leaves room for it
		const xamanPrice = fAssetCoin.connectedWallet === WALLET.XAMAN ? fAssetPrice.data?.price : undefined;
		const spendable = rawBalance - fAssetCoin.minWalletBalance;
		const availableToSpend =
			(xamanPrice ? XamanFee.maxSpendable(spendable, xamanPrice) : spendable) - executorFee;
		const mintingFeeThreshold =
			feeRate > 0 ? minimumMintingFee / feeRate : Number.POSITIVE_INFINITY;
		const effectiveMax =
			availableToSpend <= 0
				? 0
				: availableToSpend <= mintingFeeThreshold + minimumMintingFee
					? Math.max(availableToSpend - minimumMintingFee, 0)
					: (availableToSpend + executorFee) * (1 - feeRate) - executorFee
		const hasMintCap =
			mintingCapInfo.data !== undefined &&
			mintingCapInfo.data.mintingCap !== "0";
		const mintCapRemaining = hasMintCap
			? Number(BigInt(mintingCapInfo.data!.mintingCap) - BigInt(mintingCapInfo.data!.totalSupply)) / 1e6
			: Infinity;
		const isMintCapReached = hasMintCap && mintCapRemaining <= 0;

		const maxAmount = (() => {
			if (underlyingBalance.data?.balance == null) return undefined;
			// Xaman: no Max until the price is known — without it Max would leave no room for Xaman's fee
			if (fAssetCoin.connectedWallet === WALLET.XAMAN && !xamanPrice) return undefined;
			if (rawBalance < required) return 0;
			if (!hasMintCap) return effectiveMax;
			const capped = Math.min(effectiveMax, Math.max(mintCapRemaining, 0));
			if (capped < effectiveMax) {
				log.log(`Max reduced for ${fAssetCoin.type}: ${effectiveMax} → ${capped} (cap remaining: ${mintCapRemaining})`);
			}
			return capped;
		})();


		const inputDescription = `${t("mint_modal.form.lots_limit_label", {
			nativeName: fAssetCoin.nativeName,
			value:
				maxAmount !== undefined
					? formatInputAmount(maxAmount, 0)
					: 0,
			tokenName: fAssetCoin.type,
		})}`;

		const labelWidth = transferLabelSize.width;

		useEffect(() => {
			if (mintingCapInfo.isLoading) return;
			if (isMintCapReached) {
				log.log(`Cap reached for ${fAssetCoin.type} — minting disabled`);
				hasMintCapError.current = true;
				setTransfer(undefined);
				onError({ msg: t("mint_modal.form.mint_cap_reached"), type: 'info' });
				if (isFormDisabled) isFormDisabled(true);
			} else if (hasMintCapError.current) {
				hasMintCapError.current = false;
				if (!hasMinAmountError.current) {
					onError();
				}
				if (isFormDisabled) isFormDisabled(computeIsDisabled());
			}
		}, [isMintCapReached, mintingCapInfo.isLoading]); // eslint-disable-line react-hooks/exhaustive-deps

		const debounceSetAmount = useDebouncedCallback(async (value) => {
			if (hasMintCapError.current) return;
			if (
				value === undefined ||
				value === null ||
				value === "" ||
				typeof value !== "number" ||
				Number.isNaN(value)
			) {
				setTransfer(undefined);
				if (isFormDisabled) isFormDisabled(true);
				return;
			}
			setTransfer(value);
			if (value > 0 && value < minMintingAmount) {
				hasMinAmountError.current = true;
				if (isFormDisabled) isFormDisabled(true);
				onError({
					msg: t("mint_modal.form.min_amount_label", {
						lotSize: minMintingAmount,
						valueToken: fAssetCoin.nativeName,
					}),
					type: "info",
				});
			} else {
				if (hasMinAmountError.current) {
					hasMinAmountError.current = false;
					onError();
				}
				if (isFormDisabled) isFormDisabled(computeIsDisabled());
			}
		}, 500);

		const checkXamanBalance = async () => {
			const response = await fAssetPrice.refetch();
			hasXamanInsufficientFunds.current = false;
			onError();

			if (response.data?.price && transfer) {
				const balance = toNumber(underlyingBalance.data?.balance!);
				let totalUsd = response.data.price * (totalSend ?? 0);
				let xamanFee = 0;

				if (totalUsd > 50000 && totalUsd <= 100000) {
					xamanFee = totalUsd * 0.001;
				} else if (totalUsd > 100000) {
					xamanFee = totalUsd * 0.0007;
				}

				totalUsd += xamanFee;
				const totalXrp = totalUsd / response.data.price;

				if (totalXrp > balance - fAssetCoin.minWalletBalance) {
					hasXamanInsufficientFunds.current = true;
					onError({
						msg: t("mint_modal.form.error_insufficient_balance_label", {
							tokenName: "XRP",
						}),
					});
				}
			}

			if (isFormDisabled) isFormDisabled(computeIsDisabled());
		};

		// Notifies parent when minting fee exceeds threshold so it can show a warning.
		// Also checks Xaman wallet balance since Xaman adds its own fee on top.
		useEffect(() => {
			if (mintingFee === undefined || mintingData.isPending) return;
			if (transfer === undefined || (minMintingAmount > 0 && transfer < minMintingAmount)) {
				setHighMintingFee(undefined);
				return;
			}
			if (isMintingFeeHigh) {
				setHighMintingFee(mintingFee, transfer);
			} else {
				setHighMintingFee(undefined);
			}

			if (fAssetCoin?.connectedWallet === WALLET.XAMAN) {
				checkXamanBalance();
			}
		}, [mintingFee, isMintingFeeHigh]); // eslint-disable-line react-hooks/exhaustive-deps

		// Shows an error and disables the form if the user's underlying balance
		// is below the minimum required to cover amount + fees + wallet reserve.
		// hasBalanceError ref prevents clearing the error on every re-render.
		useEffect(() => {
			if (!underlyingBalance.data?.balance || !mintingData.data) return;

			if (rawBalance < required) {
				hasBalanceError.current = true;
				onError({
					msg: t(
						"mint_modal.form.error_insufficient_balance_amount_is_needed_label",
						{ value: formatFeeAmount(required, fAssetCoin.decimals), tokenName: fAssetCoin.nativeName },
					),
				});
				if (isFormDisabled) isFormDisabled(true);
			} else if (hasBalanceError.current) {
				hasBalanceError.current = false;
				onError();
				if (isFormDisabled) isFormDisabled(computeIsDisabled());
			}
		}, [underlyingBalance.data, mintingData.data]); // eslint-disable-line react-hooks/exhaustive-deps

		// Runs once when underlying balance data first arrives.
		// For Ledger/UTXO wallets (balance === null): fetches UTXO addresses via WalletConnect.
		// For standard wallets: just unlocks the form.
		// hasRun ref prevents re-triggering on subsequent balance refreshes.
		useEffect(() => {
			if (!underlyingBalance.data || hasRun.current) return;

			const fetch = async () => {
				try {
					setIsDisabled(false);
					setIsLoading(true);

					if (underlyingBalance.data.balance === null) {
						await walletConnectConnector.fetchUtxoAddresses(
							fAssetCoin.network.namespace,
							fAssetCoin.network.chainId,
							fAssetCoin.address!,
						);
						return;
					}

					hasRun.current = true;
				} catch (error: any) {
					if (error.code === 4001) {
						refreshBalance();
					}
				} finally {
					setIsLoading(false);
				}
			};

			fetch();
		}, [underlyingBalance.data]); // eslint-disable-line react-hooks/exhaustive-deps

		useImperativeHandle(ref, () => ({
			form: () => form,
		}));

		form.watch("amount", ({ value }) => {
			onAmountChange?.();
			debounceSetAmount(value);
		});

		return (
			<div>
				<LoadingOverlay visible={isLoading || underlyingBalance.isPending || mintingData.isPending} />
				<FocusTrap active={true}>
					<AmountInput
						form={form}
						autoFocus
						fAssetCoin={fAssetCoin}
						maxAmount={underlyingBalance.isPending ? undefined : isMintCapReached ? 0 : maxAmount}
						allowDecimal={false}
						placeholder={mintingData.data ? `min is ${minMintingAmount}` : undefined}
						description={
							underlyingBalance.isPending || isLoading
								? t("mint_modal.form.lots_waiting_balance_label", {
										coin: fAssetCoin.nativeName,
									})
								: isDisabled
									? ""
									: inputDescription
						}
						disabled={isDisabled}
						readOnly={isMintCapReached}
						onBlur={(value) => {
							if (hasMintCapError.current || hasBalanceError.current || hasXamanInsufficientFunds.current) return;
							if (value && minMintingAmount > 0 && value < minMintingAmount) {
								onError({
									msg: t("mint_modal.form.min_amount_label", {
										lotSize: minMintingAmount,
										valueToken: fAssetCoin.nativeName,
									}),
									type: "info",
								});
							} else {
								onError();
							}
						}}
					/>
				</FocusTrap>
				<div className="flex items-center mt-2 sm:hidden">
					{fAssetCoin.icon({ width: "30", height: "30" })}
					<Text fw={500} className="text-18 mx-2">
						{transfer ? (
							formatFeeAmount(transfer, fAssetCoin.decimals)
						) : (
							<span>&mdash;</span>
						)}
					</Text>
					<Text c="var(--flr-gray)" fw={400} className="text-18">
						{fAssetCoin.symbol}
					</Text>
				</div>
				<Divider
					className="my-8"
					styles={{
						root: {
							marginLeft: isMobile ? "-1rem" : "-2.75rem",
							marginRight: isMobile ? "-1rem" : "-2.75rem",
						},
					}}
				/>
				{hasFireblocksDestination ? (
					<FireblocksMintDestination form={form} tagsQuery={tagsByAddressQuery} />
				) : (
					<>
						<MintDestinationEditor form={form} isAddressTagLoading={tagsByAddressQuery.isFetching} userTags={tagsByAddressQuery.data ?? []} onTagSelect={handleTagSelect} />
						{!tagsByAddressQuery.isFetching && isFireblocksWithoutTag(destinationMode) &&
							<FormAlert message={t("fireblocks.tag_required")} className="mt-3" />
						}
					</>
				)}
				<Divider
					className="my-8"
					styles={{
						root: {
							marginLeft: isMobile ? "-1rem" : "-2.75rem",
							marginRight: isMobile ? "-1rem" : "-2.75rem",
						},
					}}
				/>
				<div className="mt-2">
					<Text fw={400} c="var(--flr-gray)" className="mb-1 text-12 uppercase">
						{t("mint_modal.form.you_will_send_label")}
					</Text>
					<div className="flex justify-between">
						<Text className="text-16" fw={400}>
							{t("mint_modal.form.transfer_label")}
						</Text>
						<div className="flex items-center">
							{fAssetCoin.nativeIcon &&
								fAssetCoin.nativeIcon({ width: "16", height: "16" })}
							<Text className="mx-2 text-16" fw={400}>
								{transfer ? (
									formatFeeAmount(transfer, fAssetCoin.decimals)
								) : (
									<span>&mdash;</span>
								)}
							</Text>
							<Text
								ref={transferLabelSize.ref}
								className="text-16"
								fw={400}
								c="var(--flr-gray)"
								style={{ width: labelWidth > 0 ? `${labelWidth}px` : "auto" }}
							>
								{fAssetCoin.nativeName}
							</Text>
						</div>
					</div>
					<FeeBreakdown
						feesLabel={t("mint_modal.form.fees_label")}
						items={feeItems}
					/>
				</div>
			</div>
		);
	},
);

MintForm.displayName = "MintForm";
export default MintForm;
