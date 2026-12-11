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
  { title: '8. Operate two collection periods and close by carry-over', text: 'Prepare the next term’s zero-opening fund pools and Fee Setup, then activate it with Activate Next Period — Keep Current Period Open. Both the active term and the explicitly open previous term can accept payments in their own ledgers. This replaces the former single-action Close → Carry Over → Open sequence with two controlled steps: activation first, previous-term close-out later. There is no scheduled closing deadline. When the officer is ready, generate and save the previous-term summary report from Reports, reconcile its accounts, and use Close Previous Period & Carry Into Active Term. The prior term closes only after the carry-over succeeds.' },
  { title: '9. Export and restore backups safely', text: 'Use the supported encrypted backup export and restore process. CLEAR uses authenticated encrypted backup files; modified files, wrong keys, wrong-tenant files, and unsupported legacy plaintext imports are rejected. Tenant restore merges/upserts supported application records and preserves existing user accounts and audit logs; it is not a complete PostgreSQL point-in-time recovery.' },
  { title: '10. Handle account and financial corrections responsibly', text: 'Confirm the tenant, student, academic period, and source transaction before changing records. Use authorized void/reversal workflows with the required reason. Do not promise that a receipt resend, email notification, or backup restore changes the ledger; the ledger remains the source of financial truth.' }
];

const globalGuide: Article[] = [
  { title: '1. Use System SuperAdmin Access only for platform administration', text: 'The global Super Administrator signs in through the CLEAR public gateway’s System SuperAdmin Access flow. This is for authorized platform-level provisioning and administration, not routine tenant collections or student clearance work.' },
  { title: '2. Provision tenant organizations', text: 'Open SaaS Institutional Provisioning & Tiers to provision a school group, department or organization, subscription tier, unique department identifier, initial administrator, academic year, and academic calendar. The first tenant setup must be completed using the new tenant administrator’s OTP session; the global provisioner’s session does not replace tenant login.' },
  { title: '3. Manage institutional groups and workspace limits', text: 'The Entity Admin Portal is a separate OTP-protected interface for managing the authenticated institutional group. All entities in a school group share the same subscription tier, and child workspaces inherit the parent administrator’s current tier. The current group limits are Freemium: up to 2 entities; Pro: up to 10; Corporate: no practical numeric cap is configured by the application. A tier limit applies to the group as a whole, not separately to each workspace. Ask the authorized Global Super Administrator about a tier change; do not assume that provisioning one child independently upgrades the group. Tenant users remain restricted to their own organization unless separately authorized through global administrator security checks.' },
  { title: '4. Review access and security records', text: 'Use global administrator account management and Security Audit Logs for their intended platform-level tasks. Treat role changes, tenant provisioning, maintenance controls, and credential changes as privileged operations. Do not use tenant financial accounts for platform administration.' }
];


const periodTransitionGuide: Article[] = [
  { title: '1. Confirm the academic calendar', text: 'Open System Setup → Academic Calendar by School Year. Confirm the source period and the immediate succeeding period, including an optional Summer term and a new academic year when applicable. Do not rename or reclassify a period that already has financial transactions.' },
  { title: '2. Prepare the succeeding term before activation', text: 'Select the succeeding period under Target Academic Period for Setup. Create every fund pool that exists in the current period using the identical fund name, including pools with a zero balance. Set every new pool to zero opening allocation. Configure the succeeding term’s own Fee Setup and make sure every fee targets an existing pool in that term. Designated funds such as Emergency/Calamity Fund must retain their names and purpose.' },
  { title: '3. Activate the next term without closing the current term', text: 'Return to Fund Realignments & Term Carry-Over with the currently active period selected. Use Activate Next Period — Keep Current Period Open. Review the source and calculated immediate successor, enter the authorization reason, and confirm. The succeeding term becomes the active period, but no source balance moves and the preceding term remains open for its own regular collections.' },
  { title: '4. Accept payments for either open term', text: 'In Collections, choose the Accounting Period for this payment before selecting the student and fee. Use the preceding term for payments against its still-open assessments, and the active term for new assessments. The public payment-proof form and the officer Remittance Verification Queue also have a term selector. Confirm the term printed on the receipt/proof before posting. Each receipt and ledger entry belongs only to the selected period.' },
  { title: '5. Keep the prior term open until the officer is ready', text: 'CLEAR does not schedule or automatically close the preceding term. Continue accepting regular payments for it while its collection status is Open. Do not use Historical Arrears for obligations that still belong to this open period; they remain ordinary prior-term balances until close-out.' },
  { title: '6. Generate and save the previous-term report manually', text: 'When the officer decides to close the previous term, open Reports and explicitly select that source academic year and term. Generate and save or print the required summary report manually. Review collections, expenses, fund balances, cashier custody, remittances, and advances. The carry-over action requires the officer to confirm that the report has been generated and saved.' },
  { title: '7. Reconcile all close-out blockers', text: 'Before closing, verify there are no pending online remittances, unliquidated cash advances, non-zero University Cashier custody balances, or negative source fund balances. Reconcile the latest receipts and expenses, and ensure all balances are current. Do not delete transactions or change the active period manually to bypass a blocker.' },
  { title: '8. Carry balances into matching funds or the previous-term General Fund', text: 'Return to System Setup → Target Academic Period for Setup and select the previous source term, then open Fund Realignments & Term Carry-Over. Review the fund-by-fund preview. Every source pool with a same-named destination is carried into that identically named fund pool in the active term; for example, Emergency/Calamity Fund remains Emergency/Calamity Fund. When a source pool has no same-named destination, CLEAR automatically creates one zero-opening pool named General Fund (source term, source academic year), such as General Fund (1st Sem, A.Y. 2026 - 2027), and consolidates all unmatched positive balances into it. The source-fund split remains in rollover metadata and audit history. The officer may subsequently reallocate this fallback General Fund through Inter-Fund Realignment. Existing destination balances and fee setup are preserved.' },
  { title: '9. Confirm the previous-term close-out', text: 'In Close Previous Period & Carry Into Active Term, check the confirmation that the source-period report was manually generated and saved, enter the close-out reason or authorization reference, and preview the exact amounts. Confirm only after reviewing each matching destination and the previous-term General Fund fallback, when applicable. If no cash remains but the source-term obligations still need historical treatment, CLEAR records a zero-value close-out marker; no money is invented or moved. A successful transaction closes the previous period atomically. It does not change the active term or alter the active term’s existing collections, expenses, allocations, or fee setup.' },
  { title: '10. Verify historical student obligations and later payments', text: 'After close-out, qualifying unpaid mandatory package balances are preserved as student-linked historical collectibles using the original student ID, fee item, academic year, and term. Previously recorded student-linked collectibles and penalties remain associated with their source period. These historical balances remain visible in the student’s current account. Use Collections → Receive Previous-Term Arrears to receive a new active-term official receipt linked to the original obligation. Unlinked organization-wide dues are not automatically assigned to individual students; reconcile and assess them properly before collection.' },
  { title: '11. Treat a reversal as an accounting exception', text: 'Reverse only with authorized approval and a documented reason. CLEAR checks whether each destination fund still has enough balance to restore its pre-carry-over amount. If the designated funds have been spent or subsequently transferred, the reversal may be blocked. Reversing a deferred close-out does not move the active academic period backwards.' }
];;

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

