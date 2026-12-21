import Link from "next/link";
import FileUploader from "./components/file-uploader";
import checkAuth from "@/common/utils/check-auth";
import { signupLinksVisible } from "@/common/utils/signup-policy";
import { uploadRequiresLogin } from "@/common/utils/upload-policy";

export const dynamic = "force-dynamic";


export default async function UploadPage() {
  const session = uploadRequiresLogin() ? await checkAuth() : null;
  const blocked = uploadRequiresLogin() && !session;

  return (
    <>
      <main className="flex flex-col items-center justify-center mt-28">
        <h1 className="sm:text-5xl text-3xl font-black italic">Upload File</h1>

        {blocked ? (
          <div className="flex flex-col items-center gap-4 mt-10">
            <p className="text-muted-text font-semibold">Sign in to upload and share files.</p>
            <div className="flex gap-4">
              <Link href="/login" className="button">Login</Link>
              {signupLinksVisible && <Link href="/sign-up" className="button-accent">Sign Up</Link>}
            </div>
          </div>
        ) : (
          <FileUploader />
        )}
      </main>
    </>
  );
}
