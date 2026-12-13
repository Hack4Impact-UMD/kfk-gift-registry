import { captureException, logger } from "@sentry/tanstackstart-react";
import type { Claim, UserProfile } from "common";
import { buildDonorPostClaimConfirmationPayload } from "./donorEmailPayloadService.server";
import { renderDonorPostClaimConfirmationEmail } from "./donorEmailRenderer.server";
import { sendEmailNow } from "./emailService.server";

/**
 * Emails the donor a confirmation listing the claimed gifts and shipping info.
 * Never throws: a failed email must not fail the claim, which is already saved.
 */
export async function sendDonorPostClaimConfirmationEmail(
  donor: UserProfile,
  claims: Array<Claim>,
) {
  try {
    const payload = await buildDonorPostClaimConfirmationPayload({
      donor,
      claims,
    });

    const { subject, html } =
      await renderDonorPostClaimConfirmationEmail(payload);

    const sent = await sendEmailNow({
      to: donor.email,
      subject,
      html,
    });
    if (!sent.skipped) {
      logger.info("Sent donor post-claim confirmation email", {
        donorId: donor.id,
      });
    }
  } catch (error) {
    console.error("Failed to send donor post-claim confirmation email", error);
    captureException(error, { extra: { donorId: donor.id } });
  }
}
