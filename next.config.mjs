/** @type {import('next').NextConfig} */
const nextConfig = {
  poweredByHeader: false,
  // Keep Windows local production builds separate from a running dev server,
  // while using the standard `.next` output directory on Vercel / Linux CI.
  distDir:
    process.env.NODE_ENV === "production" &&
    process.platform === "win32" &&
    !process.env.VERCEL &&
    !process.env.CI
      ? ".next-production"
      : ".next",
  images: {
    unoptimized: true,
  },
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          {
            key: "Permissions-Policy",
            value: "camera=(self), geolocation=(self), microphone=(), payment=()",
          },
          {
            key: "Strict-Transport-Security",
            value: "max-age=63072000; includeSubDomains; preload",
          },
          { key: "X-DNS-Prefetch-Control", value: "on" },
        ],
      },
    ];
  },
  experimental: {
    cpus: 2,
    serverComponentsExternalPackages: ["@prisma/client", "bcryptjs"],
  },
  webpack: (config, { dev, isServer, webpack }) => {
    // Bun 1.2 on Windows resolves Next's bundled node-fetch to a virtual module.
    // Webpack's filesystem cache tries to stat it as a file in the project root.
    if (!dev && process.platform === "win32" && process.versions.bun?.startsWith("1.2.")) {
      config.cache = { type: "memory" };
    }
    // Workaround for Bun 1.2.x bug where String.raw`...` escapes non-ASCII Unicode chars (e.g. "ê" -> "\u00EA")
    // inside Next.js RSC createProxy() calls when workspace path contains Vietnamese characters.
    if (isServer) {
      config.plugins.push({
        apply(compiler) {
          compiler.hooks.thisCompilation.tap("FixBunUnicodeStringRawPlugin", (compilation) => {
            compilation.hooks.processAssets.tap(
              {
                name: "FixBunUnicodeStringRawPlugin",
                stage: webpack.Compilation.PROCESS_ASSETS_STAGE_OPTIMIZE_COMPATIBILITY,
              },
              (assets) => {
                for (const name of Object.keys(assets)) {
                  if (!name.endsWith(".js")) continue;
                  const source = assets[name].source();
                  if (typeof source !== "string" || !source.includes("String.raw`")) continue;
                  const patched = source.replace(/String\.raw`([^`$]*)`/g, (_, raw) =>
                    JSON.stringify(raw),
                  );
                  if (patched !== source) {
                    compilation.updateAsset(name, new webpack.sources.RawSource(patched));
                  }
                }
              },
            );
          });
        },
      });
    }
    return config;
  },
};

export default nextConfig;
