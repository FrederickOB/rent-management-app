import { site } from '../site.config';

/** The message a landlord sends to join the pilot, ready for them to finish (M17 decision 7). */
export const PILOT_MESSAGE =
  "Hello, I'd like to join the pilot. I have about __ units in __ (area).";

/** WhatsApp click-to-chat (wa.me), with the message filled in. Nothing is stored by the site. */
export function whatsappLink(
  number: string = site.whatsappNumber,
  message: string = PILOT_MESSAGE,
): string {
  if (!/^\d{8,15}$/.test(number))
    throw new Error('A WhatsApp number is digits only, with its country code.');
  return `https://wa.me/${number}?text=${encodeURIComponent(message)}`;
}

/** The email alternative, with a subject and the same message. */
export function emailLink(address: string = site.email, message: string = PILOT_MESSAGE): string {
  const query = `subject=${encodeURIComponent('Joining the pilot')}&body=${encodeURIComponent(message)}`;
  return `mailto:${address}?${query}`;
}
