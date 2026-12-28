import { Show, SignInButton } from "@clerk/nextjs";
import Link from "next/link";
import { PublicTools } from "@/components/public-tools";

export default function HomePage() {
  return (
    <main className="mx-auto max-w-5xl px-4 pb-20">
      <header className="py-5 text-lg font-semibold tracking-tight text-leaf">LendLoop</header>
      <section className="py-14 sm:py-20">
        <h1 className="max-w-2xl text-4xl font-semibold tracking-tight text-balance sm:text-6xl">
          Borrow what you need. Lend what you don’t.
        </h1>
        <p className="mt-5 max-w-xl text-lg text-muted">
          Your neighbors already own the drill, the tent and the pasta machine. Ask to borrow them
          for a few days, or lend out what sits in your cupboard.
        </p>
        <div className="mt-8">
          <Show when="signed-out">
            <SignInButton mode="modal">
              <button className="btn btn-primary min-h-12 px-6 text-base">
                Sign in to lend or borrow
              </button>
            </SignInButton>
          </Show>
          <Show when="signed-in">
            <Link href="/browse" className="btn btn-primary min-h-12 px-6 text-base">
              Browse tools
            </Link>
          </Show>
        </div>
      </section>
      <PublicTools />
    </main>
  );
}
