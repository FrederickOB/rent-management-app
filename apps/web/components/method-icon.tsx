import {
  BanknoteIcon,
  CreditCardIcon,
  FlaskConicalIcon,
  LandmarkIcon,
  ReceiptTextIcon,
  SmartphoneIcon,
  type LucideIcon,
} from 'lucide-react';
import type { PaymentMethod } from '@/lib/billing-format';
import { cn } from '@/lib/cn';

const ICONS: Record<PaymentMethod, LucideIcon> = {
  cash: BanknoteIcon,
  cheque: ReceiptTextIcon,
  bank_transfer: LandmarkIcon,
  momo: SmartphoneIcon,
  card: CreditCardIcon,
  test: FlaskConicalIcon,
};

/** How a payment was made, drawn (ADR-018). Decoration: the method is always written beside it. */
export function MethodIcon({
  method,
  className,
}: {
  readonly method: PaymentMethod;
  readonly className?: string;
}) {
  const Icon = ICONS[method];
  return (
    <span
      aria-hidden="true"
      className={cn(
        'inline-flex size-8 shrink-0 items-center justify-center rounded-control bg-muted text-muted-foreground',
        className,
      )}
    >
      <Icon className="size-4" />
    </span>
  );
}
