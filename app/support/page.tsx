import type { Metadata } from 'next';
import SupportCenter from '@/components/SupportCenter';

export const metadata: Metadata = {
  title: 'CLEAR System Support | Help & guides',
  description: 'Role-based onboarding, student clearance help, and guides for CLEAR officers, treasurers, auditors, administrators, and global administrators.',
};

export default function SupportPage() {
  return <SupportCenter />;
}
