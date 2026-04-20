import type { Metadata } from "next";
import { Providers } from "./providers";
import { TopNav } from "@/components/layout/topnav";
import { Toaster } from "sonner";
import "./globals.css";

export const metadata: Metadata = {
  title: "SRPNT — Agentic Perps Trading",
  description:
    "Describe your strategy. Deploy your agent. Keep your keys. Non-custodial AI-powered perps trading on Solana.",
  icons: {
    icon: "data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'><text y='.9em' font-size='90'>🐍</text></svg>",
  },
};

function Footer() {
  return (
    <footer className="border-t border-border mt-auto">
      <div className="mx-auto max-w-5xl px-6 py-6 flex items-center justify-between">
        <p className="text-xs text-muted-foreground">
          &copy; {new Date().getFullYear()} SRPNT. Non-custodial agentic perps.
        </p>
        <a
          href="https://hermes.nousresearch.com"
          target="_blank"
          rel="noopener noreferrer"
          className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground transition-colors"
        >
          Powered by
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
            className="inline-block"
            aria-hidden="true"
          >
            <path
              d="M12 2L4 6v12l8 4 8-4V6l-8-4z"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinejoin="round"
            />
            <path
              d="M12 2v20M4 6l8 4 8-4M4 18l8-4 8 4"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinejoin="round"
            />
          </svg>
          <span className="font-semibold">Hermes Agent</span>
        </a>
      </div>
    </footer>
  );
}

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" className="dark">
      <body className="min-h-screen bg-background font-sans antialiased flex flex-col">
        <Providers>
          <TopNav />
          <main className="flex-1">{children}</main>
          <Footer />
          <Toaster
            theme="dark"
            position="bottom-right"
            toastOptions={{
              style: {
                background: "#FFFFFF",
                border: "1px solid hsl(var(--border))",
                color: "#000000",
              },
            }}
          />
        </Providers>
      </body>
    </html>
  );
}