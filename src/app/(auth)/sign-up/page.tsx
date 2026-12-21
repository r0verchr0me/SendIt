import Link from "next/link";
import SignUpForm from "./components/signup-form";
import { signupAllowed } from "@/common/utils/signup-policy";

export const dynamic = "force-dynamic";


export default function SignUpPage() {
  if (!signupAllowed()) {
    return (
      <div className="flex flex-col items-center gap-4 mt-28 px-4 text-center">
        <h1 className="sm:text-4xl text-2xl font-black italic">Registrations are closed</h1>
        <p className="text-muted-text">New accounts cannot be created on this instance.</p>
        <Link href="/login" className="button">Login</Link>
      </div>
    );
  }

  return (
    <>
      <SignUpForm />
    </>
  );
}
