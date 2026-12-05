import type { Metadata } from 'next';
import SupportCenter from '@/components/SupportCenter';

export const metadata: Metadata = {
  title: 'CLEAR System Support | Help & guides',
  description: "CLEAR System user support for student email recovery, tenant onboarding, academic transitions, fees, collections, penalties, fund management, receipts, reports, backups, security, and maintenance.",
};

export default function SupportPage() {
  return <SupportCenter />;
}
