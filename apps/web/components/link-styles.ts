import { buttonVariants } from './ui/button-variants';

/** Links that look like buttons, at the touch size buttons use (44 px). */
export const primaryLink = buttonVariants({ variant: 'primary' });
export const secondaryLink = buttonVariants({ variant: 'secondary' });
/** A plain text link with the tap height of a button. */
export const textLink =
  'inline-flex min-h-11 items-center text-sm font-medium underline underline-offset-2';
/** A link inside a sentence: the sentence's own size, and a full tap height on a touch screen. */
export const inlineLink =
  'inline-flex min-h-11 items-center font-medium underline underline-offset-2 fine:min-h-0';
