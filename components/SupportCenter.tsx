import Link from 'next/link';
import packageJson from '@/package.json';

type Article = { title: string; text: string };

const studentGuide: Article[] = [
  { title: '1. Open your department’s Student Clearance page', text: 'From the CLEAR System directory, select your school, department, or organization and choose Student Clearance. You do not need an officer account to make a private inquiry. Check that the organization and active academic period shown on the page are correct.' },
  { title: '2. Enter your registered details', text: 'Enter your Student ID and the email address recorded in that department’s student record, then request a verification code. The request is designed not to reveal whether a student account exists.' },
  { title: '3. Verify the email code', text: 'Enter the six-digit code sent to your registered email. The student-clearance code expires after five minutes. Use the latest code and never forward it to an officer, another student, or anyone claiming to provide support.' },
  { title: '4. Read your own clearance result', text: 'CLEARED means the displayed academic period has no outstanding clearance hold. CLEARANCE ON HOLD explains your own pending items and any payable amounts. NOT ENROLLED THIS TERM means your enrollment for the displayed period is not confirmed. An approved cash advance waiting for liquidation is not itself a payable student balance.' },
  { title: '5. Finish the private inquiry', text: 'Choose Finish private inquiry after reviewing the result, especially on a shared computer or phone. The result is automatically cleared after about two minutes or when you switch browser tabs. The page does not display another student’s record.' },
  { title: '6. Correct a student record or email', text: 'If your Student ID, name, enrollment, or registered email is incorrect, contact your department administrator or authorized officer. If you cannot access your registered email, ask the department to follow its approved identity-verification process; do not use another person’s email or OTP.' }
];

const officerGuide: Article[] = [
  { title: '1. Open the correct organization workspace', text: 'Select your department or organization from the CLEAR directory. Confirm its name and URL before signing in. If this is your first login and no officer account exists yet, ask your tenant administrator to open User Management → Add New User, enter your name and institutional email, and assign your role and allowed modules. After the account is created and active, sign in using that same email. Each organization is a separate tenant; membership in one tenant does not authorize access to another.' },
  { title: '2. Sign in using your institutional email OTP', text: 'Choose Officer Login on your organization page, enter the email registered for your active tenant-user account, request the six-digit code, and complete verification. Use the most recent code. An OTP proves control of the mailbox; it does not grant additional role or module permissions.' },
  { title: '3. Check the academic period', text: 'After signing in, review the academic year and term shown in the workspace header. Most operational and financial screens are period-specific. Confirm the selected period before recording or reviewing a transaction.' },
  { title: '4. Understand your module permissions', text: 'The sidebar shows the modules available to your account. Administrators have broad tenant access; Treasurer, Auditor, and Viewer presets have different scopes. Other staff may receive custom tab permissions from an administrator. Ask your administrator when a module is missing instead of using another person’s login.' },
  { title: '5. Keep transaction evidence together', text: 'Use the relevant CLEAR module for the activity: Collections for posted payments and official receipts, Remittance Queue for online payment proof review, University Cashier Deposit for cash custody, Cash Advances for issued advances, and Liquidations for expense records and supporting evidence.' },
  { title: '6. Use reports and receipt history carefully', text: 'Detailed Reports show item-level records; Summary Report aggregates financial totals and categories; Arrears Reconciliation helps review outstanding assessed obligations. Receipt History supports reviewing and reprinting an existing official receipt. Reprinting or resending a receipt does not create a new payment.' },
  { title: '7. Protect the audit trail', text: 'Do not delete or overwrite a financial record to hide a mistake. Where your role permits a void or reversal, use the authorized workflow, provide the required reason, and check the resulting ledger and student obligation. Reversals retain the original record and audit history.' }
];

const treasurerGuide: Article[] = [
  { title: '1. Review the active period and available funds', text: 'Confirm the active academic year and term before accepting payments. Review the fund balances and applicable fee setup for that period. Do not treat funds held by the University Cashier as new income.' },
  { title: '2. Record collections and issue official receipts', text: 'Use Collections to select the student, applicable fee or package, and the correct payment details. An official receipt number represents a committed payment. Confirm the amount and allocation before submitting, then retain the receipt reference for reconciliation.' },
  { title: '3. Process online remittance proof', text: 'Open Remittance Queue to review student-submitted proof. Verify the amount and payment evidence before approving or rejecting the submission. An approved remittance is linked to its issued receipt; a rejection notice is not a payment receipt and must not be treated as posted income.' },
  { title: '4. Track University Cashier safekeeping', text: 'Use University Cashier Deposit to record cash placed with or withdrawn from the university cashier. This module tracks custody of cash. Deposits and withdrawals change the custody position, not recognized fund income.' },
  { title: '5. Review cash advances and liquidation status', text: 'Use Cash Advances to review authorized advance issuance and history. Follow the department’s approval and supporting-document procedures. An advance is not a student payment and is not an expense liquidation until the required liquidation workflow is completed and reviewed.' },
  { title: '6. Review penalties, dues, and earlier-period arrears', text: 'Use Penalties & Fines and Collectibles & Dues to review assessed student obligations and their settlement history. CLEAR preserves qualifying unpaid assessed obligations across academic periods. A payment toward an earlier-period obligation is recorded in the active period and linked to the original debt.' },
  { title: '7. Reconcile before closing a period', text: 'Review pending remittances, receipt history, fund balances, cashier custody, advances, liquidations, and reports before the authorized close/rollover process. Closed periods block ordinary new financial posting. Only proceed when your department’s records and supporting evidence agree.' }
];