const studentEmailRecoveryGuide: Article[] = [
  {
    "title": "1. Open the Student Clearance page for your organization",
    "text": "Choose the correct school or department from the CLEAR directory, then open its Student Clearance page. Confirm the organization and academic period shown before changing anything. This process updates only the registered email on your own student record."
  },
  {
    "title": "2. Verify the email currently on your student record",
    "text": "Open Change my email and enter your Student ID and current registered email. Request the six-digit verification code and enter the code sent to that existing mailbox. CLEAR does not accept a name or Student ID alone as proof that you own the record."
  },
  {
    "title": "3. Verify the new email address",
    "text": "After the current address is verified, enter a different email address that you control and request a second code. Enter the code delivered to the new address to confirm the change. Check spelling carefully before the final confirmation."
  },
  {
    "title": "4. Sign in again using the new address",
    "text": "After the change succeeds, the new email becomes the address used for future student-clearance verification and related notices. The old-email verification session is revoked. Start a fresh private inquiry using the new address; do not keep using an old browser session."
  },
  {
    "title": "5. Ask an administrator for help if the old mailbox is unavailable",
    "text": "The self-service process requires access to the current registered email. If you cannot open that mailbox, contact the department administrator and follow the institution's approved identity-verification procedure. The administrator should verify the student against official school records before editing the roster. Do not use a classmate's email or ask anyone to forward an OTP."
  }
];

const tenantOnboardingGuide: Article[] = [
  {
    "title": "1. Register or open the correct organization",
    "text": "Use the public CLEAR gateway to register an organization that is not already listed, or select the existing organization from the directory. During self-service registration, provide the official organization details, unique URL identifier, initial administrator, academic year, and calendar mode, then verify the administrator email. Do not create a duplicate tenant to work around an existing workspace."
  },
  {
    "title": "2. Sign in through the Entity Admin Portal",
    "text": "The initial organization administrator uses the Entity Admin Portal sign-in with the registered email OTP. This is different from Officer Login inside a department workspace and from System SuperAdmin Access. The initial administrator must complete tenant setup through the correct organization account."
  },
  {
    "title": "3. Configure the academic calendar first",
    "text": "In the tenant workspace, open System Setup and verify the active academic year and calendar mode. Configure the periods that the institution actually uses, such as Full Year, Semester, or Trimester, including Summer only when applicable. Check the active term displayed in the workspace header before creating term-specific funds or fees."
  },
  {
    "title": "4. Create fund pools before collection fees",
    "text": "Set up the fund pools that will receive money. Review each fund name and purpose before saving. New pools begin with a zero opening allocation; use the authorized Realign Funds process to fund them. Do not enter a fund name in Fee Setup unless that fund exists for the same academic year and term."
  },
  {
    "title": "5. Configure and review the fee schedule",
    "text": "Open Setup Collection Fees and create the mandatory package items and standalone fees for the active period. Verify each amount, category, package setting, and destination fund. Mandatory package items can affect enrolled students' clearance obligations; standalone fees are assessed individually through Collectibles & Dues. Review the dedicated Fee Setup guide before the first collection."
  },
  {
    "title": "6. Import and verify the student roster",
    "text": "Import the approved student directory, then check Student IDs, names, registered email addresses, and year levels against the registrar's source. Review period-specific enrollment statuses individually. Use Confirm All Enrolled only after the registrar confirms the complete directory; use Promote Selected only for the approved progression list."
  },
  {
    "title": "7. Create individual staff accounts and configure reports",
    "text": "In User Management, add each authorized officer with their own institutional email, appropriate role, and only the modules needed for their duties. Keep at least one active organization administrator. Configure the institution's report header, logos, and signatories before distributing printed reports."
  },
  {
    "title": "8. Complete a controlled readiness review",
    "text": "Before accepting live transactions, have the treasurer and auditor review the calendar, funds, fee schedule, roster, permissions, and report setup together. Confirm how remittance proofs, official receipts, cashier custody, advances, liquidations, and reversals will be handled. Use approved institutional records; do not create fictitious production payments just to test a screen."
  }
];

const feeSetupGuide: Article[] = [
  {
    "title": "1. Confirm the academic period and create fund pools",
    "text": "Open System Setup and confirm the organization, academic year, and active term. Create the destination fund pools first. Collection fees are term-specific and each fee must point to an existing fund for that same period. New fund pools start at zero; use Realign Funds if an approved allocation is required."
  },
  {
    "title": "2. Understand mandatory package fees",
    "text": "A mandatory package item is part of the configured package obligations for eligible enrolled students in that academic period. Review the item name, category, amount, and destination fund before saving. Adding a mandatory package item after financial activity has begun may create a new clearance requirement for students who have already paid or partially paid, so assess the impact before confirming."
  },
  {
    "title": "3. Understand standalone fees",
    "text": "A standalone fee is not automatically assessed to every student as a package obligation. An authorized officer selects the configured standalone item in Collectibles & Dues and assesses it to an individual student when the obligation is approved. The system prevents a duplicate unpaid assessment for the same student and configured item; check existing records before trying again."
  },
  {
    "title": "4. Check package and fund allocations before the first receipt",
    "text": "Review how package items split a payment across their configured destination funds. A single official receipt may represent several allocation lines. Confirm that the package total, item amounts, and destination fund names match the institution's approved schedule. Do not create a manual substitute fee just because a package item is not displayed."
  },
  {
    "title": "5. Treat used fee configurations as historical records",
    "text": "Once financial activity references a fee, CLEAR protects the used configuration from deletion. Mandatory package fees cannot be removed after relevant activity has been recorded for the term. Do not rename, repurpose, or delete an item to correct an already-posted receipt; use an authorized accounting correction and preserve the original history."
  },
  {
    "title": "6. Change a fee schedule only after checking the period state",
    "text": "A term that has been carried over is closed to ordinary fee changes. Reverse the rollover only through the authorized reversal process and after checking later-period activity. For an open term, review the effect on existing student balances and clearance before adding a fee. If a destination fund is missing, return to System Setup and configure the correct fund first."
  },
  {
    "title": "7. Reconcile the schedule against reports and student obligations",
    "text": "After configuration, compare the fee list with the approved institutional schedule, then review representative student clearance results and Collectibles & Dues assessments. Make sure mandatory package fees are not separately assessed again as standalone dues. Keep the approved fee schedule as supporting documentation for the period."
  }
];

