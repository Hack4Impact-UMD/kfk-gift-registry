import { expect, test } from "@playwright/test";
import { app, login, loginStaff } from "./helpers/auth";
import { activeDrive, defined, getDoc, seed, seededUser } from "./helpers/seed";
import type { Claim, Gift } from "common";

const db = app.firestore();
const NOTE = "e2e-status-reset";

test("resetting a purchased gift to Unclaimed lets a new donor take it over", async ({
  page,
  browser,
}) => {
  test.setTimeout(60_000);
  const data = await seed();
  const driveId = activeDrive(data).id;
  const publishedChildIds = new Set(
    data.children
      .filter((c) => c.giftDrive === driveId && c.published)
      .map((c) => c.id),
  );
  const gift = defined(
    data.gifts.find(
      (g) =>
        g.status === "CLAIMED" &&
        !g.backup &&
        g.claimedByDonorId &&
        publishedChildIds.has(g.childId),
    ),
    "a donor-claimed gift on a published child",
  );
  const oldClaim = defined(
    data.claims.find((c) => c.giftId === gift.id && c.active),
    "the gift's active claim",
  );
  const newDonor = seededUser(
    data,
    defined(
      data.users.find(
        (u) => u.role === "DONOR" && u.id !== gift.claimedByDonorId,
      ),
      "a second donor",
    ).id,
  );

  // the first donor has already marked the gift purchased
  await db.collection("gifts").doc(gift.id).update({
    status: "PURCHASED",
    privateNotes: NOTE,
  });
  await db
    .collection("claims")
    .doc(oldClaim.id)
    .update({
      purchaseConfirmation: {
        date: new Date().toISOString(),
        documentationUrl: "",
        verified: false,
      },
    });

  // staff put it back on the storefront via the status override
  await loginStaff(page, seededUser(data, "volunteer_1"), "/staff/gifts");
  await page.getByLabel("Search gifts").fill(NOTE);
  await page.getByRole("button", { name: "Claim Details" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Status").click();
  await page.getByRole("option", { name: "Unclaimed" }).click();

  await expect
    .poll(async () => (await getDoc<Gift>("gifts", gift.id))?.status)
    .toBe("AVAILABLE");
  expect(
    (await getDoc<Gift>("gifts", gift.id))?.claimedByDonorId,
  ).toBeUndefined();
  expect((await getDoc<Claim>("claims", oldClaim.id))?.active).toBe(false);

  // a second donor claims it from the storefront
  const donorContext = await browser.newContext();
  const donorPage = await donorContext.newPage();
  await login(donorPage, newDonor);
  await donorPage.goto(`/child/${gift.childId}`, { waitUntil: "networkidle" });
  await donorPage
    .getByTestId(`gift-row-${gift.id}`)
    .getByRole("button", { name: "Claim Gift!" })
    .click();
  await donorPage.goto("/checkout", { waitUntil: "networkidle" });
  await donorPage.getByRole("button", { name: "Claim Gifts" }).click();
  await donorPage
    .getByRole("dialog")
    .getByRole("button", { name: "Yes, I am sure!" })
    .click();
  await donorPage.waitForURL("**/donor/home");
  await donorContext.close();

  const newDonorName = defined(
    data.users.find((u) => u.id === newDonor.uid),
    "the second donor's profile",
  ).name;
  const oldDonorName = defined(
    data.users.find((u) => u.id === gift.claimedByDonorId),
    "the first donor's profile",
  ).name;

  // staff now see the new donor, not the original one
  await page.reload({ waitUntil: "networkidle" });
  await page.getByLabel("Search gifts").fill(NOTE);
  await page.getByRole("button", { name: "Claim Details" }).click();
  await expect(dialog).toContainText(newDonorName);
  await expect(dialog).not.toContainText(oldDonorName);
});
