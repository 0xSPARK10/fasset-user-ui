import { useState } from "react";
import { Grid, Loader, Text } from "@mantine/core";
import { useTranslation } from "react-i18next";
import { UseFormReturnType } from "@mantine/form";
import CopyIcon from "@/components/icons/CopyIcon";
import FAssetButton from "@/components/elements/FAssetButton";
import FormAlert from "@/components/elements/FormAlert";
import ReserveMintingTagModal from "@/components/modals/ReserveMintingTagModal";
import { truncateString } from "@/utils";
import { useUserTags } from "@/api/tags";

interface IFireblocksMintDestination {
	form: UseFormReturnType<any>;
	tagsQuery: ReturnType<typeof useUserTags>;
}

// Fireblocks XRP payments carry a destination tag but no memo, so the mint always goes to the
// connected Flare wallet through its tag — there is no address to edit.
export default function FireblocksMintDestination({ form, tagsQuery }: IFireblocksMintDestination) {
	const { t } = useTranslation();
	const [isReserveModalOpen, setIsReserveModalOpen] = useState(false);
	const { destinationAddress: address, addressTag: tag } = form.getValues();
	const isTagLoading = tagsQuery.isFetching;
	// A failed lookup is not a missing tag: offering a reservation then could make the user pay for a second tag
	const isTagMissing = !isTagLoading && !tagsQuery.isError && !tag;

	// Set directly because the tags API can lag behind the chain, and the button would invite a second reservation
	const handleTagReserved = (reservedTag: number) => {
		form.setFieldValue("addressTag", String(reservedTag));
		tagsQuery.refetch();
	};

	return (
		<>
			{isTagMissing && <FormAlert message={t("fireblocks.tag_register_hint")} />}
			<Grid align="center">
				<Grid.Col span={{ base: 12, xs: isTagMissing ? 9 : 8 }}>
					<Text c="var(--flr-gray)" className="text-12">
						{t("mint_modal.form.destination_address_label")}
					</Text>
					<div className="flex items-center min-w-0 mr-3">
						<Text className="block text-15 truncate" fw={400}>
							{truncateString(address, 16, 16)}
						</Text>
						<CopyIcon text={address} color="#AFAFAF" />
					</div>
				</Grid.Col>

				{isTagMissing ? (
					<Grid.Col span={{ base: 12, xs: 3 }} className="flex sm:justify-end">
						<FAssetButton size="sm" onClick={() => setIsReserveModalOpen(true)}>
							{t("fireblocks.register_tag_button")}
						</FAssetButton>
					</Grid.Col>
				) : (
					<Grid.Col span={{ base: 12, xs: 2 }}>
						<Text c="var(--flr-gray)" className="text-12 uppercase">
							{t("mint_modal.form.minting_tag_label")}
						</Text>
						{isTagLoading ? (
							<Loader size={14} />
						) : (
							<Text c="var(--flr-gray)" className="text-16">
								{tag || "--"}
							</Text>
						)}
					</Grid.Col>
				)}
			</Grid>
			<ReserveMintingTagModal
				opened={isReserveModalOpen}
				onClose={() => setIsReserveModalOpen(false)}
				onSuccess={handleTagReserved}
			/>
		</>
	);
}
