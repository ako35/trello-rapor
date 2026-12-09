import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import type { Db } from '../src/db/client.ts';
import { Repository } from '../src/db/repository.ts';
import { hashPassword, MIN_PASSWORD_LENGTH, passwordProblem, verifyPassword } from '../src/web/password.ts';
import { ACCOUNT_COOKIE, createAccountToken, createToken, sessionKey, SESSION_DAYS, verifyAccountToken, verifyToken } from '../src/web/session.ts';
import { createTestDb } from './helpers.ts';

const DAY = 86_400_000;

describe('parola ve hesap oturumu (aşama 5)', () => {
  it('parola: özet doğrulanır, yanlış ve bozuk özet reddedilir; aynı parola farklı özet verir', async () => {
    const h = await hashPassword('uzun parola 123');
    assert.match(h, /^scrypt\$16384\$[\w-]+\$[\w-]+$/);
    assert.ok(!h.includes('uzun parola'), 'parola özette görünmez');
    assert.equal(await verifyPassword('uzun parola 123', h), true);
    assert.equal(await verifyPassword('uzun parola 124', h), false);
    for (const bad of [null, undefined, '', 'düz metin', 'scrypt$1$x']) assert.equal(await verifyPassword('x', bad as string), false);
    assert.notEqual(await hashPassword('uzun parola 123'), h, 'her özet kendi tuzuyla');
  });

  it('parola kuralları', () => {
    assert.equal(passwordProblem('1234567'), `Parola en az ${MIN_PASSWORD_LENGTH} karakter olmalı.`);
    assert.equal(passwordProblem('        '), `Parola en az ${MIN_PASSWORD_LENGTH} karakter olmalı.`);
    assert.equal(passwordProblem('12345678'), null);
    assert.equal(passwordProblem('x'.repeat(201)), 'Parola çok uzun.');
  });

  it('hesap oturumu: imzalı; süre dolunca, imza bozulunca, başka anahtarla ya da yönetici çerezi olarak geçersiz', () => {
    const key = sessionKey({ ADMIN_PASSWORD: 'yonetici-sifresi-1' })!;
    const now = Date.now();
    const t = createAccountToken(key, '7', now);
    assert.equal(verifyAccountToken(t, key, now + 1000), '7');
    assert.equal(verifyAccountToken(t, key, now + (SESSION_DAYS + 1) * DAY), null, '7 gün sonra düşer');
    assert.equal(verifyAccountToken(t.replace(/^7/, '8'), key, now + 1000), null, 'kimlik değiştirilemez');
    assert.equal(verifyAccountToken(t.slice(0, -2) + 'xx', key, now + 1000), null);
    assert.equal(verifyAccountToken(t, sessionKey({ ADMIN_PASSWORD: 'baska-sifre-9999' }), now + 1000), null, 'yönetici şifresi değişince düşer');
    assert.equal(verifyAccountToken(undefined, key), null);
    assert.equal(verifyAccountToken('7.abc.x', key), null);
    // Çerezler birbirinin yerine geçmez
    assert.equal(verifyAccountToken(createToken(key, now), key, now + 1000), null, 'yönetici çerezi hesap oturumu sayılmaz');
    assert.equal(verifyToken(t, key, now + 1000), false, 'hesap çerezi yönetici oturumu sayılmaz');
    assert.notEqual(ACCOUNT_COOKIE, 'tr_oturum');
  });
});

describe('hesap ve davet akışı (aşama 5)', () => {
  let db: Db & { close(): Promise<void> };
  let repo: Repository;
  const snap = {
    board: { id: 'uzunA', name: 'Pano', url: 'https://trello.com/b/KisaA/pano' },
    lists: [{ id: 'l1', name: 'Yazım', closed: false, pos: 1 }],
    labels: [],
    members: [{ id: 'm1', fullName: 'Ali Veli', username: 'AliVeli' }, { id: 'm2', fullName: 'Ayşe Kaya', username: 'ayse' }],
    cards: [],
    actions: [],
    fetchedAt: '2026-12-10T00:00:00.000Z',
  };
  const NOW = new Date('2026-12-10T10:00:00Z');

  before(async () => {
    db = await createTestDb();
    repo = new Repository(db);
    await repo.importBoard(snap);
  });
  after(() => db.close());

  it('başta kimsenin hesabı yok; davet üretilir ve yalnızca özeti saklanır', async () => {
    assert.deepEqual((await repo.listMemberAccounts()).map((a) => [a.name, a.state]), [['Ali Veli', 'yok'], ['Ayşe Kaya', 'yok']]);
    const token = await repo.createInvite('m1', NOW);
    assert.ok(token.length >= 40);
    assert.equal(Number((await db.query<{ n: string }>(`SELECT count(*) AS n FROM account_invites WHERE token_hash = $1`, [token])).rows[0]!.n), 0, 'anahtarın kendisi saklanmaz');
    assert.equal((await repo.listMemberAccounts()).find((a) => a.memberId === 'm1')!.state, 'davet-bekliyor');
    assert.deepEqual(await repo.findInvite(token, NOW), { accountId: (await repo.findInvite(token, NOW))!.accountId, name: 'Ali Veli', username: 'AliVeli' });
    assert.equal(await repo.findInvite('uydurma', NOW), null);
    assert.equal(await repo.findInvite(token, new Date(NOW.getTime() + 8 * DAY)), null, '7 gün sonra süresi dolar');
    await assert.rejects(() => repo.createInvite('yok'), /Üye bulunamadı/);
  });

  it('yeni davet öncekini geçersiz kılar; davet kabulü parolayı yazar, tek kullanımlık, giriş kullanıcı adıyla (harf boyutu önemsiz)', async () => {
    const first = await repo.createInvite('m1', NOW);
    const second = await repo.createInvite('m1', NOW);
    assert.equal(await repo.findInvite(first, NOW), null, 'eski davet düştü');
    assert.equal(await repo.findLoginAccount('aliveli'), null, 'parolası olmayan hesap giriş yapamaz');
    const id = await repo.acceptInvite(second, await hashPassword('ali-parola-1'), NOW);
    assert.ok(id);
    assert.equal(await repo.acceptInvite(second, await hashPassword('baska-parola'), NOW), null, 'davet bir kez kullanılır');
    const acc = (await repo.findLoginAccount('ALIVELI'))!;
    assert.deepEqual([acc.memberId, acc.name, acc.username], ['m1', 'Ali Veli', 'AliVeli']);
    assert.equal(await verifyPassword('ali-parola-1', acc.passwordHash), true);
    assert.equal(await verifyPassword('baska-parola', acc.passwordHash), false);
    assert.equal((await repo.loadAccountUser(acc.accountId))!.memberId, 'm1');
    assert.equal((await repo.listMemberAccounts()).find((a) => a.memberId === 'm1')!.state, 'aktif');
    assert.equal(await repo.findLoginAccount('ayse'), null);
  });

  it('hesap kapatılınca giriş ve açık oturum geçersiz olur; üye kalır', async () => {
    const acc = (await repo.findLoginAccount('aliveli'))!;
    await repo.closeAccount('m1');
    assert.equal(await repo.findLoginAccount('aliveli'), null);
    assert.equal(await repo.loadAccountUser(acc.accountId), null, 'açık oturum da düşer');
    assert.equal((await repo.listMemberAccounts()).find((a) => a.memberId === 'm1')!.state, 'yok');
  });
});
