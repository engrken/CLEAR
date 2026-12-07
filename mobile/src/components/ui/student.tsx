import { Image } from 'expo-image';
import { Pressable, StyleSheet, View } from 'react-native';
import QRCode from 'react-native-qrcode-svg';

import { radius, spacing, useTheme } from '@/theme';
import type { PenaltyHistoryItem, StudentHoldReason, UnlinkedPenaltyReceipt } from '@/api/types';
import { IconWell, ResultBlock } from './blocks';
import { TermChip } from './cards';
import { Icon } from './icon';
import { Money } from './money';
import { Text } from './text';

// ------------------------------------------------------------------ ClearanceCard
/** One unpaid item on an on-hold clearance, in pesos. `period` marks arrears from an earlier term. */
export type UnpaidLine = { label: string; amount: number; period?: string; hoursLate?: number };

type ClearanceProps = {
  /** Kept for API compatibility; the department shows in the screen header now. */
  orgName?: string;
  studentName: string;
  studentId: string;
  status: 'cleared' | 'hold' | 'not_enrolled';
  /** Pesos due; null on public lookups, which show status only. */
  outstanding?: number | null;
  /** Signed, organization-bound token from the API. Never built on the device. */
  qrToken?: string;
  ay: string;
  term: string;
  /** What is still unpaid, when the server lists it (officer lookups). */
  unpaidItems?: UnpaidLine[];
  /** Server-filtered explanations for this student's OTP session only. */
  holdReasons?: StudentHoldReason[];
  /** History of linked penalty payments and community-service credits. */
  penaltyHistory?: PenaltyHistoryItem[];
  /** Only returned to authorized officers; ambiguous receipts are not assigned to a fine. */
  unlinkedPenaltyReceipts?: UnlinkedPenaltyReceipt[];
};

const resolutionSteps: Record<StudentHoldReason['kind'], string> = {
  enrollment: "Ask your department administrator to confirm this term's enrollment.",
  package: 'Verify your departmental package balance with your treasurer.',
  penalty: 'Confirm penalty settlement or approved community-service credit with your officer.',
  collectible: 'Ask your treasurer how to settle or correct the assessment.',
  previous_period: 'Request assistance with this previous-term obligation.',
  cash_advance: 'Submit liquidation records. An approved advance is not a payable balance.',
  assessment: 'Check the assessment with your department treasurer.',
};

function formatPenaltyHours(value: number): string | null {
  if (!Number.isFinite(value) || value <= 0) return null;
  const totalMinutes = Math.round(value * 60);
  if (!Number.isSafeInteger(totalMinutes) || totalMinutes <= 0) return null;
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return [
    hours ? `${hours} hr${hours === 1 ? '' : 's'}` : '',
    minutes ? `${minutes} min${minutes === 1 ? '' : 's'}` : '',
  ].filter(Boolean).join(' ');
}

function VerifiedHoldReasons({ reasons }: { reasons?: StudentHoldReason[] }) {
  if (!Array.isArray(reasons) || !reasons.length) return null;
  return (
    <View style={[styles.inset, styles.items]} accessibilityLabel="Why your clearance is not ready for signing">
      <Text variant="bodyStrong">Why your clearance is not ready</Text>
      {reasons.map((reason, index) => (
        <View key={index} style={{ gap: 4 }}>
          <View style={styles.item}>
            <Text variant="bodyStrong" style={{ flex: 1, minWidth: 0 }}>{reason.label}</Text>
            {reason.amountCentavos !== null && Number.isSafeInteger(reason.amountCentavos) && reason.amountCentavos >= 0
              ? <Money value={reason.amountCentavos / 100} size="sm" />
              : <Text variant="caption" color="inkMuted">Action required</Text>}
          </View>
          {reason.hoursLate !== undefined && formatPenaltyHours(reason.hoursLate)
            ? <Text variant="caption" color="inkMuted">Assessed duration: {formatPenaltyHours(reason.hoursLate)} late</Text>
            : null}
          {reason.academicYear || reason.term
            ? <Text variant="caption" color="inkMuted">{[reason.term, reason.academicYear].filter(Boolean).join(' · ')}</Text>
            : null}
          <Text variant="bodySm" color="inkMuted">{resolutionSteps[reason.kind] ?? 'Contact your authorized clearance officer.'}</Text>
        </View>
      ))}
      <Text variant="caption" color="inkMuted">
        This live summary is not a receipt. If you already settled an item, ask your officer to verify the record.
      </Text>
    </View>
  );
}

