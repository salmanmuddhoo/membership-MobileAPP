// An in-memory backend implementing docs/member-api.md.
//
// It exists so the app can be run, demonstrated and tested before the
// member endpoints exist on the web application. It enforces the same rules
// the real one will — mandatory fields at submit, phone numbers in
// international form, a document per required checklist item — so a flow
// that works here should work there. Anything it does NOT enforce is called
// out in a comment.
//
// Link as the existing member with NIC P1503881234567 and AB Number AB0001
// (the code goes to their registered mobile, 5789 1234). Start an
// application with any mobile, e.g. 5999 0000. The one-time code is always
// 123456.
import { ApiError, type RequestOptions, type Transport } from '../client';
import { toInternational, PhoneFormatError } from '../../lib/phone';
import { missingFields } from '../../forms/validate';
import type {
  AccountSummary,
  AccountTransaction,
  Application,
  ApplicationDocument,
  ChangeRequest,
  CodeChannel,
  Dependent,
  FiledDocument,
  MemberProfile,
  MemberRequest,
  MembershipType,
  OtpChallenge,
  Outlet,
  PartyValues,
  Promotion,
  Session,
} from '../types';
import { MEMBERSHIP_TYPES } from './reference';

const OTP = '123456';
const LATENCY_MS = 350;
// A submitted application is approved this long after (see approveDue),
// so the demo can show an applicant becoming a member.
const APPROVE_AFTER_MS = 30_000;

interface Person {
  id: string;
  mobile: string;
  // Identification for linking: only a member has both.
  nic: string | null;
  displayName: string;
  profile: MemberProfile;
  accounts: AccountSummary[];
  transactions: Record<string, AccountTransaction[]>;
  documents: FiledDocument[];
  // Minors this person is guardian of, read-only.
  dependents: Dependent[];
}

interface Challenge {
  id: string;
  // Where the code went, the person's choice: their phone by WhatsApp, or
  // email. For link_member it is what the member's record holds; the
  // person never typed it.
  channel: CodeChannel;
  mobile: string;
  email: string | null;
  purpose: 'link_member' | 'sign_up';
  // Set for link_member: the record NIC + AB Number identified.
  personId: string | null;
  attempts: number;
  createdAt: number;
}

interface Upload {
  id: string;
  applicationId: string;
  checklistItemId: string;
  fileName: string;
}

const iso = (d: Date) => d.toISOString();
// As the backend masks them: +230 5*** *428, s***o@gmail.com.
const masked = (mobile: string) => {
  const mu = /^\+230(\d)(\d{4})(\d{3})$/.exec(mobile);
  return mu ? `+230 ${mu[1]}*** *${mu[3]}` : `${mobile.slice(0, 4)} ${'*'.repeat(Math.max(mobile.length - 7, 0))}${mobile.slice(-3)}`;
};
const maskedEmail = (email: string) => {
  const at = email.lastIndexOf('@');
  const local = email.slice(0, at);
  return `${local[0]}***${local.length > 2 ? local.slice(-1) : ''}${email.slice(at)}`;
};
const EMAIL = /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/;
// The phone channel arrives by WhatsApp in the Society's setup.
const sentBy = (challenge: Challenge) => (challenge.channel === 'email' ? 'email' : 'whatsapp') as OtpChallenge['sentBy'];
const sentTo = (challenge: Challenge) => (challenge.channel === 'email' ? maskedEmail(challenge.email ?? '') : masked(challenge.mobile));
function proofOf(challenge: Challenge) {
  return challenge.channel === 'email' ? { mobile: null, email: challenge.email } : { mobile: challenge.mobile, email: null };
}
// Phone unless email is asked for, as the backend reads it; null for
// anything else.
function channelOf(raw: unknown): CodeChannel | null {
  if (raw === undefined || raw === null || raw === '' || raw === 'phone') return 'phone';
  return raw === 'email' ? 'email' : null;
}
const daysAgo = (n: number) => iso(new Date(Date.now() - n * 86_400_000));

function seedMember(): Person {
  return {
    id: 'person-ab0001',
    mobile: '+23057891234',
    nic: 'P1503881234567',
    displayName: 'Fatimah Peerally',
    profile: {
      kind: 'member',
      memberNo: 'AB0001',
      status: 'active',
      joinedAt: daysAgo(400),
      membershipType: { code: 'individual', name: 'Individual' },
      pendingUpdate: null,
      lastUpdate: null,
      parties: [
        {
          subject: 'applicant',
          ordinal: 1,
          values: {
            surname: 'Peerally',
            name: 'Fatimah',
            nic: 'P1503881234567',
            gender: 'Female',
            marital_status: 'Married',
            address: '12 Royal Road, Rose Hill',
            mobile: '+23057891234',
            email: 'fatimah@example.mu',
          },
        },
        {
          subject: 'employment',
          ordinal: 1,
          values: { employer_name: '', occupation: '', employment_status: '', monthly_income: '' },
        },
        {
          subject: 'nominee',
          ordinal: 1,
          values: {
            surname: 'Peerally',
            name: 'Ismail',
            nic: 'P1201791234567',
            address: '12 Royal Road, Rose Hill',
            mobile: '+23059876543',
          },
        },
      ],
    },
    accounts: [
      {
        id: 'acc-shares',
        accountNo: 'SH-000001',
        typeCode: 'shares',
        typeName: 'Shares',
        category: 'shares',
        status: 'active',
        openedAt: daysAgo(400),
        balance: '500.00',
        transactionCount: 2,
      },
      {
        id: 'acc-msa',
        accountNo: 'MSA-000001',
        typeCode: 'msa',
        typeName: 'Multiplier Savings Account',
        category: 'savings',
        status: 'active',
        openedAt: daysAgo(400),
        balance: '5000.00',
        transactionCount: 1,
      },
    ],
    transactions: {
      'acc-shares': [
        {
          id: 't1',
          occurredAt: daysAgo(400),
          direction: 'credit',
          amount: '500.00',
          description: 'Share capital on admission',
          receiptNo: 'RCT-2025-000014',
        },
      ],
      'acc-msa': [
        {
          id: 't2',
          occurredAt: daysAgo(400),
          direction: 'credit',
          amount: '5000.00',
          description: 'Opening deposit',
          receiptNo: 'RCT-2025-000014',
        },
      ],
      // A minor she guards, whose account she may read.
      'acc-zaid-msa': [
        {
          id: 't3',
          occurredAt: daysAgo(120),
          direction: 'credit',
          amount: '750.00',
          description: 'Deposit',
          receiptNo: 'RCT-2025-000221',
        },
      ],
    },
    dependents: [
      {
        id: 'minor-ab0007',
        kind: 'member',
        memberNo: 'AB0007',
        name: 'Zaid Peerally',
        relationship: 'Mother',
        status: 'active',
        accounts: [
          {
            id: 'acc-zaid-msa',
            accountNo: 'MSA-000007',
            typeCode: 'msa',
            typeName: 'Multiplier Savings Account',
            category: 'savings',
            status: 'active',
            openedAt: daysAgo(120),
            balance: '750.00',
            transactionCount: 1,
          },
        ],
      },
    ],
    documents: [
      {
        id: 'd1',
        documentCode: 'id_card',
        documentName: 'National identity card',
        status: 'verified',
        filedAt: daysAgo(401),
        expiresAt: null,
      },
      {
        id: 'd2',
        documentCode: 'utility_bill',
        documentName: 'Proof of address (utility bill)',
        status: 'verified',
        filedAt: daysAgo(401),
        expiresAt: daysAgo(-40),
      },
      {
        id: 'd3',
        documentCode: 'signed_form',
        documentName: 'Signed application form',
        status: 'verified',
        filedAt: daysAgo(399),
        expiresAt: null,
      },
    ],
  };
}

