/* Backend server functions for KFK staff-created gift claims.
 *
 * Staff claims reuse the existing `"kfk"` claim variant (no donorId). These
 * functions mirror the donor lifecycle handlers in `donor.ts`, but they locate
 * the active claim by giftId (not donorId) and are gated to staff roles. Each
 * mutation refuses to touch a `"donor"` claim so donor-owned gifts can only be
 * managed from the donor account. The exceptions are the explicit admin
 * overrides (`adminSetGiftStatus`, `adminAssignGiftDonor`).
 */
import { logger } from "@sentry/tanstackstart-react";
import { createServerFn } from "@tanstack/react-start";
import z from "zod";
import admin from "firebase-admin";
import { DateTime } from "luxon";
import { v7 as uuidv7 } from "uuid";
import type { Address, Claim, Gift } from "common";
import { GiftStatusSchema, UserRole } from "common";
import { getServerDB } from "@/lib/firebase.server";
import { requireRolesMiddleware } from "@/server/middleware/authMiddleware";
import { assertGiftDriveActive } from "@/server/services/giftDriveService.server";
import {
  publishNotification,
  createNotificationMessage,
} from "@/server/services/notificationService.server";
import { sendDonorPostClaimConfirmationEmail } from "@/server/services/donorClaimEmailService.server";
import { loadGifts } from "./donor";

const staffRolesMiddleware = requireRolesMiddleware([
  UserRole.DIRECTOR,
  UserRole.ADMIN,
  UserRole.VOLUNTEER,
]);

const giftIdSchema = z.object({
  giftId: z.string().min(1),
});

const updateTrackingNumberSchema = z.object({
  giftId: z.string().min(1),
  trackingNumber: z.string(),
});

const KFK_SPONSOR_NAME = "KFK Team";

const TRACKING_ALLOWED_STATUSES = ["PURCHASED", "DELIVERED", "RECEIVED"];

/**
 * Reads the single active claim for a gift inside a transaction and asserts it
 * is a KFK (staff) claim. Reads must happen before any writes in a Firestore
 * transaction, so call this before issuing updates.
 */
async function getActiveKfkClaim(
  tx: FirebaseFirestore.Transaction,
  db: ReturnType<typeof getServerDB>,
  giftId: string,
): Promise<{
  doc: FirebaseFirestore.QueryDocumentSnapshot<Claim>;
  claim: Claim;
}> {
  const snapshot = await tx.get(
    db.claims.where("giftId", "==", giftId).where("active", "==", true),
  );
  const doc = snapshot.docs[0];
  const claim = doc?.data();

  if (!doc || !claim) {
    throw new Error("Active claim not found for this gift");
  }

  if (claim.claimType !== "kfk") {
    throw new Error(
      "This gift was claimed by a donor and cannot be managed here",
    );
  }

  return { doc, claim };
}

export const claimGiftAsKFK = createServerFn({ method: "POST" })
  .middleware([staffRolesMiddleware])
  .inputValidator(giftIdSchema)
  .handler(async ({ data, context }) => {
    const db = getServerDB();

    const result = await db._instance.runTransaction(async (tx) => {
      const { gifts, driveId } = await loadGifts(tx, db, [data.giftId]);
      const gift = gifts[0];

      await assertGiftDriveActive(tx, driveId);

      if (gift.status !== "AVAILABLE") {
        throw new Error(
          `Gift ${gift.id} is not available (status: ${gift.status})`,
        );
      }

      const childSnap = await tx.get(db.children.doc(gift.childId));
      const child = childSnap.data();

      const claimedAt = DateTime.utc().toISO();
      const claim: Claim = {
        id: uuidv7(),
        claimType: "kfk",
        giftId: gift.id,
        childId: gift.childId,
        driveId,
        claimedAt,
        active: true,
      };

      tx.update(db.gifts.doc(gift.id), {
        status: "CLAIMED",
      });

      tx.set(db.claims.doc(claim.id), claim);

      if (child) {
        const message = createNotificationMessage(
          "GIFT_CLAIMED",
          child.name,
          KFK_SPONSOR_NAME,
        );

        await publishNotification(tx, {
          familyId: child.familyId,
          childId: gift.childId,
          type: "GIFT_CLAIMED",
          message,
          giftId: gift.id,
          createdAt: claimedAt,
          driveId,
          read: false,
        });
      }

      return { claim };
    });

    logger.info("Staff claimed gift for KFK", {
      staffId: context.authUser.uid,
      giftId: data.giftId,
    });
    return result;
  });

