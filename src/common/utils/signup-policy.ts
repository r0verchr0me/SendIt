/** Public sign-up is closed unless ALLOW_SIGNUP=true (checked on the server at runtime). */
export const signupAllowed = () => process.env.ALLOW_SIGNUP === "true";

/** UI only: hides sign-up links. Baked in at build time (NEXT_PUBLIC_ALLOW_SIGNUP). */
export const signupLinksVisible = process.env.NEXT_PUBLIC_ALLOW_SIGNUP === "true";