// What the Society is promoting in the demo: the cards on the home screen.
const PROMOTIONS: Promotion[] = [
  {
    id: 'promo-1',
    title: 'Hajj & Umrah Savings Account',
    body: 'Save a little every month towards the journey of a lifetime. Open one at any branch.',
    imageUrl: null,
    linkUrl: null,
    linkLabel: null,
    accent: '#0B443A',
  },
  {
    id: 'promo-2',
    title: 'Annual General Meeting — 28 November',
    body: 'Every member has a voice. Join us at the Port Louis hall from 9:30.',
    imageUrl: null,
    linkUrl: 'https://albarakah.mu/agm',
    linkLabel: 'See the agenda',
    accent: '#1F3A5F',
  },
  {
    id: 'promo-3',
    title: 'Refer a friend',
    body: 'Know someone who would benefit from membership? Bring them to a branch with their NIC.',
    imageUrl: null,
    linkUrl: null,
    linkLabel: null,
    accent: '#5C3D1E',
  },
];

// Where the card earns a discount in the demo.
const OUTLETS: Outlet[] = [
  {
    id: 'outlet-1',
    name: 'Winners Supermarket',
    logoUrl: 'https://albarakah.mu/images/outlets/winners.png',
    category: 'groceries',
    discountPercent: '5',
    description: 'On all groceries, every day.',
    address: 'Royal Road, Rose Hill',
    linkUrl: null,
    isPartner: true,
  },
  {
    id: 'outlet-2',
    name: 'Bright Minds Tuition',
    logoUrl: 'https://albarakah.mu/images/outlets/brightminds.png',
    category: 'education',
    discountPercent: '15',
    description: 'Primary and secondary tuition, all subjects.',
    address: 'Quatre Bornes',
    linkUrl: 'https://example.com/brightminds',
    isPartner: true,
  },
  {
    id: 'outlet-3',
    name: 'Al Noor Restaurant',
    logoUrl: 'https://albarakah.mu/images/outlets/alnoor.png',
    category: 'food',
    discountPercent: '10',
    description: 'Dine-in only, excluding set menus.',
    address: 'Port Louis',
    linkUrl: null,
    isPartner: false,
  },
  {
    id: 'outlet-4',
    name: 'City Pharmacy',
    logoUrl: 'https://albarakah.mu/images/outlets/citypharmacy.png',
    category: 'health',
    discountPercent: '7.5',
    description: 'Over-the-counter products.',
    address: 'Curepipe',
    linkUrl: null,
    isPartner: false,
  },
];

const BANK_ACCOUNTS = [
  { id: 'bank-mcb', name: 'MCB current account', bankName: 'MCB', accountNumber: '000444123456' },
  { id: 'bank-sbm', name: 'SBM savings account', bankName: 'SBM', accountNumber: '61030100012345' },
];
// The one a member is shown to pay into (Configuration -> Bank accounts on
// the backend): never the list.
const PAY_INTO = BANK_ACCOUNTS[0];

// How a member may ask to receive a withdrawal.
const PAYOUT_METHODS = [
  { code: 'bank_transfer', name: 'Bank transfer' },
  { code: 'cheque', name: 'Cheque' },
];

// Bank transfer or Juice, nothing else from the app (officer direction).
const DEPOSIT_METHODS = [
  { code: 'bank_transfer', name: 'Bank transfer', requiresReference: true, touchesBank: true },
  { code: 'juice', name: 'Juice', requiresReference: true, touchesBank: true },
];

export interface MockOptions {
  // How long after it is submitted the mock's stand-in officer approves an
  // application, so the whole journey — applicant to member — can be tried
  // in the demo. Tests pass 0.
  approveAfterMs?: number;
}

