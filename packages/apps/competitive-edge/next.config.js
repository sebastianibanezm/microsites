/** @type {import('next').NextConfig} */
const config = {
  experimental: { serverComponentsExternalPackages: ['@prisma/client'] },
}

module.exports = config