const penaltySettlementGuide: Article[] = [
  {
    "title": "1. Confirm the student, penalty reference, and academic period",
    "text": "Open Penalties & Fines and verify the student identity, activity, penalty type, date, and outstanding amount. A penalty assessment creates an obligation; the assessment itself is not cash income. Do not record a payment merely because a fine has been assessed."
  },
  {
    "title": "2. Distinguish service-eligible penalties from Late Fees",
    "text": "A Community-Service Eligible penalty may be settled through cash payment or verified community service. A Late Fee is a flat cash-only assessment: it has no service-hour equivalent and cannot be converted into community service. Confirm the type before offering a settlement method."
  },
  {
    "title": "3. Record only community service actually rendered",
    "text": "For a service-eligible penalty, open its Community Service action and enter the actual verified hours and minutes completed. Do not default to the full assessed duration or enter work that has not taken place. CLEAR limits the credit to the remaining penalty equivalent and records a settlement event with the rendered time, credit, and remaining balance."
  },
  {
    "title": "4. Understand partial and complete service settlement",
    "text": "When the verified service is less than the amount needed to settle the penalty, CLEAR records a partial service credit and leaves the remaining balance outstanding. When the remaining balance reaches zero, the penalty is settled through community service and the related clearance hold can be removed. Community-service credit is not cash income and must not be included as a collection or official receipt."
  },
  {
    "title": "5. Settle cash through Collections and an official receipt",
    "text": "From Penalty Logs, choose Pay in Cash for the correct penalty. CLEAR opens Collections with the student and penalty reference preselected. Verify the current outstanding amount, payment type, date, and Penalty Fund allocation, then confirm the payment. The cash settlement must be posted through Collections with the penalty reference and a new official receipt; do not mark a penalty settled manually or record cash only in a note."
  },
  {
    "title": "6. Review transaction history before correcting or voiding",
    "text": "Use Penalty Transaction History to review the assessment, cash receipts, community-service credits, partial settlements, and reversals. If the payment history looks incomplete or inconsistent, stop and reconcile it before changing the penalty. An administrator's legacy cash reconciliation is an exceptional, evidence-based correction; it does not create a receipt or presume that cash was received."
  },
  {
    "title": "7. Void only with the required authority and evidence",
    "text": "Voiding a penalty requires the appropriate Void Center permission and a meaningful reason. CLEAR retains the original penalty and its audit record. A penalty with linked cash payments or service credits cannot safely be voided through a shortcut; reconcile the linked transactions first. A closed period also blocks ordinary new penalties, community-service settlements, and penalty voids until an authorized rollover reversal."
  }
];

const collectiblesGuide: Article[] = [
  {
    "title": "1. Assess only a configured standalone fee",
    "text": "Open Collectibles & Dues for the correct academic year and term. Select the registered student and an approved standalone fee configured in Setup Collection Fees. Package items are handled by the package and clearance flow and must not be assessed again as individual dues."
  },
  {
    "title": "2. Review the obligation before confirming",
    "text": "Check the student's identity, fee category, item description, amount, date, and destination fund configured for the period. Confirm that the student has not already been assessed for the same standalone item. The assessment creates an outstanding student balance and a clearance hold until it is paid or properly reversed."
  },
  {
    "title": "3. Record payment through Collections",
    "text": "When the student pays, use Collections to record the actual amount and issue an official receipt. Partial payments reduce the outstanding balance; do not issue a second assessment to represent the unpaid remainder. Review the receipt and assessment history to confirm the balance after each payment."
  },
  {
    "title": "4. Distinguish individual dues from bulk summaries",
    "text": "An individually linked student assessment identifies the student and can affect that student's private clearance result. Bulk collectible entries are summary-level receivables and are not a substitute for a student-linked assessment. Do not assume a bulk headcount creates a separate payable balance or clearance hold for every student."
  },
  {
    "title": "5. Reverse a wrong assessment only after its receipts are addressed",
    "text": "Voiding an assessment is not the same as voiding an official receipt. If any payment has been made, first locate and reverse the related receipt lines through the authorized Void Center workflow, then reconcile the actual cash movement. Only an officer with the required Void Center permission should reverse the assessment with a reason. The original assessment and void history are retained."
  },
  {
    "title": "6. Recheck arrears and clearance after correction",
    "text": "After a payment or authorized reversal, review the student's assessment history, receipt history, remaining balance, and clearance status for the correct period. Historical qualifying assessments remain linked to their originating period after rollover. A current-period receipt can settle an earlier-period obligation when it is linked to that original assessment."
  }
];

const fundManagementGuide: Article[] = [
  {
    "title": "1. Understand the purpose of fund pools",
    "text": "Fund pools separate recorded collection allocations for the organization and academic period. Review the fund names and intended purposes in System Setup before using them. Fee Setup directs each collection item to a configured fund, while the ledger reflects posted receipts, authorized expenses, and fund transfers."
  },
  {
    "title": "2. Create a new pool with a zero opening balance",
    "text": "In System Setup, add a fund pool for the active academic year and term. A new pool begins with a zero opening allocation. Do not type a made-up opening balance to make it appear funded; use an approved transfer from an existing pool through Realign Funds."
  },
  {
    "title": "3. Transfer between funds using Realign Funds",
    "text": "Open Realign Funds, select two different source and destination pools in the same active period, enter a positive amount within the source's available balance, and provide a clear justification. Review the transfer preview before confirming. The transfer is recorded in the fund-transfer history and system audit log."
  },
  {
    "title": "4. Distinguish transfers, collections, and cashier custody",
    "text": "An internal fund realignment moves recorded balance between two fund pools; it does not create new income. A collection records money received and issues an official receipt. A University Cashier deposit or withdrawal records where physical cash is held; it changes cash custody, not recognized income. Do not record one event as another."
  },
  {
    "title": "5. Keep referenced fund pools intact",
    "text": "Fund pools already referenced by financial activity are protected from casual deletion or renaming. If a fee points to the wrong destination or a balance needs correction, stop and review the linked receipts and transfer history with the authorized treasurer or administrator. Do not change a pool name or manually edit balances to force reports to agree."
  },
  {
    "title": "6. Reconcile before term close",
    "text": "Before carrying balances forward, resolve negative fund balances, settle University Cashier custody to zero, verify or reject all pending source-period remittances, and complete or otherwise resolve unliquidated advances. The close-out carries each balance into the identical destination fund and closes the previous term while leaving the active term unchanged. After a successful close-out, ordinary postings to the source term are blocked."
  }
];