export function createMockTransport(options: MockOptions = {}): Transport {
  const approveAfterMs = options.approveAfterMs ?? APPROVE_AFTER_MS;
  const people = new Map<string, Person>();
  const member = seedMember();
  people.set(member.mobile, member);

  const challenges = new Map<string, Challenge>();
  const sessions = new Map<string, string>(); // accessToken -> mobile
  const devices = new Map<string, string>();
  const refreshTokens = new Map<string, string>(); // refreshToken -> mobile
  const applications = new Map<string, Application>();
  const applicantOf = new Map<string, string>(); // applicationId -> mobile
  // applicationId -> the session subject of the member its approval made.
  const memberOf = new Map<string, string>();
  let memberSequence = 104;
  const uploads = new Map<string, Upload>();
  const changeRequests: ChangeRequest[] = [];
  let sequence = 100;

  const nextId = (prefix: string) => `${prefix}-${++sequence}`;
  const reference = () => `APP-${new Date().getFullYear()}-${String(sequence).padStart(6, '0')}`;

  const fail = (code: ApiError['code'], message: string, details?: Record<string, string[]>) =>
    new ApiError(code, message, `mock::${Date.now().toString(36)}`, details ?? {}, null);

  // --- moving money ---------------------------------------------------------
  // Nothing here ever approves: the mock has no officers, so a request
  // stays "Pending approval", exactly as it would until one acts.
  const requests = new Map<string, MemberRequest[]>();
  const byKey = new Map<string, MemberRequest>();
  let txSerial = 1200;

  // One of the member's own accounts, or a minor's in their care — the
  // same not_found for anything else, as the backend's accountInReach.
  function accountInReach(person: Person, id: string): { account: AccountSummary; forMinor: string | null } {
    const own = person.accounts.find(a => a.id === id);
    if (own) return { account: own, forMinor: null };
    for (const minor of person.dependents) {
      const theirs = minor.accounts.find(a => a.id === id);
      if (theirs) return { account: theirs, forMinor: minor.name };
    }
    throw fail('not_found', 'No such account.');
  }

  // The balance less every withdrawal and transfer still on its way out.
  function available(person: Person, account: AccountSummary): string {
    const cents = (v: string | null) => Math.round(Number(v ?? '0') * 100);
    const out = (requests.get(person.id) ?? [])
      .filter(r => r.accountId === account.id && r.kind !== 'deposit' && (r.state === 'pending' || r.state === 'approved'))
      .reduce((sum, r) => sum + cents(r.amount), 0);
    return (Math.max(0, cents(account.balance) - out) / 100).toFixed(2);
  }

  function checkedAmount(raw: unknown, limit?: string): string {
    const text = String(raw ?? '').trim();
    if (!/^\d{1,12}(\.\d{1,2})?$/.test(text) || Number(text) <= 0) {
      throw fail('validation_failed', 'Check the amount.', { amount: ['Rupees, at most two decimals, above zero.'] });
    }
    if (limit !== undefined && Number(text) > Number(limit)) {
      throw fail('validation_failed', 'That is more than the account has available.', {
        amount: [`Rs ${limit} is available.`],
      });
    }
    return Number(text).toFixed(2);
  }

  // The same Idempotency-Key is the same request, as the backend has it.
  function once(options: RequestOptions, make: () => MemberRequest): MemberRequest {
    const key = options.idempotencyKey;
    if (!key) throw fail('validation_failed', 'An Idempotency-Key header is required.');
    const seen = byKey.get(key);
    if (seen) return seen;
    const made = make();
    byKey.set(key, made);
    return made;
  }

  function file(
    person: Person,
    r: {
      kind: MemberRequest['kind'];
      account: AccountSummary;
      counterpart?: AccountSummary;
      amount: string;
      methodName?: string;
      forMinor: string | null;
      note: string;
      stage: string;
    }
  ): MemberRequest {
    txSerial += 1;
    const request: MemberRequest = {
      id: nextId('tx'),
      reference: `${r.kind === 'transfer' ? 'TR' : 'TX'}-${String(txSerial).padStart(6, '0')}`,
      kind: r.kind,
      state: 'pending',
      statusLabel: 'Pending approval',
      stage: r.stage,
      amount: r.amount,
      currency: 'MUR',
      accountId: r.account.id,
      accountNo: r.account.accountNo,
      accountTypeName: r.account.typeName,
      counterpartAccountNo: r.counterpart?.accountNo ?? null,
      counterpartAccountTypeName: r.counterpart?.typeName ?? null,
      methodName: r.methodName ?? null,
      forMinor: r.forMinor,
      note: r.note,
      reason: null,
      createdAt: iso(new Date()),
      completedAt: null,
    };
    requests.set(person.id, [...(requests.get(person.id) ?? []), request]);
    return request;
  }

  // Two past requests, so the list shows what a finished one looks like.
  requests.set(member.id, [
    {
      id: 'tx-seed-1',
      reference: 'TX-001101',
      kind: 'deposit',
      state: 'completed',
      statusLabel: 'Completed',
      stage: null,
      amount: '2000.00',
      currency: 'MUR',
      accountId: 'acc-msa',
      accountNo: 'MSA-000001',
      accountTypeName: 'Multiplier Savings Account',
      counterpartAccountNo: null,
      counterpartAccountTypeName: null,
      methodName: 'Bank transfer',
      note: '',
      reason: null,
      createdAt: daysAgo(30),
      completedAt: daysAgo(29),
    },
    {
      id: 'tx-seed-2',
      reference: 'TX-001102',
      kind: 'withdrawal',
      state: 'declined',
      statusLabel: 'Not approved',
      stage: null,
      amount: '9000.00',
      currency: 'MUR',
      accountId: 'acc-msa',
      accountNo: 'MSA-000001',
      accountTypeName: 'Multiplier Savings Account',
      counterpartAccountNo: null,
      counterpartAccountTypeName: null,
      methodName: null,
      note: '',
      reason: 'Please call the office to arrange a withdrawal of this size.',
      createdAt: daysAgo(12),
      completedAt: null,
    },
  ]);

  function requireSession(options: RequestOptions): string {
    const subject = options.token ? sessions.get(options.token) : undefined;
    if (!subject) throw fail('unauthenticated', 'Sign in to continue.');
    return subject;
  }

  function personOrApplicant(mobile: string): Person {
    let person = people.get(mobile);
    if (person && person.profile.kind !== 'applicant') {
      // The number is on a member's record; a sign-up with it gets its own
      // applicant persona (see personForSubject), never the member.
      return personForSubject(`applicant:${mobile}`);
    }
    if (!person) {
      person = {
        id: nextId('person'),
        mobile,
        nic: null,
        displayName: 'Applicant',
        profile: {
          kind: 'applicant',
          memberNo: null,
          status: 'none',
          joinedAt: null,
          membershipType: null,
          parties: [],
          pendingUpdate: null,
          lastUpdate: null,
        },
        accounts: [],
        transactions: {},
        dependents: [],
        documents: [],
      };
      people.set(mobile, person);
    }
    return person;
  }

  // The identity a session carries is the person's — for a link_member
  // challenge, the member the NIC + AB Number named; for sign_up, an
  // applicant identified only by the verified mobile, even if that same
  // number is on some member's record. Member access comes only through
  // linking.
  // What the code proved, the mobile or the email, carried across refreshes
  // as the backend's session row carries it.
  // linkedAt is when the code was verified: the session's age, kept
  // across refreshes as the backend's session row keeps it.
  type Proof = { mobile: string | null; email: string | null; linkedAt?: string };
  const proofs = new Map<string, Proof>();

  function session(person: Person, asApplicant = false, proof: Proof = { mobile: person.mobile, email: null }): Session {
    const accessToken = nextId('access');
    const refreshToken = nextId('refresh');
    sessions.set(accessToken, asApplicant ? `applicant:${person.mobile}` : person.mobile);
    refreshTokens.set(refreshToken, asApplicant ? `applicant:${person.mobile}` : person.mobile);
    const linkedAt = proof.linkedAt ?? iso(new Date());
    proofs.set(refreshToken, { ...proof, linkedAt });
    const applicant = asApplicant || person.profile.kind === 'applicant';
    return {
      accessToken,
      refreshToken,
      expiresInSeconds: 3600,
      identity: {
        kind: applicant ? 'applicant' : person.profile.kind,
        memberNo: applicant ? null : person.profile.memberNo,
        displayName: applicant ? 'Applicant' : person.displayName,
        mobile: proof.mobile,
        email: proof.email,
        linkedAt,
      },
    };
  }

  // A session subject is either a member's mobile or `applicant:<mobile>`.
  // Both resolve to a Person; an applicant subject never resolves to a
  // member's record even when the mobile matches one.
  function personForSubject(subject: string): Person {
    if (subject.startsWith('applicant:')) {
      const mobile = subject.slice('applicant:'.length);
      const existing = people.get(mobile);
      if (existing && existing.profile.kind === 'applicant') return existing;
      // A member's number used to start an application: a separate
      // applicant persona, keyed so it never collides with the member.
      const key = `applicant:${mobile}`;
      let persona = people.get(key);
      if (!persona) {
        persona = {
          id: nextId('person'),
          mobile,
          nic: null,
          displayName: 'Applicant',
          profile: { kind: 'applicant', memberNo: null, status: 'none', joinedAt: null, membershipType: null, parties: [], pendingUpdate: null, lastUpdate: null },
          accounts: [],
          transactions: {},
          documents: [],
          dependents: [],
        };
        people.set(key, persona);
      }
      return persona;
    }
    return people.get(subject)!;
  }

  function typeByCode(code: string): MembershipType {
    const type = MEMBERSHIP_TYPES.find(t => t.code === code);
    if (!type) throw fail('not_found', 'Unknown membership type.');
    return type;
  }

  function emptyParties(type: MembershipType): PartyValues[] {
    const subjects = [...new Set(type.fields.map(f => f.subject))];
    const parties: PartyValues[] = [];
    for (const subject of subjects) {
      const count = subject === 'nominee' ? type.nomineeCount : 1;
      for (let ordinal = 1; ordinal <= count; ordinal++) {
        parties.push({ subject, ordinal, values: {} });
      }
    }
    return parties;
  }

  function emptyDocuments(type: MembershipType): ApplicationDocument[] {
    return type.checklist.map(item => ({
      checklistItemId: item.id,
      documentCode: item.documentCode,
      documentName: item.documentName,
      requirement: item.requirement,
      status: 'missing',
      fileName: null,
      rejectionReason: null,
    }));
  }

  // Whose an application is: the session that started it, and, once it is
  // approved, the member it made (as the backend's ownedIds).
  function owns(subject: string, id: string): boolean {
    return applicantOf.get(id) === subject || memberOf.get(id) === subject;
  }

  function ownApplication(subject: string, id: string): Application {
    const app = applications.get(id);
    if (!app || !owns(subject, id)) {
      throw fail('not_found', 'That application no longer exists.');
    }
    return app;
  }

  // --- approval ----------------------------------------------------------
  // The mock has no officers, so a stand-in approves each submitted
  // application once it has waited approveAfterMs — lazily, on the next
  // request, with no timers to keep a test process alive. Approval does
  // what the backend's does: a member with the next AB number and their
  // Shares and Multiplier Savings Account, opened with the fees paid on
  // approval, and the application's reference replaced by the AB number.
  function approveDue() {
    const now = Date.now();
    for (const app of applications.values()) {
      if (app.status !== 'received' || !app.submittedAt) continue;
      if (now - Date.parse(app.submittedAt) < approveAfterMs) continue;
      approve(app);
    }
  }

  function approve(app: Application) {
    const now = iso(new Date());
    const type = typeByCode(app.membershipTypeCode);
    const memberNo = `AB${String(++memberSequence).padStart(4, '0')}`;
    const key = `member:${memberNo}`;
    const values = app.parties.find(p => p.subject === 'applicant')?.values ?? {};
    const fee = (code: string) => type.fees.find(f => f.code === code)?.amount ?? '0.00';
    const opening: { typeCode: string; typeName: string; category: string; amount: string; description: string }[] = [
      { typeCode: 'shares', typeName: 'Shares', category: 'shares', amount: fee('share_capital'), description: 'Share capital on admission' },
      { typeCode: 'msa', typeName: 'Multiplier Savings Account', category: 'savings', amount: fee('msa_opening'), description: 'Opening deposit' },
    ];
    const person: Person = {
      id: nextId('person'),
      mobile: key,
      nic: values.nic ?? null,
      displayName: `${values.name ?? ''} ${values.surname ?? ''}`.trim() || 'Member',
      profile: {
        kind: 'member',
        memberNo,
        status: 'active',
        joinedAt: now,
        membershipType: { code: type.code, name: type.name },
        parties: JSON.parse(JSON.stringify(app.parties)),
        pendingUpdate: null,
        lastUpdate: null,
      },
      accounts: [],
      transactions: {},
      documents: [],
      dependents: [],
    };
    for (const o of opening) {
      const id = nextId('acc');
      const receiptNo = `RCT-${new Date().getFullYear()}-${String(sequence).padStart(6, '0')}`;
      person.accounts.push({
        id,
        accountNo: `${o.typeCode === 'shares' ? 'SH' : 'MSA'}-${memberNo.slice(2).padStart(6, '0')}`,
        typeCode: o.typeCode,
        typeName: o.typeName,
        category: o.category,
        status: 'active',
        openedAt: now,
        balance: o.amount,
        transactionCount: 1,
      });
      person.transactions[id] = [
        { id: nextId('txn'), occurredAt: now, direction: 'credit', amount: o.amount, description: o.description, receiptNo },
      ];
    }
    people.set(key, person);
    memberOf.set(app.id, key);
    app.status = 'approved';
    app.reference = memberNo;
    app.decidedAt = now;
    app.updatedAt = now;
    app.timeline.push({ at: now, label: 'Approved', comment: null });
  }

  // The member an applicant session's own approved application made, if
  // any: what the backend links the session to at its next refresh. Never
  // a member looked up by number — only the one this session's application
  // created — and only for a session older than the approval: one made
  // after it links with NIC and AB Number like any member.
  function memberFromOwnApplication(subject: string, linkedAt: string | undefined): string | null {
    for (const [id, key] of memberOf) {
      const decidedAt = applications.get(id)?.decidedAt;
      if (applicantOf.get(id) !== subject || !decidedAt || !linkedAt) continue;
      if (Date.parse(decidedAt) > Date.parse(linkedAt)) return key;
    }
    return null;
  }

  // Store phone fields in international form, refusing what cannot be
  // placed — the same rule as the web application's capture.
  function normalisePhones(type: MembershipType, parties: PartyValues[]) {
    const details: Record<string, string[]> = {};
    const out = parties.map(party => {
      const values = { ...party.values };
      for (const field of type.fields) {
        if (field.subject !== party.subject || field.dataType !== 'phone') continue;
        const raw = values[field.fieldKey];
        if (!raw || raw.trim() === '') continue;
        try {
          values[field.fieldKey] = toInternational(raw);
        } catch (e) {
          if (e instanceof PhoneFormatError) {
            details[`${party.subject}.${party.ordinal}.${field.fieldKey}`] = [e.message];
          } else throw e;
        }
      }
      return { ...party, values };
    });
    if (Object.keys(details).length > 0) {
      throw fail('validation_failed', 'Some details need attention.', details);
    }
    return out;
  }

  const routes: {
    method: string;
    pattern: RegExp;
    handle: (m: string[], body: any, options: RequestOptions) => unknown;
  }[] = [
    {
      method: 'GET',
      pattern: /^\/api\/v1\/member\/reference$/,
      handle: () => ({
        membershipTypes: MEMBERSHIP_TYPES.filter(t => t.isActive),
        // Named only: the numbers are for a signed-in member.
        bankAccounts: [{ id: PAY_INTO.id, name: PAY_INTO.name, bankName: PAY_INTO.bankName }],
        withdrawalMethods: PAYOUT_METHODS,
        // All three on, so the app can be tried end to end. The real
        // backend has none on until the Society switches them on.
        enabledOperations: ['deposit', 'withdrawal', 'transfer'],
        depositMethods: DEPOSIT_METHODS,
      }),
    },
    // --- moving money: every request waits for officers ----------------
    {
      method: 'GET',
      pattern: /^\/api\/v1\/member\/me\/deposit-options$/,
      handle: (_, __, options) => {
        const person = personForSubject(requireSession(options));
        // An applicant holds no account to pay into.
        if (person.profile.kind !== 'member') throw fail('forbidden', 'Only a member can pay in from the app.');
        return { methods: DEPOSIT_METHODS, bankAccounts: [PAY_INTO] };
      },
    },
    {
      method: 'GET',
      pattern: /^\/api\/v1\/member\/me\/transactions$/,
      handle: (_, __, options) => {
        const person = personForSubject(requireSession(options));
        return [...(requests.get(person.id) ?? [])].reverse();
      },
    },
    {
      method: 'GET',
      pattern: /^\/api\/v1\/member\/me\/accounts\/([^/]+)\/balance$/,
      handle: ([, id], __, options) => {
        const person = personForSubject(requireSession(options));
        const { account } = accountInReach(person, id);
        return {
          accountId: account.id,
          balance: account.balance ?? '0.00',
          available: available(person, account),
          currency: 'MUR',
        };
      },
    },
    {
      method: 'POST',
      pattern: /^\/api\/v1\/member\/me\/deposits$/,
      handle: (_, body, options) => {
        const person = personForSubject(requireSession(options));
        return {
          deposit: once(options, () => {
            const { account, forMinor } = accountInReach(person, String(body?.accountId ?? ''));
            const amount = checkedAmount(body?.amount);
            const method = DEPOSIT_METHODS.find(m => m.code === body?.method);
            const details: Record<string, string[]> = {};
            if (!method) details.method = ['Choose Bank transfer or Juice.'];
            if (method?.requiresReference && !String(body?.methodReference ?? '').trim()) {
              details.methodReference = ['Enter the reference of your transaction.'];
            }
            if (body?.bankAccountId && body.bankAccountId !== PAY_INTO.id) {
              details.bankAccountId = [`Pay into ${PAY_INTO.accountNumber}.`];
            }
            if (Object.keys(details).length > 0) throw fail('validation_failed', 'Check the details.', details);
            return file(person, {
              kind: 'deposit',
              account,
              amount,
              methodName: method!.name,
              forMinor,
              note: String(body?.reason ?? ''),
              stage: 'Being verified by the accounts department',
            });
          }),
        };
      },
    },
    {
      method: 'POST',
      pattern: /^\/api\/v1\/member\/me\/withdrawals$/,
      handle: (_, body, options) => {
        const person = personForSubject(requireSession(options));
        return {
          withdrawal: once(options, () => {
            const { account, forMinor } = accountInReach(person, String(body?.accountId ?? ''));
            const amount = checkedAmount(body?.amount, available(person, account));
            const payout = PAYOUT_METHODS.find(m => m.code === body?.method);
            const details: Record<string, string[]> = {};
            if (!payout) details.method = ['Choose Bank transfer or Cheque.'];
            if (payout?.code === 'bank_transfer') {
              if (!String(body?.payToBank ?? '').trim()) details.payToBank = ['Enter the name of your bank.'];
              if (!/^[A-Za-z0-9 -]{4,40}$/.test(String(body?.payToAccountNumber ?? '').trim())) {
                details.payToAccountNumber = ['Enter your account number: letters, digits, spaces and dashes.'];
              }
            }
            if (Object.keys(details).length > 0) throw fail('validation_failed', 'Check the details.', details);
            return file(person, {
              kind: 'withdrawal',
              account,
              amount,
              forMinor,
              note: String(body?.reason ?? ''),
              stage: 'With the Secretary',
            });
          }),
        };
      },
    },
    {
      method: 'POST',
      pattern: /^\/api\/v1\/member\/me\/transfers$/,
      handle: (_, body, options) => {
        const person = personForSubject(requireSession(options));
        return {
          transfer: once(options, () => {
            const { account, forMinor } = accountInReach(person, String(body?.sourceAccountId ?? ''));
            const destination = [...person.accounts, ...person.dependents.flatMap(d => d.accounts)].find(
              a => a.id === body?.destinationAccountId
            );
            if (!destination) throw fail('not_found', 'No such account.');
            if (destination.id === account.id) {
              throw fail('validation_failed', 'Choose two different accounts.', {
                destinationAccountId: ['Choose a different account.'],
              });
            }
            const amount = checkedAmount(body?.amount, available(person, account));
            return file(person, {
              kind: 'transfer',
              account,
              counterpart: destination,
              amount,
              forMinor,
              note: String(body?.reason ?? ''),
              stage: 'With the Secretary',
            });
          }),
        };
      },
    },
    {
      method: 'POST',
      pattern: /^\/api\/v1\/member\/auth\/link-member$/,
      handle: (_, body) => {
        const nic = String(body?.nic ?? '').trim().toUpperCase();
        const abNumber = String(body?.abNumber ?? '').trim().toUpperCase().replace(/\s+/g, '');
        const channel = channelOf(body?.channel);
        const details: Record<string, string[]> = {};
        if (!channel) details.channel = ['Choose WhatsApp or email.'];
        if (!/^[A-Z]\d{12}[A-Z0-9]$/.test(nic)) details.nic = ['Enter the NIC exactly as on the card, e.g. A0101801234567.'];
        if (!/^AB\d{4,}$/.test(abNumber)) details.abNumber = ['Enter the AB Number as on your card, e.g. AB0001.'];
        if (Object.keys(details).length > 0 || !channel) {
          throw fail('validation_failed', 'Check the details.', details);
        }
        // The only lookup the mobile app gets: an exact pair, active members
        // only. Not the staff existing-member-search, which matches on a
        // fragment of a name.
        const person = [...people.values()].find(
          p => p.profile.kind === 'member' && p.profile.status === 'active' && p.nic === nic && p.profile.memberNo === abNumber
        );
        // A pair that names nobody is refused outright, with the office
        // number to call (officer direction, October 2026 — replacing the
        // earlier decoy challenge). The real backend does the same.
        if (!person) {
          throw fail(
            'not_found',
            'These details do not match our records. Please contact the Al Barakah office on +230 5944 9797.'
          );
        }
        // Only ever to what the record holds, never to one typed here.
        const onRecord = person.profile.parties.find(p => p.subject === 'applicant')?.values.email?.trim().toLowerCase() ?? '';
        if (channel === 'email' && !EMAIL.test(onRecord)) {
          throw fail(
            'not_found',
            'We have no email address on record for you, so a code cannot be sent by email. Choose WhatsApp, or contact the Al Barakah office on +230 5944 9797.'
          );
        }
        const id = nextId('otp');
        const challenge: Challenge = {
          id,
          channel,
          mobile: channel === 'phone' ? person.mobile : '',
          email: channel === 'email' ? onRecord : null,
          purpose: 'link_member',
          personId: person.id,
          attempts: 0,
          createdAt: Date.now(),
        };
        challenges.set(id, challenge);
        return { challengeId: id, purpose: 'link_member', sentTo: sentTo(challenge), sentBy: sentBy(challenge), expiresInSeconds: 300 };
      },
    },
    {
      method: 'POST',
      pattern: /^\/api\/v1\/member\/auth\/sign-up$/,
      handle: (_, body) => {
        const channel = channelOf(body?.channel);
        if (!channel) throw fail('validation_failed', 'Check the details.', { channel: ['Choose WhatsApp or email.'] });
        let mobile = '';
        let email: string | null = null;
        if (channel === 'email') {
          email = String(body?.email ?? '').trim().toLowerCase();
          if (!EMAIL.test(email)) {
            throw fail('validation_failed', 'Check the email address.', { email: ['Enter an email address, e.g. name@example.com.'] });
          }
        } else {
          try {
            mobile = toInternational(String(body?.mobile ?? ''));
          } catch (e) {
            throw fail('validation_failed', 'Check the mobile number.', { mobile: [(e as Error).message] });
          }
        }
        // Always issued, whether or not the number or address is on some
        // record: this path only ever produces an applicant session.
        const id = nextId('otp');
        const challenge: Challenge = { id, channel, mobile, email, purpose: 'sign_up', personId: null, attempts: 0, createdAt: Date.now() };
        challenges.set(id, challenge);
        return { challengeId: id, purpose: 'sign_up', sentTo: sentTo(challenge), sentBy: sentBy(challenge), expiresInSeconds: 300 };
      },
    },
    {
      method: 'POST',
      pattern: /^\/api\/v1\/member\/auth\/resend-otp$/,
      handle: (_, body) => {
        const previous = challenges.get(String(body?.challengeId ?? ''));
        if (!previous) throw fail('not_found', 'Start again.');
        const wait = Math.ceil((previous.createdAt + 30_000 - Date.now()) / 1000);
        if (wait > 0) {
          throw fail('rate_limited', `Please wait ${wait} second${wait === 1 ? '' : 's'} before requesting another code.`);
        }
        challenges.delete(previous.id);
        const id = nextId('otp');
        const next = { ...previous, id, attempts: 0, createdAt: Date.now() };
        challenges.set(id, next);
        return { challengeId: id, purpose: previous.purpose, sentTo: sentTo(next), sentBy: sentBy(next), expiresInSeconds: 300 };
      },
    },
    {
      method: 'POST',
      pattern: /^\/api\/v1\/member\/auth\/verify-otp$/,
      handle: (_, body) => {
        const challenge = challenges.get(String(body?.challengeId ?? ''));
        if (!challenge || Date.now() - challenge.createdAt > 300_000) {
          throw fail('not_found', 'That code has expired. Request a new one.');
        }
        // A miss (no person behind a link challenge) never matches.
        const miss = challenge.purpose === 'link_member' && !challenge.personId;
        if (miss || String(body?.code ?? '') !== OTP) {
          challenge.attempts += 1;
          if (challenge.attempts >= 5) {
            challenges.delete(challenge.id);
            throw fail('not_found', 'Too many wrong codes. Start again.');
          }
          throw fail('validation_failed', 'That code is not right.', {
            code: ['Enter the 6-digit code that was sent to you.'],
          });
        }
        challenges.delete(challenge.id);
        if (challenge.purpose === 'link_member') {
          const person = [...people.values()].find(p => p.id === challenge.personId);
          if (!person) throw fail('not_found', 'That member record is no longer available.');
          // This is the link: the device's identity is now the member's.
          return session(person, false, proofOf(challenge));
        }
        // An applicant who chose email is keyed by it, as one who chose the
        // phone is by the number.
        const key = challenge.channel === 'email' ? `email:${challenge.email}` : challenge.mobile;
        return session(personOrApplicant(key), true, proofOf(challenge));
      },
    },
    {
      method: 'POST',
      pattern: /^\/api\/v1\/member\/auth\/refresh$/,
      handle: (_, body) => {
        const token = String(body?.refreshToken ?? '');
        const subject = refreshTokens.get(token);
        if (!subject) throw fail('unauthenticated', 'Sign in again.');
        // Rotated: the old one is dead the moment it is used.
        refreshTokens.delete(token);
        const proof = proofs.get(token);
        proofs.delete(token);
        // An applicant whose own application has been approved since: the
        // session is linked to the member it made, and the device opens on
        // their membership with no second sign-in.
        if (subject.startsWith('applicant:')) {
          const linked = memberFromOwnApplication(subject, proof?.linkedAt);
          if (linked) return session(people.get(linked)!, false, proof);
        }
        const person = personForSubject(subject);
        return session(person, subject.startsWith('applicant:'), proof);
      },
    },
    {
      method: 'POST',
      pattern: /^\/api\/v1\/member\/auth\/logout$/,
      handle: (_, body, options) => {
        if (options.token) sessions.delete(options.token);
        if (body?.refreshToken) refreshTokens.delete(String(body.refreshToken));
        return { ok: true };
      },
    },
    {
      method: 'GET',
      pattern: /^\/api\/v1\/member\/me$/,
      handle: (_, __, options) => personForSubject(requireSession(options)).profile,
    },
    // Push tokens: kept per session, never sent anywhere — the mock has no
    // Firebase to send through. Here so the app's registration round-trips.
    {
      method: 'POST',
      pattern: /^\/api\/v1\/member\/me\/devices$/,
      handle: (_, body, options) => {
        const subject = requireSession(options);
        const token = String(body?.token ?? '');
        const platform = String(body?.platform ?? '');
        const details: Record<string, string[]> = {};
        if (!token || token.length > 4096) details.token = ['A device token is required.'];
        if (!['android', 'ios'].includes(platform)) details.platform = ['android or ios.'];
        if (Object.keys(details).length > 0) throw fail('validation_failed', 'Check the details.', details);
        devices.set(token, subject);
        return { ok: true };
      },
    },
    {
      method: 'DELETE',
      pattern: /^\/api\/v1\/member\/me\/devices$/,
      handle: (_, body, options) => {
        requireSession(options);
        devices.delete(String(body?.token ?? ''));
        return { ok: true };
      },
    },
    {
      method: 'PUT',
      pattern: /^\/api\/v1\/member\/me\/details$/,
      handle: (_, body, options) => {
        const person = personForSubject(requireSession(options));
        if (person.profile.kind !== 'member' || !person.profile.membershipType) {
          throw fail('forbidden', 'Only a member can update member details.');
        }
        if (person.profile.pendingUpdate) {
          throw fail(
            'conflict',
            'An update is already waiting for staff to verify it.'
          );
        }
        const type = typeByCode(person.profile.membershipType.code);
        const parties = normalisePhones(type, body?.parties ?? []);
        const missing = missingFields(type, parties);
        if (missing.length > 0) {
          throw fail(
            'validation_failed',
            'Some required details are missing.',
            Object.fromEntries(
              missing.map(m => [`${m.subject}.${m.ordinal}.${m.fieldKey}`, [`${m.label} is required.`]])
            )
          );
        }
        const request: ChangeRequest = {
          id: nextId('change'),
          status: 'pending',
          submittedAt: iso(new Date()),
        };
        changeRequests.push(request);
        // The record itself does not change until staff verify the request;
        // the profile only shows that one is pending. The mock applies the
        // values immediately after that so the demo shows the result.
        person.profile = {
          ...person.profile,
          parties,
          pendingUpdate: { id: request.id, submittedAt: request.submittedAt },
          lastUpdate: {
            id: request.id,
            status: 'pending',
            submittedAt: request.submittedAt,
            decidedAt: null,
            comment: null,
          },
        };
        return request;
      },
    },
    {
      method: 'GET',
      pattern: /^\/api\/v1\/member\/me\/accounts$/,
      handle: (_, __, options) => personForSubject(requireSession(options)).accounts,
    },
    {
      method: 'GET',
      pattern: /^\/api\/v1\/member\/me\/accounts\/([^/]+)\/transactions$/,
      handle: ([, id], __, options) => {
        const person = personForSubject(requireSession(options));
        if (!person.accounts.some(a => a.id === id)) {
          throw fail('not_found', 'No such account.');
        }
        return person.transactions[id] ?? [];
      },
    },
    {
      method: 'GET',
      pattern: /^\/api\/v1\/member\/me\/dependents$/,
      handle: (_, __, options) => personForSubject(requireSession(options)).dependents,
    },
    {
      method: 'GET',
      pattern:
        /^\/api\/v1\/member\/me\/dependents\/([^/]+)\/accounts\/([^/]+)\/transactions$/,
      handle: ([, dependentId, accountId], __, options) => {
        const person = personForSubject(requireSession(options));
        const minor = person.dependents.find(d => d.id === dependentId);
        // A minor not guarded, or an account that is not that minor's: the
        // same not_found, as the backend gives (member/dependents).
        if (!minor || !minor.accounts.some(a => a.id === accountId)) {
          throw fail('not_found', 'No such account.');
        }
        return person.transactions[accountId] ?? [];
      },
    },
    {
      method: 'GET',
      pattern: /^\/api\/v1\/member\/me\/documents$/,
      handle: (_, __, options) => personForSubject(requireSession(options)).documents,
    },
    {
      method: 'GET',
      pattern: /^\/api\/v1\/member\/promotions$/,
      handle: (_, __, options) => {
        requireSession(options);
        return PROMOTIONS;
      },
    },
    {
      method: 'GET',
      pattern: /^\/api\/v1\/member\/outlets$/,
      handle: (_, __, options) => {
        requireSession(options);
        return OUTLETS;
      },
    },
    {
      method: 'GET',
      pattern: /^\/api\/v1\/member\/applications$/,
      handle: (_, __, options) => {
        const subject = requireSession(options);
        return [...applications.values()]
          .filter(a => owns(subject, a.id))
          .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
      },
    },
    {
      method: 'POST',
      pattern: /^\/api\/v1\/member\/applications$/,
      handle: (_, body, options) => {
        const subject = requireSession(options);
        const mobile = personForSubject(subject).mobile;
        const type = typeByCode(String(body?.membershipTypeCode ?? ''));
        // Mirrors the backend: only an online-registrable type can be started
        // from the app, and the refusal comes before any row is created.
        if (!type.onlineRegistration) {
          throw fail(
            'validation_failed',
            'Individual membership is the only kind you can apply for in the app. ' +
              'Any other membership is started at a branch.',
            { membershipType: ['Not available for online registration.'] }
          );
        }
        const open = [...applications.values()].find(
          a => applicantOf.get(a.id) === subject && !['approved', 'rejected'].includes(a.status)
        );
        if (open) {
          throw fail('conflict', `You already have an application in progress (${open.reference}).`);
        }
        const now = iso(new Date());
        const id = nextId('app');
        const app: Application = {
          id,
          reference: reference(),
          status: 'draft',
          membershipTypeCode: type.code,
          membershipTypeName: type.name,
          parties: emptyParties(type),
          documents: emptyDocuments(type),
          submittedAt: null,
          decidedAt: null,
          updatedAt: now,
          returnComment: null,
          timeline: [{ at: now, label: 'Started', comment: null }],
        };
        // Pre-fill the applicant's mobile or email: it is what they signed in
        // with, and what the real backend will already have verified.
        const applicant = app.parties.find(p => p.subject === 'applicant');
        const [key, value] = mobile.startsWith('email:') ? ['email', mobile.slice('email:'.length)] : ['mobile', mobile];
        if (applicant && type.fields.some(f => f.subject === 'applicant' && f.fieldKey === key)) {
          applicant.values[key] = value;
        }
        applications.set(id, app);
        applicantOf.set(id, subject);
        return app;
      },
    },
    {
      method: 'GET',
      pattern: /^\/api\/v1\/member\/applications\/([^/]+)$/,
      handle: ([, id], __, options) => ownApplication(requireSession(options), id),
    },
    {
      method: 'DELETE',
      pattern: /^\/api\/v1\/member\/applications\/([^/]+)$/,
      handle: ([, id], __, options) => {
        const app = ownApplication(requireSession(options), id);
        if (app.status !== 'draft') {
          throw fail('conflict', 'Only a draft can be deleted.');
        }
        applications.delete(id);
        return { ok: true };
      },
    },
    {
      method: 'PUT',
      pattern: /^\/api\/v1\/member\/applications\/([^/]+)\/parties$/,
      handle: ([, id], body, options) => {
        const app = ownApplication(requireSession(options), id);
        if (!['draft', 'returned'].includes(app.status)) {
          throw fail('conflict', 'This application has been submitted and can no longer be changed.');
        }
        const type = typeByCode(app.membershipTypeCode);
        // A draft save keeps whatever was typed — phones are checked at
        // submit, so a half-typed number never blocks saving (S-302).
        const incoming: PartyValues[] = body?.parties ?? [];
        app.parties = app.parties.map(existing => {
          const match = incoming.find(
            p => p.subject === existing.subject && p.ordinal === existing.ordinal
          );
          if (!match) return existing;
          const allowed = new Set(
            type.fields.filter(f => f.subject === existing.subject).map(f => f.fieldKey)
          );
          const values: Record<string, string> = {};
          for (const [k, v] of Object.entries(match.values ?? {})) {
            if (allowed.has(k)) values[k] = String(v ?? '');
          }
          return { ...existing, values };
        });
        app.updatedAt = iso(new Date());
        return app;
      },
    },
    {
      method: 'POST',
      pattern: /^\/api\/v1\/member\/applications\/([^/]+)\/documents\/begin-upload$/,
      handle: ([, id], body, options) => {
        const app = ownApplication(requireSession(options), id);
        const doc = app.documents.find(d => d.checklistItemId === body?.checklistItemId);
        if (!doc) throw fail('not_found', 'That document is not on this checklist.');
        const size = Number(body?.sizeBytes ?? 0);
        if (size > 25 * 1024 * 1024) {
          throw fail('validation_failed', 'That file is too large. The limit is 25 MB.', {
            sizeBytes: ['Up to 25 MB.'],
          });
        }
        const accepted = ['image/jpeg', 'image/png', 'image/heic', 'application/pdf'];
        if (!accepted.includes(String(body?.contentType ?? ''))) {
          throw fail('validation_failed', 'Use a photo (JPEG, PNG, HEIC) or a PDF.', {
            contentType: ['JPEG, PNG, HEIC or PDF.'],
          });
        }
        const uploadId = nextId('upload');
        uploads.set(uploadId, {
          id: uploadId,
          applicationId: id,
          checklistItemId: doc.checklistItemId,
          fileName: String(body?.fileName ?? 'document'),
        });
        doc.status = 'pending';
        return {
          uploadId,
          uploadUrl: `mock://upload/${uploadId}`,
          expiresAt: iso(new Date(Date.now() + 3_600_000)),
          maxBytes: 25 * 1024 * 1024,
          acceptedTypes: accepted,
        };
      },
    },
    {
      method: 'POST',
      pattern: /^\/api\/v1\/member\/applications\/([^/]+)\/documents\/commit-upload$/,
      handle: ([, id], body, options) => {
        const app = ownApplication(requireSession(options), id);
        const upload = uploads.get(String(body?.uploadId ?? ''));
        if (!upload || upload.applicationId !== id) {
          throw fail('not_found', 'That upload was not started here.');
        }
        const doc = app.documents.find(d => d.checklistItemId === upload.checklistItemId)!;
        doc.status = 'filed';
        doc.fileName = upload.fileName;
        doc.rejectionReason = null;
        uploads.delete(upload.id);
        app.updatedAt = iso(new Date());
        return app;
      },
    },
    {
      method: 'POST',
      pattern: /^\/api\/v1\/member\/applications\/([^/]+)\/submit$/,
      handle: ([, id], __, options) => {
        const app = ownApplication(requireSession(options), id);
        if (!['draft', 'returned'].includes(app.status)) {
          throw fail('conflict', 'This application has already been submitted.');
        }
        const type = typeByCode(app.membershipTypeCode);
        const parties = normalisePhones(type, app.parties);
        const details: Record<string, string[]> = {};
        for (const m of missingFields(type, parties)) {
          details[`${m.subject}.${m.ordinal}.${m.fieldKey}`] = [`${m.label} is required.`];
        }
        for (const doc of app.documents) {
          if (doc.requirement === 'required' && !['filed', 'verified'].includes(doc.status)) {
            details[`document.${doc.documentCode}`] = [`${doc.documentName} is required.`];
          }
        }
        if (Object.keys(details).length > 0) {
          throw fail('validation_failed', 'Some details are missing.', details);
        }
        const now = iso(new Date());
        app.parties = parties;
        app.status = 'received';
        app.submittedAt = now;
        app.updatedAt = now;
        app.returnComment = null;
        app.timeline.push({ at: now, label: 'Submitted', comment: null });
        return app;
      },
    },
  ];

  return {
    async request<T>(path: string, options: RequestOptions = {}): Promise<T> {
      await new Promise(r => setTimeout(r, LATENCY_MS));
      approveDue();
      const method = options.method ?? 'GET';
      const url = path.split('?')[0];
      for (const route of routes) {
        const m = url.match(route.pattern);
        if (m && route.method === method) {
          // Deep-copy so a screen never mutates the "database".
          return JSON.parse(JSON.stringify(route.handle(m, options.body, options))) as T;
        }
      }
      throw fail('not_found', `No such endpoint: ${method} ${url}`);
    },
  };
}
