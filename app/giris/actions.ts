'use server';

import { setTimeout as sleep } from 'node:timers/promises';
import { redirect } from 'next/navigation';
import { passwordMatches, sessionKey } from '../../src/web/session.ts';
import { startSession } from '../_lib/auth.ts';

export type LoginState = { error?: string } | null;

export async function loginAction(_prev: LoginState, form: FormData): Promise<LoginState> {
  if (!sessionKey(process.env)) return { error: 'Panel şifresi (ADMIN_PASSWORD) tanımlı değil.' };
  const password = String(form.get('password') ?? '');
  if (!passwordMatches(password, process.env)) {
    await sleep(800); // tahmin denemelerini yavaşlatır
    return { error: 'Şifre yanlış. Tekrar deneyin.' };
  }
  await startSession();
  redirect('/');
}
