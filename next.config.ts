import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The saved dev cache kept going bad: existing pages returned 404 until .next was deleted.
  experimental: { proxyTimeout: 120_000, turbopackFileSystemCacheForDev: false },
  async rewrites() {
    return process.env.NODE_ENV === "development" && process.env.BACKEND_URL
      ? [
          {
            source: "/api/:path*",
            destination: `${process.env.BACKEND_URL}/api/:path*`,
          },
        ]
      : [];
  },
  async redirects() {
    return [
      // Admin pages merged into Companies / Salesforce / Content / Usage & Costs.
      { source: "/admin/users", destination: "/admin/companies", permanent: true },
      { source: "/admin/verifications", destination: "/admin/companies", permanent: true },
      { source: "/admin/crm-health", destination: "/admin", permanent: true },
      { source: "/admin/news-defaults", destination: "/admin/content?kind=NEWS", permanent: true },
      { source: "/admin/integrations", destination: "/admin/content?kind=NEWS", permanent: true },
      { source: "/admin/messaging", destination: "/admin/costs", permanent: true },
      {
        source: "/tickets",
        destination: "/warranty/tickets",
        permanent: true,
      },
      {
        source: "/tickets/:id",
        destination: "/warranty/tickets/:id",
        permanent: true,
      },
      {
        source: "/chat",
        destination: "/warranty/chat",
        permanent: true,
      },
      {
        source: "/knowledge-base",
        destination: "/warranty/knowledge-base",
        permanent: true,
      },
      {
        source: "/company",
        destination: "/warranty/company",
        permanent: true,
      },
      {
        source: "/properties",
        destination: "/warranty/properties",
        permanent: true,
      },
      {
        source: "/reports",
        destination: "/warranty/reports",
        permanent: true,
      },
      {
        source: "/integrations",
        destination: "/warranty/integrations",
        permanent: true,
      },
    ];
  },
};

export default nextConfig;
