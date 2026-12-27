import { Resend } from "resend";

import { ContactServiceUnavailableError } from "./contact.errors.js";
import {
	renderConfirmationEmail,
	renderNotificationEmail,
} from "./contact-email.templates.js";
import type { ContactSubmission } from "./contact.types.js";

export interface ContactEmailSender {
	send(submission: ContactSubmission): Promise<{ notificationId: string; confirmationId: string }>;
}

interface ContactEmailSenderOptions {
	apiKey: string | undefined;
	fromEmail: string;
	toEmail: string;
}

export const createContactEmailSender = ({
	apiKey,
	fromEmail,
	toEmail,
}: ContactEmailSenderOptions): ContactEmailSender => {
	const resend = apiKey ? new Resend(apiKey) : undefined;
	const from = `Marin Becker <${fromEmail}>`;

	return {
		async send(submission) {
			if (!resend) {
				throw new ContactServiceUnavailableError(
					"RESEND_API_KEY is not configured.",
				);
			}

			try {
				const notification = renderNotificationEmail(submission);
				const confirmation = renderConfirmationEmail(submission);
				const options = {
					idempotencyKey: `contact/${submission.submissionId}`,
					batchValidation: "strict" as const,
					// The SDK forwards these options to fetch (including its signal).
					signal: AbortSignal.timeout(10_000),
				};
				const { data, error } = await resend.batch.send(
					[
						{
							from,
							to: [toEmail],
							replyTo: submission.email,
							subject: notification.subject,
							text: notification.text,
							html: notification.html,
						},
						{
							from,
							to: [submission.email],
							replyTo: fromEmail,
							subject: confirmation.subject,
							text: confirmation.text,
							html: confirmation.html,
						},
					],
					options,
				);

				if (error) {
					const details = typeof error.statusCode === "number" ? ` (HTTP ${error.statusCode})` : "";
					throw new ContactServiceUnavailableError(`Resend request failed${details}.`, { cause: error });
				}

				const notificationId = data?.data?.[0]?.id;
				const confirmationId = data?.data?.[1]?.id;
				if (data?.data?.length === 2 &&
					typeof notificationId === "string" && notificationId.length > 0 &&
					typeof confirmationId === "string" && confirmationId.length > 0 &&
					notificationId !== confirmationId) {
					return { notificationId, confirmationId };
				}

				throw new ContactServiceUnavailableError(
					"Resend returned incomplete or invalid delivery receipts.",
				);
			} catch (error) {
				if (error instanceof ContactServiceUnavailableError) throw error;

				throw new ContactServiceUnavailableError(
					"Resend is unreachable.",
					{ cause: error },
				);
			}
		},
	};
};
