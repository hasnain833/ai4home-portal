import { redirect } from "next/navigation";

// Member booking pages moved to /meet/<link-name>; links already shared keep working.
export default async function DemoRedirect({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  redirect(`/meet/${encodeURIComponent(slug)}`);
}
