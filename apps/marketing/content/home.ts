/**
 * The home page's words (M17 plan 3.2 and 3.3). Plain, calm and exact. Every claim here is true of
 * what is built, or labelled as later; `lib/claims.test.ts` reads this file for the phrases the
 * site must never use (M17 plan 4).
 */

export const hero = {
  eyebrow: 'Rent collection for Ghana',
  title: 'Know who paid. Know until when',
  lead: 'Collect rent by MoMo, bank and card, keep caretakers’ cash honest, and send notices tenants open and sign. Built for compound houses, flats, shops and offices.',
  rails: 'Tenants pay by MTN MoMo, Telecel Cash, AT Money, bank transfer or card.',
  trust: 'Rent settles straight into your account. We never hold it.',
} as const;

export const problems = {
  eyebrow: 'The notebook problem',
  title: 'Rent is still collected by hand, written in notebooks and argued over on the phone',
  items: [
    {
      scene: 'problem-cash',
      title: 'The cash that never quite arrives',
      body: 'A caretaker collects cash and MoMo for you. Some of it reaches you. Nobody can show you which part.',
    },
    {
      scene: 'problem-advance',
      title: 'The advance nobody can account for',
      body: 'A tenant pays months ahead in one lump sum. Later, neither of you can say which month it covers up to, or what is owed back.',
    },
    {
      scene: 'problem-notice',
      title: 'The notice that “never came”',
      body: 'A notice is handed over or sent by text. When it matters, there is nothing to show it was received.',
    },
  ],
} as const;

export const steps = {
  eyebrow: 'How it works',
  title: 'From notebook to ledger in three steps',
  items: [
    {
      scene: 'step-register',
      title: 'Add your properties',
      body: 'Enter your houses, rooms, flats and shops, or bring them in from Excel. Every unit gets a code, like ACC-LEG-B2-04, and every tenant a lease, signed on their phone.',
    },
    {
      scene: 'step-pay',
      title: 'Tenants pay their way',
      body: 'Each tenant gets a payment link and a reference of their own. They pay by MoMo, bank or card, in full or in part, and the payment finds the right invoice without anyone typing it in.',
    },
    {
      scene: 'step-receipt',
      title: 'Receipts go out, the ledger keeps itself',
      body: 'The tenant gets a receipt on WhatsApp, SMS or email within a minute of the payment being confirmed. You see who has paid, who owes, and for how long.',
    },
  ],
} as const;

export const features = {
  eyebrow: 'What it does',
  title: 'Built for advances, caretakers and cash',
  paidUntil: {
    title: 'Advance rent, spread month by month',
    body: 'Record an advance once. It is spread over the months it covers, and the paid-until date is there for you, your manager and your tenant. If a tenancy ends early, the amount due back is worked out for you.',
  },
  cash: {
    title: 'Cash under two keys',
    body: 'A caretaker records cash with a photo of the receipt book, and a second person approves it. After that it cannot be edited, only reversed, in the open.',
  },
  notices: {
    title: 'Notices with proof of receipt',
    body: 'A notice goes out as a secure link. The tenant confirms a code sent to their phone and signs to acknowledge receipt, not agreement. Reminders follow; if it stays unsigned, the record tells you when to serve it by hand.',
  },
  inbox: {
    title: 'One inbox for every channel',
    body: 'WhatsApp, SMS, email and the tenant app arrive on one record per tenant. Reply from one place. Every message is kept.',
  },
  statements: {
    title: 'Owner statements and rent tax',
    body: 'A monthly statement for each owner, drawn from the same ledger as everything else, and reminders before rent tax falls due.',
  },
  repairs: {
    title: 'Repairs that don’t get forgotten',
    body: 'Tenants report a repair with a photo, a video or a voice note. You assign it, follow it and see when it was done.',
  },
} as const;

export const trust = {
  eyebrow: 'Where your rent goes',
  title: 'Your rent never touches us',
  lead: 'Tenants’ payments settle straight into your bank account through a licensed payment provider. We never hold your money, so none of it is ever sitting with us.',
  points: [
    {
      title: 'A ledger that cannot be rewritten',
      body: 'Entries are never edited or deleted. A mistake is reversed in the open, and the reversal stays on the record.',
    },
    {
      title: 'Every change has a name on it',
      body: 'An audit trail records who did what, and when: payments, leases, notices and permissions.',
    },
    {
      title: 'Two people for the sensitive things',
      body: 'Cash receipts, refunds, write-offs and notices to quit need a second person to approve them.',
    },
    {
      title: 'Personal details kept close',
      body: 'Ghana Card and account numbers are encrypted and masked. Owners and managers sign in with a second step.',
    },
  ],
  footnote: 'Designed around the Data Protection Act, 2012 (Act 843).',
} as const;

