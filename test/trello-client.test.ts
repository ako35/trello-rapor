import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createTrelloClient, TrelloError, type FetchLike } from '../src/trello/client.ts';

interface Call {
  url: URL;
  headers: Record<string, string>;
}

/** Yol -> yanıt eşlemesiyle sahte fetch; her çağrıyı kaydeder. */
function fakeFetch(route: (url: URL, n: number) => Response): { fetch: FetchLike; calls: Call[] } {
  const calls: Call[] = [];
  return {
    calls,
    fetch: async (raw, init) => {
      const url = new URL(raw);
      calls.push({ url, headers: (init?.headers ?? {}) as Record<string, string> });
      return route(url, calls.length);
    },
  };
}

const json = (body: unknown, status = 200): Response => Response.json(body, { status });
const noSleep = async (): Promise<void> => {};

describe('Trello istemcisi', () => {
  it('anahtar ve token başlıkta gider, adreste görünmez', async () => {
    const f = fakeFetch(() => json([]));
    await createTrelloClient({ key: 'KEY123', token: 'TOK456', fetch: f.fetch }).myBoards();
    const call = f.calls[0]!;
    assert.equal(call.headers.Authorization, 'OAuth oauth_consumer_key="KEY123", oauth_token="TOK456"');
    assert.ok(!call.url.toString().includes('TOK456'));
    assert.ok(!call.url.toString().includes('KEY123'));
    assert.equal(call.url.pathname, '/1/members/me/boards');
  });

  it('429 ve 5xx yanıtlarında yeniden dener', async () => {
    const f = fakeFetch((_, n) => (n === 1 ? json({ error: 'API_TOKEN_LIMIT_EXCEEDED' }, 429) : n === 2 ? json({}, 503) : json([{ id: 'b1' }])));
    const boards = await createTrelloClient({ key: 'k', token: 't', fetch: f.fetch, sleep: noSleep }).myBoards();
    assert.equal(boards.length, 1);
    assert.equal(f.calls.length, 3);
  });

  it('401 hatasında anlaşılır mesaj verir ve tekrar denemez', async () => {
    const f = fakeFetch(() => new Response('invalid token', { status: 401 }));
    const client = createTrelloClient({ key: 'k', token: 't', fetch: f.fetch, sleep: noSleep });
    await assert.rejects(client.myBoards(), (err: unknown) => {
      assert.ok(err instanceof TrelloError);
      assert.equal(err.status, 401);
      assert.match(err.message, /TRELLO_TOKEN/);
      return true;
    });
    assert.equal(f.calls.length, 1);
  });

  it('Trello "dueComplete" alanını reddederse kartları yedek alanlarla yeniden ister', async () => {
    const f = fakeFetch((url) => {
      const p = url.pathname;
      if (p.endsWith('/cards')) {
        return url.searchParams.get('fields')!.includes('dueComplete')
          ? new Response('invalid value for fields', { status: 400 })
          : json([{ id: 'c1', name: 'Kart', idList: 'l1', due: null, badges: { dueComplete: true }, dateLastActivity: '2026-11-05T10:00:00Z', shortUrl: '' }]);
      }
      if (p.endsWith('/actions') || p.endsWith('/lists') || p.endsWith('/labels') || p.endsWith('/members')) return json([]);
      return json({ id: 'b', name: 'Pano', url: '' });
    });
    const snap = await createTrelloClient({ key: 'k', token: 't', fetch: f.fetch, sleep: noSleep }).fetchSnapshot('b', { since: new Date('2026-11-01') });
    assert.equal(snap.cards.length, 1);
    assert.equal(snap.cards[0]!.badges?.dueComplete, true);
    assert.equal(f.calls.filter((c) => c.url.pathname.endsWith('/cards')).length, 2);
  });

  it('pano görüntüsünü çeker: hareketleri sayfalar, arşivlenmiş kartı ayrıca alır, silineni atlar', async () => {
    const page1 = Array.from({ length: 1000 }, (_, i) => ({ id: `a${i}`, type: 'createCard', date: '2026-11-05T10:00:00Z', data: {} }));
    const page2 = [
      {
        id: 'x1',
        type: 'updateCard',
        date: '2026-11-04T10:00:00Z',
        data: { card: { id: 'arch' }, listAfter: { id: 'ld', name: 'Bitti' } },
      },
      {
        id: 'x2',
        type: 'updateCard',
        date: '2026-11-04T09:00:00Z',
        data: { card: { id: 'gone' }, listAfter: { id: 'ld', name: 'Bitti' } },
      },
      {
        id: 'x3',
        type: 'updateCard',
        date: '2026-11-04T08:00:00Z',
        data: { card: { id: 'other' }, listAfter: { id: 'l1', name: 'Yapılacaklar' } },
      },
    ];
    const f = fakeFetch((url) => {
      const p = url.pathname;
      if (p === '/1/boards/AbC123') return json({ id: 'full-id', name: 'Pano', url: 'https://trello.com/b/AbC123/pano' });
      if (p.endsWith('/lists')) return json([{ id: 'ld', name: 'Bitti', closed: false, pos: 1 }]);
      if (p.endsWith('/labels')) return json([]);
      if (p.endsWith('/members')) return json([]);
      if (p.endsWith('/cards')) return json([{ id: 'open1', name: 'Açık', idList: 'ld', due: null, dateLastActivity: '2026-11-05T10:00:00Z', shortUrl: '' }]);
      if (p.endsWith('/actions')) return json(url.searchParams.get('before') ? page2 : page1);
      if (p === '/1/cards/arch') return json({ id: 'arch', name: 'Arşivlenen', idList: 'ld', idLabels: [], idMembers: [], due: null, dateLastActivity: '2026-11-04T10:00:00Z', shortUrl: '', closed: true });
      if (p === '/1/cards/gone') return new Response('not found', { status: 404 });
      throw new Error(`beklenmeyen istek: ${p}`);
    });

    const snap = await createTrelloClient({ key: 'k', token: 't', fetch: f.fetch, sleep: noSleep }).fetchSnapshot('AbC123', {
      since: new Date('2026-10-31T09:00:00Z'),
      wantsMissingCard: (a) => a.data.listAfter?.name === 'Bitti',
    });

    const actionCalls = f.calls.filter((c) => c.url.pathname.endsWith('/actions'));
    assert.equal(actionCalls.length, 2);
    // Şablondan oluşturma (copyCard) ve başka panodan taşıma da "yeni kart" sayılır; üye hareketleri sorumlu süresi için
    assert.equal(
      actionCalls[0]!.url.searchParams.get('filter'),
      'createCard,copyCard,moveCardToBoard,convertToCardFromCheckItem,updateCard:idList,addMemberToCard,removeMemberFromCard',
    );
    const cardFields = f.calls.find((c) => c.url.pathname.endsWith('/cards'))!.url.searchParams.get('fields')!;
    assert.match(cardFields, /isTemplate/);
    assert.match(cardFields, /cover/);
    assert.equal(actionCalls[0]!.url.searchParams.get('since'), '2026-10-31T09:00:00.000Z');
    assert.equal(actionCalls[1]!.url.searchParams.get('before'), 'a999');
    assert.equal(snap.actions.length, 1003);

    assert.deepEqual(snap.cards.map((c) => c.id), ['open1', 'arch']);
    assert.deepEqual(snap.cards[0]!.idLabels, []); // eksik diziler tamamlanır
    assert.ok(!f.calls.some((c) => c.url.pathname === '/1/cards/other'), 'tamamlanmayan arşiv kartı çekilmemeli');
    assert.equal(f.calls.find((c) => c.url.pathname.endsWith('/cards'))!.url.searchParams.get('filter'), 'visible');
    assert.equal(snap.actionsSince, '2026-10-31T09:00:00.000Z');
  });

  it('kartlara bakıp geçmişi daha geriye uzatabilir; daha yakın bir tarih geçmişi kısaltmaz', async () => {
    const route = (url: URL): Response => {
      const p = url.pathname;
      if (p.endsWith('/cards')) return json([{ id: 'c1', name: 'Kart', idList: 'l1', due: null, dateLastActivity: '2026-11-05T10:00:00Z', shortUrl: '' }]);
      if (p.endsWith('/lists')) return json([{ id: 'l1', name: 'Yazım', closed: false, pos: 1 }]);
      if (p.endsWith('/actions') || p.endsWith('/labels') || p.endsWith('/members')) return json([]);
      return json({ id: 'b', name: 'Pano', url: '' });
    };
    const since = new Date('2026-08-01T00:00:00Z');
    for (const [from, expected] of [
      ['2026-01-15T00:00:00Z', '2026-01-15T00:00:00.000Z'],
      ['2026-10-01T00:00:00Z', '2026-08-01T00:00:00.000Z'],
    ] as const) {
      const f = fakeFetch(route);
      let seen: string[] = [];
      const snap = await createTrelloClient({ key: 'k', token: 't', fetch: f.fetch, sleep: noSleep }).fetchSnapshot('b', {
        since,
        historyFrom: (cards, lists) => {
          seen = [...cards.map((c) => c.id), ...lists.map((l) => l.id)];
          return new Date(from);
        },
      });
      assert.deepEqual(seen, ['c1', 'l1'], 'kartlar ve listeler okunduktan sonra sorulur');
      assert.equal(f.calls.find((c) => c.url.pathname.endsWith('/actions'))!.url.searchParams.get('since'), expected);
      assert.equal(snap.actionsSince, expected);
    }
  });
});