function PenaltySettlementHistory({
  items,
  unlinkedReceipts,
}: {
  items?: PenaltyHistoryItem[];
  unlinkedReceipts?: UnlinkedPenaltyReceipt[];
}) {
  if (!items?.length && !unlinkedReceipts?.length) return null;
  return (
    <View style={[styles.inset, styles.items]} accessibilityLabel="Penalty payment and community-service history">
      <Text variant="bodyStrong">Penalty settlement history</Text>
      {items?.map((item, index) => (
        <View key={`${item.label}-${item.assessedDate}-${index}`} style={{ gap: 6 }}>
          <Text variant="bodyStrong">{item.label}</Text>
          <Text variant="caption" color="inkMuted">
            {[item.term, item.academicYear].filter(Boolean).join(' · ')}
            {item.hoursLate !== undefined && formatPenaltyHours(item.hoursLate)
              ? ` · Originally ${formatPenaltyHours(item.hoursLate)} late`
              : ''}
          </Text>
          {item.transactions.map((transaction, transactionIndex) => {
            const method = String(transaction.method || transaction.type || '').toUpperCase();
            const isService = /COMMUNITY_SERVICE|SERVICE/.test(method);
            const isReversal = /REVERSAL/.test(method);
            const methodLabel = isService
              ? 'Community service rendered'
              : isReversal ? 'Cash payment reversal' : /LEGACY/.test(method) ? 'Historical cash receipt' : 'Cash payment';
            const amount = Number(transaction.amountCentavos || 0);
            const minutes = Number(transaction.minutesRendered || 0);
            const period = [transaction.accountingTerm || transaction.term, transaction.accountingAY || transaction.academicYear].filter(Boolean).join(' · ');
            return (
              <View key={transactionIndex} style={[styles.item, { alignItems: 'flex-start' }]}>
                <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                  <Text variant="bodySm">{methodLabel}</Text>
                  <Text variant="caption" color="inkMuted">
                    {new Date(transaction.date).toLocaleString('en-PH')}
                    {period ? ` · ${period}` : ''}
                  </Text>
                  {minutes > 0 ? (
                    <Text variant="caption" color="inkMuted">
                      Verified service: {formatPenaltyHours(minutes / 60)}
                    </Text>
                  ) : null}
                  {transaction.receiptNumber ? (
                    <Text variant="caption" color="inkMuted">OR: {transaction.receiptNumber}</Text>
                  ) : null}
                  {transaction.balanceAfterCentavos !== undefined ? (
                    <Text variant="caption" color="inkMuted">
                      Balance after: <Money value={transaction.balanceAfterCentavos / 100} size="sm" />
                    </Text>
                  ) : null}
                  {transaction.status !== 'recorded' ? (
                    <Text variant="caption" color="inkMuted">
                      {transaction.status === 'voided' ? 'Receipt voided' : transaction.status === 'reversed' ? 'Reversal recorded' : 'Historical record'}
                    </Text>
                  ) : null}
                </View>
                <View style={{ alignItems: 'flex-end' }}>
                  {amount < 0 ? <Text variant="caption" color="inkMuted">−</Text> : null}
                  <Money value={Math.abs(amount) / 100} size="sm" />
                </View>
              </View>
            );
          })}
        </View>
      ))}
      {unlinkedReceipts?.length ? (
        <View style={{ gap: 4 }}>
          <Text variant="bodyStrong">Unlinked penalty / fine receipts</Text>
          <Text variant="caption" color="inkMuted">
            These student receipts do not identify a specific penalty and are not treated as settlement of an individual fine.
          </Text>
          {unlinkedReceipts.map((receipt, index) => (
            <View key={index} style={styles.item}>
              <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                <Text variant="bodySm">{receipt.description}</Text>
                <Text variant="caption" color="inkMuted">
                  {new Date(receipt.date).toLocaleDateString('en-PH')} · OR {receipt.receiptNumber}
                </Text>
                <Text variant="caption" color="inkMuted">
                  {[receipt.term, receipt.academicYear].filter(Boolean).join(' · ')} · {receipt.status === 'voided' ? 'Voided' : 'Not linked to a specific penalty'}
                </Text>
              </View>
              <Money value={receipt.amountCentavos / 100} size="sm" />
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );
}

/** The lookup result as a full-colour block: mint when cleared (with the QR), coral when on hold. */
export function ClearanceCard({ studentName, studentId, status, outstanding = null, qrToken, ay, term, unpaidItems, holdReasons, penaltyHistory, unlinkedPenaltyReceipts }: ClearanceProps) {
  const { c } = useTheme();
  const cleared = status === 'cleared';
  const items = unpaidItems?.length ? unpaidItems : null;

  if (cleared) {
    return (
      <ResultBlock tone="mint" label="Clearance result: cleared">
        <IconWell icon="checkLg" bg={c.inkBlock} fg={c.mint} size={64} round />
        <View style={{ gap: 6 }}>
          <Text variant="display" accessibilityRole="header" style={{ fontSize: 40, lineHeight: 42 }}>
            {studentName ? `You\'re cleared, ${studentName}!` : "You\'re cleared!"}
          </Text>
          {studentId ? <Text variant="bodyStrong" color="mintInk" style={{ fontSize: 15 }}>{studentId}</Text> : null}
        </View>
        {qrToken ? (
          <View style={styles.inset}>
            <View style={[styles.qr, { backgroundColor: c.qrGround }]} accessible accessibilityRole="image" accessibilityLabel="My clearance QR code">
              <QRCode value={qrToken} size={112} color={c.qrInk} backgroundColor={c.qrGround} />
            </View>
            <View style={{ flex: 1, gap: 6 }}>
              <Text variant="headline" style={{ fontSize: 18, lineHeight: 23 }}>Show this to your adviser</Text>
              <Text variant="bodySm" color="inkMuted">Scan for live clearance validity. Also show your school ID.</Text>
            </View>
          </View>
        ) : null}
        <PenaltySettlementHistory items={penaltyHistory} unlinkedReceipts={unlinkedPenaltyReceipts} />
        <TermChip ay={ay} term={term} onColor />
      </ResultBlock>
    );
  }

  if (status === 'not_enrolled') {
    return (
      <ResultBlock tone="sunTint" label="Clearance result: not enrolled for this term">
        <IconWell icon="shield" bg={c.inkBlock} fg={c.sun} size={64} round />
        <Text variant="display" accessibilityRole="header">Not enrolled for this term</Text>
        <Text variant="body">
          No new mandatory-package fee applies without current-term enrollment. Previously assessed dues, if any, are still payable.
        </Text>
        {outstanding !== null && outstanding > 0 ? (
          <View style={{ gap: 2 }}>
            <Text variant="label">Other outstanding obligations</Text>
            <Money value={outstanding} size="xl" tone="danger" />
          </View>
        ) : null}
        {items ? (
          <View style={[styles.inset, styles.items]} accessibilityLabel="Previously assessed or other unpaid items">
            {items.map((it, i) => (
              <View key={`${it.label}-${it.period ?? ''}-${i}`} style={styles.item}>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text variant="bodyStrong">{it.label}</Text>
                  {it.hoursLate !== undefined && formatPenaltyHours(it.hoursLate) ? <Text variant="caption" color="inkMuted">Assessed duration: {formatPenaltyHours(it.hoursLate)} late</Text> : null}
                  {it.period ? <Text variant="caption" color="inkMuted">{it.period}</Text> : null}
                </View>
                <Money value={it.amount} size="sm" />
              </View>
            ))}
          </View>
        ) : null}
        <VerifiedHoldReasons reasons={holdReasons} />
        <PenaltySettlementHistory items={penaltyHistory} unlinkedReceipts={unlinkedPenaltyReceipts} />
        <TermChip ay={ay} term={term} onColor />
      </ResultBlock>
    );
  }

  return (
    <ResultBlock tone="coral" label="Clearance result: on hold">
      <IconWell icon="exclaim" bg={c.inkBlock} fg={c.coral} size={64} round />
      <Text variant="display" accessibilityRole="header">{studentName ? `Almost there, ${studentName}` : "Clearance on hold"}</Text>
      {/* Public lookups carry no ID, and the heading already says "on hold". */}
      {studentId ? <Text variant="bodyStrong" color="coralInk" style={{ fontSize: 15 }}>{`${studentId} · On hold`}</Text> : null}
      {outstanding === null ? (
        <Text variant="body" color="coralDeep">
          {holdReasons?.length ? 'Review the requirements below before requesting clearance sign-off.' : "You still have dues to settle. Ask your treasurer for the amount, or send a GCash or Maya receipt if you've already paid."}
        </Text>
      ) : (
        <View style={{ gap: 2 }}>
          <Text variant="label" color="coralDeep">Outstanding balance</Text>
          <Money value={outstanding} size="xl" tone="danger" />
        </View>
      )}
      {items ? (
        <View style={[styles.inset, styles.items]} accessibilityLabel="Unpaid items">
          {items.map((it, i) => (
            <View key={`${it.label}-${it.period ?? ''}-${i}`} style={styles.item}>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text variant="bodyStrong" style={{ fontSize: 15 }}>{it.label}</Text>
                {it.hoursLate !== undefined && formatPenaltyHours(it.hoursLate) ? <Text variant="caption" color="inkMuted">Assessed duration: {formatPenaltyHours(it.hoursLate)} late</Text> : null}
                {it.period ? <Text variant="caption" color="inkMuted">{it.period}</Text> : null}
              </View>
              <Money value={it.amount} size="sm" />
            </View>
          ))}
        </View>
      ) : null}
      <VerifiedHoldReasons reasons={holdReasons} />
      <PenaltySettlementHistory items={penaltyHistory} unlinkedReceipts={unlinkedPenaltyReceipts} />
      <TermChip ay={ay} term={term} onColor />
    </ResultBlock>
  );
}

// ------------------------------------------------------------------ ProofUpload
export type PickedFile = { uri: string; name: string; mimeType: string; sizeBytes?: number };

type UploadProps = {
  file?: PickedFile;
  progress?: number;
  error?: string;
  onPick: () => void;
  onRemove: () => void;
};

const mb = (b?: number) => (b ? `${(b / 1024 / 1024).toFixed(1)} MB` : '');

/** A student's GCash or Maya receipt for an online remittance: a dashed cobalt drop area. */
export function ProofUpload({ file, progress, error, onPick, onRemove }: UploadProps) {
  const { c } = useTheme();

  if (!file) {
    return (
      <Pressable
        onPress={onPick}
        accessibilityRole="button"
        accessibilityLabel="Add receipt screenshot"
        style={({ pressed }) => [
          styles.empty,
          { backgroundColor: error ? c.coral : pressed ? c.soft : c.cobaltTint, borderColor: error ? c.coralInk : c.cobalt },
        ]}>
        <IconWell icon="plus" bg={c.cobalt} fg="#FFFFFF" size={44} />
        <View style={{ flex: 1, gap: 2 }}>
          <Text variant="bodyStrong">Add receipt screenshot</Text>
          <Text variant="caption" color={error ? 'dangerInk' : 'inkMuted'}>
            {error ?? 'JPG, PNG or WebP, up to 5 MB. Hide your number and balance first.'}
          </Text>
        </View>
      </Pressable>
    );
  }

  const uploading = progress !== undefined && progress < 100;
  return (
    <View style={[styles.picked, { backgroundColor: error ? c.coral : c.soft }]}>
      <Image source={{ uri: file.uri }} alt="Selected receipt" style={[styles.thumb, { backgroundColor: c.cobaltTint }]} contentFit="cover" />
      <View style={{ flex: 1, minWidth: 0, gap: spacing[1] }}>
        <Text variant="bodyStrong" numberOfLines={1}>{file.name}</Text>
        {uploading ? (
          <View style={[styles.track, { backgroundColor: c.ground }]} accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: 100, now: progress }}>
            <View style={[styles.bar, { width: `${progress}%`, backgroundColor: c.cobalt }]} />
          </View>
        ) : (
          <Text variant="bodySm" color={error ? 'dangerInk' : 'inkMuted'} numberOfLines={2}>
            {error ?? `${mb(file.sizeBytes)} · Ready to send`}
          </Text>
        )}
      </View>
      <Pressable onPress={onRemove} hitSlop={8} accessibilityRole="button" accessibilityLabel="Remove file" style={styles.remove}>
        <Icon name="close" size={18} color="inkMuted" />
      </Pressable>
    </View>
  );
}

// ------------------------------------------------------------------ OrgMark
/** A department logo on a rounded square, falling back to initials on cobalt (or sun). */
export function OrgMark({ name, logoUri, size = 64, tone = 'cobalt' }: {
  name: string; logoUri?: string | null; size?: number; tone?: 'cobalt' | 'sun';
}) {
  const { c } = useTheme();
  const words = name.split(/[\s–-]+/).filter((w) => /^[A-Za-z]/.test(w));
  const caps = words.filter((w) => /^[A-Z]/.test(w));
  const initials = (caps.length ? caps : words).slice(0, 2).map((w) => w[0].toUpperCase()).join('');
  const bg = tone === 'sun' ? c.sun : c.cobalt;
  const fg = tone === 'sun' ? c.ink : '#FFFFFF';
  return (
    <View style={[styles.mark, { width: size, height: size, borderRadius: Math.round(size / 3), backgroundColor: logoUri ? c.soft : bg }]}>
      {logoUri ? (
        <Image source={{ uri: logoUri }} alt={`${name} logo`} style={{ width: size, height: size }} contentFit="cover" />
      ) : (
        <Text variant="headline" style={{ color: fg, fontSize: Math.round(size * 0.36), lineHeight: Math.round(size * 0.44) }}>
          {initials}
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  inset: { backgroundColor: '#FFFFFF', borderRadius: radius.md, padding: 16, flexDirection: 'row', alignItems: 'center', gap: 14 },
  qr: { width: 120, height: 120, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  items: { flexDirection: 'column', alignItems: 'stretch', gap: 10 },
  item: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing[3] },
  empty: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingVertical: 14,
    paddingHorizontal: 18,
    borderWidth: 2,
    borderStyle: 'dashed',
    borderRadius: 24,
  },
  picked: { flexDirection: 'row', alignItems: 'center', gap: spacing[3], padding: 12, borderRadius: radius.md },
  thumb: { width: 48, height: 48, borderRadius: 14 },
  track: { height: 6, borderRadius: radius.pill, overflow: 'hidden' },
  bar: { height: '100%', borderRadius: radius.pill },
  remove: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  mark: { alignItems: 'center', justifyContent: 'center', overflow: 'hidden', flexShrink: 0 },
});