const auditorGuide: Article[] = [
  { title: '1. Review the scope before examining records', text: 'Confirm the organization, academic year, and term under review. CLEAR’s tenant and period scoping is part of the audit control; do not combine records from different organizations or periods unless an authorized report explicitly supports that comparison.' },
  { title: '2. Review liquidation entries and evidence', text: 'Open Liquidations to examine recorded expense particulars, amounts, dates, and available evidence attachments. Compare the liquidation against the relevant cash advance, fund, and supporting documents before concluding your review.' },
  { title: '3. Use detailed and summary reports for different purposes', text: 'Detailed Reports provide item-level transaction information and pagination. Summary Report provides aggregates by category and is not a substitute for source receipts or supporting documents. Arrears Reconciliation focuses on outstanding assessed student obligations.' },
  { title: '4. Examine reversals and void records', text: 'Use Void Center and the audit history only when your assigned permissions allow it. A permitted void/reversal requires the relevant authorization and reason. It preserves the original transaction and its audit trail; it is not a hard delete.' },
  { title: '5. Escalate discrepancies without changing source records', text: 'Document the affected period, receipt or transaction reference, expected result, and supporting evidence. Refer corrections to an authorized administrator or treasurer. Do not change source records simply to make a report balance.' }
];

const adminGuide: Article[] = [
  { title: '1. Register a new school or organization', text: 'From the CLEAR public gateway, choose Organization / School not listed? Register here. Enter the organization name, unique URL identifier, entity type, initial administrator name and email, academic year, and calendar mode. Verify the administrator email using the code sent to that mailbox. The self-service registration flow starts a Freemium workspace without requiring an initial subscription payment.' },
  { title: '2. Sign in to the correct administrator portal', text: 'An organization’s initial administrator uses the registered email and the Entity Admin Portal OTP sign-in to manage the institutional group and workspaces available to that account. A tenant officer instead signs in from the specific department page using Officer Login. These are separate access paths.' },
  { title: '3. Complete the first tenant setup', text: 'Open the tenant workspace using the active tenant administrator account. In System Setup, confirm the academic year and calendar, configure the fund pools, and then configure Fee Setup for the applicable year and term. Review the initial allocation and fee destinations carefully before financial activity begins.' },
  { title: '4. Configure funds and collection fees', text: 'Set up the funds that will receive collections, then configure fee categories, item names, amounts, mandatory package membership, and destination fund allocations. Mandatory packages can split a receipt across configured funds; standalone fees can be assessed as individual collectibles. Do not rename or change the opening allocation of funds already referenced by financial activity.' },
  { title: '5. Maintain the student roster and enrollment', text: 'Use Students Roster to maintain student details, enrollment status, imports, and eligible year-level promotion. Verify Student IDs and email addresses against official records. Students with linked financial activity should be inactivated or archived using the supported workflow rather than physically deleted.' },
  { title: '6. Add staff and assign role/tab permissions', text: 'Use User Management to manage tenant officers. Choose an appropriate role and the allowed modules for each staff member. The built-in Admin, Treasurer, Auditor, and Viewer presets have different access scopes; custom permissions can further restrict the visible modules. Never share one officer account among multiple people.' },
  { title: '7. Monitor administrative activity and email settings', text: 'Use System Logs to review recorded tenant actions. Review transaction email preferences for the student and processing-officer notices. Routine transaction emails can be opted out where supported; security and OTP messages are not suppressed by those preferences.' },
  { title: '8. Close and carry over an academic period', text: 'Before closing a period, reconcile remittances, cashier custody, outstanding advances, liquidation records, and available funds. The supported Close → Carry Over → Open workflow carries verified available funds to the next period’s General Fund. Historical assessed arrears remain linked to their originating period; do not assume a rollover erases student obligations.' },
  { title: '9. Export and restore backups safely', text: 'Use the supported encrypted backup export and restore process. CLEAR uses authenticated encrypted backup files; modified files, wrong keys, wrong-tenant files, and unsupported legacy plaintext imports are rejected. Tenant restore merges/upserts supported application records and preserves existing user accounts and audit logs; it is not a complete PostgreSQL point-in-time recovery.' },
  { title: '10. Handle account and financial corrections responsibly', text: 'Confirm the tenant, student, academic period, and source transaction before changing records. Use authorized void/reversal workflows with the required reason. Do not promise that a receipt resend, email notification, or backup restore changes the ledger; the ledger remains the source of financial truth.' }
];

const globalGuide: Article[] = [
  { title: '1. Use System SuperAdmin Access only for platform administration', text: 'The global Super Administrator signs in through the CLEAR public gateway’s System SuperAdmin Access flow. This is for authorized platform-level provisioning and administration, not routine tenant collections or student clearance work.' },
  { title: '2. Provision tenant organizations', text: 'Open SaaS Institutional Provisioning & Tiers to provision a school group, department or organization, subscription tier, unique department identifier, initial administrator, academic year, and academic calendar. The first tenant setup must be completed using the new tenant administrator’s OTP session; the global provisioner’s session does not replace tenant login.' },
  { title: '3. Manage institutional groups and workspace limits', text: 'The Entity Admin Portal is a separate OTP-protected interface for managing the authenticated institutional group and its workspaces, subject to the configured tier limits. Tenant users remain restricted to their own organization unless separately authorized through the global administrator security checks.' },
  { title: '4. Review access and security records', text: 'Use global administrator account management and Security Audit Logs for their intended platform-level tasks. Treat role changes, tenant provisioning, maintenance controls, and credential changes as privileged operations. Do not use tenant financial accounts for platform administration.' }
];


