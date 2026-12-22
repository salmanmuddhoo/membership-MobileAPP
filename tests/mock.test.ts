// The mock backend enforces the contract's rules end to end: sign in,
// start an application, save a draft, refuse an incomplete submission,
// file the documents, submit.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createMockTransport } from '../src/api/mock/transport.ts';
import { memberApi } from '../src/api/member.ts';
import { ApiError } from '../src/api/client.ts';

type Api = ReturnType<typeof memberApi>;

async function linkMember(api: Api, nic = 'P1503881234567', abNumber = 'AB0001') {
  const challenge = await api.linkMember({ nic, abNumber });
  return api.verifyOtp(challenge.challengeId, '123456');
}

async function signUp(api: Api, mobile: string) {
  const challenge = await api.startSignUp({ channel: 'phone', mobile });
  return api.verifyOtp(challenge.challengeId, '123456');
}

test('NIC + AB Number identify the member; the code goes to the number on record', async () => {
  const api = memberApi(createMockTransport());
  const challenge = await api.linkMember({ nic: 'P1503881234567', abNumber: 'AB0001' });
  assert.equal(challenge.purpose, 'link_member');
  // Masked, so the member knows which number to look at.
  assert.equal(challenge.sentTo, '+230 5*** *234');
  assert.equal(challenge.sentBy, 'whatsapp');
  const session = await api.verifyOtp(challenge.challengeId, '123456');
  assert.equal(session.identity.kind, 'member');
  assert.equal(session.identity.memberNo, 'AB0001');
  assert.equal(session.identity.mobile, '+23057891234');
});

test('a member may have the code sent to the email on record instead', async () => {
  const api = memberApi(createMockTransport());
  const challenge = await api.linkMember({ nic: 'P1503881234567', abNumber: 'AB0001', channel: 'email' });
  assert.equal(challenge.sentBy, 'email');
  assert.equal(challenge.sentTo, 'f***h@example.mu');
  const session = await api.verifyOtp(challenge.challengeId, '123456');
  assert.equal(session.identity.kind, 'member');
  assert.equal(session.identity.mobile, null);
  assert.equal(session.identity.email, 'fatimah@example.mu');
  // A refresh keeps what the code proved.
  const renewed = await api.refresh(session.refreshToken);
  assert.equal(renewed.identity.email, 'fatimah@example.mu');
});

test('a channel the server does not know is refused, naming the field', async () => {
  const api = memberApi(createMockTransport());
  await assert.rejects(
    api.linkMember({ nic: 'P1503881234567', abNumber: 'AB0001', channel: 'fax' as 'email' }),
    (e: unknown) => {
      assert.ok(e instanceof ApiError && e.code === 'validation_failed');
      assert.ok(e.details.channel);
      return true;
    }
  );
});

test('an applicant may sign up by email, which their application then carries', async () => {
  const api = memberApi(createMockTransport());
  const challenge = await api.startSignUp({ channel: 'email', email: 'New.Person@Example.mu' });
  assert.equal(challenge.sentBy, 'email');
  assert.equal(challenge.sentTo, 'n***n@example.mu');
  const session = await api.verifyOtp(challenge.challengeId, '123456');
  assert.equal(session.identity.kind, 'applicant');
  assert.equal(session.identity.email, 'new.person@example.mu');
  const app = await api.startApplication(session.accessToken, 'individual');
  const applicant = app.parties.find(p => p.subject === 'applicant');
  assert.equal(applicant?.values.email, 'new.person@example.mu');
  assert.notEqual(applicant?.values.mobile, 'email:new.person@example.mu');

  await assert.rejects(api.startSignUp({ channel: 'email', email: 'not-an-address' }), (e: unknown) => {
    assert.ok(e instanceof ApiError && e.code === 'validation_failed');
    assert.ok(e.details.email);
    return true;
  });
});

test('a NIC and AB Number that do not belong to one active member are refused, with the office to call', async () => {
  const api = memberApi(createMockTransport());
  for (const pair of [
    { nic: 'P1503881234567', abNumber: 'AB0002' },
    { nic: 'X0000000000000', abNumber: 'AB0001' },
  ]) {
    await assert.rejects(api.linkMember(pair), (e: unknown) => {
      assert.ok(e instanceof ApiError && e.code === 'not_found');
      assert.match(e.message, /\+230 5944 9797/);
      return true;
    });
  }
});

