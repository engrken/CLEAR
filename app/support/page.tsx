import type { Metadata } from 'next';
import SupportCenter from '@/components/SupportCenter';

export const metadata: Metadata = {
  title: 'CLEAR System Support | Help & guides',
  description: 'CLEAR onboarding, semester and academic-period transitions, student enrollment, financial reconciliation, audit-safe corrections, and encrypted backup recovery guides.',
};

export default function SupportPage() {
  return <SupportCenter />;
}
