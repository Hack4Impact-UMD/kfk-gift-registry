import type { GiftStatus } from "common";

export type GiftClaimStatus = "unclaimed" | "claimed_kfk" | "claimed_donor";

export type PublishedGiftsTableRow = {
  id: string;
  giftName: string;
  listedPrice?: number;
  giftStatus: GiftStatus;
  sponsorType: GiftClaimStatus;
  price?: number;
  sponsorName?: string;
  sponsorEmail?: string;
  sponsorPhone?: string;
  childName?: string;
  parentName?: string;
  parentEmail?: string;
  parentPhone?: string;
  dateClaimed?: string;
  dateOfFulfillment?: string;
  productUrl?: string;
  privateNotes?: string;
};

/** Handlers passed to the table via `table.options.meta` for the action column. */
export type PublishedGiftsTableMeta = {
  onClaimGift: (giftId: string) => void;
  onOpenClaimDetails: (row: PublishedGiftsTableRow) => void;
  onOpenAssignDonor: (row: PublishedGiftsTableRow) => void;
  /** giftId currently being claimed (for per-row pending state), else null. */
  claimingGiftId: string | null;
};
