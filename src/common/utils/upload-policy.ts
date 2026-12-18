// Uploads require a signed-in (email-verified) account unless explicitly opened.
export const uploadRequiresLogin = () => process.env.UPLOAD_REQUIRES_LOGIN !== "false";
