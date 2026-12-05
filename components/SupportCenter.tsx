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

        <nav className="clear-support-index card p-3 mb-4" aria-label="Support sections">
          <div className="d-flex flex-wrap gap-3">
            <a href="#student-clearance">Student clearance</a>
            <a href="#officer">Officer / staff</a>
            <a href="#treasurer">Treasurer</a>
            <a href="#auditor">Auditor</a>
            <a href="#administrator">Tenant administrator</a>
            <a href="#global-admin">Global administrator</a>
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