export const tenants = {
  eyebrow: 'For your tenants',
  title: 'Easier for tenants too',
  lead: 'Nothing new to learn: tenants pay, get receipts and report repairs from the phone they already use.',
  points: [
    'Pay by MoMo from a link: no app to install',
    'A receipt the moment the payment is confirmed',
    'Their paid-until date, always in their pocket',
    'Report a repair with a photo or a voice note',
    'WhatsApp, the tenant app or the web: their choice',
  ],
} as const;

export const owners = {
  eyebrow: 'Whoever owns the building',
  title: 'One product, from a single compound house to an agency’s whole book',
  items: [
    {
      title: 'Landlords',
      body: 'A few houses or a compound house, run yourself, with a caretaker on site. Know what came in this month without a single phone call.',
    },
    {
      title: 'Agencies',
      body: 'Many owners, many buildings, a team. Collections at scale, staff roles, two-person approvals and statements owners don’t argue with.',
    },
    {
      title: 'Owners abroad',
      body: 'In London, Toronto or Houston. Sign in from anywhere to see statements, arrears and repairs, with times shown in your own time zone. A fuller owner view is coming later.',
      later: true,
    },
  ],
} as const;

export const pricing = {
  eyebrow: 'Pricing',
  title: 'Pay only for units that are let',
  lead: 'A monthly subscription per occupied unit, with separate rates for single rooms, for flats and houses, and for commercial units. Vacant units are free. Every plan starts with a 30-day trial.',
  tiers: [
    {
      name: 'Starter',
      for: 'A landlord with a few houses or a compound house',
      items: [
        'Register, tenants and e-signed leases',
        'MoMo, bank and card collection, receipts',
        'Advance rent and paid-until',
        'WhatsApp reminders and rent tax tracker',
      ],
    },
    {
      name: 'Growth',
      for: 'Several properties, or a small agency',
      items: [
        'Everything in Starter',
        'Legal notices with e-sign and reminders',
        'Unified inbox and two-way WhatsApp',
        'Repairs, inspections and owner statements',
      ],
    },
    {
      name: 'Portfolio',
      for: 'Large landlords, estates and agencies',
      items: [
        'Everything in Growth',
        'Many owners in one account',
        'Commercial tenant portal (coming later)',
        'Accounting export and priority support',
      ],
    },
  ],
  note: 'Rates are being set with our pilot landlords. Join the pilot to help set them.',
} as const;

export const faq = {
  eyebrow: 'Questions',
  title: 'What landlords ask us first',
  items: [
    {
      q: 'Does my rent pass through your account?',
      a: 'No. Tenants’ payments settle straight into your own bank account, or your agency’s, through the payment provider. We never hold rent.',
    },
    {
      q: 'What if a tenant has no smartphone?',
      a: 'They can pay by bank transfer with their own reference, or in cash to your caretaker, recorded and approved like any other payment. Receipts and reminders go by SMS. A USSD option is planned for later.',
    },
    {
      q: 'Can I still take cash?',
      a: 'Yes. The person who receives it records it with a photo of the receipt book, and a second person approves it before it counts. Every step keeps their name.',
    },
    {
      q: 'What does my caretaker see?',
      a: 'Only the properties they are assigned to: tenants’ names, phones and units, cash they record, readings and repairs. Not your owner statements, not other properties, not tenants’ ID numbers.',
    },
    {
      q: 'Is an e-signed notice legally valid?',
      a: 'Signing confirms the tenant received the notice; it is not agreement. We are taking legal advice on electronic service in Ghana. Until then the product keeps service by hand available and tells you when to use it, and you should take your own advice before relying on a notice.',
    },
    {
      q: 'Can I bring my records from Excel?',
      a: 'Yes. Properties and units import from a spreadsheet, and importing the same sheet again updates it rather than making copies.',
    },
    {
      q: 'What does it cost?',
      a: 'A monthly rate per occupied unit; vacant units are free. Rates are being set with the landlords in our pilot, and every plan starts with a 30-day trial.',
    },
  ],
} as const;

export const closing = {
  title: 'Bring your properties into one honest record',
  lead: 'We are working closely with a small group of landlords and agencies first. Tell us about yours.',
} as const;