const digitalReceiptsGuide: Article[] = [
  {
    "title": "1. Understand when CLEAR issues digital transaction emails",
    "text": "After an eligible financial transaction is committed, CLEAR queues a digital notice for the relevant student or requestor and, where enabled, a duplicate copy for the processing officer. One official receipt may contain multiple package allocation lines but is summarized under its single official receipt number. The email is a notification of the committed record, not a separate payment."
  },
  {
    "title": "2. Find the official record if an email is delayed",
    "text": "Email delivery can be pending or temporarily fail even when the financial transaction has succeeded. Check Collections → Receipt History for the official receipt and verify its status and amount. Do not record the payment again to try to trigger another email. Ask an administrator to investigate persistent delivery problems using the receipt reference and redacted details."
  },
  {
    "title": "3. Manage your own officer email preferences",
    "text": "Open My Email Preferences from the tenant workspace. You can separately control notices about transactions involving you and duplicate copies for transactions you process. These preferences apply to your own registered email in that organization; they do not change another recipient's settings."
  },
  {
    "title": "4. Manage student or requestor preferences from the email link",
    "text": "A routine transaction email may include a signed Manage transaction email preferences link. Open the link and choose whether to receive participant notices and/or processing-officer duplicate copies for that email address. The link is specific to the intended organization and recipient and can expire; use a more recent email if it does."
  },
  {
    "title": "5. Know what opting out does not change",
    "text": "Turning off optional transaction emails does not delete a digital receipt, change a ledger entry, reverse a payment, remove an assessment, or change a clearance balance. OTP, account-security messages, and legally required communications are outside these optional preferences. The financial record remains available inside CLEAR."
  },
  {
    "title": "6. Report a missing or incorrect notice safely",
    "text": "Provide the organization, academic period, official receipt or transaction reference, recipient address, and approximate transaction time to the authorized administrator. Never send OTP codes, passwords, bearer tokens, full bank details, or screenshots containing private credentials. Do not ask an officer to create another receipt for the same payment."
  }
];

const reportsConfigurationGuide: Article[] = [
  {
    "title": "1. Select the correct organization and academic period",
    "text": "Before opening a report, confirm the workspace organization, academic year, and term. Review the selected report category, year-level filter, and payment-status filter. Reports are scoped to the records and filters shown; a report for one period must not be presented as a whole-year or whole-organization total unless it actually covers that scope."
  },
  {
    "title": "2. Choose the appropriate report",
    "text": "Detailed Reports provide item-level and student-level views for supported categories. Summary Report aggregates financial totals and categories. Arrears Reconciliation focuses on outstanding assessed obligations. Use the report that matches the question, and confirm important totals against the underlying receipt history, liquidation records, or other source evidence."
  },
  {
    "title": "3. Export a report to CSV carefully",
    "text": "Where CSV export is available, confirm the report category and filters before exporting. CSV files may contain student identifiers and financial information. Save them only in institution-approved, access-controlled locations and share them only with people authorized for that report. Do not upload unredacted reports to public chats or personal file-sharing links."
  },
  {
    "title": "4. Configure the institution's printed report header",
    "text": "In the report or liquidation print settings, enter the approved institution name and address and upload the correct logo images where supported. Review the print preview after saving. Use clear, current institutional branding; do not add a personal or unofficial logo that could misrepresent the issuing organization."
  },
  {
    "title": "5. Maintain report signatories",
    "text": "Add the authorized signatory label, full name, and position/title in the report settings, then save the configuration. Confirm each person's current authority with the institution before printing a report that carries their name. Remove or update outdated signatories when responsibility changes; these settings affect future printouts and do not constitute an electronic signature."
  },
  {
    "title": "6. Print and retain the final document",
    "text": "Use the print or PDF control and review page breaks, totals, date, period, organization header, and signature blocks before distribution. Keep the final report with its source documents under the school's retention and access policy. A printed report is a presentation of recorded data and does not replace the original receipt or audit trail."
  }
];

