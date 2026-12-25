import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');

test('registration defaults to Freemium through the dedicated verified-registration context', () => {
  const verify = read('app/api/public/organization-registration/verify/route.ts');
  const core = read('lib/provisioning/core.ts');
  const context = read('lib/tenant-context.ts');
  const contextCore = read('lib/tenant-context-core.ts');

  assert.match(verify, /provisionEntityWithTierCore/);
  assert.match(verify, /tier: 'Freemium'/);
  assert.match(verify, /schoolGroup: record\.subdomain/);
  assert.match(verify, /timingSafeEqual/);
  assert.match(verify, /attempts: \{ lt: 5 \}/);
  assert.match(verify, /registrationId: id/);
  assert.match(verify, /verifiedAt: lockTime/);
  assert.doesNotMatch(verify, /withGlobalAdminContextTransaction/);
  assert.doesNotMatch(verify, /\bprisma\./);
  assert.match(core, /withVerifiedPublicOrganizationRegistrationTransaction/);
  assert.match(core, /actor !== 'PUBLIC_VERIFIED_REGISTRATION'/);
  assert.match(core, /registration\.adminEmail/);
  assert.match(contextCore, /app\.current_public_organization_registration_id/);
  assert.match(context, /PUBLIC_REGISTRATION_PURPOSES\.provision/);
  assert.match(context, /FOR SHARE/);
  assert.ok(context.includes('verifiedAt: true'));
  assert.ok(context.includes('registration.expiresAt <= new Date()'));
});

test('public registration OTP issue uses exact email and subdomain transaction scope', () => {
  const request = read('app/api/public/organization-registration/route.ts');
  const context = read('lib/tenant-context.ts');
  const contextCore = read('lib/tenant-context-core.ts');

  assert.match(request, /PUBLIC_ORG_REGISTRATION_ENABLED/);
  assert.match(request, /withPublicOrganizationRegistrationRequestContextTransaction/);
  assert.match(request, /tx\.organization\.findUnique/);
  assert.match(request, /tx\.publicOrganizationRegistration\.findUnique/);
  assert.match(request, /tx\.publicOrganizationRegistration\.updateMany/);
  assert.match(request, /sendEmail/);
  assert.doesNotMatch(request, /\bprisma\./);
  assert.match(context, /publicOrganizationRegistrationEmail/);
  assert.match(context, /publicOrganizationRegistrationSubdomain/);
  assert.match(context, /TransactionIsolationLevel\.Serializable/);
  assert.match(contextCore, /app\.current_public_organization_registration_email/);
  assert.match(contextCore, /app\.current_public_organization_registration_subdomain/);
});

test('public registration OTP verification and claim are scoped to one exact registration ID', () => {
  const verify = read('app/api/public/organization-registration/verify/route.ts');
  const context = read('lib/tenant-context.ts');
  assert.match(verify, /withPublicOrganizationRegistrationIdContextTransaction/);
  assert.match(verify, /'verify'/);
  assert.match(verify, /'provision-reset'/);
  assert.match(verify, /tx\.publicOrganizationRegistration\.updateMany/);
  assert.match(verify, /tx\.publicOrganizationRegistration\.findUnique/);
  assert.doesNotMatch(verify, /\bprisma\./);
  assert.match(context, /PUBLIC_REGISTRATION_PURPOSES\.verify/);
  assert.match(context, /PUBLIC_REGISTRATION_PURPOSES\.provisionReset/);
});

test('public registration is opt-in and never creates tenant before OTP', () => {
  const request = read('app/api/public/organization-registration/route.ts');
  const verify = read('app/api/public/organization-registration/verify/route.ts');
  assert.match(request, /PUBLIC_ORG_REGISTRATION_ENABLED/);
  assert.match(verify, /PUBLIC_ORG_REGISTRATION_ENABLED/);
  assert.doesNotMatch(request, /provisionEntityWithTierCore/);
  assert.match(request, /sendEmail/);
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
