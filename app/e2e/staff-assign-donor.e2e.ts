import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { app, loginStaff } from "./helpers/auth";
import { clearSentEmails, getSentEmails } from "./helpers/emails";
import {
  activeDrive,
  defined,
  getDoc,
  queryDocs,
  seed,
  seededUser,
} from "./helpers/seed";
import type { Claim, Gift } from "common";
import type { SeedData } from "./helpers/seed";

const db = app.firestore();
const NOTE = "e2e-assign-donor";

function publishedGifts(data: SeedData) {
  const driveId = activeDrive(data).id;
  const publishedChildIds = new Set(
    data.children
      .filter((c) => c.giftDrive === driveId && c.published)
      .map((c) => c.id),
  );
  return data.gifts.filter(
    (g) => !g.backup && publishedChildIds.has(g.childId),
  );
}

async function assignDonor(
  page: Page,
  data: SeedData,
  gift: Gift,
  donorName: string,
) {
  await loginStaff(page, seededUser(data, "volunteer_1"), "/staff/gifts");
  await page.getByLabel("Search gifts").fill(NOTE);
  await page
    .getByRole("button", { name: `Assign donor for ${gift.title}` })
    .click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Search donors").fill(donorName);
  await dialog.getByRole("option", { name: donorName }).first().click();
  await dialog.getByRole("button", { name: "Assign" }).click();
  await expect(dialog).toBeHidden();
}

async function activeClaims(giftId: string) {
  return (await queryDocs<Claim>("claims", "giftId", giftId)).filter(
    (c) => c.active,
  );
}

test("staff assigns a donor to an unclaimed gift", async ({ page }) => {
  const data = await seed();
  const gift = defined(
    publishedGifts(data).find((g) => g.status === "AVAILABLE"),
    "an available gift on a published child",
  );
  const donor = defined(
    data.users.find((u) => u.role === "DONOR" && u.enabled),
    "a donor",
  );
  await db.collection("gifts").doc(gift.id).update({ privateNotes: NOTE });
  await clearSentEmails();

  await assignDonor(page, data, gift, donor.name);

  await expect
    .poll(async () => (await getDoc<Gift>("gifts", gift.id))?.status)
    .toBe("CLAIMED");
  expect((await getDoc<Gift>("gifts", gift.id))?.claimedByDonorId).toBe(
    donor.id,
  );
  const claims = await activeClaims(gift.id);
  expect(claims).toHaveLength(1);
  expect(claims[0]).toMatchObject({ claimType: "donor", donorId: donor.id });

  // the donor gets the same confirmation email as a self-serve claim
  await expect.poll(() => getSentEmails(donor.email)).toHaveLength(1);
  const [email] = await getSentEmails(donor.email);
  expect(email.html).toContain(gift.title);

  await expect(
    page.getByRole("row").filter({ hasText: NOTE }).getByText(donor.name),
  ).toBeVisible();
});

test("staff reassigns a purchased gift to another donor, keeping its progress", async ({
  page,
}) => {
  const data = await seed();
  const gift = defined(
    publishedGifts(data).find(
      (g) => g.status === "CLAIMED" && g.claimedByDonorId,
    ),
    "a donor-claimed gift on a published child",
  );
  const oldClaim = defined(
    data.claims.find((c) => c.giftId === gift.id && c.active),
    "the gift's active claim",
  );
  const newDonor = defined(
    data.users.find(
      (u) => u.role === "DONOR" && u.enabled && u.id !== gift.claimedByDonorId,
    ),
    "a second donor",
  );
  const purchaseConfirmation = {
    date: new Date().toISOString(),
    documentationUrl: "",
    verified: false,
    trackingNumber: "TRACK-123",
  };
  await db
    .collection("gifts")
    .doc(gift.id)
    .update({ status: "PURCHASED", privateNotes: NOTE });
  await db
    .collection("claims")
    .doc(oldClaim.id)
    .update({ purchaseConfirmation });
  await clearSentEmails();

  await assignDonor(page, data, gift, newDonor.name);

  await expect
    .poll(async () => (await getDoc<Gift>("gifts", gift.id))?.claimedByDonorId)
    .toBe(newDonor.id);
  expect((await getDoc<Gift>("gifts", gift.id))?.status).toBe("PURCHASED");
  expect((await getDoc<Claim>("claims", oldClaim.id))?.active).toBe(false);

  const claims = await activeClaims(gift.id);
  expect(claims).toHaveLength(1);
  expect(claims[0]).toMatchObject({
    claimType: "donor",
    donorId: newDonor.id,
    purchaseConfirmation,
  });

  // only the newly assigned donor is emailed
  await expect.poll(() => getSentEmails(newDonor.email)).toHaveLength(1);
  const oldDonor = defined(
    data.users.find((u) => u.id === gift.claimedByDonorId),
    "the original donor",
  );
  expect(await getSentEmails(oldDonor.email)).toHaveLength(0);
});
