# Sendar web workspace

This source snapshot includes the web frontend, Pages functions, migrations and the manual queue Worker. It excludes credentials, local exports, screenshots and development tools. Configure SENDAR_ADMIN_EMAIL privately for the admin overview. Without it the endpoint denies access.

The production UI overlay is staged from design/sendar-frontend with node scripts/stage-live-queue.mjs after npm ci. The script verifies the pinned Pages asset against its SHA-256 checksum and prints a temporary output directory. The matching baseline file is public/approved-ui/assets/index-D2qLxOP6.js. Expected staged script SHA-256 is 94231df9589379fdebb7d51ca472eb4f7fbbe15520b3a97488f1e745b47a2a2b. Staging does not publish a deployment.
