import { ReactElement } from "react";
import type { ApiResponse } from "@/common/types/api";
import { render } from "@react-email/components";
import { devLogger } from "../utils/dev-logger";

// Self-hosted: email is sent through the Resend HTTP API (was SendGrid).
export async function sendEmail({
  to,
  subject,
  reactTemplate,
  from = process.env.EMAIL_FROM!,
}: {
  to: string;
  subject: string;
  reactTemplate: ReactElement;
  from?: string;
}): Promise<ApiResponse<unknown>> {
  try {
    const emailHtml = await render(reactTemplate);

    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ from, to: [to], subject, html: emailHtml }),
    });

    const data = await res.json().catch(() => null);
    if (!res.ok) {
      throw new Error(`Resend ${res.status}: ${data?.message ?? res.statusText}`);
    }

    return {
      success: true,
      message: "Email sent successfully!",
      data,
    };
  } catch (error) {
    console.error("Email sending failed:", error instanceof Error ? error.message : error);
    devLogger.error("Email sending failed:", error);
    return {
      success: false,
      message: "Email sending failed. Please try again later.",
      error: error instanceof Error ? error.message : String(error),
    };
  }
}