test("a member's own mobile used for sign-up yields only an applicant session", async () => {
  const api = memberApi(createMockTransport());
  const session = await signUp(api, '5789 1234');
  assert.equal(session.identity.kind, 'applicant');
  assert.equal(session.identity.memberNo, null);
  const me = await api.me(session.accessToken);
  assert.equal(me.kind, 'applicant');
  assert.deepEqual(me.parties, []);
  await assert.rejects(api.transactions(session.accessToken, 'acc-msa'), (e: unknown) => {
    assert.ok(e instanceof ApiError && e.code === 'not_found');
    return true;
  });
});

test('the session, not NIC + AB Number, is what gets a linked member back in', async () => {
  const api = memberApi(createMockTransport());
  const first = await linkMember(api);
  const renewed = await api.refresh(first.refreshToken);
  assert.equal(renewed.identity.memberNo, 'AB0001');
  assert.notEqual(renewed.accessToken, first.accessToken);
  // Rotated: the old refresh token is dead.
  await assert.rejects(api.refresh(first.refreshToken), (e: unknown) => {
    assert.ok(e instanceof ApiError && e.code === 'unauthenticated');
    return true;
  });
  // Logout revokes it; the device must link again.
  await api.logout(renewed.accessToken, renewed.refreshToken);
  await assert.rejects(api.refresh(renewed.refreshToken));
  await assert.rejects(api.me(renewed.accessToken), (e: unknown) => {
    assert.ok(e instanceof ApiError && e.code === 'unauthenticated');
    return true;
  });
});

test('a linked member reads their record', async () => {
  const api = memberApi(createMockTransport());
  const session = await linkMember(api);
  const me = await api.me(session.accessToken);
  assert.equal(me.parties.find(p => p.subject === 'applicant')?.values.surname, 'Peerally');
  const accounts = await api.accounts(session.accessToken);
  assert.equal(accounts.length, 2);
});

test('a wrong code is refused with a field message; five of them burn the challenge', async () => {
  const api = memberApi(createMockTransport());
  const challenge = await api.linkMember({ nic: 'P1503881234567', abNumber: 'AB0001' });
  for (let i = 0; i < 4; i++) {
    await assert.rejects(api.verifyOtp(challenge.challengeId, '000000'), (e: unknown) => {
      assert.ok(e instanceof ApiError);
      assert.equal(e.code, 'validation_failed');
      assert.ok(e.details.code?.[0]);
      return true;
    });
  }
  await assert.rejects(api.verifyOtp(challenge.challengeId, '000000'), (e: unknown) => {
    assert.ok(e instanceof ApiError && e.code === 'not_found');
    return true;
  });
  await assert.rejects(api.verifyOtp(challenge.challengeId, '123456'), (e: unknown) => {
    assert.ok(e instanceof ApiError && e.code === 'not_found');
    return true;
  });
});

test('the app offers individual only; another type is refused', async () => {
  const api = memberApi(createMockTransport());

  // Reference marks which types a new applicant may start online. The branch
  // still handles the rest, so they are present but flagged off.
  const ref = await api.reference();
  const individual = ref.membershipTypes.find(t => t.code === 'individual');
  assert.equal(individual?.onlineRegistration, true);
  assert.ok(
    ref.membershipTypes.some(t => t.code !== 'individual' && !t.onlineRegistration),
    'another, non-online-registrable type should exist'
  );

  const token = (await signUp(api, '5999 0055')).accessToken;
  await assert.rejects(api.startApplication(token, 'corporate'), (e: unknown) => {
    assert.ok(e instanceof ApiError && e.code === 'validation_failed');
    assert.ok('membershipType' in e.details);
    return true;
  });
  // The refusal created nothing, so the applicant can still apply for individual.
  const app = await api.startApplication(token, 'individual');
  assert.equal(app.membershipTypeCode, 'individual');
});

