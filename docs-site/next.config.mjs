import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // A folder of plain files: the guides are written ahead of time and read by
  // anyone, so there is nothing for a server to decide. Hosts anywhere.
  output: 'export',
  // `/back-office/commandes/` rather than `/back-office/commandes.html`.
  trailingSlash: true,
  images: { unoptimized: true },
  // This folder is its own project inside the repository, with its own lockfile.
  outputFileTracingRoot: dirname(fileURLToPath(import.meta.url)),
};
export default nextConfig;
