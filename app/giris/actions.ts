'use server';

import { setTimeout as sleep } from 'node:timers/promises';
import { redirect } from 'next/navigation';
import { loadConfig } from '../../src/config.ts';
import { verifyPassword } from '../../src/web/password.ts';
import { passwordMatches, sessionKey } from '../../src/web/session.ts';
import { startAccountSession, startSession } from '../_lib/auth.ts';
import { repositoryFor } from '../_lib/db.ts';

export type LoginState = { error?: string } | null;

/** Var olmayan kullanıcı adında da bir parola doğrulaması yapılır: yanıt süresinden "böyle biri var" anlaşılmasın */
let dummyHash: Promise<string> | undefined;

/**
 * Giriş: kullanıcı adı boşsa yönetici şifresi (ADMIN_PASSWORD); doluysa kişi hesabı (Trello kullanıcı adı + davetle belirlenen parola).
 * Hata iletisi hangisinin yanlış olduğunu söylemez.
 */
export async function loginAction(_prev: LoginState, form: FormData): Promise<LoginState> {
  if (!sessionKey(process.env)) return { error: 'Panel şifresi (ADMIN_PASSWORD) tanımlı değil.' };
  const username = String(form.get('username') ?? '').trim().replace(/^@/, '');
  const password = String(form.get('password') ?? '');

  if (!username) {
    if (!passwordMatches(password, process.env)) {
      await sleep(800); // tahmin denemelerini yavaşlatır
      return { error: 'Şifre yanlış. Tekrar deneyin.' };
    }
    await startSession();
    redirect('/');
  }

  let accountId: string | null = null;
  try {
    const repo = await repositoryFor(loadConfig());
    const acc = repo ? await repo.findLoginAccount(username) : null;
    if (acc) {
      if (await verifyPassword(password, acc.passwordHash)) {
        accountId = acc.accountId;
        await repo!.touchLogin(acc.accountId);
      }
    } else {
      const { hashPassword } = await import('../../src/web/password.ts');
      dummyHash ??= hashPassword('hesap-yok-sahte-parola');
      await verifyPassword(password, await dummyHash);
    }
  } catch {
    return { error: 'Giriş şu an yapılamıyor (veritabanına ulaşılamadı). Biraz sonra tekrar deneyin.' };
  }
  if (!accountId) {
    await sleep(800);
    return { error: 'Kullanıcı adı ya da şifre yanlış.' };
  }
  await startAccountSession(accountId);
  redirect('/');
}
