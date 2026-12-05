import type { Metadata } from 'next';
import SupportCenter from '@/components/SupportCenter';

export const metadata: Metadata = {
  title: 'CLEAR System Support | Help & guides',
  description: "CLEAR System user support for student access and privacy, payment-proof verification, advances and liquidation, voids and reversals, academic transitions, AI usage, arrears reports, fees, funds, receipts, backups, and maintenance.",
};

export default function SupportPage() {
  return <SupportCenter />;
}