test('a guardian sees the accounts and balances of the minors they guard', async () => {
  const api = memberApi(createMockTransport());
  const token = (await linkMember(api)).accessToken;

  const minors = await api.dependents(token);
  assert.equal(minors.length, 1);
  const zaid = minors[0];
  assert.equal(zaid.name, 'Zaid Peerally');
  assert.equal(zaid.relationship, 'Mother');
  assert.equal(zaid.accounts.length, 1);
  assert.equal(zaid.accounts[0].balance, '750.00');

  // The entries behind that balance are readable.
  const tx = await api.dependentTransactions(token, zaid.id, zaid.accounts[0].id);
  assert.deepEqual(
    tx.map(t => t.amount),
    ['750.00']
  );

  // An account that is not this minor's is not_found, the same as the backend.
  await assert.rejects(api.dependentTransactions(token, zaid.id, 'acc-msa'), (e: unknown) => {
    assert.ok(e instanceof ApiError && e.code === 'not_found');
    return true;
  });
});

test('a new applicant, who guards nobody, has no dependents', async () => {
  const api = memberApi(createMockTransport());
  const token = (await signUp(api, '5991 2323')).accessToken;
  assert.deepEqual(await api.dependents(token), []);
});

test('a new applicant applies end to end', async () => {
  const api = memberApi(createMockTransport());
  const session = await signUp(api, '5999 0000');
  assert.equal(session.identity.kind, 'applicant');
  const token = session.accessToken;

  const app = await api.startApplication(token, 'individual');
  assert.equal(app.status, 'draft');
  assert.equal(app.parties.find(p => p.subject === 'applicant')?.values.mobile, '+23059990000');

  // A second one is refused while the first is open.
  await assert.rejects(api.startApplication(token, 'individual'), (e: unknown) => {
    assert.ok(e instanceof ApiError && e.code === 'conflict');
    return true;
  });

  // Submitting with nothing filled in names every gap.
  await assert.rejects(api.submitApplication(token, app.id), (e: unknown) => {
    assert.ok(e instanceof ApiError && e.code === 'validation_failed');
    assert.ok('applicant.1.surname' in e.details);
    assert.ok('nominee.1.nic' in e.details);
    assert.ok('document.id_card' in e.details);
    return true;
  });

  const saved = await api.saveDraft(token, app.id, [
    {
      subject: 'applicant',
      ordinal: 1,
      values: {
        surname: 'Doe',
        name: 'Jane',
        nic: 'D0101901234567',
        gender: 'Female',
        address: '1 Main Road',
        mobile: '5999 0000',
      },
    },
    { subject: 'nominee', ordinal: 1, values: { surname: 'Doe', name: 'John', nic: 'D0101881234567', address: '1 Main Road' } },
  ]);
  assert.equal(saved.parties.find(p => p.subject === 'applicant')?.values.surname, 'Doe');

  for (const doc of saved.documents.filter(d => d.requirement === 'required')) {
    const ticket = await api.beginUpload(token, app.id, {
      checklistItemId: doc.checklistItemId,
      fileName: 'scan.jpg',
      sizeBytes: 1024,
      contentType: 'image/jpeg',
    });
    await api.commitUpload(token, app.id, ticket.uploadId);
  }

  const submitted = await api.submitApplication(token, app.id);
  assert.equal(submitted.status, 'received');
  assert.ok(submitted.submittedAt);
  // Phones were normalised at submit.
  assert.equal(submitted.parties.find(p => p.subject === 'applicant')?.values.mobile, '+23059990000');

  // And can no longer be edited.
  await assert.rejects(api.saveDraft(token, app.id, []), (e: unknown) => {
    assert.ok(e instanceof ApiError && e.code === 'conflict');
    return true;
  });
});

// Fill in an individual application, file its documents and submit it.
async function applyAsIndividual(api: Api, token: string, name: string, surname: string) {
  const app = await api.startApplication(token, 'individual');
  const saved = await api.saveDraft(token, app.id, [
    {
      subject: 'applicant',
      ordinal: 1,
      values: { surname, name, nic: 'M0101901234567', gender: 'Male', address: '2 Main Road', mobile: '5999 0001' },
    },
    { subject: 'nominee', ordinal: 1, values: { surname, name: 'Aisha', nic: 'M0101881234567', address: '2 Main Road' } },
  ]);
  for (const doc of saved.documents.filter(d => d.requirement === 'required')) {
    const ticket = await api.beginUpload(token, app.id, {
      checklistItemId: doc.checklistItemId,
      fileName: 'scan.jpg',
      sizeBytes: 1024,
      contentType: 'image/jpeg',
    });
    await api.commitUpload(token, app.id, ticket.uploadId);
  }
  return api.submitApplication(token, app.id);
}

