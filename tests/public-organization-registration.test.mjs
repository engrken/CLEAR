import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL('../' + path, import.meta.url), 'utf8');

test('registration defaults to Freemium through the dedicated verified-registration context', () => {
  const verify = read('app/api/public/organization-registration/verify/route.ts');
  const core = read('lib/provisioning/core.ts');
  const context = read('lib/tenant-context.ts');
  const contextCore = read('lib/tenant-context-core.ts');

  assert.match(verify, /provisionEntityWithTierCore/);
  assert.match(verify, /tier:\s*['"]Freemium['"]/);
  assert.match(verify, /schoolGroup:\s*record\.subdomain/);
  assert.match(verify, /crypto\.timingSafeEqual/);
  assert.match(verify, /attempts:\s*\{\s*lt:\s*5\s*\}/);
  assert.match(verify, /registrationId:\s*id/);
  assert.match(verify, /verifiedAt:\s*lockTime/);
  assert.match(verify, /withPublicOrganizationRegistrationChallengeTransaction/);
  assert.doesNotMatch(verify, /\bprisma\./);
  assert.doesNotMatch(verify, /withGlobalAdminContextTransaction/);

  assert.match(core, /withVerifiedPublicOrganizationRegistrationTransaction/);
  assert.match(core, /actor !== ['"]PUBLIC_VERIFIED_REGISTRATION['"]/);
  assert.match(core, /registration\.adminEmail/);
  assert.match(contextCore, /app\.current_public_organization_registration_id/);
  assert.match(context, /FOR SHARE/);
  assert.match(context, /verifiedAt:\s*true/);
  assert.match(context, /registration\.expiresAt\s*<=\s*new Date\(\)/);
});

test('public registration issuance is email-scoped and does not provision a tenant before OTP', () => {
  const request = read('app/api/public/organization-registration/route.ts');
  const verify = read('app/api/public/organization-registration/verify/route.ts');
  const context = read('lib/tenant-context.ts');

  assert.match(request, /PUBLIC_ORG_REGISTRATION_ENABLED/);
  assert.match(verify, /PUBLIC_ORG_REGISTRATION_ENABLED/);
  assert.match(request, /withPublicOrganizationRegistrationEmailTransaction/);
  assert.match(request, /tx\.publicOrganizationRegistration\.update/);
  assert.match(request, /tx\.publicOrganizationRegistration\.create/);
  assert.doesNotMatch(request, /prisma\.publicOrganizationRegistration/,
    'Issuance may not read or write registration records through the root Prisma client.');
  assert.doesNotMatch(request, /provisionEntityWithTierCore/);
  assert.match(request, /sendEmail/);
  assert.match(context, /pg_advisory_xact_lock\(hashtextextended\(\$1, 0\)\)/);
});

test('directory and home show registration entry links', () => {
  assert.match(read('app/page.tsx'), /href="\/register\/organization"/);
  assert.match(read('app/dashboard/page.tsx'), /href="\/register\/organization"/);
});

test('Android Play download only appears on web landing page', () => {
  const home = read('app/page.tsx');
  assert.match(home, /play\.google\.com\/store\/apps\/details\?id=com\.rupertbulquerin\.clear/);
  assert.match(home, /Android only/);
  assert.match(home, /Registration is available on the web only|registration is available on the web only/);
});