const periodTransitionGuide: Article[] = [
  { title: '1. Confirm the calendar for the incoming school year', text: 'Open System Setup → Academic Calendar by School Year. Select the incoming academic year and choose the correct calendar: Full school year (Full Year), Semester (1st Sem and 2nd Sem, with the optional Summer term), or Trimester (1st, 2nd, and 3rd Trimester). For a final-term rollover into a new academic year, save that incoming year’s calendar before closing the current term. Review the displayed available periods. Do not rename or reclassify a period that already holds historical transactions; calendar changes are guarded when they could make records inaccessible.' },
  { title: '2. Check the source and calculated destination', text: 'Confirm the active academic year and term in the tenant workspace. Open Fund Realignments & Term Carry-Over (the tab requires the assigned fund-transfer permission). CLEAR calculates the next period from the calendar configuration; verify both the source and destination shown before continuing. Only the organization’s currently active period can be closed through this workflow.' },
  { title: '3. Clear all close blockers first', text: 'Resolve every pending student remittance by verifying or rejecting it. Settle University Cashier safekeeping so the source-period custody balance is zero. Complete or otherwise resolve all unliquidated cash advances. Correct every negative fund balance through an authorized, audited realignment. The available balance must be nonnegative. Do not try to bypass a blocker by editing the database or changing the period manually.' },
  { title: '4. Confirm the destination period is clean', text: 'The calculated destination must not already have an opening balance, an active rollover, or transactions such as collections, penalties, dues, advances, audits, or cashier remittances. If it already contains records, stop and request an accounting administrator’s review; do not delete or move those records to force the transition.' },
  { title: '5. Choose how the next period’s fees will be prepared', text: 'Choose Retain only when the destination has no configured fees and the previous period’s fee schedule is still appropriate. CLEAR copies the existing fee items, categories, amounts, package flags, and target-fund names, and creates any required destination fund pools with zero opening allocation. Choose Manual when the next period needs a new fee schedule; then configure its fund pools and Fee Setup after opening. Retain is not a fee assessment against students—review the copied schedule before accepting payments.' },
  { title: '6. Review the full carry-over preview', text: 'Read the destination academic year and term, source fund balances, total available amount, fee policy, and any copied fee count. The workflow carries the entire verified available source-period balance into the destination period’s General Fund; it does not preserve each source fund as a separate carried destination balance. A legitimate zero-balance close is allowed and does not create a fictitious transfer. Enter a clear business reason and keep the resulting rollover reference.' },
  { title: '7. Confirm the close and activation', text: 'Only an authorized officer with the required fund-transfer access should confirm Close Term and Carry Over. This is a committed accounting action: the source period closes, its verified available funds are carried to the destination General Fund, and the organization’s active academic year and term change together. Ordinary financial posting to the closed source period is blocked. Do not refresh or retry blindly after an uncertain result; check the active period and rollover history first.' },
  { title: '8. Complete the incoming-period setup', text: 'Confirm that the workspace header now shows the intended destination period. Review the destination fund pools and ledger. If you selected Manual, configure and verify the new period’s funds and Fee Setup before collections or assessments begin. If you selected Retain, inspect the copied fee items, amounts, package settings, and target funds rather than assuming the previous schedule is still correct.' },
  { title: '9. Reconcile enrollment and historical student obligations', text: 'A financial-period transition is not proof that every student is enrolled. Open Students Roster for the new period and verify actual enrollment statuses against the registrar’s approved list. Qualifying recorded penalties and assessed collectibles remain linked to their original period and may continue to affect clearance. Historical package fees that were never assessed to an individual student are not automatically converted into debt. A payment for an earlier-period obligation is posted with a new official receipt in the active period and linked to the original obligation.' },
  { title: '10. Treat a reversal as an accounting exception', text: 'Do not reverse a rollover simply to edit the old period. Reversal requires an authorized reason and a review of the destination’s current status and balance. If a later period has already been carried forward, reverse that later rollover first. A destination with subsequent activity or insufficient available General Fund balance may not be eligible for reversal. Where copied fees or destination transactions exist, stop and request an accounting administrator’s reconciliation before taking action.' }
];