test('an approved applicant is the member from their next refresh, with no second sign-in', async () => {
  const api = memberApi(createMockTransport({ approveAfterMs: 0 }));
  const applicant = await signUp(api, '5999 0001');
  const submitted = await applyAsIndividual(api, applicant.accessToken, 'Muhammud Salman', 'Muddhoo');

  // The stand-in officer approves it; the reference becomes the AB number.
  const [approved] = await api.applications(applicant.accessToken);
  assert.equal(approved.id, submitted.id);
  assert.equal(approved.status, 'approved');
  assert.match(approved.reference, /^AB\d{4}$/);

  // Until the session is refreshed it is still the applicant's.
  assert.equal((await api.me(applicant.accessToken)).kind, 'applicant');

  const member = await api.refresh(applicant.refreshToken);
  assert.equal(member.identity.kind, 'member');
  assert.equal(member.identity.memberNo, approved.reference);
  assert.equal(member.identity.displayName, 'Muhammud Salman Muddhoo');
  // Still the number the code proved.
  assert.equal(member.identity.mobile, '+23059990001');

  const me = await api.me(member.accessToken);
  assert.equal(me.kind, 'member');
  assert.equal(me.memberNo, approved.reference);
  const accounts = await api.accounts(member.accessToken);
  assert.deepEqual(
    accounts.map(a => [a.typeName, a.balance]),
    [
      ['Shares', '500.00'],
      ['Multiplier Savings Account', '5000.00'],
    ]
  );
  assert.ok(accounts.every(a => a.transactionCount > 0));
  // The application that made them a member is still theirs to read.
  assert.equal((await api.applications(member.accessToken))[0].id, submitted.id);
});

test('a refresh before approval leaves the applicant an applicant', async () => {
  const api = memberApi(createMockTransport());
  const applicant = await signUp(api, '5999 0001');
  await applyAsIndividual(api, applicant.accessToken, 'Muhammud Salman', 'Muddhoo');
  const renewed = await api.refresh(applicant.refreshToken);
  assert.equal(renewed.identity.kind, 'applicant');
  assert.equal(renewed.identity.memberNo, null);
  assert.equal((await api.applications(renewed.accessToken))[0].status, 'received');
});

test('a session made after the approval stays an applicant: that person links with NIC and AB Number', async () => {
  const api = memberApi(createMockTransport({ approveAfterMs: 0 }));
  const first = await signUp(api, '5999 0001');
  await applyAsIndividual(api, first.accessToken, 'Muhammud Salman', 'Muddhoo');
  assert.equal((await api.applications(first.accessToken))[0].status, 'approved');
  const later = await signUp(api, '5999 0001');
  const renewed = await api.refresh(later.refreshToken);
  assert.equal(renewed.identity.kind, 'applicant');
  // The session that applied is still linked.
  assert.equal((await api.refresh(first.refreshToken)).identity.kind, 'member');
});

test("a sign-up with a member's number is made the member its own application created, never that member", async () => {
  const api = memberApi(createMockTransport({ approveAfterMs: 0 }));
  // +230 5789 1234 is AB0001's number.
  const applicant = await signUp(api, '5789 1234');
  await applyAsIndividual(api, applicant.accessToken, 'Yusuf', 'Ramjan');
  await api.applications(applicant.accessToken);
  const member = await api.refresh(applicant.refreshToken);
  assert.equal(member.identity.kind, 'member');
  assert.notEqual(member.identity.memberNo, 'AB0001');
  assert.equal(member.identity.displayName, 'Yusuf Ramjan');
});