export const markKFKGiftPurchased = createServerFn({ method: "POST" })
  .middleware([staffRolesMiddleware])
  .inputValidator(giftIdSchema)
  .handler(async ({ data, context }) => {
    const db = getServerDB();

    const result = await db._instance.runTransaction(async (tx) => {
      const giftRef = db.gifts.doc(data.giftId);
      const giftDoc = await tx.get(giftRef);
      const gift = giftDoc.data();

      if (!gift) {
        throw new Error("Gift not found");
      }

      if (
        gift.status === "PURCHASED" ||
        gift.status === "DELIVERED" ||
        gift.status === "RECEIVED"
      ) {
        return gift;
      }

      if (gift.status !== "CLAIMED") {
        throw new Error(
          `Gift cannot be marked purchased (status: ${gift.status})`,
        );
      }

      const { doc: claimDoc, claim } = await getActiveKfkClaim(
        tx,
        db,
        data.giftId,
      );

      tx.update(giftRef, { status: "PURCHASED" });

      if (!claim.purchaseConfirmation?.date) {
        tx.update(claimDoc.ref, {
          "purchaseConfirmation.date": new Date().toISOString(),
        });
      }

      return { ...gift, status: "PURCHASED" as const };
    });

    logger.info("Staff marked KFK gift purchased", {
      staffId: context.authUser.uid,
      giftId: data.giftId,
    });
    return result;
  });

export const markKFKGiftDelivered = createServerFn({ method: "POST" })
  .middleware([staffRolesMiddleware])
  .inputValidator(giftIdSchema)
  .handler(async ({ data, context }) => {
    const db = getServerDB();

    const result = await db._instance.runTransaction(async (tx) => {
      const giftRef = db.gifts.doc(data.giftId);
      const giftDoc = await tx.get(giftRef);
      const gift = giftDoc.data();

      if (!gift) {
        throw new Error("Gift not found");
      }

      if (gift.status === "DELIVERED" || gift.status === "RECEIVED") {
        return gift;
      }

      if (gift.status !== "PURCHASED") {
        throw new Error(
          `Gift cannot be marked delivered (status: ${gift.status})`,
        );
      }

      const { doc: claimDoc } = await getActiveKfkClaim(tx, db, data.giftId);

      tx.update(giftRef, { status: "DELIVERED" });
      tx.update(claimDoc.ref, {
        deliveryConfirmed: {
          date: new Date().toISOString(),
          documentationUrl: "",
          verified: false,
        },
      });

      return { ...gift, status: "DELIVERED" as const };
    });

    logger.info("Staff marked KFK gift delivered", {
      staffId: context.authUser.uid,
      giftId: data.giftId,
    });
    return result;
  });

export const updateKFKTrackingNumber = createServerFn({ method: "POST" })
  .middleware([staffRolesMiddleware])
  .inputValidator(updateTrackingNumberSchema)
  .handler(async ({ data, context }) => {
    const db = getServerDB();
    const trackingNumber = data.trackingNumber.trim();

    const result = await db._instance.runTransaction(async (tx) => {
      const giftDoc = await tx.get(db.gifts.doc(data.giftId));
      const gift = giftDoc.data();

      if (!gift) {
        throw new Error("Gift not found");
      }

      if (!TRACKING_ALLOWED_STATUSES.includes(gift.status)) {
        throw new Error(
          `Gift cannot accept a tracking number (status: ${gift.status})`,
        );
      }

      const { doc: claimDoc, claim } = await getActiveKfkClaim(
        tx,
        db,
        data.giftId,
      );

      tx.update(claimDoc.ref, {
        purchaseConfirmation: {
          date: claim.purchaseConfirmation?.date ?? new Date().toISOString(),
          documentationUrl: claim.purchaseConfirmation?.documentationUrl ?? "",
          verified: claim.purchaseConfirmation?.verified ?? false,
          ...(trackingNumber ? { trackingNumber } : {}),
        },
      });

      return { giftId: gift.id, trackingNumber };
    });

    logger.info("Staff updated KFK gift tracking number", {
      staffId: context.authUser.uid,
      giftId: data.giftId,
    });
    return result;
  });