const studentLifecycleGuide: Article[] = [
  { title: '1. Confirm the active term before editing the roster', text: 'Open Students Roster and verify the academic year and term displayed for the enrollment controls. The roster is the organization’s student directory, while enrollment status is period-specific. A student may exist in the directory without being confirmed as enrolled in the active term.' },
  { title: '2. Import a prepared CSV carefully', text: 'The CSV header must contain Student ID, Full Name, Year Level, and Email. Review the parsed preview before importing. CLEAR accepts up to 500 records per import; split larger lists into batches and remove duplicate Student IDs from the same file. Confirm that the file belongs to the correct organization and is based on the registrar’s approved directory.' },
  { title: '3. Protect existing registered email addresses', text: 'A CSV import updates an existing student’s name and year level but deliberately preserves the existing registered email used for student OTP. It will not repair or replace that email. For an email correction, verify the student’s identity against official records and use Edit Student; never replace an OTP destination merely to make an import pass.' },
  { title: '4. Review enrollment one student at a time when needed', text: 'Use the period-specific enrollment status control to mark the student as Enrolled or Inactive for the displayed term. This change may affect mandatory-fee eligibility and clearance, but does not erase previous financial records. Recheck the student identity and term before confirming the change.' },
  { title: '5. Use Confirm All Enrolled only after a full roster check', text: 'Confirm All Enrolled applies the enrolled status to every student in the directory for the selected academic year and term. Use it only when the registrar has confirmed that every listed student is enrolled. Otherwise, update only the verified students individually; do not use this button as a substitute for enrollment validation.' },
  { title: '6. Promote only the students approved for year-level advancement', text: 'Use Promote Selected after checking the selected names and the school’s approved progression list. The action advances only selected eligible students by one year level; 4th Year students become Graduated / Alumni. Promotion is limited to 200 students per batch and is not the same as confirming enrollment in the new term. Never use a guessed or blanket promotion list.' },
  { title: '7. Retain students who have financial history', text: 'Do not physically delete a student with linked financial activity. Use the supported Inactive status or archive workflow when the student should no longer appear as active. Deletion is blocked when financial records require the student identity to remain available for the audit trail.' },
  { title: '8. Reconcile clearance and arrears after a new period opens', text: 'Review students marked NOT ENROLLED THIS TERM and correct the period-specific enrollment only after registrar confirmation. Qualifying unpaid recorded penalties and assessed collectibles remain associated with their original assessment period. Check the assessment and receipt history before changing a balance; never create a second student identity to work around a mismatch.' }
];

const financialControlsGuide: Article[] = [
  { title: '1. Check the tenant, student, period, and fee before collection', text: 'Before recording a payment, verify the correct organization workspace, active academic year and term, Student ID, configured fee or package, amount, and destination fund. Review package allocations before submitting because one official receipt can contain multiple fund-allocation lines.' },
  { title: '2. Treat an official receipt as a committed payment record', text: 'An official receipt represents a recorded payment. Verify the amount and allocation before submitting and retain its reference for reconciliation. Reprinting or resending an existing receipt does not create another payment or additional income.' },
  { title: '3. Reconcile online remittances separately from collections', text: 'In Remittance Queue, compare the student’s submitted proof, payment date, amount, and configured fee/package before approving or rejecting it. A pending remittance is not yet a verified collection. An approved remittance is linked to the issued receipt; a rejected proof is not income. Clear all pending remittances before closing a period.' },
  { title: '4. Separate cash custody from recognized income', text: 'University Cashier Deposit records cash placed with or withdrawn from the university cashier. Match deposits and withdrawals to actual custody evidence and reconcile the remaining custody balance to zero before period close. A cashier deposit is not a new collection and must not be added to recognized income again.' },
  { title: '5. Keep advances and liquidation records distinct', text: 'A cash advance is an authorized disbursement, not a student payment and not yet a reviewed expense liquidation. Match its supporting documents and itemized liquidation to the correct advance and fund. Resolve all outstanding unliquidated advances before term carry-over; they are excluded from the available balance and block closing.' },
  { title: '6. Review arrears using the originating assessment', text: 'Use Collectibles & Dues and Penalties & Fines to review the original assessment, payment history, and remaining amount. Only recorded unpaid assessments carry forward as historical obligations; do not treat every unused fee-package item as a student debt. A payment on an old obligation is recorded in the active period with a new official receipt linked to the original debt.' },
  { title: '7. Use Void Center for an authorized receipt reversal', text: 'A void requires the appropriate module permission, a specific reason, and the confirmation shown by CLEAR. Voiding a receipt reverses its allocated fund lines and any linked penalty settlement. It is an accounting reversal, not a physical cash refund and not proof that cash was physically returned. Reconcile the actual cash movement separately and retain the audit reference.' },
  { title: '8. Reverse an assessment only after its receipts are reconciled', text: 'Voiding a collectible assessment is not the same as voiding a receipt. If the assessment has received payments, first void and reconcile the associated official receipts through Void Center. Only then should an appropriately authorized officer consider the assessment reversal. Do not reverse a debt while its receipt allocations remain active.' },
  { title: '9. Compare reports to source evidence', text: 'Use Detailed Reports for item-level transaction review and Summary Report for category aggregates. Compare totals with receipt history, cashier custody, advance/liquidation evidence, and fund balances. A summary is not a substitute for original receipts or supporting documents.' },
  { title: '10. Escalate discrepancies without rewriting history', text: 'Record the organization, period, affected receipt or transaction reference, expected result, actual result, and redacted supporting evidence. Ask an authorized treasurer or administrator to investigate. Do not delete records, create duplicate receipts, reassign funds informally, or alter a source entry simply to make a report balance.' }
];