describe('Trello istemcisi: kart detayları (aşama 4)', () => {
  it('açıklama, ek, kontrol listesi ve yorumları okur; yalnızca GET yapar ve yorumlar sayfalanır', async () => {
    const comment = (i: number) => ({ id: `a${i}`, date: new Date(2026, 0, 1, 0, i).toISOString(), idMemberCreator: 'm1', memberCreator: { fullName: 'Ali Veli', username: 'ali' }, data: { text: `yorum ${i}`, card: { id: 'c1' } } });
    const page1 = Array.from({ length: 1000 }, (_, i) => comment(2000 - i));
    const page2 = [comment(5), { ...comment(4), data: { text: '', card: { id: 'c1' } } }, { id: 'a3', date: '2026-01-01T00:00:00.000Z', data: { text: 'kartsız' } }];
    const methods: string[] = [];
    const f = fakeFetch((url) => {
      if (url.pathname.endsWith('/cards')) {
        return json([
          { id: 'c1', desc: 'Açıklama metni', attachments: [{ id: 'e1', name: 'dosya.pdf', url: 'https://trello.com/1/cards/c1/attachments/e1/download/dosya.pdf', mimeType: 'application/pdf', bytes: 2048, date: '2026-01-02T10:00:00.000Z', isUpload: true }] },
          { id: 'c2', desc: '   ', attachments: [] },
        ]);
      }
      if (url.pathname.endsWith('/checklists')) return json([{ id: 'k1', idCard: 'c1', name: 'Adımlar', pos: 1, checkItems: [{ id: 'i1', name: 'Yaz', state: 'complete', pos: 1 }, { id: 'i2', name: 'Gönder', state: 'incomplete', pos: 2 }] }]);
      if (url.pathname.endsWith('/actions')) return json(url.searchParams.get('before') ? page2 : page1);
      return json([], 404);
    });
    const wrapped = { ...f, fetch: (async (raw: string, init?: RequestInit) => { methods.push(init?.method ?? 'GET'); return f.fetch(raw, init); }) as FetchLike };
    const d = await createTrelloClient({ key: 'k', token: 't', fetch: wrapped.fetch }).fetchCardDetails('b1');
    assert.deepEqual(d.descriptions, [{ id: 'c1', desc: 'Açıklama metni' }], 'boş açıklama alınmaz');
    assert.deepEqual(d.attachments, [{ id: 'e1', cardId: 'c1', name: 'dosya.pdf', url: 'https://trello.com/1/cards/c1/attachments/e1/download/dosya.pdf', mimeType: 'application/pdf', bytes: 2048, date: '2026-01-02T10:00:00.000Z', isUpload: true }]);
    assert.deepEqual(d.checklists[0], { id: 'k1', cardId: 'c1', name: 'Adımlar', pos: 1, items: [{ id: 'i1', name: 'Yaz', done: true, pos: 1 }, { id: 'i2', name: 'Gönder', done: false, pos: 2 }] });
    assert.equal(d.comments.length, 1001, 'iki sayfa; metinsiz ve kartsız yorum atılır');
    assert.deepEqual(d.comments.at(-1), { id: 'a5', cardId: 'c1', memberId: 'm1', author: 'Ali Veli', text: 'yorum 5', date: new Date(2026, 0, 1, 0, 5).toISOString() });
    // Trello'ya hiçbir şey yazılmaz: yalnızca GET
    assert.ok(methods.length >= 4 && methods.every((m) => m === 'GET'), methods.join());
    const act = f.calls.filter((c) => c.url.pathname.endsWith('/actions'));
    assert.equal(act[0]!.url.searchParams.get('filter'), 'commentCard');
    assert.ok(!act[0]!.url.searchParams.has('since'), 'yorumlar bütün geçmişten');
    assert.equal(act[0]!.url.searchParams.get('memberCreator_fields'), 'fullName,username', 'yazar adı da istenir');
  });
});