export const unclaimKFKGift = createServerFn({ method: "POST" })
  .middleware([staffRolesMiddleware])
  .inputValidator(giftIdSchema)
  .handler(async ({ data, context }) => {
    const db = getServerDB();

    await db._instance.runTransaction(async (tx) => {
      const { gifts, driveId } = await loadGifts(tx, db, [data.giftId]);
      const gift = gifts[0];

      await assertGiftDriveActive(tx, driveId);

      if (gift.status !== "CLAIMED") {
        throw new Error(
          "Only claimed gifts that have not been purchased can be unclaimed.",
        );
      }

      const { doc: claimDoc } = await getActiveKfkClaim(tx, db, data.giftId);

      tx.update(db.gifts.doc(gift.id), {
        status: "AVAILABLE",
        claimedByDonorId: admin.firestore.FieldValue.delete(),
      });
      tx.update(claimDoc.ref, { active: false });
    });

    logger.info("Staff unclaimed KFK gift", {
      staffId: context.authUser.uid,
      giftId: data.giftId,
    });
  });

const setGiftStatusSchema = z.object({
  giftId: z.string().min(1),
  status: GiftStatusSchema,
});

/**
 * Manual admin override to set a gift's status directly, regardless of who
 * claimed it (donor or KFK).
 */
export const adminSetGiftStatus = createServerFn({ method: "POST" })
  .middleware([staffRolesMiddleware])
  .inputValidator(setGiftStatusSchema)
  .handler(async ({ data, context }) => {
    const db = getServerDB();
    const giftRef = db.gifts.doc(data.giftId);

    const { previousStatus, releasedClaimIds } =
      await db._instance.runTransaction(async (tx) => {
        const giftDoc = await tx.get(giftRef);
        if (!giftDoc.exists) {
          throw new Error("Gift not found");
        }

        if (data.status !== "AVAILABLE") {
          tx.update(giftRef, { status: data.status });
          return {
            previousStatus: giftDoc.data()?.status,
            releasedClaimIds: [],
          };
        }

        // Making a gift available again releases it: end every active claim
        // so the next claimant becomes the gift's only active claim.
        const activeClaims = await tx.get(
          db.claims
            .where("giftId", "==", data.giftId)
            .where("active", "==", true),
        );

        tx.update(giftRef, {
          status: "AVAILABLE",
          claimedByDonorId: admin.firestore.FieldValue.delete(),
        });
        for (const claimDoc of activeClaims.docs) {
          tx.update(claimDoc.ref, { active: false });
        }

        return {
          previousStatus: giftDoc.data()?.status,
          releasedClaimIds: activeClaims.docs.map((doc) => doc.id),
        };
      });

    logger.info("Staff manually set gift status", {
      staffId: context.authUser.uid,
      giftId: data.giftId,
      previousStatus,
      status: data.status,
      releasedClaimIds: releasedClaimIds.join(","),
    });

    return { giftId: data.giftId, status: data.status };
  });

const assignGiftDonorSchema = z.object({
  giftId: z.string().min(1),
  donorId: z.string().min(1),
});

/**
 * Admin override to make an existing donor account the sponsor of a gift,
 * whatever its current claim state (unclaimed, KFK, or another donor).
 *
 * Any active claim is ended and replaced by a new donor claim, so the claim
 * history keeps who held the gift before. Purchase/delivery progress moves to
 * the new claim, which leaves the gift's status unchanged. An unclaimed gift
 * becomes CLAIMED. The newly assigned donor gets the same confirmation email
 * as a donor who claimed the gift themselves.
 */