const backupRecoveryGuide: Article[] = [
  { title: '1. Export from the correct tenant workspace', text: 'Open System Setup and confirm the organization name before using Database Backup & Export. The export and Restore Snapshot controls are restricted to an active tenant administrator or an authorized platform administrator. The downloaded file is an encrypted CLEAR backup named for the organization and export date.' },
  { title: '2. Store the encrypted file as confidential financial data', text: 'CLEAR exports an AES-256-GCM authenticated encrypted backup, not an editable plaintext spreadsheet. Store the file in an access-controlled location with the organization’s approved retention policy. Do not edit it, rename it to another tenant, send it through public chat, or share it with ordinary officers or students.' },
  { title: '3. Understand what Restore Snapshot actually does', text: 'The tenant restore feature validates the encrypted file and merges/upserts supported records for the same organization. Matching financial records may be overwritten by the backup data; existing user accounts and system audit logs are preserved. This is not a full PostgreSQL or Neon point-in-time restore, and it is not a safe way to undo one incorrect receipt.' },
  { title: '4. Complete the restore preflight before uploading', text: 'Obtain approval from the organization’s accounting administrator, verify the target organization, and take a fresh database recovery point through the authorized database process first. Confirm that the backup belongs to exactly the same tenant. The restore endpoint rejects modified files, wrong keys, wrong-tenant files, plaintext legacy files, files larger than 12 MB, and unsupported record sets.' },
  { title: '5. Restore only through the protected Setup control', text: 'Use Restore Snapshot in System Setup and select the original encrypted CLEAR backup. Read the confirmation carefully: the restore can merge and overwrite matching financial records. Do not repeat the upload after an uncertain response; first check the restore result and current records with an authorized administrator.' },
  { title: '6. Verify the restored organization before resuming work', text: 'After a successful restore, reload the page and have the treasurer and auditor compare representative receipt references, exact fund balances, cash advances, liquidations, student records, enrollment periods, and reports with the approved recovery source. Record any mismatch and stop financial posting until it is reconciled.' },
  { title: '7. Know when to request platform-level recovery', text: 'For a deleted tenant, widespread corruption, missing database tables, schema or migration incidents, or a required point-in-time recovery, stop using the tenant merge restore and contact the authorized platform/database administrator. Never attempt a database repair by editing an encrypted backup, changing tenant IDs, or manually modifying production records.' }
];

const accountSecurityGuide: Article[] = [
  {
    "title": "1. Understand how CLEAR officer sign-in works",
    "text": "CLEAR officer accounts use email-based, six-digit one-time verification codes. There is no normal account password to reset and no conventional Forgot Password form. Open the correct organization workspace, choose Officer Login, enter the email currently registered to that tenant account, request a code, and verify it. Do not use the student-clearance inquiry or System SuperAdmin Access as a substitute for Officer Login."
  },
  {
    "title": "2. Use the latest OTP and observe the security limits",
    "text": "A tenant officer OTP expires after five minutes. Wait at least 60 seconds before requesting another code; up to ten code requests are allowed per account in a rolling 24-hour window. Five incorrect code attempts trigger a temporary 30-minute verification lock. Use only the newest code, check the registered mailbox and spam folder, and never send the code to an administrator, colleague, support agent, or anyone who contacts you unexpectedly."
  },
  {
    "title": "3. Do not use the OTP screen to test whether an account exists",
    "text": "CLEAR intentionally gives a generic response such as “If the account is registered and active, a verification code has been sent.” This protects account membership from being disclosed. If no code arrives, confirm the exact organization and registered email with its administrator, then check mailbox access, spam/junk, institutional mail filtering, and whether the account is Active. Repeated requests do not bypass the cooldown or daily limit."
  },
  {
    "title": "4. Recover access when you can no longer open your registered mailbox",
    "text": "First ask your school or email-service administrator to restore access to the original institutional mailbox. If that is not possible, contact a different active tenant administrator and complete the institution’s identity-verification procedure in person or through its approved secure process. The administrator can then open User Management, edit the correct officer record, and update its registered email. Confirm the new address character by character before saving. CLEAR does not provide an identity-verification bypass based only on a name, phone call, chat message, or claimed Student ID."
  },
  {
    "title": "5. Use the verified self-service email change only where supported",
    "text": "On supported Android officer builds, open My Profile → Change my login email. The workflow first sends a code to the current registered address, then sends a second code to the proposed new address. Both addresses must be verified before the change is committed. The codes are short-lived; an email change also revokes existing officer mobile sessions, so sign in again with the new address. If you cannot access the old mailbox, stop and use the administrator-assisted identity-verification process in the previous step instead."
  },
  {
    "title": "6. Know the difference between an inactive, blocked, and temporarily throttled account",
    "text": "In User Management, Active permits sign-in for an eligible tenant member; Inactive removes that member’s access; Blocked is an administrator-applied restriction that can be lifted with the Unblock action. A temporary OTP lock after five incorrect guesses is separate from the account status and lasts 30 minutes. Do not repeatedly request codes or ask someone else to sign in as you. If the account is still Inactive or Blocked after the timer, ask the tenant administrator to review its status."
  },
  {
    "title": "7. Assign only the role and modules the officer needs",
    "text": "Tenant administrators should open User Management → Edit and verify the person, role, account status, and allowed module tabs before saving. Give each staff member an individual account; do not share a treasurer, auditor, or administrator login. Use the least-privilege role and custom tabs needed for the job. Important: an empty allowed-tabs list falls back to that role’s preset permissions; it does not mean “deny every module.” Choose the Viewer role or an explicitly restricted set when that is the intended access."
  },
  {
    "title": "8. Recheck access after any role or permission change",
    "text": "CLEAR obtains tenant membership, role, and module permissions from the current organization record when protected server requests are made. A stale browser token or a hidden sidebar item is not a permission grant. After an administrator changes a role, email, or module scope, have the officer sign out and sign in again, then verify that only the intended modules are available. Never test permissions using another employee’s account."
  },
  {
    "title": "9. Offboard departing staff without destroying the audit trail",
    "text": "Before a staff member leaves, identify the person taking over their duties and review any pending remittances, collection follow-ups, advances, liquidation tasks, and reporting responsibilities. In User Management, set the departing officer to Inactive to remove future access while retaining the tenant account record. Use Blocked when access must be stopped urgently, such as a suspected compromise. Deleting the account permanently removes its TenantUser record; reserve Delete for an approved exceptional case after the administrator has checked the audit and handover implications."
  },
  {
    "title": "10. Preserve administrator continuity",
    "text": "Do not offboard the only active organization administrator. CLEAR prevents an administrator from deactivating, blocking, demoting, or deleting their own current account and prevents removal of the last active administrator. Add and verify a replacement administrator first, confirm that the replacement can sign in and access User Management, and only then change the former administrator’s status or role."
  },
  {
    "title": "11. Respond to a suspected account compromise",
    "text": "Ask a different active tenant administrator to set the affected officer to Blocked immediately, review the officer’s role and allowed tabs, and inspect System Logs for account, role, and access-management events. Secure the external email mailbox with the school’s mail administrator, including its recovery options and active sessions. Record the organization, account, approximate incident time, and affected modules, then escalate to the authorized platform administrator if a global account or cross-tenant access may be involved. Never forward OTP codes, passwords, bearer tokens, or screenshots containing them."
  },
  {
    "title": "12. Keep global Super Administrator access separate",
    "text": "System SuperAdmin Access is a separate platform-level account and OTP flow, not a tenant officer role. Tenant User Management cannot edit, deactivate, block, or delete a protected global Super Admin account. Global administrators must use the authorized platform account-management and recovery process; do not create a tenant officer account using a reserved global-administrator email."
  }
];

