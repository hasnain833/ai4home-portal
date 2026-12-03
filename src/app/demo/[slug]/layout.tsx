import type { Metadata } from "next";

// What a phone, email app or chat shows when a team member's booking link is shared.
const title = "Book a time with AI for Homebuilders";
const description = "Pick a time that suits you for a Product Consultation with our team.";

export const metadata: Metadata = {
  title,
  description,
  ...(process.env.NEXT_PUBLIC_URL ? { metadataBase: new URL(process.env.NEXT_PUBLIC_URL) } : {}),
  openGraph: { title, description, siteName: "AI for Homebuilders", type: "website" },
  twitter: { card: "summary", title, description },
  robots: { index: false },
};

export default function DemoLayout({ children }: { children: React.ReactNode }) {
  return children;
}