export const adminAssignGiftDonor = createServerFn({ method: "POST" })
  .middleware([staffRolesMiddleware])
  .inputValidator(assignGiftDonorSchema)
  .handler(async ({ data, context }) => {
    const db = getServerDB();
    const giftRef = db.gifts.doc(data.giftId);

    const result = await db._instance.runTransaction(async (tx) => {
      const gift = (await tx.get(giftRef)).data();
      if (!gift) {
        throw new Error("Gift not found");
      }

      const donor = (await tx.get(db.users.doc(data.donorId))).data();
      if (!donor || donor.role !== UserRole.DONOR) {
        throw new Error("Donor account not found");
      }

      const activeClaims = await tx.get(
        db.claims.where("giftId", "==", gift.id).where("active", "==", true),
      );
      const previousClaim = activeClaims.docs[0]?.data();

      if (
        previousClaim?.claimType === "donor" &&
        previousClaim.donorId === donor.id &&
        activeClaims.size === 1
      ) {
        return {
          previousClaimIds: [],
          claim: previousClaim,
          donor,
          changed: false,
        };
      }

      const child =
        gift.status === "AVAILABLE"
          ? (await tx.get(db.children.doc(gift.childId))).data()
          : undefined;

      const claimedAt = DateTime.utc().toISO();
      const claim: Claim = {
        id: uuidv7(),
        claimType: "donor",
        giftId: gift.id,
        childId: gift.childId,
        donorId: donor.id,
        driveId: gift.giftDrive,
        claimedAt,
        active: true,
        // An unclaimed gift starts fresh; otherwise keep the lifecycle progress.
        ...(gift.status !== "AVAILABLE" && previousClaim
          ? {
              purchaseConfirmation: previousClaim.purchaseConfirmation,
              deliveryConfirmed: previousClaim.deliveryConfirmed,
              receivedAt: previousClaim.receivedAt,
              expectedDeliveryDate: previousClaim.expectedDeliveryDate,
            }
          : {}),
      };

      for (const claimDoc of activeClaims.docs) {
        tx.update(claimDoc.ref, { active: false });
      }
      tx.set(db.claims.doc(claim.id), claim);
      tx.update(giftRef, {
        claimedByDonorId: donor.id,
        ...(gift.status === "AVAILABLE" ? { status: "CLAIMED" as const } : {}),
      });

      if (child) {
        await publishNotification(tx, {
          familyId: child.familyId,
          childId: gift.childId,
          type: "GIFT_CLAIMED",
          message: createNotificationMessage(
            "GIFT_CLAIMED",
            child.name,
            donor.name,
          ),
          giftId: gift.id,
          createdAt: claimedAt,
          driveId: gift.giftDrive,
          read: false,
        });
      }

      return {
        previousClaimIds: activeClaims.docs.map((doc) => doc.id),
        claim,
        donor,
        changed: true,
      };
    });

    logger.info("Staff assigned gift to donor", {
      staffId: context.authUser.uid,
      giftId: data.giftId,
      donorId: data.donorId,
      previousClaimIds: result.previousClaimIds.join(","),
    });

    if (result.changed) {
      await sendDonorPostClaimConfirmationEmail(result.donor, [result.claim]);
    }

    return { claim: result.claim };
  });

export type StaffGiftClaimDetails = {
  gift: Gift;
  claim: Claim | null;
  child: { id: string; name: string } | null;
  family: {
    contactName: string;
    email: string;
    phone: string;
    address: Address;
  } | null;
  donor: { name: string; phone?: string } | null;
};

export const getStaffGiftClaimDetails = createServerFn({ method: "GET" })
  .middleware([staffRolesMiddleware])
  .inputValidator(giftIdSchema)
  .handler(async ({ data }): Promise<StaffGiftClaimDetails> => {
    const db = getServerDB();

    const giftDoc = await db.gifts.doc(data.giftId).get();
    const gift = giftDoc.data();

    if (!gift) {
      throw new Error("Gift not found");
    }

    const childDoc = await db.children.doc(gift.childId).get();
    const child = childDoc.data();

    const family = child
      ? (await db.families.doc(child.familyId).get()).data()
      : undefined;

    const claimSnapshot = await db.claims
      .where("giftId", "==", gift.id)
      .where("active", "==", true)
      .get();
    const claim = claimSnapshot.docs[0]?.data() ?? null;

    const donorProfile =
      claim?.claimType === "donor"
        ? (await db.users.doc(claim.donorId).get()).data()
        : undefined;

    return {
      gift,
      claim,
      child: child ? { id: gift.childId, name: child.name } : null,
      family: family
        ? {
            contactName: family.contactName,
            email: family.email,
            phone: family.phone,
            address: family.address,
          }
        : null,
      donor:
        claim?.claimType === "donor"
          ? {
              name: donorProfile?.name ?? claim.organizationName ?? "Donor",
              phone: donorProfile?.phone,
            }
          : null,
    };
  });