const faqs: Article[] = [
  { title: 'Why can’t I see a module in the sidebar?', text: 'CLEAR displays modules based on the active tenant membership and assigned role/tab permissions. Ask the tenant administrator to confirm your account is active and has the required module. Do not use another person’s account.' },
  { title: 'I cannot sign in or my OTP is rejected.', text: 'Confirm that you are using the email registered for the correct organization and the correct login route. For student clearance, use the latest six-digit code within its five-minute validity window. For officers and administrators, request a fresh code from the appropriate OTP sign-in screen. Check spam/junk folders and never share a code.' },
  { title: 'I chose the wrong organization.', text: 'Sign out and return to the public CLEAR directory. Open the correct school or organization page before starting Officer Login. Tenant membership is checked against that organization; selecting a different tenant does not transfer your access.' },
  { title: 'Why does my clearance say NOT ENROLLED THIS TERM?', text: 'The system could not confirm your enrollment for the displayed period. Contact your department administrator to check your student record, enrollment status, active academic year, and term. Do not create a second student identity to work around the mismatch.' },
  { title: 'Why is an earlier balance still on my clearance?', text: 'Qualifying assessed and unpaid penalties or collectibles may remain linked to their originating academic period after rollover. Ask the department treasurer or administrator for the assessment and payment history if you believe the amount is incorrect.' },
  { title: 'Does a University Cashier deposit count as new income?', text: 'No. Cashier deposits and withdrawals track physical cash custody. They do not create or recognize new collection income.' },
  { title: 'Does reprinting or resending an official receipt create another payment?', text: 'No. Reprinting or resending an existing valid receipt does not create a new OR or book additional income. A receipt represents the original committed payment.' },
  { title: 'Can a voided transaction be permanently deleted?', text: 'No. Authorized voids and reversals preserve the original transaction and reason in the audit trail while applying the permitted ledger and obligation corrections.' },
  { title: 'Can I complete every finance operation in the Android app?', text: 'No. Some native mobile views are available for authorized review, while cash-sensitive financial posting and other guarded workflows remain on the secure web application. Follow the current app’s messages and open the web workspace for workflows that require it.' },
  { title: 'Does CLEAR have a Forgot Password option?', text: 'CLEAR officer sign-in uses a six-digit email OTP rather than a normal account password. Request a fresh code from Officer Login. If you cannot access the registered mailbox, ask the tenant administrator to verify your identity and update the correct officer record.' },
  { title: 'What should an administrator do when a staff member leaves?', text: 'Arrange the work handover, then set the officer to Inactive in User Management. Use Blocked for urgent access restriction. Keep the account record where possible for accountability, retain at least one active administrator, and review System Logs after the change.' },
  { title: 'Who should I contact for a correction?', text: 'For student identity, enrollment, and clearance questions, contact the department administrator. For receipt, collection, remittance, or balance discrepancies, contact the authorized treasurer or administrator and provide the period and transaction reference. Never send passwords, OTP codes, or full payment credentials.' }
];

function ArticleList({ articles }: { articles: Article[] }) {
  return (
    <div className="clear-support-articles">
      {articles.map(article => (
        <article key={article.title}>
          <h3>{article.title}</h3>
          <p>{article.text}</p>
        </article>
      ))}
    </div>
  );
}