const maintenanceGuide: Article[] = [
  {
    "title": "1. Understand who can schedule maintenance",
    "text": "Maintenance & Announcements is a privileged Global Super Administrator function, not a tenant officer setting. Open the global administration portal and choose Maintenance Control & Notice Board. Select the intended global or tenant scope carefully; a global maintenance window can take priority over a tenant-specific window."
  },
  {
    "title": "2. Choose announcement-only or service-restricting maintenance",
    "text": "Choose Announcement only when users should receive information but normal transactions must remain available. Choose a maintenance mode only when service restriction is intended and has been approved. Describe the affected features and expected restoration time without including student, financial, or account-private information."
  },
  {
    "title": "3. Schedule the start and end in Philippine time",
    "text": "Enter the approved start and end times in the maintenance form, which uses Philippine time. The announcement can be visible before the start. A scheduled restriction activates automatically at its start and expires at its end using server time; no administrator browser session or manual scheduler run is required. Scheduled maintenance windows are limited to seven days."
  },
  {
    "title": "4. Review or change an existing schedule",
    "text": "Check the scope, status, start, end, service mode, and public notice before publishing. Use the explicit Publish or Reschedule action and its confirmation phrase when changing a notice. Cancel a schedule that should not take effect. An active Global maintenance window takes priority over a tenant window."
  },
  {
    "title": "5. End maintenance early without erasing history",
    "text": "When service can safely resume before the scheduled end, use End maintenance early and enter the required END_EARLY confirmation. The early restoration is recorded in maintenance history; it does not erase the original schedule. Review the resulting service status after the action."
  },
  {
    "title": "6. Review maintenance history and legacy overrides",
    "text": "Use Maintenance history to review schedules, rescheduling, cancellations, and early restoration. Older manual maintenance overrides are separate from scheduled notices and are not automatically replaced by them. Restore a legacy override explicitly only after confirming that it is no longer needed. Do not use maintenance mode as a substitute for disabling one compromised tenant user."
  }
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


const remittanceVerificationGuide: Article[] = [
  { title: '1. Submit proof only after a real payment is completed', text: 'Open the correct organization’s Student Clearance page and use the online payment or remittance-proof form when it is available. Confirm the organization and academic period before starting. Submit only a transaction that has actually completed in your e-wallet or payment channel; a pending transfer, screenshot of a payment instruction, or another student’s receipt is not proof of payment.' },
  { title: '2. Enter the payment details carefully', text: 'Use the student identity requested by the form, the exact amount actually paid, the transaction reference, and clear payment particulars. Attach the original transaction evidence in an accepted image format. Check the amount, date, reference, and destination before submitting; a typo or cropped proof can prevent an officer from matching the transaction.' },
  { title: '3. Protect private details in the evidence image', text: 'Before uploading, mask personal mobile numbers and the remaining e-wallet balance when they are visible and are not needed to identify the transfer. Keep the transaction date, amount, reference, and relevant recipient details readable. Do not send OTPs, passwords, full account credentials, or unrelated transaction history.' },
  { title: '4. Avoid duplicate submissions', text: 'Submit once for each completed transfer and keep the submission reference. Do not submit the same transfer again just because the queue has not updated immediately. Ask the organization’s authorized treasurer to check the original submission and transaction reference before creating another request or making another payment.' },
  { title: '5. Review proof in the officer Remittance Queue', text: 'An authorized officer should open the correct organization and period, then compare the submitted student, amount, date, reference, payment evidence, fee setup, and configured destination fund. Confirm that the transfer belongs to the student and fee being settled. CLEAR checks that the payment does not exceed the remaining package or standalone assessment; an apparent excess or ambiguous allocation must be reconciled before approval.' },
  { title: '6. Understand what approval and rejection do', text: 'Approving a valid pending remittance commits the payment, allocates it to the configured fund or funds, records an official receipt, and marks the submission as verified. A mandatory package may produce a main receipt reference and split allocation lines. Rejection does not create an official receipt or recognize collection income. The student should follow the notice and contact the authorized treasurer before paying again.' },
  { title: '7. Use the dedicated penalty workflow', text: 'Do not approve a penalty payment as an ordinary fee remittance. The generic verification action deliberately rejects penalty remittances and directs officers to Penalty Logs → Pay in Cash, where the penalty reference and balance adjustment are handled together. Use the dedicated penalty procedure and reconcile its receipt or service-credit history.' },
  { title: '8. Verify the result before closing the task', text: 'After approval, check the generated official receipt and the student’s updated obligation. After rejection, check the decision status and follow-up notice; do not issue a replacement receipt for the same transfer. If the amount, student, term, fee category, or target fund cannot be established, stop and refer the proof for accounting review.' }
];

const cashAdvanceLiquidationGuide: Article[] = [
  { title: '1. Issue an authorized Cash Advance', text: 'Open Cash Advances in the correct organization and academic period. Record the requestor, purpose, approved amount, source fund, issue date, and expected return date, following the institution’s approval process. Confirm the source fund and amount before submitting. A newly issued advance starts as Pending Liquidation.' },
  { title: '2. Understand the reservation', text: 'A pending cash advance reserves the approved amount against the relevant fund in the period ledger. It is not a student collection, an official receipt, or a completed expense liquidation. Keep the advance reference and supporting authorization with the transaction records.' },
  { title: '3. Choose the correct liquidation path', text: 'Open Liquidations and select the pending Cash Advance when expenses are being liquidated against an issued advance. Use Direct Expense (No Prior CA) only when the purchase did not come from a recorded cash advance. Do not record the same purchase through both paths.' },
  { title: '4. Itemize expenses and attach evidence', text: 'Enter each actual expense as a separate item with its description, amount, date, and available receipt or supporting document. The web form accepts PNG, JPEG, WebP, and PDF receipt attachments; compress large files and follow the size warning shown by the form. Keep the original evidence according to the institution’s retention policy.' },
  { title: '5. Record legitimate non-receipted fares correctly', text: 'For a transport fare that has no ordinary receipt, use the dedicated Non-Receipted Fare details and provide the requested mode of transport, origin, destination, passenger details, and fare information. CLEAR records the particulars as NON-RECEIPTED FARE. Do not invent an OR or SI number for a fare that has none.' },
  { title: '6. Review the difference between the advance and actual expenses', text: 'CLEAR calculates the variance from the approved advance and the total verified expense items. When the expense total is lower, the surplus is identified as an amount to return to the fund. When expenses exceed the advance, the additional amount is identified as reimbursement due. Review both figures against the actual supporting documents.' },
  { title: '7. Do not add a separate reimbursement expense row', text: 'When actual verified expenses exceed the approved advance, the form calculates the reimbursement due automatically. Do not insert a second reimbursement line as an expense item; that would double-count the cost. Record only the actual purchases and fare particulars.' },
  { title: '8. Understand Direct Expense', text: 'A Direct Expense has no preceding Cash Advance. Enter only the actual purchase items and their evidence. Because there is no approved advance to compare against, the Cash Advance surplus-return and reimbursement-due calculation does not apply.' },
  { title: '9. Check the recorded liquidation and its status', text: 'After a valid submission, review the liquidation history, its expense lines, attachments, variance, and audit reference. The linked Cash Advance is moved to Liquidated by the successful workflow. The audit entry records the accounting result; it is not, by itself, proof that physical cash was handed back or that a reimbursement was physically disbursed.' },
  { title: '10. Reverse only through the authorized history action', text: 'If an audited liquidation must be corrected, use its reversal action, enter the required reason, and review the confirmation. The original expense items and audit history are retained; a linked Cash Advance returns to Pending Liquidation. Reconcile the resulting fund position and any actual cash return or reimbursement separately under institutional procedures.' }
];

const voidReversalGuide: Article[] = [
  { title: '1. Identify the exact record before choosing a reversal', text: 'Confirm the organization, academic year, term, student or requestor, transaction reference, and current status. Read the source receipt, assessment, advance, liquidation, and audit history first. Never reverse a record just because a report total looks unexpected.' },
  { title: '2. Official receipt: reverse the complete receipt allocation', text: 'For a collection receipt, select the correct official receipt in Void Center. Package receipts may contain a main OR and split allocation references such as -P02 or -P03; the workflow reverses the matching receipt lines together. When a linked collectible or penalty can be safely identified, its paid balance is restored in the same transaction. Ambiguous, mixed, or mismatched records are blocked for reconciliation.' },
  { title: '3. A receipt void is not a cash refund', text: 'Voiding an official receipt reverses the accounting entry and restores the linked obligation where the system can verify the relationship. It does not prove that money was physically refunded to the student or payer. Process any actual refund, cash handover, or e-wallet return under the institution’s separate authorization and evidence procedure.' },
  { title: '4. Collectible assessment: settle linked receipts first', text: 'Before voiding a student collectible assessment, identify and reverse its related official receipt allocations first. The assessment workflow protects against leaving a payment linked to an obligation that has been removed. If more than one assessment matches or the receipt link is unclear, stop and request audited reconciliation rather than forcing the void.' },
  { title: '5. Penalty: reconcile every settlement path', text: 'Before voiding a penalty, review its cash receipts and any community-service credits or settlement events. Confirm the correct penalty reference, student identity, original assessment, and remaining balance. Do not manually overwrite the penalty balance or reverse a generic fee receipt as a substitute for the dedicated penalty procedure.' },
  { title: '6. Cash Advance: reverse an active liquidation first', text: 'A Cash Advance can be voided only when its active liquidation has first been reversed through Liquidation History. Once eligible, the advance void releases its unused reservation from the fund ledger. If the linked liquidation remains active or the ledger cannot be reconciled, the system should block the action; do not bypass the safeguard.' },
  { title: '7. Liquidation: retain the original expense evidence', text: 'Use the liquidation’s history reversal action and provide the required reason. The original expense lines and audit history remain available, and a linked Cash Advance returns to Pending Liquidation so it can be reviewed again. A reversal is not proof of a physical cash return or reimbursement.' },
  { title: '8. Respect academic-period and audit safeguards', text: 'Financial voids are period-specific and may be blocked after a term has been carried over. Follow the authorized rollover-reversal sequence before attempting a source-period correction. Keep the reason, source references, supporting evidence, resulting ledger, and system log together. Never delete or directly edit financial records to make a report balance.' }
];

const studentClearanceQrGuide: Article[] = [
  { title: '1. Meet the eligibility requirements first', text: 'A student-owned clearance QR is issued only after the student completes verification through the exact registered email, the current-term enrollment is confirmed, live obligations are zero, and the accounting period is still open. Students with a clearance hold or an unconfirmed enrollment do not receive a QR certificate.' },
  { title: '2. Generate the QR from the private student session', text: 'Open your own Student Clearance inquiry, verify the email OTP, and use the available QR certificate option when eligible. The QR is an encrypted bearer proof of clearance status. It is issued to a verified student session; an officer dashboard or officer API cannot create a QR on a student’s behalf.' },
  { title: '3. Know the expiry and live eligibility checks', text: 'The certificate lasts up to seven days. A new financial hold, an enrollment change, or closure of the academic period can revoke its validity earlier. The QR is not a single-use token. Do not assume that signing out or changing an OTP session alone invalidates an already-issued certificate.' },
  { title: '4. Let an authorized officer scan and verify identity', text: 'Present the QR to the clearance officer for scanning with a phone camera. QR possession alone is not proof of identity: the officer must also compare the student with an official or physical Student ID and follow the institution’s identity-check procedure. If the identity or scan result does not match, stop and refer the case for manual verification.' },
  { title: '5. Understand what public verification reveals', text: 'The public verification result is status-only. It does not display the student’s name or financial balance. Treat the QR as private because anyone who receives the bearer link may be able to check its status while it remains valid. Do not post it publicly or forward it to another person.' },
  { title: '6. Protect the QR on shared devices', text: 'The browser keeps the QR in temporary React memory rather than saving a credential in local or session storage. It clears after about two minutes or when the page is backgrounded. Finish the private inquiry after use, and generate a fresh certificate only through your own verified student session.' }
];

const clearAiResponsibleUseGuide: Article[] = [
  { title: '1. Check whether CLEAR AI is enabled for your workspace', text: 'CLEAR AI is limited to Pro and Corporate organizations, but plan eligibility alone does not guarantee access. The platform must also have AI processing approved, the feature enabled, and the officer included in the controlled rollout. If the menu is unavailable, ask the authorized administrator; do not try to bypass the rollout setting.' },
  { title: '2. Read the data-processing notice before sending a question', text: 'When enabled, the assistant asks for acknowledgement that your question and an authorized aggregate summary may be sent to Google Gemini. Read that notice before continuing. Do not enter student names, Student IDs, personal email addresses, receipt or OR references, phone numbers, OTPs, passwords, bank details, account credentials, or other sensitive identifiers.' },
  { title: '3. Understand what information the assistant receives', text: 'The server builds a permission-checked summary for the current academic period using aggregate values only. The prompt is not meant to include student identities or receipt-level records. The assistant must not be used to expose another tenant’s information or to request confidential individual transactions.' },
  { title: '4. Treat every answer as read-only guidance', text: 'CLEAR AI cannot create, approve, post, edit, settle, or void a financial transaction. It can help explain an aggregate or suggest what report to inspect, but it does not certify balances, approve an audit, or replace an official report. Verify every figure against the relevant CLEAR report and source record before making an administrative decision.' },
  { title: '5. Understand current request limits and logging', text: 'The current configured rolling 24-hour limits are 30 requests per Pro officer and 120 per Pro organization, or 100 per Corporate officer and 500 per Corporate organization. Attempts count even when the external provider fails. CLEAR records a usage event for quota and audit purposes; the request log states that the prompt and response are not stored by this workflow.' },
  { title: '6. Stop when a question contains sensitive information', text: 'Remove personal identifiers and transaction credentials before submitting a question. If the assistant rejects a question, do not disguise or split sensitive details to get around the safeguard. Use the authorized report, ask the appropriate officer, or follow the institution’s approved support process instead.' }
];

const historicalArrearsGuide: Article[] = [
  { title: '1. Select the reporting cut-off period', text: 'An authorized officer with Reports access should open Reports → Arrears Reconciliation, choose the academic year and term to report through, and generate the report. The selected period is the as-of cut-off; the report includes recognized outstanding student-linked penalties and collectibles from that period and earlier periods.' },
  { title: '2. Understand which obligations are included', text: 'The report focuses on recorded student-linked unpaid obligations that can be traced to an assessment. Review the origin academic year and term, obligation type, category, item description, student, assessed amount, settled amount, and outstanding balance. A historical package item that was never assessed to an individual student is not automatically treated as a student debt.' },
  { title: '3. Use the reconciliation status, not just the total', text: 'VERIFIED means the system could establish the assessment basis from the available records. REVIEW means an officer must investigate a warning such as a missing current roster record or more than one matching original fee setup. INCOMPLETE means the amount basis cannot be established from the available source records.' },
  { title: '4. Do not interpret an unknown amount as zero', text: 'When the assessed or settled amount is shown as Not established, the system has deliberately left it unknown rather than guessing. An INCOMPLETE row is not evidence that the debt is zero or that the displayed outstanding balance is fully reconciled. Trace the original assessment, receipt, student record, and settlement history before certifying the amount.' },
  { title: '5. Resolve REVIEW and INCOMPLETE rows', text: 'For REVIEW, verify the historical student identity and locate the exact original standalone fee or penalty assessment. For INCOMPLETE, retrieve the missing original record or supporting evidence and request an authorized accounting correction. Do not create a new assessment or edit an old balance merely to make the report appear complete.' },
  { title: '6. Filter and export the report securely', text: 'Use the report filters to narrow by origin period, obligation type, or student/item search. Export to Excel or PDF only after reviewing the scope and the rows that need reconciliation. The report contains student identifiers and financial information, so save and share it only in approved access-controlled locations.' },
  { title: '7. Know whether generating the report changes records', text: 'Generating the arrears reconciliation report records a report-generation event in System Logs but does not change collections, penalties, collectibles, or student balances. Treat the output as a reconciliation workpaper and verify unresolved rows before using it as a final liability schedule.' }
];

const studentDataPrivacyGuide: Article[] = [
  { title: '1. Know what CLEAR uses for student clearance and finance records', text: 'Depending on the workflow, CLEAR processes Student ID, full name, year level, institutional or personal email, enrollment information, and financial transaction or clearance records. The information is used to identify the correct student, record authorized school transactions, reconcile obligations, and provide private clearance services. Read the current Privacy Notice for the applicable details.' },
  { title: '2. Keep student access private and role-based', text: 'A student must verify the email recorded in the organization’s roster to view their own detailed clearance information. Officers see information only through their active tenant membership and assigned module permissions. Do not use another student’s email or OTP, share officer accounts, or send student records to someone who has not been authorized.' },
  { title: '3. Minimize personal information in uploaded payment proof', text: 'Before uploading an e-wallet or payment screenshot, mask a personal mobile number and the remaining wallet balance when visible and not needed for verification. Preserve the transaction date, amount, reference, and relevant recipient details so the treasurer can still review the payment. Never upload OTPs, passwords, or unrelated account screens.' },
  { title: '4. Handle reports, QR certificates, and screenshots carefully', text: 'Reports may contain student identifiers and financial details; keep exports in institution-approved, access-controlled storage. A public clearance QR reveals status only, not the student name or balance, but the bearer link should still be treated as private. Avoid posting certificates, roster files, or unredacted financial screenshots in public chats or personal sharing links.' },
  { title: '5. Use external AI processing only with acknowledgement', text: 'When CLEAR AI is enabled, the user is shown a notice before a question and authorized aggregate summary may be transmitted to Google Gemini. Do not submit personal identifiers, receipt references, account credentials, or confidential student details. Use the ordinary CLEAR reports and protected workflows for individual student records.' }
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
  { title: 'Who should I contact for a correction?', text: 'For student identity, enrollment, and clearance questions, contact the department administrator. For receipt, collection, remittance, or balance discrepancies, contact the authorized treasurer or administrator and provide the period and transaction reference. Never send passwords, OTP codes, or full payment credentials.' },
  { title: "Can I change my registered student email myself?", text: "Yes, when you can access the current registered email. Use Change my email on the Student Clearance page and verify both the current and new addresses. If you cannot access the old mailbox, ask the department administrator to follow the school's identity-verification process." },
  { title: "What is the difference between a mandatory package and a standalone fee?", text: "Mandatory package items are part of eligible enrolled students' package obligations for the term. Standalone fees are assessed to an individual student through Collectibles & Dues. Do not assess a package item again as a standalone due." },
  { title: "Can a Late Fee be settled through community service?", text: "No. CLEAR treats Late Fees as flat cash-only assessments. Community-service settlement is available only for service-eligible penalties. Cash settlement must be posted through Collections with the penalty reference and an official receipt." },
  { title: "Does a fund realignment create new income?", text: "No. Realign Funds moves a balance between two fund pools. A collection records received money, while a University Cashier deposit or withdrawal tracks physical cash custody. These are different accounting events." },
  { title: "What should I do when a transaction email does not arrive?", text: "Check the official receipt or transaction reference in CLEAR first. Email delivery can be pending or fail independently of a committed financial transaction. Do not post another payment to trigger another email; ask the administrator to investigate using the original reference." },
  { title: "Can I disable OTP or security emails through email preferences?", text: "No. Optional preferences control routine transaction notices and officer duplicate copies. OTP, account-security messages, and legally required communications are outside those settings." },
  { title: "Who can schedule a system maintenance window?", text: "Only an authorized Global Super Administrator can use Maintenance Control & Notice Board. Tenant officers cannot schedule global service restrictions from their department workspace." },

  { title: 'Does an approved online remittance create an official receipt?', text: 'Yes. Approval of a valid pending remittance records the payment and creates its official receipt and configured fund allocation. Rejection does not create a receipt or recognized collection income. Check the original submission before asking a student to pay again.' },
  { title: 'Can I verify a penalty payment in the ordinary Remittance Queue?', text: 'No. Penalty remittances must use the dedicated Penalty Logs → Pay in Cash workflow. Do not approve them as ordinary fee remittances.' },
  { title: 'Does a Cash Advance surplus entry prove physical cash was returned?', text: 'No. The liquidation records the accounting variance. Keep the separate evidence of actual cash handover or reimbursement required by the institution.' },
  { title: 'What does Not established mean in Arrears Reconciliation?', text: 'The source records do not establish the assessment or settlement basis. It does not mean zero. Review the original student, assessment, receipt, and settlement records before certifying the arrears.' },
  { title: 'Who can use CLEAR AI and what is sent to Google Gemini?', text: 'CLEAR AI is for Pro and Corporate organizations only when the feature and data-processing approval are enabled and the officer is included in rollout. After acknowledgement, the question and authorized aggregate summary may be sent to Google Gemini. Do not submit student identities or transaction credentials; verify answers against official reports.' },
  { title: 'How long does a student clearance QR remain valid?', text: 'The certificate lasts up to seven days and may be revoked earlier if a new financial hold appears, enrollment changes, or the academic period closes. Officers must still check the student’s official ID; QR possession alone is not identity verification.' },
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
              { id: 'account-security', label: 'ACCOUNT SECURITY', title: 'Recover access and offboard staff', text: 'OTP recovery, email changes, permission reviews, account blocking, and staff handover.' },
              { id: 'student-email-recovery', label: 'STUDENT ACCESS', title: 'Change a student email safely', text: 'Verify the current and new mailbox, then recover access through the administrator.' },
              { id: 'tenant-onboarding', label: 'TENANT ONBOARDING', title: 'Prepare a new organization', text: 'Calendar, funds, fees, roster, officers, reports, and readiness checks.' },
              { id: 'fee-setup', label: 'FEE CONFIGURATION', title: 'Set up fees and packages', text: 'Mandatory package rules, standalone fees, fund mapping, and change safeguards.' },
              { id: 'penalty-settlement', label: 'PENALTIES & FINES', title: 'Record and settle penalties', text: 'Cash receipts, verified community service, partial settlement, and void safeguards.' },
              { id: 'collectibles', label: 'STUDENT OBLIGATIONS', title: 'Assess collectibles and dues', text: 'Standalone assessments, partial payments, arrears, and assessment reversals.' },
              { id: 'fund-management', label: 'FUND MANAGEMENT', title: 'Manage fund pools and transfers', text: 'Zero-opening pools, realignments, custody, and period-close checks.' },
              { id: 'digital-receipts', label: 'DIGITAL RECEIPTS', title: 'Manage receipts and notifications', text: 'Email delivery, recipient preferences, duplicate copies, and receipt history.' },
              { id: 'reports-configuration', label: 'REPORTING', title: 'Print and export reports', text: 'Report scope, CSV privacy, institution branding, and authorized signatories.' },
              { id: 'maintenance', label: 'PLATFORM OPERATIONS', title: 'Schedule maintenance safely', text: 'Global notices, automatic windows, early restoration, and audit history.' },
              { id: 'remittance-verification', label: 'ONLINE PAYMENTS', title: 'Review payment proof safely', text: 'Student proof submission, officer checks, receipt creation, and penalty routing.' },
              { id: 'cash-advance-liquidation', label: 'CASH ADVANCES', title: 'Issue and liquidate advances', text: 'Fund reservation, itemized expenses, fare entries, variance, and reversal.' },
              { id: 'void-reversals', label: 'ACCOUNTING REVERSALS', title: 'Void and reverse records', text: 'Correct sequencing for receipts, dues, penalties, advances, and liquidations.' },
              { id: 'student-clearance-qr', label: 'CLEARANCE QR', title: 'Issue and verify student QR', text: 'Eligibility, seven-day validity, identity checks, and status-only privacy.' },
              { id: 'clear-ai', label: 'CLEAR AI', title: 'Use the AI assistant responsibly', text: 'Rollout eligibility, Gemini data processing, privacy, read-only limits, and quotas.' },
              { id: 'historical-arrears', label: 'ARREARS REPORTING', title: 'Reconcile historical arrears', text: 'As-of reporting, verification status, unknown bases, and safe exports.' },
              { id: 'student-data-privacy', label: 'STUDENT DATA PRIVACY', title: 'Share student information safely', text: 'Private access, payment-proof redaction, QR privacy, and secure report handling.' }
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
            <a href="#student-email-recovery">Change a student email safely</a>
            <a href="#tenant-onboarding">Prepare a new organization</a>
            <a href="#fee-setup">Set up fees and packages</a>
            <a href="#penalty-settlement">Record and settle penalties</a>
            <a href="#collectibles">Assess collectibles and dues</a>
            <a href="#fund-management">Manage fund pools and transfers</a>
            <a href="#digital-receipts">Manage receipts and notifications</a>
            <a href="#reports-configuration">Print and export reports</a>
            <a href="#maintenance">Schedule maintenance safely</a>
            <a href="#remittance-verification">Verify online payment proof</a>
            <a href="#cash-advance-liquidation">Cash advances &amp; liquidation</a>
            <a href="#void-reversals">Void &amp; reversal decisions</a>
            <a href="#student-clearance-qr">Student clearance QR</a>
            <a href="#clear-ai">CLEAR AI responsible use</a>
            <a href="#historical-arrears">Historical arrears report</a>
            <a href="#student-data-privacy">Student data privacy</a>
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


        <GuideSection id="student-email-recovery" title="Student Email Change &amp; Clearance Account Recovery Guide"
          intro="A two-address verification process for students updating the email linked to their own CLEAR roster record."
          articles={studentEmailRecoveryGuide} />
        <GuideSection id="tenant-onboarding" title="First-Time Tenant Onboarding &amp; Readiness Guide"
          intro="A practical sequence for organization administrators preparing a new CLEAR workspace before normal operations."
          articles={tenantOnboardingGuide} />
        <GuideSection id="fee-setup" title="Fee Setup, Mandatory Packages &amp; Standalone Fees Guide"
          intro="For administrators configuring fee schedules and officers assessing or collecting approved student obligations."
          articles={feeSetupGuide} />
        <GuideSection id="penalty-settlement" title="Penalties, Fines &amp; Community-Service Settlement Guide"
          intro="For authorized officers recording penalties, verified service credits, cash settlement receipts, and audit-safe corrections."
          articles={penaltySettlementGuide} />
        <GuideSection id="collectibles" title="Collectibles, Dues &amp; Assessment Reconciliation Guide"
          intro="For treasury and administrative staff assessing standalone fees, tracking partial payments, and correcting student obligations."
          articles={collectiblesGuide} />
        <GuideSection id="fund-management" title="Fund Pools &amp; Internal Realignment Guide"
          intro="For authorized officers managing fund setup, internal transfers, custody distinctions, and period-end readiness."
          articles={fundManagementGuide} />
        <GuideSection id="digital-receipts" title="Digital Receipts &amp; Transaction Email Preferences Guide"
          intro="For students, requestors, processing officers, and administrators handling receipt emails and notification preferences."
          articles={digitalReceiptsGuide} />
        <GuideSection id="reports-configuration" title="Reports, Printing &amp; Institutional Signatories Guide"
          intro="For authorized staff preparing detailed reports, summaries, exports, and institution-branded printouts."
          articles={reportsConfigurationGuide} />
        <GuideSection id="maintenance" title="Maintenance Scheduling &amp; Announcement Guide"
          intro="For Global Super Administrators scheduling service notices, restricting maintenance windows, and restoring service."
          articles={maintenanceGuide} />

        <GuideSection id="remittance-verification" title="Student Online Payment Proof &amp; Remittance Verification Guide"
          intro="For students submitting completed payment evidence and authorized officers reviewing, approving, or rejecting online remittances."
          articles={remittanceVerificationGuide} />
        <GuideSection id="cash-advance-liquidation" title="Cash Advance Issuance &amp; Liquidation Lifecycle Guide"
          intro="A step-by-step guide to advance reservations, itemized expenses, non-receipted fares, variance calculations, and audit-safe reversals."
          articles={cashAdvanceLiquidationGuide} />
        <GuideSection id="void-reversals" title="Administrative Void &amp; Reversal Decision Guide"
          intro="Use the correct reversal sequence for official receipts, student assessments, penalties, cash advances, and liquidations."
          articles={voidReversalGuide} />
        <GuideSection id="student-clearance-qr" title="Student Clearance QR Certificate &amp; Officer Verification Guide"
          intro="Explains eligibility, certificate validity, officer scanning, identity checks, and status-only public verification."
          articles={studentClearanceQrGuide} />
        <GuideSection id="clear-ai" title="CLEAR AI Assistant: Responsible Use &amp; Data Privacy Guide"
          intro="For eligible officers using the read-only assistant with controlled rollout, Google Gemini processing acknowledgement, and privacy safeguards."
          articles={clearAiResponsibleUseGuide} />
        <GuideSection id="historical-arrears" title="Historical Arrears Reconciliation Report Guide"
          intro="For authorized report users interpreting verified, review, and incomplete assessment bases before certifying outstanding obligations."
          articles={historicalArrearsGuide} />
        <GuideSection id="student-data-privacy" title="Student Data Privacy &amp; Safe Information Sharing Guide"
          intro="Practical privacy controls for student clearance, payment screenshots, QR certificates, reports, and external AI processing."
          articles={studentDataPrivacyGuide} />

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
