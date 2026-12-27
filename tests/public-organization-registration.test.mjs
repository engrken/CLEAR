import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read=(path)=>readFileSync(new URL('../'+path,import.meta.url),'utf8');
test('registration defaults to Freemium through the dedicated verified-registration context',()=>{
 const verify=read('app/api/public/organization-registration/verify/route.ts');
 const core=read('lib/provisioning/core.ts');
 const context=read('lib/tenant-context.ts');
 const contextCore=read('lib/tenant-context-core.ts');
 assert.match(verify,/provisionEntityWithTierCore/);
 assert.match(verify,/tier: 'Freemium'/);
 assert.match(verify,/schoolGroup: claim\.registration\.subdomain/);
 assert.match(verify,/timingSafeHashMatch/);
 assert.match(verify,/attempts: \{ lt: 5 \}/);
 assert.match(verify,/registrationId: id/);
 assert.match(verify,/verifiedAt: claim\.verifiedAt/);
 assert.doesNotMatch(verify,/withGlobalAdminContextTransaction/);
 assert.match(core,/withVerifiedPublicOrganizationRegistrationTransaction/);
 assert.match(core,/actor !== 'PUBLIC_VERIFIED_REGISTRATION'/);
 assert.match(core,/registration\.adminEmail/);
 assert.match(contextCore,/app\.current_public_organization_registration_id/);
 assert.match(context,/FOR SHARE/);
 assert.ok(context.includes('verifiedAt: true'));
 assert.ok(context.includes('registration.expiresAt <= new Date()'));
});

test('public registration is opt-in and never creates tenant before OTP',()=>{
 const request=read('app/api/public/organization-registration/route.ts');
 const verify=read('app/api/public/organization-registration/verify/route.ts');
 assert.match(request,/PUBLIC_ORG_REGISTRATION_ENABLED/);
 assert.match(verify,/PUBLIC_ORG_REGISTRATION_ENABLED/);
 assert.doesNotMatch(request,/provisionEntityWithTierCore/);
 assert.match(request,/sendEmail/);
});
test('directory and home show registration entry links',()=>{
 assert.match(read('app/page.tsx'),/href="\/register\/organization"/);
 assert.match(read('app/dashboard/page.tsx'),/href="\/register\/organization"/);
});

test('Android Play download only appears on web landing page',()=>{
 const home=read('app/page.tsx');
 assert.match(home,/play\.google\.com\/store\/apps\/details\?id=com\.rupertbulquerin\.clear/);
 assert.match(home,/Android only/);
 assert.match(home,/Registration is available on the web only|registration is available on the web only/);
});

test('public registration request uses exact email/subdomain transaction scope and no root Prisma',()=>{
 const request=read('app/api/public/organization-registration/route.ts');
 const context=read('lib/tenant-context.ts');
 const contextCore=read('lib/tenant-context-core.ts');
 assert.doesNotMatch(request, /\bprisma\./);
 assert.match(request,/withPublicOrganizationRegistrationRequestTransaction/);
 assert.match(request,/tx\.organization\.findUnique/);
 assert.match(request,/tx\.publicOrganizationRegistration\.findUnique/);
 assert.match(request,/tx\.publicOrganizationRegistration\.findFirst/);
 assert.match(request,/tx\.publicOrganizationRegistration\.updateMany/);
 assert.match(request,/tx\.publicOrganizationRegistration\.create/);
 assert.match(request,/email: adminEmail/);
 assert.match(request,/subdomain/);
 assert.match(request,/cooldown/);
 assert.match(request,/daily-limit/);
 assert.match(request,/await sendEmail/);
 assert.match(request,/MAX_REQUEST_BYTES/);
 assert.match(context,/withPublicOrganizationRegistrationRequestTransaction/);
 assert.match(context,/pg_advisory_xact_lock/);
 assert.match(context,/public-org-registration:email:/);
 assert.match(context,/public-org-registration:subdomain:/);
 assert.match(contextCore,/publicOrganizationRegistrationRequest/);
});

test('public registration request hashes the verification code using the final persisted row ID',()=>{
 const request=read('app/api/public/organization-registration/route.ts');
 assert.match(request,/const verificationHash = hash\(existing\.id, code\)/);
 assert.match(request,/const verificationHash = hash\(idForNewRecord, code\)/);
 assert.match(request,/updated\.count !== 1/);
 assert.match(request,/verificationHash,/);
});

test('public registration verification increments attempts, compares, and claims under one locked ticket transaction',()=>{
 const verify=read('app/api/public/organization-registration/verify/route.ts');
 const context=read('lib/tenant-context.ts');
 const core=read('lib/tenant-context-core.ts');
 assert.doesNotMatch(verify, /\bprisma\./);
 assert.match(verify,/withPublicOrganizationRegistrationTicketTransaction/);
 assert.match(verify,/FOR UPDATE/);
 assert.match(verify,/attempts: \{ lt: 5 \}/);
 assert.match(verify,/attempts: \{ increment: 1 \}/);
 assert.match(verify,/timingSafeEqual/);
 assert.match(verify,/claimed\.count !== 1/);
 assert.match(verify,/verifiedAt \}/);
 assert.match(verify,/provisionEntityWithTierCore/);
 assert.match(verify,/withPublicOrganizationRegistrationTicketTransaction\(id, async tx/);
 assert.match(context,/withPublicOrganizationRegistrationTicketTransaction/);
 assert.match(core,/publicOrganizationRegistrationTicket/);
});

test('public tenant provisioning remains a separate verified-registration capability and email delivery stays post-commit',()=>{
 const request=read('app/api/public/organization-registration/route.ts');
 const verify=read('app/api/public/organization-registration/verify/route.ts');
 const core=read('lib/provisioning/core.ts');
 assert.doesNotMatch(request,/provisionEntityWithTierCore/);
 assert.match(request,/const result = await withPublicOrganizationRegistrationRequestTransaction/);
 assert.ok(request.indexOf('withPublicOrganizationRegistrationRequestTransaction') < request.indexOf('await sendEmail'));
 assert.ok(verify.indexOf('withPublicOrganizationRegistrationTicketTransaction') < verify.indexOf('provisionEntityWithTierCore'));
 assert.match(verify,/registrationId: id/);
 assert.match(verify,/verifiedAt: claim\.verifiedAt/);
 assert.match(core,/withVerifiedPublicOrganizationRegistrationTransaction/);
 assert.match(core,/registration\.adminEmail/);
});

