import type { Metadata } from 'next';
import SupportCenter from '@/components/SupportCenter';

export const metadata: Metadata = {
  title: 'CLEAR System Support | Help & guides',
  description: 'CLEAR onboarding, semester transitions, student enrollment, financial reconciliation, encrypted recovery, account security, OTP recovery, staff permissions, and offboarding guides.',
};

export default function SupportPage() {
  return <SupportCenter />;
}