test('a member capturing details must fill every mandatory field', async () => {
  const api = memberApi(createMockTransport());
  const session = await linkMember(api);
  const me = await api.me(session.accessToken);
  const broken = me.parties.map(p =>
    p.subject === 'nominee' ? { ...p, values: { ...p.values, nic: '' } } : p
  );
  await assert.rejects(api.submitDetails(session.accessToken, broken), (e: unknown) => {
    assert.ok(e instanceof ApiError && e.code === 'validation_failed');
    assert.ok('nominee.1.nic' in e.details);
    return true;
  });
  const request = await api.submitDetails(session.accessToken, me.parties);
  assert.equal(request.status, 'pending');
  const after = await api.me(session.accessToken);
  assert.equal(after.pendingUpdate?.id, request.id);
});

test('the home screen cards: what is being promoted, to anyone signed in', async () => {
  const api = memberApi(createMockTransport());
  await assert.rejects(api.promotions('not-a-token'), (e: unknown) => e instanceof ApiError && e.code === 'unauthenticated');
  const member = await linkMember(api);
  const cards = await api.promotions(member.accessToken);
  assert.ok(cards.length >= 1);
  assert.ok(cards.every(c => c.title && /^#[0-9a-f]{6}$/i.test(c.accent ?? '#000000')));
  const applicant = await signUp(api, '5999 1111');
  assert.deepEqual(await api.promotions(applicant.accessToken), cards);
});

test('where the card earns a discount: every outlet has a logo, a category and a percentage', async () => {
  const api = memberApi(createMockTransport());
  await assert.rejects(api.outlets('not-a-token'), (e: unknown) => e instanceof ApiError && e.code === 'unauthenticated');
  const member = await linkMember(api);
  const outlets = await api.outlets(member.accessToken);
  assert.ok(outlets.length >= 1);
  for (const o of outlets) {
    assert.match(o.logoUrl, /^https:\/\//);
    assert.equal(o.category, o.category.toLowerCase());
    assert.match(o.discountPercent, /^\d+(\.\d+)?$/);
  }
});

test('money from the app waits for officers: every request is Pending approval', async () => {
  const api = memberApi(createMockTransport());
  const { accessToken: token } = await linkMember(api);
  const reference = await api.reference();
  assert.deepEqual(reference.enabledOperations, ['deposit', 'withdrawal', 'transfer']);
  // Bank transfer or Juice, nothing else; the public reference names the
  // Society's accounts, and only a signed-in member gets their numbers.
  assert.deepEqual(
    reference.depositMethods!.map(m => m.code),
    ['bank_transfer', 'juice']
  );
  // One account to pay into, never the list; named only in public.
  assert.equal(reference.bankAccounts!.length, 1);
  assert.ok(reference.bankAccounts!.every(b => !('accountNumber' in b)));
  assert.deepEqual(
    reference.withdrawalMethods!.map(m => m.code),
    ['bank_transfer', 'cheque']
  );
  const options = await api.depositOptions(token);
  assert.deepEqual(
    options.methods.map(m => m.name),
    ['Bank transfer', 'Juice']
  );
  assert.equal(options.bankAccounts.length, 1);
  assert.match(options.bankAccounts[0].accountNumber, /^\d+$/);
  await assert.rejects(
    api.deposit(token, { accountId: 'acc-msa', amount: '10', method: 'juice', methodReference: 'J-1', bankAccountId: 'bank-sbm' }, 'k-00'),
    (e: unknown) => {
      assert.ok(e instanceof ApiError && e.code === 'validation_failed');
      assert.ok(e.details.bankAccountId);
      return true;
    }
  );
  await assert.rejects(
    api.deposit(token, { accountId: 'acc-msa', amount: '10', method: 'cheque', methodReference: 'C-1', bankAccountId: 'bank-mcb' }, 'k-0'),
    (e: unknown) => {
      assert.ok(e instanceof ApiError && e.code === 'validation_failed');
      assert.deepEqual(e.details.method, ['Choose Bank transfer or Juice.']);
      return true;
    }
  );

  const before = await api.requests(token);
  assert.ok(before.some(r => r.state === 'declined' && r.reason));

  // A deposit names how it was paid and its reference.
  await assert.rejects(
    api.deposit(token, { accountId: 'acc-msa', amount: '750', method: 'bank_transfer' }, 'k-1'),
    (e: unknown) => {
      assert.ok(e instanceof ApiError && e.code === 'validation_failed');
      // The reference is the member's to give; the account is the one shown.
      assert.ok(e.details.methodReference);
      assert.equal(e.details.bankAccountId, undefined);
      return true;
    }
  );
  const deposit = { accountId: 'acc-msa', amount: '750', method: 'bank_transfer', methodReference: 'MB-9', bankAccountId: 'bank-mcb' };
  await api.deposit(token, deposit, 'k-2');
  // The same key is the same request: a retry never makes a second one.
  await api.deposit(token, deposit, 'k-2');

  // A withdrawal draws on what is available, less what is on its way out.
  // How the member is paid: a bank transfer names their own account.
  await assert.rejects(
    api.withdraw(token, { accountId: 'acc-msa', amount: '10', method: 'bank_transfer' }, 'k-30'),
    (e: unknown) => {
      assert.ok(e instanceof ApiError && e.code === 'validation_failed');
      assert.ok(e.details.payToBank && e.details.payToAccountNumber);
      return true;
    }
  );
  await api.withdraw(
    token,
    { accountId: 'acc-msa', amount: '4000', method: 'bank_transfer', payToBank: 'MCB', payToAccountNumber: '000999888777' },
    'k-3'
  );
  const balance = await api.accountBalance(token, 'acc-msa');
  assert.equal(balance.balance, '5000.00');
  assert.equal(balance.available, '1000.00');
  await assert.rejects(api.withdraw(token, { accountId: 'acc-msa', amount: '1000.01', method: 'cheque' }, 'k-4'), (e: unknown) => {
    assert.ok(e instanceof ApiError && e.code === 'validation_failed');
    return true;
  });
  await api.transfer(token, { sourceAccountId: 'acc-msa', destinationAccountId: 'acc-shares', amount: '100' }, 'k-5');
  await assert.rejects(api.transfer(token, { sourceAccountId: 'acc-msa', destinationAccountId: 'acc-msa', amount: '1' }, 'k-6'));

  const after = await api.requests(token);
  const made = after.filter(r => !before.some(b => b.id === r.id));
  assert.deepEqual(
    made.map(r => [r.kind, r.state, r.statusLabel]),
    [
      ['transfer', 'pending', 'Pending approval'],
      ['withdrawal', 'pending', 'Pending approval'],
      ['deposit', 'pending', 'Pending approval'],
    ]
  );
  assert.equal(made[0].counterpartAccountNo, 'SH-000001');
  assert.equal(made[2].stage, 'Being verified by the accounts department');

  // Somebody else's account is no account at all.
  await assert.rejects(api.withdraw(token, { accountId: 'acc-nobody', amount: '1', method: 'cheque' }, 'k-7'), (e: unknown) => {
    assert.ok(e instanceof ApiError && e.code === 'not_found');
    return true;
  });
});

test("a guardian asks for money on a minor's account, and sees it named in the list", async () => {
  const api = memberApi(createMockTransport());
  const { accessToken: token } = await linkMember(api);
  const [minor] = await api.dependents(token);
  const minorMsa = minor.accounts[0].id;

  await api.deposit(
    token,
    { accountId: minorMsa, amount: '200', method: 'juice', methodReference: 'J-77', bankAccountId: 'bank-mcb' },
    'g-1'
  );
  await api.withdraw(token, { accountId: minorMsa, amount: '100', method: 'cheque' }, 'g-2');
  assert.equal((await api.accountBalance(token, minorMsa)).available, '650.00');
  await api.transfer(token, { sourceAccountId: minorMsa, destinationAccountId: 'acc-msa', amount: '50' }, 'g-3');

  const requests = await api.requests(token);
  const forMinor = requests.filter(r => r.accountId === minorMsa);
  assert.deepEqual(
    forMinor.map(r => [r.kind, r.forMinor]),
    [
      ['transfer', minor.name],
      ['withdrawal', minor.name],
      ['deposit', minor.name],
    ]
  );
  assert.ok(requests.filter(r => r.accountId !== minorMsa).every(r => !r.forMinor));
});