function GuideSection({ id, title, intro, articles }: {
  id: string; title: string; intro: string; articles: Article[];
}) {
  return (
    <section id={id} className="card clear-support-section p-3 p-md-4 mb-3">
      <div className="mb-3">
        <span className="clear-support-kicker">STEP-BY-STEP GUIDE</span>
        <h2 className="h4 fw-bold mt-1 mb-2">{title}</h2>
        <p className="text-secondary small mb-0">{intro}</p>
      </div>
      <ArticleList articles={articles} />
    </section>
  );
}

export default function SupportCenter() {
  return (
    <main className="clear-support-page bg-canvas text-color">
      <div className="container py-4 py-md-5" style={{ maxWidth: 1120 }}>
        <nav className="d-flex flex-wrap align-items-center justify-content-between gap-3 mb-4" aria-label="Support navigation">
          <Link href="/" className="text-info text-decoration-none fw-semibold">← CLEAR System</Link>
          <div className="d-flex flex-wrap align-items-center gap-3">
            <Link href="/dashboard" className="small text-secondary text-decoration-none">Organization directory</Link>
            <Link href="/register/organization" className="small text-secondary text-decoration-none">Register organization</Link>
          </div>
        </nav>

        <header className="clear-support-hero p-4 p-md-5 rounded-4 mb-4">
          <span className="clear-support-kicker">CLEAR SYSTEM SUPPORT</span>
          <h1 className="display-5 fw-bold mt-2 mb-3">CLEAR System Support</h1>
          <p className="lead mb-3">Help &amp; guides for all users, including first-time onboarding.</p>
          <p className="text-secondary mb-4" style={{ maxWidth: 760 }}>
            Find the right starting point for student clearance, officer access, treasury and audit workflows,
            organization setup, and platform administration.
          </p>
          <div className="d-flex flex-wrap align-items-center gap-2">
            <span className="clear-support-version">Current web release: v{packageJson.version}</span>
            <Link href="/dashboard" className="btn btn-info btn-sm fw-semibold">Open organization directory</Link>
            <Link href="/dashboard/entity/login" className="btn btn-outline-secondary btn-sm">Entity Admin Portal</Link>
          </div>
        </header>

        <section className="mb-4" aria-labelledby="clear-support-start">
          <div className="d-flex align-items-end justify-content-between flex-wrap gap-2 mb-3">
            <div><span className="clear-support-kicker">START HERE</span><h2 id="clear-support-start" className="h4 fw-bold mt-1 mb-0">Choose your role</h2></div>
            <span className="text-secondary small">Open the guide that matches your account</span>
          </div>
          <div className="row g-3">
            {[
              { id: 'student-clearance', label: 'STUDENT', title: 'Check your clearance', text: 'Student ID, email OTP, clearance status, and private inquiry.' },
              { id: 'officer', label: 'OFFICER / STAFF', title: 'Access your tenant workspace', text: 'Officer login, periods, module permissions, and daily navigation.' },
              { id: 'treasurer', label: 'TREASURER', title: 'Manage collections and remittances', text: 'Official receipts, proof review, cashier custody, and advances.' },
              { id: 'auditor', label: 'AUDITOR', title: 'Review liquidation and reports', text: 'Evidence, financial reports, audit history, and reversals.' },
              { id: 'administrator', label: 'TENANT ADMIN', title: 'Set up your organization', text: 'Academic calendar, fund pools, fee packages, users, and backups.' },
              { id: 'global-admin', label: 'GLOBAL ADMIN', title: 'Provision CLEAR tenants', text: 'Institutional groups, workspace setup, tiers, and platform controls.' }
            ].map(item => (
              <div className="col-12 col-md-6 col-lg-4" key={item.id}>
                <a href={'#' + item.id} className="clear-support-role-card h-100">
                  <span>{item.label}</span>
                  <strong>{item.title}</strong>
                  <small>{item.text}</small>
                  <em>Read guide <i className="bi bi-arrow-right" aria-hidden="true" /></em>
                </a>
              </div>
            ))}
          </div>
        </section>


        <section className="mb-4" aria-labelledby="clear-support-operations">
          <div className="mb-3">
            <span className="clear-support-kicker">CRITICAL OPERATIONS</span>
            <h2 id="clear-support-operations" className="h4 fw-bold mt-1 mb-1">Guides for important accounting and school-year tasks</h2>
            <p className="text-secondary small mb-0">Use these procedures before changing periods, student enrollment, financial records, or recovery data.</p>
          </div>
          <div className="row g-3">
            {[
              { id: 'period-transition', label: 'ACADEMIC PERIODS', title: 'Transition a term or semester', text: 'Calendar setup, rollover checks, fee policy, carry-over, and controlled reversal.' },
              { id: 'student-lifecycle', label: 'STUDENT RECORDS', title: 'Roster and enrollment', text: 'CSV imports, term enrollment, selective promotion, and historical arrears.' },
              { id: 'financial-controls', label: 'FINANCIAL CONTROLS', title: 'Reconcile and correct records', text: 'Receipts, remittances, cash custody, advances, liquidations, and reversals.' },
              { id: 'backup-recovery', label: 'DATA RECOVERY', title: 'Backup and restore safely', text: 'Encrypted exports, tenant checks, restore limitations, and post-restore review.' },
              { id: 'account-security', label: 'ACCOUNT SECURITY', title: 'Recover access and offboard staff', text: 'OTP recovery, email changes, permission reviews, account blocking, and staff handover.' }
            ].map(item => (
              <div className="col-12 col-md-6 col-lg-4" key={item.id}>
                <a href={'#' + item.id} className="clear-support-role-card h-100">
                  <span>{item.label}</span>
                  <strong>{item.title}</strong>
                  <small>{item.text}</small>
                  <em>Read guide <i className="bi bi-arrow-right" aria-hidden="true" /></em>
                </a>
              </div>
            ))}
          </div>
        </section>

        <nav className="clear-support-index card p-3 mb-4" aria-label="Support sections">
          <div className="d-flex flex-wrap gap-3">
            <a href="#student-clearance">Student clearance</a>
            <a href="#officer">Officer / staff</a>
            <a href="#treasurer">Treasurer</a>
            <a href="#auditor">Auditor</a>
            <a href="#administrator">Tenant administrator</a>
            <a href="#global-admin">Global administrator</a>
            <a href="#period-transition">Period transition</a>
            <a href="#student-lifecycle">Roster &amp; enrollment</a>
            <a href="#financial-controls">Financial controls</a>
            <a href="#backup-recovery">Backup &amp; recovery</a>
            <a href="#account-security">Account security &amp; offboarding</a>
            <a href="#mobile">Android app</a>
            <a href="#faqs">FAQs</a>
          </div>
        </nav>

        <GuideSection id="student-clearance" title="Student Clearance Guide"
          intro="A private, email-verified check of your own clearance status for the selected school and academic period."
          articles={studentGuide} />
        <GuideSection id="officer" title="Officer & Staff Onboarding"
          intro="For authorized personnel who access an organization’s protected workspace."
          articles={officerGuide} />
        <GuideSection id="treasurer" title="Treasurer Guide"
          intro="For staff assigned to collections, remittances, cashier custody, advances, and student obligations."
          articles={treasurerGuide} />
        <GuideSection id="auditor" title="Auditor Guide"
          intro="For staff assigned to liquidation review, evidence checks, audit history, and financial reporting."
          articles={auditorGuide} />
        <GuideSection id="administrator" title="Tenant Administrator Guide"
          intro="For the authorized administrator responsible for a department, school, or organization workspace."
          articles={adminGuide} />
        <GuideSection id="global-admin" title="Global Super Administrator Guide"
          intro="For authorized platform-level provisioning and institutional group administration."
          articles={globalGuide} />


        <GuideSection id="period-transition" title="Academic Period, Semester & Term Transition Guide"
          intro="A controlled checklist for moving from one school term to the next, including semester, trimester, Summer, and academic-year rollover."
          articles={periodTransitionGuide} />
        <GuideSection id="student-lifecycle" title="Student Roster, Enrollment & Arrears Guide"
          intro="For administrators and authorized staff maintaining the directory and verifying each student's enrollment for the active period."
          articles={studentLifecycleGuide} />
        <GuideSection id="financial-controls" title="Financial Reconciliation & Corrections Guide"
          intro="A practical control guide for treasurers and auditors handling receipts, remittances, custody, advances, liquidations, and reversals."
          articles={financialControlsGuide} />
        <GuideSection id="backup-recovery" title="Encrypted Backup & Recovery Guide"
          intro="For tenant administrators who export or restore organization data and need to understand the limits of the restore process."
          articles={backupRecoveryGuide} />

        <GuideSection id="account-security" title="Account Security, Access Recovery & Staff Offboarding Guide"
          intro="For officers who need account recovery and tenant administrators responsible for identity checks, access permissions, staff departures, and security incidents."
          articles={accountSecurityGuide} />

        <section id="mobile" className="card clear-support-section p-3 p-md-4 mb-3">
          <span className="clear-support-kicker">NATIVE APP</span>
          <h2 className="h4 fw-bold mt-1 mb-2">CLEAR for Android</h2>
          <p className="text-secondary small mb-3">
            The Android app is an additional way for authorized users to access supported CLEAR workspace modules.
            Organization registration and initial workspace setup are completed on the web. Some mobile modules are
            review-only; cash-sensitive financial posting, official receipt creation, reversals, and other guarded
            workflows remain on the secure web application.
          </p>
          <a className="btn btn-outline-info btn-sm" href="https://play.google.com/store/apps/details?id=com.rupertbulquerin.clear" target="_blank" rel="noopener noreferrer">
            <i className="bi bi-google-play me-2" aria-hidden="true" />View CLEAR on Google Play
          </a>
        </section>

        <section id="faqs" className="card clear-support-section p-3 p-md-4 mb-3">
          <span className="clear-support-kicker">COMMON QUESTIONS</span>
          <h2 className="h4 fw-bold mt-1 mb-3">Frequently Asked Questions</h2>
          <div className="clear-support-faqs">
            {faqs.map(item => (
              <details key={item.title}>
                <summary>{item.title}</summary>
                <p>{item.text}</p>
              </details>
            ))}
          </div>
        </section>

        <footer className="clear-support-footer d-flex flex-column flex-md-row justify-content-between align-items-start gap-3 pt-3">
          <p className="small text-secondary mb-0">Support articles do not grant access or change financial records. Your organization’s authorized administrator controls tenant membership and module permissions.</p>
          <div className="d-flex flex-wrap gap-3">
            <Link href="/privacy" className="small text-info text-decoration-none">Privacy Notice</Link>
            <Link href="/updates" className="small text-info text-decoration-none">Release history</Link>
            <Link href="/" className="small text-info text-decoration-none">CLEAR home</Link>
          </div>
        </footer>
      </div>
    </main>
  );
}
